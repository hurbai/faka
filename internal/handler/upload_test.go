package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"faka/internal/config"
	"faka/internal/events"
	"faka/internal/repository"
	"faka/internal/security"
	"faka/internal/service"
)

func setupUploadTestEnv(t *testing.T) (*config.Config, *repository.Repository, http.Handler, []*http.Cookie, string) {
	t.Helper()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "upload-test.db")

	cfg := &config.Config{
		Env:              "development",
		DBPath:           dbPath,
		BaseURL:          "http://localhost:8080",
		CardKey:          "upload-test-card-key-32-bytes!!!",
		SessionSecret:    []byte("upload-test-session-secret-32b!!"),
		OrderExpireMin:   15,
		CookieSecureMode: "false",
		AdminSessionTTL:  time.Hour,
		DeliveryTokenTTL: 30 * time.Minute,
	}

	cipher, err := security.NewCipher(cfg.CardKey, false)
	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}
	db, err := repository.OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := repository.New(db)
	if err := repo.Seed(context.Background(), cipher); err != nil {
		t.Fatalf("Seed: %v", err)
	}

	paySvc := service.NewPaymentService(repo, cipher, cfg)
	ordSvc := service.NewOrderService(repo, cipher, cfg, paySvc, events.NewLogNotifier())
	admSvc := service.NewAdminService(repo, cipher)
	router := NewRouter(cfg, NewPublicHandler(cfg, repo, ordSvc, paySvc), NewAdminHandler(cfg, repo, admSvc, ordSvc, paySvc), nil)

	// Admin login to get session + CSRF cookies
	loginBody := bytes.NewBufferString(`{"username":"admin","password":"admin123"}`)
	loginReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/login", loginBody)
	loginReq.Header.Set("Content-Type", "application/json")
	loginRec := httptest.NewRecorder()
	router.ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("admin login failed: status=%d body=%s", loginRec.Code, loginRec.Body.String())
	}

	cookies := loginRec.Result().Cookies()
	var csrf string
	for _, ck := range cookies {
		if ck.Name == CSRFCookieName {
			csrf = ck.Value
		}
	}
	if csrf == "" {
		t.Fatal("missing csrf cookie after admin login")
	}

	return cfg, repo, router, cookies, csrf
}

func makeMultipartFileRequest(t *testing.T, url, fieldName, fileName string, content []byte, cookies []*http.Cookie, csrf string) *http.Request {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	part, err := w.CreateFormFile(fieldName, fileName)
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	if _, err := part.Write(content); err != nil {
		t.Fatalf("write part: %v", err)
	}
	if err := w.Close(); err != nil {
		t.Fatalf("close multipart: %v", err)
	}

	req := httptest.NewRequest(http.MethodPost, url, &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		req.AddCookie(ck)
	}
	return req
}

func TestAdminImageUploadAndProductCoverImagePersistence(t *testing.T) {
	_, repo, router, cookies, csrf := setupUploadTestEnv(t)

	// Build a real 1x1 PNG in memory
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 217, G: 119, B: 87, A: 255})
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}

	// 1. Valid PNG upload succeeds
	req := makeMultipartFileRequest(t, "/api/v1/admin/uploads/image", "file", "cover.png", pngBuf.Bytes(), cookies, csrf)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid PNG upload failed: status=%d body=%s", rec.Code, rec.Body.String())
	}

	var uploadResp struct {
		Success bool `json:"success"`
		Data    struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &uploadResp); err != nil {
		t.Fatalf("unmarshal upload resp: %v", err)
	}
	if !uploadResp.Success || !strings.HasPrefix(uploadResp.Data.URL, "/uploads/prod_") || !strings.HasSuffix(uploadResp.Data.URL, ".png") {
		t.Fatalf("unexpected upload url: %+v", uploadResp)
	}

	// 2. Uploaded image is served cleanly via GET /uploads/:filename
	getReq := httptest.NewRequest(http.MethodGet, uploadResp.Data.URL, nil)
	getRec := httptest.NewRecorder()
	router.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET uploaded image failed: status=%d", getRec.Code)
	}
	if getRec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
	if !strings.Contains(getRec.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("expected immutable Cache-Control, got %q", getRec.Header().Get("Cache-Control"))
	}
	if !bytes.Equal(getRec.Body.Bytes(), pngBuf.Bytes()) {
		t.Fatal("served image bytes do not match uploaded PNG")
	}

	// 3. Non-image disguised as .png must be rejected
	fakeReq := makeMultipartFileRequest(t, "/api/v1/admin/uploads/image", "file", "evil.png", []byte("<script>alert(1)</script>"), cookies, csrf)
	fakeRec := httptest.NewRecorder()
	router.ServeHTTP(fakeRec, fakeReq)
	if fakeRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for non-image upload, got %d body=%s", fakeRec.Code, fakeRec.Body.String())
	}

	// 4. Oversized (> 5MB) payload must be rejected
	oversized := make([]byte, (5<<20)+1024)
	copy(oversized, pngBuf.Bytes())
	bigReq := makeMultipartFileRequest(t, "/api/v1/admin/uploads/image", "file", "huge.png", oversized, cookies, csrf)
	bigRec := httptest.NewRecorder()
	router.ServeHTTP(bigRec, bigReq)
	if bigRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for >5MB upload, got %d body=%s", bigRec.Code, bigRec.Body.String())
	}

	// 5. Audit log recorded image_upload
	logs, _, err := repo.ListAuditLogs(context.Background(), "image_upload", 1, 10)
	if err != nil || len(logs) == 0 {
		t.Fatalf("expected image_upload audit log, got len=%d err=%v", len(logs), err)
	}

	// 6. Product creation rejects javascript: cover_image XSS URL
	badProdBody := bytes.NewBufferString(`{"category_id":1,"name":"XSS Test","slug":"xss-test","cover_image":"javascript:alert(1)"}`)
	badProdReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/products", badProdBody)
	badProdReq.Header.Set("Content-Type", "application/json")
	badProdReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		badProdReq.AddCookie(ck)
	}
	badProdRec := httptest.NewRecorder()
	router.ServeHTTP(badProdRec, badProdReq)
	if badProdRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for javascript: cover_image, got %d", badProdRec.Code)
	}

	// 7. Product creation persists valid /uploads/... cover_image and public API returns it
	goodProdPayload, _ := json.Marshal(map[string]any{
		"category_id": 1,
		"name":        "Image Product",
		"slug":        "image-product",
		"cover_tone":  "oat",
		"cover_image": uploadResp.Data.URL,
		"is_active":   true,
	})
	goodProdReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/products", bytes.NewReader(goodProdPayload))
	goodProdReq.Header.Set("Content-Type", "application/json")
	goodProdReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		goodProdReq.AddCookie(ck)
	}
	goodProdRec := httptest.NewRecorder()
	router.ServeHTTP(goodProdRec, goodProdReq)
	if goodProdRec.Code != http.StatusOK {
		t.Fatalf("create product with cover_image failed: status=%d body=%s", goodProdRec.Code, goodProdRec.Body.String())
	}

	pubReq := httptest.NewRequest(http.MethodGet, "/api/v1/products/image-product", nil)
	pubRec := httptest.NewRecorder()
	router.ServeHTTP(pubRec, pubReq)
	if pubRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/products/image-product failed: status=%d", pubRec.Code)
	}
	if !strings.Contains(pubRec.Body.String(), uploadResp.Data.URL) {
		t.Fatalf("expected public product response to contain cover_image %q, got %s", uploadResp.Data.URL, pubRec.Body.String())
	}
}

func TestEmptySKUNameCreateUpdateAndOrder(t *testing.T) {
	cfg, _, router, cookies, csrf := setupUploadTestEnv(t)
	cfg.EnableMockPay = true

	// 1. Create SKU with empty name
	createSKUBody := bytes.NewBufferString(`{"name":"","price_fen":990,"max_per_order":5,"low_stock_threshold":2,"is_active":true}`)
	createSKUReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/products/1/skus", createSKUBody)
	createSKUReq.Header.Set("Content-Type", "application/json")
	createSKUReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		createSKUReq.AddCookie(ck)
	}
	createSKURec := httptest.NewRecorder()
	router.ServeHTTP(createSKURec, createSKUReq)
	if createSKURec.Code != http.StatusOK {
		t.Fatalf("CreateSKU with empty name failed: status=%d body=%s", createSKURec.Code, createSKURec.Body.String())
	}

	var skuResp struct {
		Success bool `json:"success"`
		Data    struct {
			ID   int64  `json:"id"`
			Name string `json:"name"`
		} `json:"data"`
	}
	if err := json.Unmarshal(createSKURec.Body.Bytes(), &skuResp); err != nil || !skuResp.Success || skuResp.Data.ID <= 0 || skuResp.Data.Name != "" {
		t.Fatalf("unexpected CreateSKU response: %+v err=%v", skuResp, err)
	}

	// 2. Update SKU with whitespace-only name -> trims to ""
	updPayload, _ := json.Marshal(map[string]any{
		"name":                "   ",
		"price_fen":           1200,
		"max_per_order":       5,
		"low_stock_threshold": 2,
		"is_active":           true,
	})
	updURL := "/api/v1/admin/skus/" + strconv.FormatInt(skuResp.Data.ID, 10)
	updSKUReq := httptest.NewRequest(http.MethodPut, updURL, bytes.NewReader(updPayload))
	updSKUReq.Header.Set("Content-Type", "application/json")
	updSKUReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		updSKUReq.AddCookie(ck)
	}
	updSKURec := httptest.NewRecorder()
	router.ServeHTTP(updSKURec, updSKUReq)
	if updSKURec.Code != http.StatusOK {
		t.Fatalf("UpdateSKU with blank name failed: status=%d body=%s", updSKURec.Code, updSKURec.Body.String())
	}

	// 3. Import a card key for the blank-name SKU
	impPayload, _ := json.Marshal(map[string]any{
		"sku_id":     skuResp.Data.ID,
		"raw_text":   "BLANK-SKU-CARD-0001\n",
		"batch_note": "blank-sku-test",
	})
	impReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/cards/import", bytes.NewReader(impPayload))
	impReq.Header.Set("Content-Type", "application/json")
	impReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		impReq.AddCookie(ck)
	}
	impRec := httptest.NewRecorder()
	router.ServeHTTP(impRec, impReq)
	if impRec.Code != http.StatusOK {
		t.Fatalf("ImportCards failed: status=%d body=%s", impRec.Code, impRec.Body.String())
	}

	// 4. Place an order on the blank-name SKU and pay via mock
	ordPayload, _ := json.Marshal(map[string]any{
		"sku_id":         skuResp.Data.ID,
		"quantity":       1,
		"buyer_email":    "blank@example.com",
		"query_password": "pass1234",
		"pay_channel":    "mock",
	})
	ordReq := httptest.NewRequest(http.MethodPost, "/api/v1/orders", bytes.NewReader(ordPayload))
	ordReq.Header.Set("Content-Type", "application/json")
	ordRec := httptest.NewRecorder()
	router.ServeHTTP(ordRec, ordReq)
	if ordRec.Code != http.StatusOK {
		t.Fatalf("CreateOrder on blank-name SKU failed: status=%d body=%s", ordRec.Code, ordRec.Body.String())
	}

	var ordResp struct {
		Success bool `json:"success"`
		Data    struct {
			OrderNo       string `json:"order_no"`
			DeliveryToken string `json:"delivery_token"`
			SKUName       string `json:"sku_name"`
		} `json:"data"`
	}
	if err := json.Unmarshal(ordRec.Body.Bytes(), &ordResp); err != nil || !ordResp.Success || ordResp.Data.SKUName != "" {
		t.Fatalf("unexpected CreateOrder response: %+v err=%v", ordResp, err)
	}

	payPayload, _ := json.Marshal(map[string]any{
		"order_no": ordResp.Data.OrderNo,
		"token":    ordResp.Data.DeliveryToken,
	})
	payReq := httptest.NewRequest(http.MethodPost, "/api/v1/payments/mock/pay", bytes.NewReader(payPayload))
	payReq.Header.Set("Content-Type", "application/json")
	payRec := httptest.NewRecorder()
	router.ServeHTTP(payRec, payReq)
	if payRec.Code != http.StatusOK || !strings.Contains(payRec.Body.String(), "BLANK-SKU-CARD-0001") {
		t.Fatalf("MockPay on blank-name SKU failed: status=%d body=%s", payRec.Code, payRec.Body.String())
	}
}

func TestAdminEmailConfigEncryptionAndPasswordPreservation(t *testing.T) {
	_, repo, router, cookies, csrf := setupUploadTestEnv(t)

	doAdminJSON := func(method, path string, body any) *httptest.ResponseRecorder {
		var r *bytes.Reader
		if body != nil {
			b, _ := json.Marshal(body)
			r = bytes.NewReader(b)
		} else {
			r = bytes.NewReader(nil)
		}
		req := httptest.NewRequest(method, path, r)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set(CSRFHeaderName, csrf)
		for _, ck := range cookies {
			req.AddCookie(ck)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Save SMTP config with secret password
	secretPwd := "super-secret-smtp-auth-code-9988"
	putRec := doAdminJSON(http.MethodPut, "/api/v1/admin/email", map[string]any{
		"enabled":    true,
		"host":       "smtp.example.com",
		"port":       465,
		"username":   "noreply@example.com",
		"password":   secretPwd,
		"from_email": "noreply@example.com",
		"from_name":  "Faka",
		"tls_mode":   "ssl",
	})
	if putRec.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/admin/email failed: status=%d body=%s", putRec.Code, putRec.Body.String())
	}

	// 2. GET /api/v1/admin/email returns has_password=true and NEVER exposes plaintext password
	getRec := doAdminJSON(http.MethodGet, "/api/v1/admin/email", nil)
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/email failed: status=%d", getRec.Code)
	}
	if strings.Contains(getRec.Body.String(), secretPwd) {
		t.Fatal("GET /api/v1/admin/email must NEVER return plaintext SMTP password")
	}
	var getResp struct {
		Success bool `json:"success"`
		Data    struct {
			Enabled     bool   `json:"enabled"`
			Host        string `json:"host"`
			Port        int    `json:"port"`
			TLSMode     string `json:"tls_mode"`
			HasPassword bool   `json:"has_password"`
		} `json:"data"`
	}
	if err := json.Unmarshal(getRec.Body.Bytes(), &getResp); err != nil || !getResp.Data.HasPassword || getResp.Data.Host != "smtp.example.com" {
		t.Fatalf("unexpected GET /api/v1/admin/email response: %+v err=%v", getResp, err)
	}

	// 3. Raw SQLite site_settings stores ONLY AES-256-GCM ciphertext (never plaintext)
	settings, err := repo.GetAllSettings(context.Background())
	if err != nil {
		t.Fatalf("GetAllSettings: %v", err)
	}
	storedCT := settings["smtp_password_ciphertext"]
	if storedCT == "" || strings.Contains(storedCT, secretPwd) {
		t.Fatalf("smtp_password_ciphertext must be non-empty encrypted ciphertext, got %q", storedCT)
	}
	if strings.Contains(settings["smtp_config_json"], secretPwd) {
		t.Fatal("smtp_config_json must not contain plaintext password")
	}

	// 4. Updating with empty password preserves existing encrypted password
	putRec2 := doAdminJSON(http.MethodPut, "/api/v1/admin/email", map[string]any{
		"enabled":    true,
		"host":       "smtp.example.com",
		"port":       587,
		"username":   "noreply@example.com",
		"password":   "",
		"from_email": "noreply@example.com",
		"from_name":  "Faka",
		"tls_mode":   "starttls",
	})
	if putRec2.Code != http.StatusOK {
		t.Fatalf("second PUT /api/v1/admin/email failed: status=%d body=%s", putRec2.Code, putRec2.Body.String())
	}
	settings2, _ := repo.GetAllSettings(context.Background())
	if settings2["smtp_password_ciphertext"] != storedCT {
		t.Fatal("updating SMTP config with empty password must preserve existing ciphertext")
	}

	// 5. POST /api/v1/admin/email/test rejects invalid email / CRLF injection
	badTestRec := doAdminJSON(http.MethodPost, "/api/v1/admin/email/test", map[string]any{
		"to": "evil@example.com\r\nBcc: attacker@evil.com",
	})
	if badTestRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid test email, got %d", badTestRec.Code)
	}
}

func TestAdminUploadedImagesListReferencesAndDelete(t *testing.T) {
	_, repo, router, cookies, csrf := setupUploadTestEnv(t)

	// Upload a valid 1x1 PNG
	img := image.NewRGBA(image.Rect(0, 0, 1, 1))
	img.Set(0, 0, color.RGBA{R: 50, G: 120, B: 80, A: 255})
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}

	upReq := makeMultipartFileRequest(t, "/api/v1/admin/uploads/image", "file", "ref.png", pngBuf.Bytes(), cookies, csrf)
	upRec := httptest.NewRecorder()
	router.ServeHTTP(upRec, upReq)
	if upRec.Code != http.StatusOK {
		t.Fatalf("upload failed: %d %s", upRec.Code, upRec.Body.String())
	}
	var upResp struct {
		Data struct {
			URL string `json:"url"`
		} `json:"data"`
	}
	_ = json.Unmarshal(upRec.Body.Bytes(), &upResp)
	imgURL := upResp.Data.URL
	filename := strings.TrimPrefix(imgURL, "/uploads/")

	// Reference the uploaded image in product cover + markdown description + binance_pay qr_image
	prod, err := repo.GetProductBySlug(context.Background(), "cloud-notes-pro", true)
	if err != nil {
		t.Fatalf("GetProductBySlug: %v", err)
	}
	prod.CoverImage = imgURL
	prod.DescriptionMD = "![preview](" + imgURL + ")"
	if err := repo.UpdateProduct(context.Background(), prod); err != nil {
		t.Fatalf("UpdateProduct: %v", err)
	}
	pc, _ := repo.GetPaymentConfig(context.Background(), "binance_pay")
	pc.ConfigJSON = `{"binance_uid":"123","qr_image":"` + imgURL + `","cny_rate":"7.25"}`
	_ = repo.UpsertPaymentConfig(context.Background(), pc)

	// 1. GET /api/v1/admin/uploads detects all 3 references
	listReq := httptest.NewRequest(http.MethodGet, "/api/v1/admin/uploads", nil)
	for _, ck := range cookies {
		listReq.AddCookie(ck)
	}
	listRec := httptest.NewRecorder()
	router.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/uploads failed: %d %s", listRec.Code, listRec.Body.String())
	}
	var listResp struct {
		Success bool                `json:"success"`
		Data    []uploadedImageItem `json:"data"`
	}
	if err := json.Unmarshal(listRec.Body.Bytes(), &listResp); err != nil || len(listResp.Data) != 1 {
		t.Fatalf("unexpected list response: %+v err=%v", listResp, err)
	}
	item := listResp.Data[0]
	if item.Filename != filename || item.URL != imgURL || len(item.UsedBy) != 3 {
		t.Fatalf("expected 3 used_by refs for %s, got %+v", filename, item)
	}

	// 2. Path traversal attempts on DELETE must be rejected (400 from handler on ".." and 400/404 on encoded slash)
	travReq := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/uploads/..evil.png", nil)
	travReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		travReq.AddCookie(ck)
	}
	travRec := httptest.NewRecorder()
	router.ServeHTTP(travRec, travReq)
	if travRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for '..' traversal filename, got %d", travRec.Code)
	}

	travReq2 := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/uploads/..%2Fupload-test.db", nil)
	travReq2.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		travReq2.AddCookie(ck)
	}
	travRec2 := httptest.NewRecorder()
	router.ServeHTTP(travRec2, travReq2)
	if travRec2.Code != http.StatusBadRequest && travRec2.Code != http.StatusNotFound {
		t.Fatalf("expected 400 or 404 for encoded slash traversal, got %d", travRec2.Code)
	}

	// 3. Valid DELETE removes file and logs image_delete audit entry
	delReq := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/uploads/"+filename, nil)
	delReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		delReq.AddCookie(ck)
	}
	delRec := httptest.NewRecorder()
	router.ServeHTTP(delRec, delReq)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/admin/uploads/%s failed: %d %s", filename, delRec.Code, delRec.Body.String())
	}

	// 4. Second DELETE returns 404
	delRec2 := httptest.NewRecorder()
	delReq2 := httptest.NewRequest(http.MethodDelete, "/api/v1/admin/uploads/"+filename, nil)
	delReq2.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		delReq2.AddCookie(ck)
	}
	router.ServeHTTP(delRec2, delReq2)
	if delRec2.Code != http.StatusNotFound {
		t.Fatalf("expected 404 on deleting non-existent image, got %d", delRec2.Code)
	}

	logs, _, err := repo.ListAuditLogs(context.Background(), "image_delete", 1, 10)
	if err != nil || len(logs) == 0 || logs[0].Target != filename {
		t.Fatalf("expected image_delete audit log for %s, got %+v err=%v", filename, logs, err)
	}
}

func TestPaymentCustomDisplayNameAndIconURL(t *testing.T) {
	cfg, _, router, cookies, csrf := setupUploadTestEnv(t)
	cfg.EnableMockPay = true

	doAdminPut := func(path string, payload any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(payload)
		req := httptest.NewRequest(http.MethodPut, path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(CSRFHeaderName, csrf)
		for _, ck := range cookies {
			req.AddCookie(ck)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Reject javascript: icon_url XSS payload
	badRec := doAdminPut("/api/v1/admin/payments/mock", map[string]any{
		"display_name": "极速测试通道",
		"enabled":      true,
		"config":       map[string]any{"icon_url": "javascript:alert(1)"},
		"secrets":      map[string]string{},
	})
	if badRec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for javascript: icon_url, got %d", badRec.Code)
	}

	// 2. Save valid custom display_name + /uploads/... icon_url
	goodRec := doAdminPut("/api/v1/admin/payments/mock", map[string]any{
		"display_name": "极速测试通道",
		"enabled":      true,
		"config":       map[string]any{"icon_url": "/uploads/prod_customicon1234.png"},
		"secrets":      map[string]string{},
	})
	if goodRec.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/admin/payments/mock failed: %d %s", goodRec.Code, goodRec.Body.String())
	}

	// 3. Verify GET /api/v1/site/config returns updated name and icon_url
	cfgRec := httptest.NewRecorder()
	router.ServeHTTP(cfgRec, httptest.NewRequest(http.MethodGet, "/api/v1/site/config", nil))
	if cfgRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/site/config failed: %d", cfgRec.Code)
	}
	var siteResp struct {
		Success bool `json:"success"`
		Data    struct {
			PaymentChannels []struct {
				Code    string `json:"code"`
				Name    string `json:"name"`
				IconURL string `json:"icon_url"`
			} `json:"payment_channels"`
		} `json:"data"`
	}
	if err := json.Unmarshal(cfgRec.Body.Bytes(), &siteResp); err != nil {
		t.Fatalf("unmarshal site config: %v", err)
	}
	found := false
	for _, ch := range siteResp.Data.PaymentChannels {
		if ch.Code == "mock" {
			found = true
			if ch.Name != "极速测试通道" || ch.IconURL != "/uploads/prod_customicon1234.png" {
				t.Fatalf("unexpected mock channel: %+v", ch)
			}
		}
	}
	if !found {
		t.Fatalf("expected mock channel in site config, got %+v", siteResp.Data.PaymentChannels)
	}
}

func TestPaymentChannelFeeEndToEnd(t *testing.T) {
	cfg, _, router, cookies, csrf := setupUploadTestEnv(t)
	cfg.EnableMockPay = true

	// Configure 2.5% + ¥0.50 (50 fen) fee on mock provider
	b, _ := json.Marshal(map[string]any{
		"display_name": "测试模拟支付",
		"enabled":      true,
		"config": map[string]any{
			"fee_rate_percent": 2.5,
			"fee_fixed_fen":    50,
		},
		"secrets": map[string]string{},
	})
	putReq := httptest.NewRequest(http.MethodPut, "/api/v1/admin/payments/mock", bytes.NewReader(b))
	putReq.Header.Set("Content-Type", "application/json")
	putReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		putReq.AddCookie(ck)
	}
	putRec := httptest.NewRecorder()
	router.ServeHTTP(putRec, putReq)
	if putRec.Code != http.StatusOK {
		t.Fatalf("PUT mock fee config failed: %d %s", putRec.Code, putRec.Body.String())
	}

	// Verify GET /api/v1/site/config exposes fee_rate_percent and fee_fixed_fen
	cfgRec := httptest.NewRecorder()
	router.ServeHTTP(cfgRec, httptest.NewRequest(http.MethodGet, "/api/v1/site/config", nil))
	if !strings.Contains(cfgRec.Body.String(), `"fee_rate_percent":2.5`) || !strings.Contains(cfgRec.Body.String(), `"fee_fixed_fen":50`) {
		t.Fatalf("expected fee config in site/config, got: %s", cfgRec.Body.String())
	}

	// Create order on SKU 1 (price 1500 fen * 1 = 1500; fee = round(1500*2.5%) + 50 = 38 + 50 = 88; total = 1588)
	ordBody, _ := json.Marshal(map[string]any{
		"sku_id":         1,
		"quantity":       1,
		"buyer_email":    "fee@example.com",
		"query_password": "feepassword",
		"pay_channel":    "mock",
	})
	ordReq := httptest.NewRequest(http.MethodPost, "/api/v1/orders", bytes.NewReader(ordBody))
	ordReq.Header.Set("Content-Type", "application/json")
	ordRec := httptest.NewRecorder()
	router.ServeHTTP(ordRec, ordReq)
	if ordRec.Code != http.StatusOK {
		t.Fatalf("CreateOrder failed: %d %s", ordRec.Code, ordRec.Body.String())
	}
	var ordResp struct {
		Success bool `json:"success"`
		Data    struct {
			OrderNo        string `json:"order_no"`
			DeliveryToken  string `json:"delivery_token"`
			UnitPriceFen   int64  `json:"unit_price_fen"`
			FeeAmountFen   int64  `json:"fee_amount_fen"`
			TotalAmountFen int64  `json:"total_amount_fen"`
		} `json:"data"`
	}
	if err := json.Unmarshal(ordRec.Body.Bytes(), &ordResp); err != nil {
		t.Fatalf("unmarshal order: %v", err)
	}
	if ordResp.Data.FeeAmountFen != 88 || ordResp.Data.TotalAmountFen != 1588 {
		t.Fatalf("expected fee=88 total=1588, got %+v", ordResp.Data)
	}

	// Pay via mock and verify status response also returns fee_amount_fen=88 & total=1588
	payBody, _ := json.Marshal(map[string]string{
		"order_no": ordResp.Data.OrderNo,
		"token":    ordResp.Data.DeliveryToken,
	})
	payReq := httptest.NewRequest(http.MethodPost, "/api/v1/payments/mock/pay", bytes.NewReader(payBody))
	payReq.Header.Set("Content-Type", "application/json")
	payRec := httptest.NewRecorder()
	router.ServeHTTP(payRec, payReq)
	if payRec.Code != http.StatusOK || !strings.Contains(payRec.Body.String(), `"fee_amount_fen":88`) || !strings.Contains(payRec.Body.String(), `"total_amount_fen":1588`) {
		t.Fatalf("MockPay response mismatch: status=%d body=%s", payRec.Code, payRec.Body.String())
	}
}

func TestPaymentChannelAmountLimits(t *testing.T) {
	cfg, _, router, cookies, csrf := setupUploadTestEnv(t)
	cfg.EnableMockPay = true

	putMockConfig := func(configMap map[string]any) *httptest.ResponseRecorder {
		b, _ := json.Marshal(map[string]any{
			"display_name": "测试模拟支付",
			"enabled":      true,
			"config":       configMap,
			"secrets":      map[string]string{},
		})
		req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/payments/mock", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(CSRFHeaderName, csrf)
		for _, ck := range cookies {
			req.AddCookie(ck)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Invalid bounds (max < min) must be rejected
	if rec := putMockConfig(map[string]any{"min_amount_fen": 3000, "max_amount_fen": 2000}); rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when max_amount_fen < min_amount_fen, got %d", rec.Code)
	}

	// 2. Set limits: min ¥20.00 (2000 fen), max ¥40.00 (4000 fen)
	if rec := putMockConfig(map[string]any{"min_amount_fen": 2000, "max_amount_fen": 4000}); rec.Code != http.StatusOK {
		t.Fatalf("save limits failed: %d %s", rec.Code, rec.Body.String())
	}

	// Verify site/config exposes limits
	cfgRec := httptest.NewRecorder()
	router.ServeHTTP(cfgRec, httptest.NewRequest(http.MethodGet, "/api/v1/site/config", nil))
	if !strings.Contains(cfgRec.Body.String(), `"min_amount_fen":2000`) || !strings.Contains(cfgRec.Body.String(), `"max_amount_fen":4000`) {
		t.Fatalf("expected min/max limits in site/config, got: %s", cfgRec.Body.String())
	}

	createOrderQty := func(qty int) *httptest.ResponseRecorder {
		b, _ := json.Marshal(map[string]any{
			"sku_id":         1, // ¥15.00 each
			"quantity":       qty,
			"buyer_email":    "limit@example.com",
			"query_password": "limitpassword",
			"pay_channel":    "mock",
		})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/orders", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 3. qty=1 -> ¥15.00 < ¥20.00 min -> rejected
	belowRec := createOrderQty(1)
	if belowRec.Code != http.StatusBadRequest || !strings.Contains(belowRec.Body.String(), "20.00") {
		t.Fatalf("expected 400 below-min rejection, got %d %s", belowRec.Code, belowRec.Body.String())
	}

	// 4. qty=3 -> ¥45.00 > ¥40.00 max -> rejected
	aboveRec := createOrderQty(3)
	if aboveRec.Code != http.StatusBadRequest || !strings.Contains(aboveRec.Body.String(), "40.00") {
		t.Fatalf("expected 400 above-max rejection, got %d %s", aboveRec.Code, aboveRec.Body.String())
	}

	// 5. qty=2 -> ¥30.00 within [¥20.00, ¥40.00] -> succeeds
	okRec := createOrderQty(2)
	if okRec.Code != http.StatusOK {
		t.Fatalf("expected 200 for in-range order, got %d %s", okRec.Code, okRec.Body.String())
	}
}

func TestUnconfiguredPaymentChannelsHiddenFromStorefront(t *testing.T) {
	_, _, router, cookies, csrf := setupUploadTestEnv(t)

	putProvider := func(provider string, payload any) {
		b, _ := json.Marshal(payload)
		req := httptest.NewRequest(http.MethodPut, "/api/v1/admin/payments/"+provider, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(CSRFHeaderName, csrf)
		for _, ck := range cookies {
			req.AddCookie(ck)
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("PUT /api/v1/admin/payments/%s failed: %d %s", provider, rec.Code, rec.Body.String())
		}
	}

	// 1. Enable alipay_f2f and epay WITHOUT required keys/config
	putProvider("alipay_f2f", map[string]any{
		"enabled": true,
		"config":  map[string]any{"app_id": "20210001"},
		"secrets": map[string]string{},
	})
	putProvider("epay", map[string]any{
		"enabled": true,
		"config":  map[string]any{"gateway_url": "https://pay.example.com", "pid": "1001", "channels": []string{"alipay"}},
		"secrets": map[string]string{},
	})

	rec1 := httptest.NewRecorder()
	router.ServeHTTP(rec1, httptest.NewRequest(http.MethodGet, "/api/v1/site/config", nil))
	if strings.Contains(rec1.Body.String(), `"alipay_f2f"`) || strings.Contains(rec1.Body.String(), `"epay_alipay"`) {
		t.Fatalf("unconfigured alipay_f2f/epay must NOT appear in site/config, got: %s", rec1.Body.String())
	}

	// 2. Supply required keys -> both now appear in site/config
	putProvider("alipay_f2f", map[string]any{
		"enabled": true,
		"config":  map[string]any{"app_id": "20210001", "alipay_public_key": "DUMMY_PUB"},
		"secrets": map[string]string{"private_key": "DUMMY_PRIV"},
	})
	putProvider("epay", map[string]any{
		"enabled": true,
		"config":  map[string]any{"gateway_url": "https://pay.example.com", "pid": "1001", "channels": []string{"alipay"}},
		"secrets": map[string]string{"key": "DUMMY_MERCHANT_KEY"},
	})

	rec2 := httptest.NewRecorder()
	router.ServeHTTP(rec2, httptest.NewRequest(http.MethodGet, "/api/v1/site/config", nil))
	if !strings.Contains(rec2.Body.String(), `"alipay_f2f"`) || !strings.Contains(rec2.Body.String(), `"epay_alipay"`) {
		t.Fatalf("configured alipay_f2f/epay should appear in site/config, got: %s", rec2.Body.String())
	}
}
