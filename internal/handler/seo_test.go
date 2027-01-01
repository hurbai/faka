package handler

import (
	"bytes"
	"context"
	"encoding/json"
	"encoding/xml"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"faka/internal/config"
	"faka/internal/events"
	"faka/internal/repository"
	"faka/internal/security"
	"faka/internal/service"
)

func setupSEOTestRouter(t *testing.T) (http.Handler, *repository.Repository, []*http.Cookie, string) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "seo-test.db")
	cfg := &config.Config{
		Env:              "development",
		DBPath:           dbPath,
		BaseURL:          "https://shop.example.com/",
		CardKey:          "seo-test-card-key-32-bytes-long!",
		SessionSecret:    []byte("seo-test-session-secret-32bytes!"),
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

	mockDist := fstest.MapFS{
		"index.html": {
			Data: []byte(`<!doctype html><html><head><meta charset="UTF-8"><title>Default Title</title></head><body><div id="root"></div></body></html>`),
		},
	}

	router := NewRouter(cfg, NewPublicHandler(cfg, repo, ordSvc, paySvc), NewAdminHandler(cfg, repo, admSvc, ordSvc, paySvc), mockDist)

	loginReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/login", bytes.NewBufferString(`{"username":"admin","password":"admin123"}`))
	loginReq.Header.Set("Content-Type", "application/json")
	loginRec := httptest.NewRecorder()
	router.ServeHTTP(loginRec, loginReq)
	cookies := loginRec.Result().Cookies()
	var csrf string
	for _, ck := range cookies {
		if ck.Name == CSRFCookieName {
			csrf = ck.Value
		}
	}

	return router, repo, cookies, csrf
}

func TestSEO_RobotsAndSitemap(t *testing.T) {
	router, _, _, _ := setupSEOTestRouter(t)

	// 1. /robots.txt
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/robots.txt", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("/robots.txt status=%d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{"Disallow: /admin", "Disallow: /api", "Disallow: /order", "Sitemap: https://shop.example.com/sitemap.xml"} {
		if !strings.Contains(body, want) {
			t.Fatalf("/robots.txt missing %q: %s", want, body)
		}
	}

	// 2. /sitemap.xml
	sRec := httptest.NewRecorder()
	router.ServeHTTP(sRec, httptest.NewRequest(http.MethodGet, "/sitemap.xml", nil))
	if sRec.Code != http.StatusOK {
		t.Fatalf("/sitemap.xml status=%d", sRec.Code)
	}
	var parsed sitemapURLSet
	if err := xml.Unmarshal(sRec.Body.Bytes(), &parsed); err != nil {
		t.Fatalf("invalid sitemap XML: %v", err)
	}
	if len(parsed.URLs) < 5 { // /, /query, + 3 seeded products
		t.Fatalf("expected >= 5 URLs in sitemap, got %d", len(parsed.URLs))
	}
	if !strings.Contains(sRec.Body.String(), "https://shop.example.com/product/cloud-notes-pro") {
		t.Fatalf("expected seeded product in sitemap, got: %s", sRec.Body.String())
	}
}

func TestSEO_DynamicHTMLMetaOGJsonLDAndNoIndex(t *testing.T) {
	router, repo, cookies, csrf := setupSEOTestRouter(t)

	// Set a cover_image on cloud-notes-pro to test og:image absolute URL resolution
	prod, err := repo.GetProductBySlug(context.Background(), "cloud-notes-pro", true)
	if err != nil {
		t.Fatalf("GetProductBySlug: %v", err)
	}
	prod.CoverImage = "/uploads/prod_0123456789abcdef.png"
	if err := repo.UpdateProduct(context.Background(), prod); err != nil {
		t.Fatalf("UpdateProduct: %v", err)
	}

	// Update seo_keywords & seo_description via admin settings API
	updBody, _ := json.Marshal(map[string]string{
		"site_name":       "Faka",
		"site_subtitle":   "轻量自动发卡",
		"announcement":    "公告",
		"contact_info":    "hi@example.com",
		"seo_keywords":    "自动发卡,云端笔记,数字卡密",
		"seo_description": "全站专属SEO描述：全天24小时自动发卡与数字商品交易平台。",
	})
	updReq := httptest.NewRequest(http.MethodPut, "/api/v1/admin/settings", bytes.NewReader(updBody))
	updReq.Header.Set("Content-Type", "application/json")
	updReq.Header.Set(CSRFHeaderName, csrf)
	for _, ck := range cookies {
		updReq.AddCookie(ck)
	}
	updRec := httptest.NewRecorder()
	router.ServeHTTP(updRec, updReq)
	if updRec.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/admin/settings failed: %d %s", updRec.Code, updRec.Body.String())
	}

	const crawlerUA = "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)"
	const browserUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"

	// 1a. Crawler on / receives full semantic SSR body inside #root
	hReq := httptest.NewRequest(http.MethodGet, "/", nil)
	hReq.Header.Set("User-Agent", crawlerUA)
	hRec := httptest.NewRecorder()
	router.ServeHTTP(hRec, hReq)
	if hRec.Code != http.StatusOK {
		t.Fatalf("/ (crawler) status=%d", hRec.Code)
	}
	hHTML := hRec.Body.String()
	for _, want := range []string{
		`name="description" content="全站专属SEO描述：全天24小时自动发卡与数字商品交易平台。"`,
		`name="keywords" content="自动发卡,云端笔记,数字卡密"`,
		`property="og:description" content="全站专属SEO描述：全天24小时自动发卡与数字商品交易平台。"`,
		"<h1>Faka</h1>",
		`<a href="/query">订单查询</a>`,
		`<a href="/product/cloud-notes-pro">云端笔记专业版</a>`,
		"¥15.00",
	} {
		if !strings.Contains(hHTML, want) {
			t.Fatalf("crawler homepage HTML missing %q\ngot: %s", want, hHTML)
		}
	}

	// 1b. Normal browser on / receives smooth Faka UI skeleton inside #root (no raw <h1> flash) + <noscript> fallback
	bHomeReq := httptest.NewRequest(http.MethodGet, "/", nil)
	bHomeReq.Header.Set("User-Agent", browserUA)
	bHomeRec := httptest.NewRecorder()
	router.ServeHTTP(bHomeRec, bHomeReq)
	if bHomeRec.Code != http.StatusOK {
		t.Fatalf("/ (browser) status=%d", bHomeRec.Code)
	}
	bHomeHTML := bHomeRec.Body.String()
	rootStart := strings.Index(bHomeHTML, `<div id="root">`)
	noscriptStart := strings.Index(bHomeHTML, `<noscript>`)
	if rootStart < 0 || noscriptStart < 0 || noscriptStart <= rootStart {
		t.Fatalf("browser homepage expected #root skeleton + <noscript>, got: %s", bHomeHTML)
	}
	rootContent := bHomeHTML[rootStart:noscriptStart]
	if !strings.Contains(rootContent, "faka-sk") {
		t.Fatalf("browser #root should contain faka-sk skeleton, got: %s", rootContent)
	}
	if strings.Contains(rootContent, "<h1>") {
		t.Fatalf("browser #root must NOT flash raw <h1> text, got: %s", rootContent)
	}

	// 2a. Crawler on /product/cloud-notes-pro receives full head meta + JSON-LD + semantic SSR body
	pReq := httptest.NewRequest(http.MethodGet, "/product/cloud-notes-pro", nil)
	pReq.Header.Set("User-Agent", crawlerUA)
	pRec := httptest.NewRecorder()
	router.ServeHTTP(pRec, pReq)
	if pRec.Code != http.StatusOK {
		t.Fatalf("/product/cloud-notes-pro status=%d", pRec.Code)
	}
	pHTML := pRec.Body.String()
	for _, want := range []string{
		"<title>云端笔记专业版 - Faka</title>",
		`name="keywords" content="自动发卡,云端笔记,数字卡密"`,
		`rel="canonical" href="https://shop.example.com/product/cloud-notes-pro"`,
		`property="og:type" content="product"`,
		`property="og:image" content="https://shop.example.com/uploads/prod_0123456789abcdef.png"`,
		`<script type="application/ld+json">`,
		`"priceCurrency":"CNY"`,
		`"https://schema.org/InStock"`,
		"<h1>云端笔记专业版</h1>",
		"月卡 30 天 — ¥15.00 (有货)",
		"使用说明",
	} {
		if !strings.Contains(pHTML, want) {
			t.Fatalf("crawler product HTML missing %q\ngot: %s", want, pHTML)
		}
	}

	// 2b. Normal browser on /product/cloud-notes-pro gets skeleton inside #root AND full head SEO/OG/JSON-LD
	bProdReq := httptest.NewRequest(http.MethodGet, "/product/cloud-notes-pro", nil)
	bProdReq.Header.Set("User-Agent", browserUA)
	bProdRec := httptest.NewRecorder()
	router.ServeHTTP(bProdRec, bProdReq)
	bProdHTML := bProdRec.Body.String()
	for _, want := range []string{
		"<title>云端笔记专业版 - Faka</title>",
		`property="og:type" content="product"`,
		`<script type="application/ld+json">`,
		"faka-sk",
	} {
		if !strings.Contains(bProdHTML, want) {
			t.Fatalf("browser product HTML missing %q", want)
		}
	}

	// 2c. Product-specific seo_keywords & seo_description override global keywords & summary
	prod.SEOKeywords = "云端笔记专属词,Markdown同步,激活码"
	prod.SEODescription = "商品专属SEO描述：多端同步激活码即时自动发货。"
	if err := repo.UpdateProduct(context.Background(), prod); err != nil {
		t.Fatalf("UpdateProduct with SEO fields: %v", err)
	}
	pCustomReq := httptest.NewRequest(http.MethodGet, "/product/cloud-notes-pro", nil)
	pCustomReq.Header.Set("User-Agent", browserUA)
	pCustomRec := httptest.NewRecorder()
	router.ServeHTTP(pCustomRec, pCustomReq)
	pCustomHTML := pCustomRec.Body.String()
	for _, want := range []string{
		`name="description" content="商品专属SEO描述：多端同步激活码即时自动发货。"`,
		`name="keywords" content="云端笔记专属词,Markdown同步,激活码"`,
		`property="og:description" content="商品专属SEO描述：多端同步激活码即时自动发货。"`,
	} {
		if !strings.Contains(pCustomHTML, want) {
			t.Fatalf("product custom SEO HTML missing %q\ngot: %s", want, pCustomHTML)
		}
	}

	// 3. /admin and /order/FK123 must include noindex, nofollow and keep #root empty
	for _, privatePath := range []string{"/admin", "/admin/orders", "/order/FK202612250001"} {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodGet, privatePath, nil)
		req.Header.Set("User-Agent", browserUA)
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s status=%d", privatePath, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), `<meta name="robots" content="noindex, nofollow" />`) {
			t.Fatalf("%s missing noindex meta tag: %s", privatePath, rec.Body.String())
		}
		if !strings.Contains(rec.Body.String(), `<div id="root"></div>`) {
			t.Fatalf("%s should keep #root empty, got: %s", privatePath, rec.Body.String())
		}
	}
}
