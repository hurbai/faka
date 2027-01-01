package handler_test

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/events"
	"faka/internal/handler"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/security"
	"faka/internal/service"
)

type testEnv struct {
	t          *testing.T
	db         *sql.DB
	repo       *repository.Repository
	cipher     *security.Cipher
	cfg        *config.Config
	paymentSvc *service.PaymentService
	orderSvc   *service.OrderService
	adminSvc   *service.AdminService
	router     *gin.Engine
}

func setupTestEnv(t *testing.T, enableMockPay bool) *testEnv {
	t.Helper()
	gin.SetMode(gin.TestMode)

	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "integration.db")
	db, err := repository.OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB failed: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	cfg := &config.Config{
		Env:              "development",
		Addr:             "127.0.0.1:0",
		DBPath:           dbPath,
		BaseURL:          "http://127.0.0.1:18080",
		CardKey:          "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
		SessionSecret:    []byte("integration-test-session-secret-0123456789"),
		EnableMockPay:    enableMockPay,
		OrderExpireMin:   15,
		DeliveryTokenTTL: 30 * time.Minute,
		AdminSessionTTL:  24 * time.Hour,
		CookieSecureMode: "false",
	}

	cipher, err := security.NewCipher(cfg.CardKey, false)
	if err != nil {
		t.Fatalf("NewCipher failed: %v", err)
	}

	repo := repository.New(db)
	if err := repo.Seed(context.Background(), cipher); err != nil {
		t.Fatalf("Seed failed: %v", err)
	}

	paymentSvc := service.NewPaymentService(repo, cipher, cfg)
	orderSvc := service.NewOrderService(repo, cipher, cfg, paymentSvc, events.NewLogNotifier())
	adminSvc := service.NewAdminService(repo, cipher)

	pubHandler := handler.NewPublicHandler(cfg, repo, orderSvc, paymentSvc)
	admHandler := handler.NewAdminHandler(cfg, repo, adminSvc, orderSvc, paymentSvc)
	router := handler.NewRouter(cfg, pubHandler, admHandler, nil)

	return &testEnv{
		t:          t,
		db:         db,
		repo:       repo,
		cipher:     cipher,
		cfg:        cfg,
		paymentSvc: paymentSvc,
		orderSvc:   orderSvc,
		adminSvc:   adminSvc,
		router:     router,
	}
}

type apiEnvelope struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

func (e *testEnv) doJSON(method, path string, body any, remoteIP string) *httptest.ResponseRecorder {
	e.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			e.t.Fatalf("encode json: %v", err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if remoteIP != "" {
		req.RemoteAddr = remoteIP + ":12345"
	} else {
		req.RemoteAddr = "127.0.0.1:12345"
	}
	w := httptest.NewRecorder()
	e.router.ServeHTTP(w, req)
	return w
}

func (e *testEnv) countAuditLogs(action string) int {
	e.t.Helper()
	var count int
	err := e.db.QueryRow(`SELECT COUNT(*) FROM audit_logs WHERE action = ?`, action).Scan(&count)
	if err != nil {
		e.t.Fatalf("count audit_logs: %v", err)
	}
	return count
}

func (e *testEnv) createDirectOrder(skuID int64, priceFen int64, qty int, payChannel, payProvider, buyerEmail, queryPwd string) string {
	e.t.Helper()
	orderNo, err := security.GenerateOrderNo()
	if err != nil {
		e.t.Fatalf("GenerateOrderNo: %v", err)
	}
	pwdHash, err := security.HashPassword(queryPwd)
	if err != nil {
		e.t.Fatalf("HashPassword: %v", err)
	}
	sku, prod, err := e.repo.GetSKUWithProduct(context.Background(), skuID)
	if err != nil {
		e.t.Fatalf("GetSKUWithProduct: %v", err)
	}
	o := &repository.Order{
		OrderNo:        orderNo,
		ProductID:      prod.ID,
		SKUID:          sku.ID,
		ProductName:    prod.Name,
		SKUName:        sku.Name,
		Quantity:       qty,
		UnitPriceFen:   priceFen,
		TotalAmountFen: priceFen * int64(qty),
		BuyerEmail:     buyerEmail,
		QueryPwdHash:   pwdHash,
		PayChannel:     payChannel,
		PayProvider:    payProvider,
		Status:         "pending",
		ClientIP:       "127.0.0.1",
		ExpiresAt:      time.Now().Add(15 * time.Minute),
	}
	if err := e.repo.CreateOrder(context.Background(), o); err != nil {
		e.t.Fatalf("CreateOrder: %v", err)
	}
	return orderNo
}

func (e *testEnv) createSKUWithCards(name string, priceFen int64, cards []string) int64 {
	e.t.Helper()
	ctx := context.Background()
	products, err := e.repo.ListProducts(ctx, false, 0, "")
	if err != nil || len(products) == 0 {
		e.t.Fatalf("ListProducts: %v", err)
	}
	sku := &repository.SKU{
		ProductID:         products[0].ID,
		Name:              name,
		PriceFen:          priceFen,
		MaxPerOrder:       10,
		LowStockThreshold: 2,
		IsActive:          true,
	}
	if err := e.repo.CreateSKU(ctx, sku); err != nil {
		e.t.Fatalf("CreateSKU: %v", err)
	}
	if len(cards) > 0 {
		if _, err := e.adminSvc.ImportCards(ctx, sku.ID, strings.Join(cards, "\n"), "test-batch", "admin", "127.0.0.1"); err != nil {
			e.t.Fatalf("ImportCards: %v", err)
		}
	}
	return sku.ID
}

// 1. Alipay F2F RSA2 signing & verification + audit logging on invalid callbacks
func TestIntegration_AlipayF2FNotifySecurityAndAudit(t *testing.T) {
	env := setupTestEnv(t, false)
	ctx := context.Background()

	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}
	pkcs8DER, _ := x509.MarshalPKCS8PrivateKey(priv)
	privRaw := base64.StdEncoding.EncodeToString(pkcs8DER)
	pubDER, _ := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	pubRaw := base64.StdEncoding.EncodeToString(pubDER)

	const appID = "2021000999888777"
	err = env.paymentSvc.UpdateAdminPayment(ctx, "alipay_f2f", service.UpdatePaymentConfigInput{
		DisplayName: "支付宝当面付",
		Enabled:     true,
		Config: map[string]any{
			"app_id":  appID,
			"sandbox": false,
		},
		Secrets: map[string]string{
			"private_key":       privRaw,
			"alipay_public_key": pubRaw,
		},
	}, "admin", "127.0.0.1")
	if err != nil {
		t.Fatalf("UpdateAdminPayment alipay_f2f: %v", err)
	}

	skuID := env.createSKUWithCards("Alipay Test SKU", 1500, []string{"ALIPAY-CARD-001", "ALIPAY-CARD-002"})
	orderNo := env.createDirectOrder(skuID, 1500, 1, "alipay_f2f", "alipay_f2f", "alipay@example.com", "pass1234")

	sendAlipayNotify := func(params map[string]string) *httptest.ResponseRecorder {
		form := url.Values{}
		for k, v := range params {
			form.Set(k, v)
		}
		req := httptest.NewRequest(http.MethodPost, "/api/v1/payments/notify/alipay_f2f", strings.NewReader(form.Encode()))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		req.RemoteAddr = "10.0.0.1:54321"
		w := httptest.NewRecorder()
		env.router.ServeHTTP(w, req)
		return w
	}

	signAlipay := func(params map[string]string) map[string]string {
		out := make(map[string]string, len(params)+2)
		signMap := make(map[string]string, len(params))
		for k, v := range params {
			out[k] = v
			if k != "sign" && k != "sign_type" {
				signMap[k] = v
			}
		}
		sig, err := payment.SignAlipayRSA2(priv, signMap)
		if err != nil {
			t.Fatalf("SignAlipayRSA2: %v", err)
		}
		out["sign_type"] = "RSA2"
		out["sign"] = sig
		return out
	}

	beforeLogs := env.countAuditLogs("payment_verify_failed")

	// (a) Tampered signature -> rejected & logged
	badSig := signAlipay(map[string]string{
		"app_id":       appID,
		"out_trade_no": orderNo,
		"trade_no":     "ALI-BAD-SIG",
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "15.00",
	})
	badSig["sign"] = "dGFtcGVyZWQtc2lnbmF0dXJl"
	if w := sendAlipayNotify(badSig); w.Code != http.StatusBadRequest {
		t.Fatalf("tampered signature expected 400, got %d (%s)", w.Code, w.Body.String())
	}

	// (b) Tampered amount (valid sig for 0.01, but order is 15.00) -> rejected & logged
	badAmt := signAlipay(map[string]string{
		"app_id":       appID,
		"out_trade_no": orderNo,
		"trade_no":     "ALI-BAD-AMT",
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "0.01",
	})
	if w := sendAlipayNotify(badAmt); w.Code != http.StatusBadRequest {
		t.Fatalf("tampered amount expected 400, got %d (%s)", w.Code, w.Body.String())
	}

	// (c) Wrong app_id -> rejected & logged
	wrongApp := signAlipay(map[string]string{
		"app_id":       "2021000000000000",
		"out_trade_no": orderNo,
		"trade_no":     "ALI-BAD-APP",
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "15.00",
	})
	if w := sendAlipayNotify(wrongApp); w.Code != http.StatusBadRequest {
		t.Fatalf("wrong app_id expected 400, got %d (%s)", w.Code, w.Body.String())
	}

	// (d) Non-TRADE_SUCCESS -> rejected & logged
	nonSuccess := signAlipay(map[string]string{
		"app_id":       appID,
		"out_trade_no": orderNo,
		"trade_no":     "ALI-WAIT",
		"trade_status": "WAIT_BUYER_PAY",
		"total_amount": "15.00",
	})
	if w := sendAlipayNotify(nonSuccess); w.Code != http.StatusBadRequest {
		t.Fatalf("non-TRADE_SUCCESS expected 400, got %d (%s)", w.Code, w.Body.String())
	}

	afterLogs := env.countAuditLogs("payment_verify_failed")
	if afterLogs-beforeLogs != 4 {
		t.Fatalf("expected 4 payment_verify_failed audit logs, got %d", afterLogs-beforeLogs)
	}

	// Order must still be pending
	o, err := env.repo.GetOrderByNo(ctx, orderNo)
	if err != nil || o.Status != "pending" {
		t.Fatalf("expected order still pending, got status=%v err=%v", o.Status, err)
	}

	// (e) Valid callback -> HTTP 200 "success" & delivered
	validParams := signAlipay(map[string]string{
		"app_id":       appID,
		"out_trade_no": orderNo,
		"trade_no":     "ALI-VALID-001",
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "15.00",
	})
	w := sendAlipayNotify(validParams)
	if w.Code != http.StatusOK || w.Body.String() != "success" {
		t.Fatalf("valid alipay notify failed: code=%d body=%q", w.Code, w.Body.String())
	}

	o, _ = env.repo.GetOrderByNo(ctx, orderNo)
	if o.Status != "delivered" {
		t.Fatalf("expected order delivered, got %s", o.Status)
	}
}

// 2. Epay MD5 signing & verification + audit logging + repeated callback idempotency
func TestIntegration_EpayNotifySecurityAuditAndIdempotency(t *testing.T) {
	env := setupTestEnv(t, false)
	ctx := context.Background()

	const pid = "10086"
	const merchantKey = "epay-super-secret-merchant-key-987654"
	err := env.paymentSvc.UpdateAdminPayment(ctx, "epay", service.UpdatePaymentConfigInput{
		DisplayName: "易支付",
		Enabled:     true,
		Config: map[string]any{
			"gateway_url": "https://epay.example.com",
			"pid":         pid,
			"mode":        "redirect",
			"channels":    []string{"alipay", "wxpay"},
		},
		Secrets: map[string]string{
			"key": merchantKey,
		},
	}, "admin", "127.0.0.1")
	if err != nil {
		t.Fatalf("UpdateAdminPayment epay: %v", err)
	}

	skuID := env.createSKUWithCards("Epay Test SKU", 2500, []string{"EPAY-CARD-001", "EPAY-CARD-002", "EPAY-CARD-003"})
	orderNo := env.createDirectOrder(skuID, 2500, 1, "epay_alipay", "epay", "epay@example.com", "pass1234")

	sendEpayNotify := func(params map[string]string) *httptest.ResponseRecorder {
		q := url.Values{}
		for k, v := range params {
			q.Set(k, v)
		}
		req := httptest.NewRequest(http.MethodGet, "/api/v1/payments/notify/epay?"+q.Encode(), nil)
		req.RemoteAddr = "10.0.0.2:54321"
		w := httptest.NewRecorder()
		env.router.ServeHTTP(w, req)
		return w
	}

	signEpay := func(params map[string]string) map[string]string {
		out := make(map[string]string, len(params)+2)
		for k, v := range params {
			out[k] = v
		}
		out["sign_type"] = "MD5"
		out["sign"] = payment.SignEpayMD5(out, merchantKey)
		return out
	}

	beforeLogs := env.countAuditLogs("payment_verify_failed")

	// (a) Tampered signature
	badSig := signEpay(map[string]string{
		"pid":          pid,
		"trade_no":     "EP-1",
		"out_trade_no": orderNo,
		"type":         "alipay",
		"name":         "Test",
		"money":        "25.00",
		"trade_status": "TRADE_SUCCESS",
	})
	badSig["sign"] = "00000000000000000000000000000000"
	if w := sendEpayNotify(badSig); w.Code != http.StatusBadRequest {
		t.Fatalf("tampered epay sig expected 400, got %d", w.Code)
	}

	// (b) Tampered amount (signed for 1.00, order is 25.00)
	badAmt := signEpay(map[string]string{
		"pid":          pid,
		"trade_no":     "EP-2",
		"out_trade_no": orderNo,
		"type":         "alipay",
		"name":         "Test",
		"money":        "1.00",
		"trade_status": "TRADE_SUCCESS",
	})
	if w := sendEpayNotify(badAmt); w.Code != http.StatusBadRequest {
		t.Fatalf("tampered epay amount expected 400, got %d", w.Code)
	}

	// (c) Wrong pid
	wrongPID := signEpay(map[string]string{
		"pid":          "99999",
		"trade_no":     "EP-3",
		"out_trade_no": orderNo,
		"type":         "alipay",
		"name":         "Test",
		"money":        "25.00",
		"trade_status": "TRADE_SUCCESS",
	})
	if w := sendEpayNotify(wrongPID); w.Code != http.StatusBadRequest {
		t.Fatalf("wrong pid expected 400, got %d", w.Code)
	}

	// (d) Non-TRADE_SUCCESS
	nonSuccess := signEpay(map[string]string{
		"pid":          pid,
		"trade_no":     "EP-4",
		"out_trade_no": orderNo,
		"type":         "alipay",
		"name":         "Test",
		"money":        "25.00",
		"trade_status": "TRADE_PENDING",
	})
	if w := sendEpayNotify(nonSuccess); w.Code != http.StatusBadRequest {
		t.Fatalf("non-TRADE_SUCCESS expected 400, got %d", w.Code)
	}

	afterLogs := env.countAuditLogs("payment_verify_failed")
	if afterLogs-beforeLogs != 4 {
		t.Fatalf("expected 4 payment_verify_failed audit logs for epay, got %d", afterLogs-beforeLogs)
	}

	// (e) Valid notify sent 3 times -> idempotent delivery, only 1 card consumed
	valid := signEpay(map[string]string{
		"pid":          pid,
		"trade_no":     "EP-VALID-001",
		"out_trade_no": orderNo,
		"type":         "alipay",
		"name":         "Test",
		"money":        "25.00",
		"trade_status": "TRADE_SUCCESS",
	})
	for i := 1; i <= 3; i++ {
		w := sendEpayNotify(valid)
		if w.Code != http.StatusOK || w.Body.String() != "success" {
			t.Fatalf("epay notify attempt #%d failed: code=%d body=%q", i, w.Code, w.Body.String())
		}
	}

	deliveredCards, err := env.repo.GetCardsByOrderNo(ctx, orderNo)
	if err != nil || len(deliveredCards) != 1 {
		t.Fatalf("expected exactly 1 delivered card after 3 identical callbacks, got %d (err=%v)", len(deliveredCards), err)
	}
	sku, _, err := env.repo.GetSKUWithProduct(ctx, skuID)
	if err != nil {
		t.Fatalf("GetSKUWithProduct: %v", err)
	}
	if sku.Stock != 2 {
		t.Fatalf("expected 2 remaining cards in stock (3 - 1), got %d", sku.Stock)
	}
}

// 3. High-concurrency atomic delivery: 20 concurrent deliveries competing for 5 cards
func TestIntegration_HighConcurrencyAtomicDelivery(t *testing.T) {
	env := setupTestEnv(t, true)
	ctx := context.Background()

	cards := []string{
		"CONC-KEY-0001",
		"CONC-KEY-0002",
		"CONC-KEY-0003",
		"CONC-KEY-0004",
		"CONC-KEY-0005",
	}
	skuID := env.createSKUWithCards("Concurrency SKU", 990, cards)

	const totalBuyers = 20
	orderNos := make([]string, totalBuyers)
	for i := 0; i < totalBuyers; i++ {
		orderNos[i] = env.createDirectOrder(skuID, 990, 1, "mock", "mock", fmt.Sprintf("buyer%d@example.com", i), "pass1234")
	}

	var wg sync.WaitGroup
	start := make(chan struct{})
	var mu sync.Mutex
	deliveredCount := 0
	outOfStockCount := 0
	errCount := 0

	for i := 0; i < totalBuyers; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			<-start
			res, err := env.repo.FulfillOrderAtomic(ctx, orderNos[idx], fmt.Sprintf("MOCK-T-%d", idx), 990, false)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errCount++
				return
			}
			if res.Order.Status == "delivered" && !res.InsufficientStock {
				deliveredCount++
			} else if res.InsufficientStock && res.Order.Status == "paid" {
				outOfStockCount++
			}
		}(i)
	}
	close(start)
	wg.Wait()

	if errCount != 0 {
		t.Fatalf("expected 0 errors during concurrent fulfillment, got %d", errCount)
	}
	if deliveredCount != 5 {
		t.Fatalf("expected exactly 5 delivered orders, got %d", deliveredCount)
	}
	if outOfStockCount != totalBuyers-5 {
		t.Fatalf("expected %d paid_out_of_stock orders, got %d", totalBuyers-5, outOfStockCount)
	}

	// Verify 0 duplicate delivered card keys and 0 available remaining
	seenCards := make(map[string]string)
	for _, orderNo := range orderNos {
		cks, err := env.repo.GetCardsByOrderNo(ctx, orderNo)
		if err != nil {
			t.Fatalf("GetCardsByOrderNo(%s): %v", orderNo, err)
		}
		for _, ck := range cks {
			plain, err := env.cipher.Decrypt(ck.Ciphertext)
			if err != nil {
				t.Fatalf("Decrypt card: %v", err)
			}
			if prevOrder, dup := seenCards[plain]; dup {
				t.Fatalf("duplicate card %q delivered to both %s and %s", plain, prevOrder, orderNo)
			}
			seenCards[plain] = orderNo
		}
	}
	if len(seenCards) != 5 {
		t.Fatalf("expected 5 unique delivered card keys, got %d", len(seenCards))
	}

	var remaining int
	if err := env.db.QueryRow(`SELECT COUNT(*) FROM card_keys WHERE sku_id = ? AND status = 'available'`, skuID).Scan(&remaining); err != nil {
		t.Fatalf("query remaining stock: %v", err)
	}
	if remaining != 0 {
		t.Fatalf("expected 0 available cards remaining, got %d", remaining)
	}
}

// 4. Database encryption at rest: raw SQLite rows must never contain plaintext card keys or payment secrets
func TestIntegration_DatabaseEncryptionAtRest(t *testing.T) {
	env := setupTestEnv(t, false)
	ctx := context.Background()

	secretCard := "PLAIN-SECRET-CARD-KEY-XYZ-998877"
	_ = env.createSKUWithCards("Encrypt SKU", 500, []string{secretCard})

	secretPrivateKey := "SUPER-SECRET-ALIPAY-PRIVATE-KEY-CONTENT-123456"
	secretMerchantKey := "SUPER-SECRET-EPAY-MERCHANT-KEY-654321"

	if err := env.paymentSvc.UpdateAdminPayment(ctx, "alipay_f2f", service.UpdatePaymentConfigInput{
		DisplayName: "支付宝当面付",
		Enabled:     false,
		Config:      map[string]any{"app_id": "2021000111"},
		Secrets:     map[string]string{"private_key": secretPrivateKey},
	}, "admin", "127.0.0.1"); err != nil {
		t.Fatalf("UpdateAdminPayment alipay_f2f: %v", err)
	}
	if err := env.paymentSvc.UpdateAdminPayment(ctx, "epay", service.UpdatePaymentConfigInput{
		DisplayName: "易支付",
		Enabled:     false,
		Config:      map[string]any{"gateway_url": "https://epay.test", "pid": "1001"},
		Secrets:     map[string]string{"key": secretMerchantKey},
	}, "admin", "127.0.0.1"); err != nil {
		t.Fatalf("UpdateAdminPayment epay: %v", err)
	}

	// Inspect raw card_keys rows
	rows, err := env.db.Query(`SELECT ciphertext, key_hash, batch_note FROM card_keys`)
	if err != nil {
		t.Fatalf("query card_keys: %v", err)
	}
	defer rows.Close()
	cardCount := 0
	for rows.Next() {
		var ct, kh, note string
		if err := rows.Scan(&ct, &kh, &note); err != nil {
			t.Fatalf("scan card_keys: %v", err)
		}
		cardCount++
		if strings.Contains(ct, secretCard) || strings.Contains(kh, secretCard) || strings.Contains(note, secretCard) {
			t.Fatalf("plaintext card key leaked in raw card_keys row!")
		}
	}
	if cardCount == 0 {
		t.Fatal("expected non-zero card_keys rows")
	}

	// Inspect raw payment_configs rows
	pRows, err := env.db.Query(`SELECT provider, config_json, secrets_ciphertext FROM payment_configs`)
	if err != nil {
		t.Fatalf("query payment_configs: %v", err)
	}
	defer pRows.Close()
	checkedSecrets := 0
	for pRows.Next() {
		var provider, cfgJSON, secCT string
		if err := pRows.Scan(&provider, &cfgJSON, &secCT); err != nil {
			t.Fatalf("scan payment_configs: %v", err)
		}
		if strings.Contains(cfgJSON, secretPrivateKey) || strings.Contains(secCT, secretPrivateKey) {
			t.Fatalf("plaintext alipay private key leaked in raw payment_configs row (%s)!", provider)
		}
		if strings.Contains(cfgJSON, secretMerchantKey) || strings.Contains(secCT, secretMerchantKey) {
			t.Fatalf("plaintext epay merchant key leaked in raw payment_configs row (%s)!", provider)
		}
		if provider == "alipay_f2f" || provider == "epay" {
			if secCT == "" {
				t.Fatalf("expected non-empty secrets_ciphertext for %s", provider)
			}
			checkedSecrets++
		}
	}
	if checkedSecrets != 2 {
		t.Fatalf("expected 2 encrypted payment_configs rows checked, got %d", checkedSecrets)
	}
}

// 5. Two-factor query & delivery token security
func TestIntegration_TwoFactorQueryAndDeliveryTokenSecurity(t *testing.T) {
	env := setupTestEnv(t, true)
	skuID := env.createSKUWithCards("Query Test SKU", 1200, []string{"SECRET-DELIVERED-CARD-8888"})

	// Create order via HTTP API
	wCreate := env.doJSON(http.MethodPost, "/api/v1/orders", map[string]any{
		"sku_id":         skuID,
		"quantity":       1,
		"buyer_email":    "alice@example.com",
		"query_password": "my-secret-query-pwd",
		"pay_channel":    "mock",
	}, "10.0.1.1")
	if wCreate.Code != http.StatusOK {
		t.Fatalf("create order failed: %d %s", wCreate.Code, wCreate.Body.String())
	}
	var createEnv apiEnvelope
	_ = json.Unmarshal(wCreate.Body.Bytes(), &createEnv)
	var created service.CreateOrderResult
	_ = json.Unmarshal(createEnv.Data, &created)

	// Pay via MockPay
	wPay := env.doJSON(http.MethodPost, "/api/v1/payments/mock/pay", map[string]any{
		"order_no": created.OrderNo,
		"token":    created.DeliveryToken,
	}, "10.0.1.1")
	if wPay.Code != http.StatusOK {
		t.Fatalf("mock pay failed: %d %s", wPay.Code, wPay.Body.String())
	}

	// (a) Status polling WITHOUT token must NEVER return cards
	wNoTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status", nil, "10.0.1.2")
	if wNoTok.Code != http.StatusOK {
		t.Fatalf("status without token failed: %d", wNoTok.Code)
	}
	var statusNoTokEnv apiEnvelope
	_ = json.Unmarshal(wNoTok.Body.Bytes(), &statusNoTokEnv)
	var statusNoTok service.OrderStatusResult
	_ = json.Unmarshal(statusNoTokEnv.Data, &statusNoTok)
	if len(statusNoTok.Cards) != 0 {
		t.Fatalf("status polling without token leaked cards: %v", statusNoTok.Cards)
	}

	// (b) Status polling with INVALID token must NEVER return cards
	wBadTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status?token=invalid.token", nil, "10.0.1.2")
	var statusBadTokEnv apiEnvelope
	_ = json.Unmarshal(wBadTok.Body.Bytes(), &statusBadTokEnv)
	var statusBadTok service.OrderStatusResult
	_ = json.Unmarshal(statusBadTokEnv.Data, &statusBadTok)
	if len(statusBadTok.Cards) != 0 {
		t.Fatalf("status polling with invalid token leaked cards: %v", statusBadTok.Cards)
	}

	// (c) Status polling WITH valid token returns the delivered card
	wGoodTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status?token="+url.QueryEscape(created.DeliveryToken), nil, "10.0.1.2")
	var statusGoodTokEnv apiEnvelope
	_ = json.Unmarshal(wGoodTok.Body.Bytes(), &statusGoodTokEnv)
	var statusGoodTok service.OrderStatusResult
	_ = json.Unmarshal(statusGoodTokEnv.Data, &statusGoodTok)
	if len(statusGoodTok.Cards) != 1 || statusGoodTok.Cards[0] != "SECRET-DELIVERED-CARD-8888" {
		t.Fatalf("status polling with valid token expected card, got %v", statusGoodTok.Cards)
	}

	// (d) Query with missing password -> rejected
	wMissingPwd := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"order_no": created.OrderNo,
	}, "10.0.1.3")
	if wMissingPwd.Code != http.StatusBadRequest {
		t.Fatalf("missing password expected 400, got %d", wMissingPwd.Code)
	}

	// (e) Query with wrong password -> rejected
	wWrongPwd := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"order_no":       created.OrderNo,
		"query_password": "wrong-password",
	}, "10.0.1.3")
	if wWrongPwd.Code != http.StatusBadRequest {
		t.Fatalf("wrong password expected 400, got %d", wWrongPwd.Code)
	}

	// (f) Query with valid order_no + password -> returns card
	wByOrder := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"order_no":       created.OrderNo,
		"query_password": "my-secret-query-pwd",
	}, "10.0.1.3")
	if wByOrder.Code != http.StatusOK {
		t.Fatalf("query by order_no+password failed: %d %s", wByOrder.Code, wByOrder.Body.String())
	}
	var byOrderEnv apiEnvelope
	_ = json.Unmarshal(wByOrder.Body.Bytes(), &byOrderEnv)
	var byOrderList []service.OrderStatusResult
	_ = json.Unmarshal(byOrderEnv.Data, &byOrderList)
	if len(byOrderList) != 1 || len(byOrderList[0].Cards) != 1 || byOrderList[0].Cards[0] != "SECRET-DELIVERED-CARD-8888" {
		t.Fatalf("query by order_no+password unexpected result: %+v", byOrderList)
	}

	// (g) Query with valid buyer_email + password -> returns card
	wByEmail := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"buyer_email":    "alice@example.com",
		"query_password": "my-secret-query-pwd",
	}, "10.0.1.3")
	if wByEmail.Code != http.StatusOK {
		t.Fatalf("query by email+password failed: %d %s", wByEmail.Code, wByEmail.Body.String())
	}
	var byEmailEnv apiEnvelope
	_ = json.Unmarshal(wByEmail.Body.Bytes(), &byEmailEnv)
	var byEmailList []service.OrderStatusResult
	_ = json.Unmarshal(byEmailEnv.Data, &byEmailList)
	if len(byEmailList) != 1 || len(byEmailList[0].Cards) != 1 || byEmailList[0].Cards[0] != "SECRET-DELIVERED-CARD-8888" {
		t.Fatalf("query by email+password unexpected result: %+v", byEmailList)
	}
}

// 6. IP rate limiting (HTTP 429) & Admin login 5-failure lockout
func TestIntegration_RateLimitingAndAdminLockout(t *testing.T) {
	env := setupTestEnv(t, false)

	// (a) IP rate limiting on /api/v1/orders/query (limit is 15/min)
	hit429 := false
	for i := 0; i < 20; i++ {
		w := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
			"order_no":       "FK-NONEXISTENT",
			"query_password": "wrong",
		}, "192.168.99.50")
		if w.Code == http.StatusTooManyRequests {
			hit429 = true
			break
		}
	}
	if !hit429 {
		t.Fatal("expected HTTP 429 Too Many Requests on rapid /api/v1/orders/query calls")
	}

	// (b) Admin login lockout after 5 consecutive failures
	for i := 1; i <= 5; i++ {
		w := env.doJSON(http.MethodPost, "/api/v1/admin/login", map[string]any{
			"username": "admin",
			"password": "wrong-password",
		}, fmt.Sprintf("192.168.88.%d", i))
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d expected 401, got %d", i, w.Code)
		}
	}

	// 6th attempt with the CORRECT password must still be rejected because account is locked
	wLocked := env.doJSON(http.MethodPost, "/api/v1/admin/login", map[string]any{
		"username": "admin",
		"password": "admin123",
	}, "192.168.88.99")
	if wLocked.Code != http.StatusUnauthorized {
		t.Fatalf("locked admin login expected 401, got %d (%s)", wLocked.Code, wLocked.Body.String())
	}
	if !strings.Contains(wLocked.Body.String(), "锁定") {
		t.Fatalf("expected lockout message in response, got: %s", wLocked.Body.String())
	}
}

// 7. MockPay disabled (FAKA_ENABLE_MOCK_PAY=false) returns 403/404
func TestIntegration_MockPayDisabled(t *testing.T) {
	env := setupTestEnv(t, false)

	w := env.doJSON(http.MethodPost, "/api/v1/payments/mock/pay", map[string]any{
		"order_no": "FK-ANY",
		"token":    "any-token",
	}, "10.0.2.1")
	if w.Code != http.StatusForbidden && w.Code != http.StatusNotFound {
		t.Fatalf("expected 403 or 404 when FAKA_ENABLE_MOCK_PAY=false, got %d (%s)", w.Code, w.Body.String())
	}
}

// 8. Audit regression suite: duplicate trade_no replay block, concurrent crypto allocation,
// session revocation on password change, disabled category enforcement, and failed manual deliver safety
func TestIntegration_SecurityAndLogicAuditRegressions(t *testing.T) {
	env := setupTestEnv(t, true)
	ctx := context.Background()

	// (a) Duplicate trade_no across different orders on same provider must be rejected
	skuID := env.createSKUWithCards("Replay Test SKU", 1000, []string{"R-CARD-1", "R-CARD-2", "R-CARD-3"})
	ordA := env.createDirectOrder(skuID, 1000, 1, "usdt_trc20", "usdt", "a@example.com", "pass1234")
	ordB := env.createDirectOrder(skuID, 1000, 1, "usdt_trc20", "usdt", "b@example.com", "pass1234")

	if _, err := env.repo.FulfillOrderAtomic(ctx, ordA, "TX-UNIQUE-001", 1000, false); err != nil {
		t.Fatalf("FulfillOrderAtomic ordA failed: %v", err)
	}
	if _, err := env.repo.FulfillOrderAtomic(ctx, ordB, "TX-UNIQUE-001", 1000, false); err == nil {
		t.Fatal("expected duplicate trade_no replay on ordB to be rejected")
	}
	ordBAfter, _ := env.repo.GetOrderByNo(ctx, ordB)
	if ordBAfter.Status != "pending" {
		t.Fatalf("expected ordB to remain pending after duplicate trade_no rejection, got %s", ordBAfter.Status)
	}

	// (b) Failed AdminManualDeliver on 0-stock SKU must NOT flip pending order into paid
	emptySKUID := env.createSKUWithCards("Empty SKU", 2000, nil)
	ordEmpty := env.createDirectOrder(emptySKUID, 2000, 1, "mock", "mock", "empty@example.com", "pass1234")
	if _, err := env.orderSvc.AdminManualDeliver(ctx, ordEmpty, "admin", "127.0.0.1"); err == nil {
		t.Fatal("expected AdminManualDeliver on 0-stock SKU to fail")
	}
	ordEmptyAfter, _ := env.repo.GetOrderByNo(ctx, ordEmpty)
	if ordEmptyAfter.Status != "pending" {
		t.Fatalf("failed manual deliver must not mutate pending order to paid, got %s", ordEmptyAfter.Status)
	}

	// (c) Concurrent USDT order creation must allocate strictly unique 4-decimal amounts
	if err := env.paymentSvc.UpdateAdminPayment(ctx, "usdt", service.UpdatePaymentConfigInput{
		DisplayName: "USDT",
		Enabled:     true,
		Config: map[string]any{
			"enable_trc20":  true,
			"trc20_address": "TConcurrentTestAddress123456789",
			"cny_rate":      "7.25",
		},
	}, "admin", "127.0.0.1"); err != nil {
		t.Fatalf("UpdateAdminPayment usdt: %v", err)
	}
	cryptoSKUID := env.createSKUWithCards("Crypto Conc SKU", 1500, []string{"C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"})

	const concOrders = 8
	var wg sync.WaitGroup
	var mu sync.Mutex
	amounts := make(map[string]string)
	for i := 0; i < concOrders; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			res, err := env.orderSvc.CreateOrder(ctx, service.CreateOrderInput{
				SKUID:         cryptoSKUID,
				Quantity:      1,
				BuyerEmail:    fmt.Sprintf("conc%d@example.com", idx),
				QueryPassword: "pass1234",
				PayChannel:    "usdt_trc20",
			}, fmt.Sprintf("10.9.0.%d", idx+1))
			if err != nil {
				t.Errorf("concurrent CreateOrder #%d failed: %v", idx, err)
				return
			}
			mu.Lock()
			defer mu.Unlock()
			if prev, dup := amounts[res.CryptoAmount]; dup {
				t.Errorf("duplicate crypto_amount %s allocated to both %s and %s", res.CryptoAmount, prev, res.OrderNo)
			}
			amounts[res.CryptoAmount] = res.OrderNo
		}(i)
	}
	wg.Wait()
	if len(amounts) != concOrders {
		t.Fatalf("expected %d unique crypto amounts, got %d", concOrders, len(amounts))
	}

	// (d) Disabled category must block checkout even if product & SKU remain active
	cats, _ := env.repo.ListCategories(ctx, false)
	targetCat := cats[0]
	targetCat.IsActive = false
	if err := env.repo.UpdateCategory(ctx, &targetCat); err != nil {
		t.Fatalf("disable category: %v", err)
	}
	if _, err := env.orderSvc.CreateOrder(ctx, service.CreateOrderInput{
		SKUID:         skuID, // belongs to products[0] under cats[0]
		Quantity:      1,
		BuyerEmail:    "blocked@example.com",
		QueryPassword: "pass1234",
		PayChannel:    "mock",
	}, "10.9.1.1"); err == nil {
		t.Fatal("expected CreateOrder on SKU in disabled category to fail")
	}
	targetCat.IsActive = true
	_ = env.repo.UpdateCategory(ctx, &targetCat)

	// (e) Admin password change revokes old session cookies while rotating current browser cookie,
	// and ListAuditLogs("login") returns login_success entries
	wLogin1 := env.doJSON(http.MethodPost, "/api/v1/admin/login", map[string]string{
		"username": "admin",
		"password": "admin123",
	}, "10.9.2.1")
	if wLogin1.Code != http.StatusOK {
		t.Fatalf("login 1 failed: %d", wLogin1.Code)
	}
	oldCookies := wLogin1.Result().Cookies()

	wLogin2 := env.doJSON(http.MethodPost, "/api/v1/admin/login", map[string]string{
		"username": "admin",
		"password": "admin123",
	}, "10.9.2.2")
	curCookies := wLogin2.Result().Cookies()
	var curCSRF string
	for _, ck := range curCookies {
		if ck.Name == handler.CSRFCookieName {
			curCSRF = ck.Value
		}
	}

	pwdBody, _ := json.Marshal(map[string]string{
		"old_password": "admin123",
		"new_password": "NewSecurePassword2026!",
	})
	pwdReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/password", bytes.NewReader(pwdBody))
	pwdReq.Header.Set("Content-Type", "application/json")
	pwdReq.Header.Set(handler.CSRFHeaderName, curCSRF)
	for _, ck := range curCookies {
		pwdReq.AddCookie(ck)
	}
	pwdRec := httptest.NewRecorder()
	env.router.ServeHTTP(pwdRec, pwdReq)
	if pwdRec.Code != http.StatusOK {
		t.Fatalf("password change failed: %d %s", pwdRec.Code, pwdRec.Body.String())
	}
	rotatedCookies := pwdRec.Result().Cookies()

	// Old session from Browser 1 must now receive 401 Unauthorized
	meOldReq := httptest.NewRequest(http.MethodGet, "/api/v1/admin/me", nil)
	for _, ck := range oldCookies {
		meOldReq.AddCookie(ck)
	}
	meOldRec := httptest.NewRecorder()
	env.router.ServeHTTP(meOldRec, meOldReq)
	if meOldRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected revoked old admin session to get 401 after password change, got %d", meOldRec.Code)
	}

	// Rotated session from Browser 2 must remain authenticated (200 OK)
	meNewReq := httptest.NewRequest(http.MethodGet, "/api/v1/admin/me", nil)
	for _, ck := range rotatedCookies {
		meNewReq.AddCookie(ck)
	}
	meNewRec := httptest.NewRecorder()
	env.router.ServeHTTP(meNewRec, meNewReq)
	if meNewRec.Code != http.StatusOK {
		t.Fatalf("expected rotated admin session to stay 200 OK, got %d (%s)", meNewRec.Code, meNewRec.Body.String())
	}

	// Audit log filter action="login" must match login_success / login_failed entries
	loginLogs, loginTotal, err := env.repo.ListAuditLogs(ctx, "login", 1, 20)
	if err != nil || loginTotal < 2 || len(loginLogs) < 2 {
		t.Fatalf("expected >= 2 audit logs for action='login', got total=%d err=%v", loginTotal, err)
	}
}

func TestIntegration_DeliveryNotePostPaymentOnly(t *testing.T) {
	env := setupTestEnv(t, true)
	ctx := context.Background()

	secretRedeemURL := "https://redeem.secret.example.com/claim?code=paste-here"
	deliveryNote := "兑换地址：" + secretRedeemURL + "\n请登录后兑换激活"

	cats, err := env.repo.ListCategories(ctx, false)
	if err != nil || len(cats) == 0 {
		t.Fatalf("list categories: %v", err)
	}

	prod := &repository.Product{
		CategoryID:   cats[0].ID,
		Name:         "兑换码专属商品",
		Slug:         "redeem-only-prod",
		Summary:      "付款后展示兑换地址",
		DeliveryNote: deliveryNote,
		CoverTone:    "oat",
		IsActive:     true,
	}
	if err := env.repo.CreateProduct(ctx, prod); err != nil {
		t.Fatalf("CreateProduct: %v", err)
	}
	sku := &repository.SKU{
		ProductID:         prod.ID,
		Name:              "标准兑换码",
		PriceFen:          990,
		MaxPerOrder:       5,
		LowStockThreshold: 1,
		IsActive:          true,
	}
	if err := env.repo.CreateSKU(ctx, sku); err != nil {
		t.Fatalf("CreateSKU: %v", err)
	}
	if _, err := env.adminSvc.ImportCards(ctx, sku.ID, "REDEEM-KEY-1234", "test", "admin", "127.0.0.1"); err != nil {
		t.Fatalf("ImportCards: %v", err)
	}

	// 1. Public catalog & detail APIs must NEVER leak delivery_note
	wList := env.doJSON(http.MethodGet, "/api/v1/products", nil, "10.10.0.1")
	if wList.Code != http.StatusOK || strings.Contains(wList.Body.String(), secretRedeemURL) {
		t.Fatalf("public /api/v1/products leaked delivery_note! code=%d", wList.Code)
	}
	wDetail := env.doJSON(http.MethodGet, "/api/v1/products/redeem-only-prod", nil, "10.10.0.1")
	if wDetail.Code != http.StatusOK || strings.Contains(wDetail.Body.String(), secretRedeemURL) {
		t.Fatalf("public /api/v1/products/:slug leaked delivery_note! code=%d", wDetail.Code)
	}

	// 2. Pending order status must NOT leak delivery_note (even with valid delivery token)
	wCreate := env.doJSON(http.MethodPost, "/api/v1/orders", map[string]any{
		"sku_id":         sku.ID,
		"quantity":       1,
		"buyer_email":    "buyer@example.com",
		"query_password": "pwd-redeem-123",
		"pay_channel":    "mock",
	}, "10.10.0.1")
	if wCreate.Code != http.StatusOK {
		t.Fatalf("create order failed: %d %s", wCreate.Code, wCreate.Body.String())
	}
	var createEnv apiEnvelope
	_ = json.Unmarshal(wCreate.Body.Bytes(), &createEnv)
	var created service.CreateOrderResult
	_ = json.Unmarshal(createEnv.Data, &created)

	wPending := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status?token="+created.DeliveryToken, nil, "10.10.0.1")
	if wPending.Code != http.StatusOK || strings.Contains(wPending.Body.String(), secretRedeemURL) {
		t.Fatalf("pending order status leaked delivery_note! code=%d", wPending.Code)
	}

	// 3. Complete payment via mock pay
	wPay := env.doJSON(http.MethodPost, "/api/v1/payments/mock/pay", map[string]any{
		"order_no": created.OrderNo,
		"token":    created.DeliveryToken,
	}, "10.10.0.1")
	if wPay.Code != http.StatusOK {
		t.Fatalf("mock pay failed: %d %s", wPay.Code, wPay.Body.String())
	}

	// 4. Delivered order WITHOUT token must NOT leak delivery_note
	wNoTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status", nil, "10.10.0.2")
	if wNoTok.Code != http.StatusOK || strings.Contains(wNoTok.Body.String(), secretRedeemURL) {
		t.Fatalf("delivered order status without token leaked delivery_note!")
	}

	// 5. Delivered order WITH valid token MUST include delivery_note
	wWithTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status?token="+created.DeliveryToken, nil, "10.10.0.1")
	if wWithTok.Code != http.StatusOK {
		t.Fatalf("delivered order status with token failed: %d", wWithTok.Code)
	}
	var statusEnv apiEnvelope
	_ = json.Unmarshal(wWithTok.Body.Bytes(), &statusEnv)
	var statusRes service.OrderStatusResult
	_ = json.Unmarshal(statusEnv.Data, &statusRes)
	if statusRes.DeliveryNote != deliveryNote {
		t.Fatalf("expected delivery_note=%q on delivered order status, got %q", deliveryNote, statusRes.DeliveryNote)
	}

	// 6. QueryOrders with valid password MUST include delivery_note
	wQuery := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"order_no":       created.OrderNo,
		"query_password": "pwd-redeem-123",
	}, "10.10.0.1")
	if wQuery.Code != http.StatusOK {
		t.Fatalf("query orders failed: %d %s", wQuery.Code, wQuery.Body.String())
	}
	var qEnv apiEnvelope
	_ = json.Unmarshal(wQuery.Body.Bytes(), &qEnv)
	var qRes []service.OrderStatusResult
	_ = json.Unmarshal(qEnv.Data, &qRes)
	if len(qRes) != 1 || qRes[0].DeliveryNote != deliveryNote {
		t.Fatalf("expected delivery_note=%q on QueryOrders, got %+v", deliveryNote, qRes)
	}
}

func TestIntegration_StockDisplayModeMasksPublicStock(t *testing.T) {
	env := setupTestEnv(t, false)
	ctx := context.Background()

	cats, err := env.repo.ListCategories(ctx, false)
	if err != nil || len(cats) == 0 {
		t.Fatalf("list categories: %v", err)
	}

	prod := &repository.Product{
		CategoryID:       cats[0].ID,
		Name:             "隐藏库存测试商品",
		Slug:             "masked-stock-prod",
		Summary:          "仅显示有货",
		StockDisplayMode: "status",
		CoverTone:        "oat",
		IsActive:         true,
	}
	if err := env.repo.CreateProduct(ctx, prod); err != nil {
		t.Fatalf("CreateProduct: %v", err)
	}
	sku := &repository.SKU{
		ProductID:         prod.ID,
		Name:              "标准版",
		PriceFen:          1000,
		MaxPerOrder:       3,
		LowStockThreshold: 2,
		IsActive:          true,
	}
	if err := env.repo.CreateSKU(ctx, sku); err != nil {
		t.Fatalf("CreateSKU: %v", err)
	}
	// Import 17 cards (distinct from max_per_order=3)
	var keys []string
	for i := 1; i <= 17; i++ {
		keys = append(keys, fmt.Sprintf("MASKED-STOCK-KEY-%02d", i))
	}
	if _, err := env.adminSvc.ImportCards(ctx, sku.ID, strings.Join(keys, "\n"), "test", "admin", "127.0.0.1"); err != nil {
		t.Fatalf("ImportCards: %v", err)
	}

	// 1. Public product detail masks stock to max_per_order (3), not real 17
	wPub := env.doJSON(http.MethodGet, "/api/v1/products/masked-stock-prod", nil, "10.11.0.1")
	if wPub.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/products/masked-stock-prod failed: %d", wPub.Code)
	}
	var pubEnv apiEnvelope
	_ = json.Unmarshal(wPub.Body.Bytes(), &pubEnv)
	var pubProd repository.Product
	_ = json.Unmarshal(pubEnv.Data, &pubProd)
	if pubProd.StockDisplayMode != "status" || pubProd.StockLevel != "high" {
		t.Fatalf("expected stock_display_mode=status and stock_level=high (17 > 10), got mode=%q level=%q", pubProd.StockDisplayMode, pubProd.StockLevel)
	}
	if len(pubProd.SKUs) != 1 || pubProd.SKUs[0].Stock != 3 || pubProd.SKUs[0].StockLevel != "high" {
		t.Fatalf("expected public SKU stock masked to max_per_order=3 with stock_level=high, got %+v", pubProd.SKUs)
	}

	// 2. Admin ListProducts still sees real exact stock (17)
	adminProds, err := env.repo.ListProducts(ctx, false, 0, "")
	if err != nil {
		t.Fatalf("admin ListProducts: %v", err)
	}
	foundReal := false
	for _, ap := range adminProds {
		if ap.ID == prod.ID && len(ap.SKUs) == 1 && ap.SKUs[0].Stock == 17 {
			foundReal = true
		}
	}
	if !foundReal {
		t.Fatalf("expected admin ListProducts to see real stock=17")
	}
}

func TestIntegration_ManualDeliveryAndProductSEO(t *testing.T) {
	env := setupTestEnv(t, true)
	ctx := context.Background()

	cats, err := env.repo.ListCategories(ctx, false)
	if err != nil || len(cats) == 0 {
		t.Fatalf("list categories: %v", err)
	}

	prod := &repository.Product{
		CategoryID:     cats[0].ID,
		Name:           "代充服务 Pro",
		Slug:           "manual-topup-pro",
		Summary:        "官方人工代充",
		DeliveryNote:     "充值说明：请保持账号在线",
		DeliveryType:     "manual",
		ManualNotePrompt: "请填写需要开通会员的 Telegram @用户名",
		ManualPaidNote:   "付款后请联系专属客服 https://t.me/secret_vip_bot 核对订单号",
		SEOKeywords:      "代充,人工发货,VIP充值",
		SEODescription: "专业人工代充服务，快速到账安全可靠。",
		CoverTone:      "clay",
		IsActive:       true,
	}
	if err := env.repo.CreateProduct(ctx, prod); err != nil {
		t.Fatalf("CreateProduct: %v", err)
	}
	sku := &repository.SKU{
		ProductID:         prod.ID,
		Name:              "月度代充",
		PriceFen:          2990,
		MaxPerOrder:       2,
		LowStockThreshold: 1,
		IsActive:          true,
	}
	if err := env.repo.CreateSKU(ctx, sku); err != nil {
		t.Fatalf("CreateSKU: %v", err)
	}

	// 1. Public product detail returns delivery_type="manual", SEO fields, and available stock even with 0 card_keys
	wPub := env.doJSON(http.MethodGet, "/api/v1/products/manual-topup-pro", nil, "10.12.0.1")
	if wPub.Code != http.StatusOK {
		t.Fatalf("GET public manual product failed: %d %s", wPub.Code, wPub.Body.String())
	}
	var pubEnv apiEnvelope
	_ = json.Unmarshal(wPub.Body.Bytes(), &pubEnv)
	var pubProd repository.Product
	_ = json.Unmarshal(pubEnv.Data, &pubProd)
	if pubProd.DeliveryType != "manual" || pubProd.SEOKeywords != prod.SEOKeywords || pubProd.SEODescription != prod.SEODescription {
		t.Fatalf("unexpected public manual product metadata: %+v", pubProd)
	}
	if strings.Contains(wPub.Body.String(), "secret_vip_bot") {
		t.Fatalf("public product detail leaked manual_paid_note before payment!")
	}
	if len(pubProd.SKUs) != 1 || pubProd.SKUs[0].Stock != 2 {
		t.Fatalf("expected manual SKU public stock=2 (max_per_order), got %+v", pubProd.SKUs)
	}

	// 2a. Buyer creating manual order WITHOUT buyer_note must be rejected
	wMissingNote := env.doJSON(http.MethodPost, "/api/v1/orders", map[string]any{
		"sku_id":         sku.ID,
		"quantity":       1,
		"buyer_email":    "manualbuyer@example.com",
		"query_password": "manual-pwd-123",
		"pay_channel":    "mock",
	}, "10.12.0.1")
	if wMissingNote.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when manual order omits buyer_note, got %d %s", wMissingNote.Code, wMissingNote.Body.String())
	}

	// 2b. Buyer creates manual order with buyer_note -> succeeds (0 card_keys in DB)
	buyerNote := "TG账号：@alice_vip_2027"
	wCreate := env.doJSON(http.MethodPost, "/api/v1/orders", map[string]any{
		"sku_id":         sku.ID,
		"quantity":       1,
		"buyer_email":    "manualbuyer@example.com",
		"buyer_note":     buyerNote,
		"query_password": "manual-pwd-123",
		"pay_channel":    "mock",
	}, "10.12.0.1")
	if wCreate.Code != http.StatusOK {
		t.Fatalf("create manual order failed: %d %s", wCreate.Code, wCreate.Body.String())
	}
	var createEnv apiEnvelope
	_ = json.Unmarshal(wCreate.Body.Bytes(), &createEnv)
	var created service.CreateOrderResult
	_ = json.Unmarshal(createEnv.Data, &created)

	// Verify buyer_note is encrypted at rest and never exposed without token
	var rawBuyerNoteCT string
	if err := env.db.QueryRow(`SELECT buyer_note_ciphertext FROM orders WHERE order_no = ?`, created.OrderNo).Scan(&rawBuyerNoteCT); err != nil {
		t.Fatalf("query buyer_note_ciphertext: %v", err)
	}
	if rawBuyerNoteCT == "" || strings.Contains(rawBuyerNoteCT, buyerNote) {
		t.Fatalf("buyer_note must be encrypted at rest in DB, got %q", rawBuyerNoteCT)
	}
	wNoTokNote := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status", nil, "10.12.0.2")
	if strings.Contains(wNoTokNote.Body.String(), buyerNote) {
		t.Fatalf("unauthenticated order status leaked buyer_note!")
	}

	// 3. Buyer pays -> order stays status="paid" awaiting manual fulfillment
	wPay := env.doJSON(http.MethodPost, "/api/v1/payments/mock/pay", map[string]any{
		"order_no": created.OrderNo,
		"token":    created.DeliveryToken,
	}, "10.12.0.1")
	if wPay.Code != http.StatusOK {
		t.Fatalf("mock pay on manual order failed: %d %s", wPay.Code, wPay.Body.String())
	}
	var payEnv apiEnvelope
	_ = json.Unmarshal(wPay.Body.Bytes(), &payEnv)
	var payRes service.OrderStatusResult
	_ = json.Unmarshal(payEnv.Data, &payRes)
	if payRes.Status != "paid" || payRes.DeliveryType != "manual" || payRes.ManualPaidNote != prod.ManualPaidNote {
		t.Fatalf("expected manual order after payment to be status=paid & return manual_paid_note, got %+v", payRes)
	}
	wPaidNoTok := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status", nil, "10.12.0.2")
	if strings.Contains(wPaidNoTok.Body.String(), "secret_vip_bot") {
		t.Fatalf("unauthenticated paid order status leaked manual_paid_note!")
	}

	// 4. Admin fulfills manual order with delivery_content -> status="delivered", encrypted in DB
	manualMsg := "您的账号已完成月度 Pro 充值，请重新登录查看。"
	fRes, err := env.orderSvc.AdminManualDeliver(ctx, created.OrderNo, "admin", "127.0.0.1", manualMsg)
	if err != nil {
		t.Fatalf("AdminManualDeliver on manual order failed: %v", err)
	}
	if fRes.Order.Status != "delivered" {
		t.Fatalf("expected delivered status, got %q", fRes.Order.Status)
	}
	// Verify delivery_content is encrypted at rest in SQLite
	var rawCT string
	if err := env.db.QueryRow(`SELECT delivery_content_ciphertext FROM orders WHERE order_no = ?`, created.OrderNo).Scan(&rawCT); err != nil {
		t.Fatalf("query raw delivery_content_ciphertext: %v", err)
	}
	if rawCT == "" || strings.Contains(rawCT, manualMsg) {
		t.Fatalf("delivery_content must be encrypted at rest in DB, got %q", rawCT)
	}

	// 5. Buyer status with valid token & QueryOrders both receive decrypted delivery_content + manual_paid_note (and never duplicate auto delivery_note)
	wStatus := env.doJSON(http.MethodGet, "/api/v1/orders/"+created.OrderNo+"/status?token="+created.DeliveryToken, nil, "10.12.0.1")
	var stEnv apiEnvelope
	_ = json.Unmarshal(wStatus.Body.Bytes(), &stEnv)
	var stRes service.OrderStatusResult
	_ = json.Unmarshal(stEnv.Data, &stRes)
	if stRes.Status != "delivered" || !stRes.TokenValid || stRes.DeliveryContent != manualMsg || stRes.ManualPaidNote != prod.ManualPaidNote || stRes.DeliveryNote != "" || stRes.BuyerNote != buyerNote {
		t.Fatalf("unexpected delivered manual status result: %+v", stRes)
	}

	wQuery := env.doJSON(http.MethodPost, "/api/v1/orders/query", map[string]any{
		"order_no":       created.OrderNo,
		"query_password": "manual-pwd-123",
	}, "10.12.0.1")
	var qEnv apiEnvelope
	_ = json.Unmarshal(wQuery.Body.Bytes(), &qEnv)
	var qRes []service.OrderStatusResult
	_ = json.Unmarshal(qEnv.Data, &qRes)
	if len(qRes) != 1 || !qRes[0].TokenValid || qRes[0].DeliveryContent != manualMsg || qRes[0].ManualPaidNote != prod.ManualPaidNote || qRes[0].DeliveryNote != "" || qRes[0].BuyerNote != buyerNote {
		t.Fatalf("unexpected QueryOrders result for manual order: %+v", qRes)
	}

	// Admin order decrypt helper exposes decrypted buyer_note
	admOrder, err := env.repo.GetOrderByNo(ctx, created.OrderNo)
	if err != nil {
		t.Fatalf("GetOrderByNo: %v", err)
	}
	env.adminSvc.DecryptOrderQueryPassword(admOrder)
	if admOrder.BuyerNote != buyerNote {
		t.Fatalf("expected admin decrypted buyer_note=%q, got %q", buyerNote, admOrder.BuyerNote)
	}
}
