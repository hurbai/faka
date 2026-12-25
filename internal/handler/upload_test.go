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
