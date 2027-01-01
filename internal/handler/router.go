package handler

import (
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/security"
)

func NewRouter(
	cfg *config.Config,
	pub *PublicHandler,
	adm *AdminHandler,
	distFS fs.FS,
) *gin.Engine {
	if cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(security.SecurityHeaders())

	if len(cfg.TrustedProxies) > 0 {
		_ = r.SetTrustedProxies(cfg.TrustedProxies)
	} else {
		_ = r.SetTrustedProxies(nil)
	}

	// Rate limiters per SECURITY_AND_PAYMENT.md
	orderCreateLimiter := security.NewSlidingWindowLimiter(10, time.Minute)
	orderStatusLimiter := security.NewSlidingWindowLimiter(60, time.Minute)
	orderQueryLimiter := security.NewSlidingWindowLimiter(15, time.Minute)
	adminLoginLimiter := security.NewSlidingWindowLimiter(10, 5*time.Minute)

	api := r.Group("/api/v1")
	api.Use(maxBodyBytesMiddleware(2<<20, 10<<20))
	{
		api.GET("/health", pub.Health)
		api.GET("/site/config", pub.GetSiteConfig)
		api.GET("/categories", pub.ListCategories)
		api.GET("/products", pub.ListProducts)
		api.GET("/products/:slug", pub.GetProductBySlug)

		api.POST("/orders", rateLimitMiddleware(orderCreateLimiter, "下单过于频繁，请稍后再试"), pub.CreateOrder)
		api.GET("/orders/:order_no/status", rateLimitMiddleware(orderStatusLimiter, "请求过于频繁，请稍后再试"), pub.GetOrderStatus)
		api.POST("/orders/query", rateLimitMiddleware(orderQueryLimiter, "查询过于频繁，请稍后再试"), pub.QueryOrders)

		api.POST("/payments/mock/pay", pub.MockPay)
		api.POST("/payments/notify/alipay_f2f", pub.NotifyAlipayF2F)
		api.GET("/payments/notify/epay", pub.NotifyEpay)
		api.POST("/payments/notify/epay", pub.NotifyEpay)
		api.GET("/payments/return/epay", pub.ReturnEpay)

		// Admin login (rate-limited, no session/CSRF required yet)
		api.POST("/admin/login", rateLimitMiddleware(adminLoginLimiter, "登录尝试过于频繁，请稍后再试"), adm.Login)

		// Protected Admin APIs
		admin := api.Group("/admin")
		admin.Use(adminAuthMiddleware(cfg, adm.repo), csrfMiddleware())
		{
			admin.POST("/logout", adm.Logout)
			admin.GET("/me", adm.Me)
			admin.POST("/password", adm.ChangePassword)
			admin.GET("/dashboard", adm.Dashboard)

			admin.GET("/categories", adm.ListCategories)
			admin.POST("/categories", adm.CreateCategory)
			admin.PUT("/categories/:id", adm.UpdateCategory)
			admin.DELETE("/categories/:id", adm.DeleteCategory)

			admin.GET("/products", adm.ListProducts)
			admin.POST("/products", adm.CreateProduct)
			admin.PUT("/products/:id", adm.UpdateProduct)
			admin.DELETE("/products/:id", adm.DeleteProduct)
			admin.POST("/products/:id/skus", adm.CreateSKU)
			admin.PUT("/skus/:id", adm.UpdateSKU)
			admin.DELETE("/skus/:id", adm.DeleteSKU)

			admin.GET("/cards", adm.ListCards)
			admin.POST("/cards/import", adm.ImportCards)
			admin.POST("/cards/:id/reveal", adm.RevealCard)
			admin.POST("/cards/:id/void", adm.VoidCard)
			admin.DELETE("/cards/purge", adm.PurgeCards)

			admin.GET("/orders", adm.ListOrders)
			admin.POST("/orders/:order_no/deliver", adm.DeliverOrder)
			admin.POST("/orders/:order_no/close", adm.CloseOrder)

			admin.GET("/theme", adm.GetTheme)
			admin.PUT("/theme", adm.UpdateTheme)

			admin.GET("/payments", adm.ListPayments)
			admin.PUT("/payments/:provider", adm.UpdatePayment)

			admin.GET("/audit-logs", adm.ListAuditLogs)

			admin.GET("/settings", adm.GetSettings)
			admin.PUT("/settings", adm.UpdateSettings)
			admin.GET("/backup", adm.DownloadBackup)
			admin.GET("/uploads", adm.ListUploadedImages)
			admin.POST("/uploads/image", adm.UploadImage)
			admin.DELETE("/uploads/:filename", adm.DeleteUploadedImage)
			admin.GET("/email", adm.GetEmailConfig)
			admin.PUT("/email", adm.UpdateEmailConfig)
			admin.POST("/email/test", adm.SendTestEmail)
		}
	}

	// SEO endpoints (registered before SPA fallback)
	r.GET("/robots.txt", pub.RobotsTxt)
	r.GET("/sitemap.xml", pub.SitemapXML)

	// Uploaded product images (registered before SPA fallback)
	r.GET("/uploads/:filename", func(c *gin.Context) {
		name := c.Param("filename")
		if !isSafeUploadFilename(name) || !isAllowedImageExt(name) {
			fail(c, http.StatusBadRequest, "无效的文件名")
			return
		}
		fullPath := filepath.Join(uploadsDir(cfg.DBPath), name)
		info, err := os.Lstat(fullPath)
		if err != nil || !info.Mode().IsRegular() {
			fail(c, http.StatusNotFound, "文件不存在")
			return
		}
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "public, max-age=31536000, immutable")
		c.File(fullPath)
	})

	// SPA Static File Serving
	r.NoRoute(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			fail(c, http.StatusNotFound, "接口不存在")
			return
		}
		if distFS == nil {
			c.JSON(http.StatusOK, gin.H{
				"service": "faka",
				"message": "Frontend bundle not found. Run `cd web && npm run build` or start Vite dev server.",
			})
			return
		}
		serveSPA(c, distFS, pub)
	})

	return r
}

func serveSPA(c *gin.Context, distFS fs.FS, pub *PublicHandler) {
	reqPath := strings.TrimPrefix(path.Clean(c.Request.URL.Path), "/")
	if reqPath == "" || reqPath == "." {
		reqPath = "index.html"
	}

	if reqPath != "index.html" && serveFileFromFS(c, distFS, reqPath) {
		return
	}

	// Render index.html with dynamic server-side SEO meta tags, Open Graph, and JSON-LD
	data, err := fs.ReadFile(distFS, "index.html")
	if err != nil {
		c.String(http.StatusNotFound, "index.html not found")
		return
	}
	rendered := pub.RenderIndexHTML(c, string(data))
	c.Header("Cache-Control", "no-cache")
	c.Data(http.StatusOK, "text/html; charset=utf-8", []byte(rendered))
}

func serveFileFromFS(c *gin.Context, fsys fs.FS, name string) bool {
	f, err := fsys.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil || info.IsDir() {
		return false
	}

	if strings.HasPrefix(name, "assets/") {
		c.Header("Cache-Control", "public, max-age=31536000, immutable")
	} else if name == "index.html" {
		c.Header("Cache-Control", "no-cache")
	} else if name == "favicon.ico" || strings.HasPrefix(name, "favicon-") || name == "apple-touch-icon.png" {
		c.Header("Cache-Control", "public, max-age=86400")
	}

	if ext := strings.ToLower(path.Ext(name)); ext != "" {
		if ext == ".ico" {
			c.Header("Content-Type", "image/x-icon")
		} else if ct := mime.TypeByExtension(ext); ct != "" {
			c.Header("Content-Type", ct)
		}
	}

	if rs, ok := f.(io.ReadSeeker); ok {
		http.ServeContent(c.Writer, c.Request, info.Name(), info.ModTime(), rs)
		return true
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return false
	}
	c.Data(http.StatusOK, c.Writer.Header().Get("Content-Type"), data)
	return true
}
