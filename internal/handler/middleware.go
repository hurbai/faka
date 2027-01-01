package handler

import (
	"crypto/subtle"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/repository"
	"faka/internal/security"
)

const (
	AdminSessionCookie = "faka_admin_session"
	CSRFCookieName     = "faka_csrf_token"
	CSRFHeaderName     = "X-CSRF-Token"
	ctxAdminUserKey    = "faka_admin_user"
)

func rateLimitMiddleware(limiter *security.SlidingWindowLimiter, errMsg string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !limiter.Allow(c.ClientIP()) {
			fail(c, http.StatusTooManyRequests, errMsg)
			c.Abort()
			return
		}
		c.Next()
	}
}

// maxBodyBytesMiddleware caps HTTP request body sizes to defend against memory-exhaustion DoS.
func maxBodyBytesMiddleware(defaultLimit, importCardsLimit int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body == nil {
			c.Next()
			return
		}
		switch c.Request.URL.Path {
		case "/api/v1/admin/uploads/image":
			// UploadImage enforces its own 6MB multipart cap.
			c.Next()
			return
		case "/api/v1/admin/cards/import":
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, importCardsLimit)
		default:
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, defaultLimit)
		}
		c.Next()
	}
}

func adminAuthMiddleware(cfg *config.Config, repo *repository.Repository) gin.HandlerFunc {
	return func(c *gin.Context) {
		token, err := c.Cookie(AdminSessionCookie)
		if err != nil || token == "" {
			fail(c, http.StatusUnauthorized, "请先登录管理后台")
			c.Abort()
			return
		}
		username, fp, valid := security.VerifyAdminSessionWithFingerprint(cfg.SessionSecret, token)
		if !valid {
			fail(c, http.StatusUnauthorized, "登录会话已过期，请重新登录")
			c.Abort()
			return
		}
		if repo != nil {
			admin, err := repo.GetAdminByUsername(c.Request.Context(), username)
			if err != nil || admin == nil {
				fail(c, http.StatusUnauthorized, "登录会话已失效，请重新登录")
				c.Abort()
				return
			}
			expectedFP := security.PasswordFingerprint(cfg.SessionSecret, admin.PasswordHash)
			if fp == "" || subtle.ConstantTimeCompare([]byte(fp), []byte(expectedFP)) != 1 {
				fail(c, http.StatusUnauthorized, "密码已变更，请重新登录")
				c.Abort()
				return
			}
		}
		c.Set(ctxAdminUserKey, username)
		c.Next()
	}
}

// csrfMiddleware enforces double-submit CSRF cookie verification on all mutating admin routes.
func csrfMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}

		cookieTok, err := c.Cookie(CSRFCookieName)
		headerTok := strings.TrimSpace(c.GetHeader(CSRFHeaderName))
		if err != nil || cookieTok == "" || headerTok == "" ||
			len(cookieTok) != len(headerTok) ||
			subtle.ConstantTimeCompare([]byte(cookieTok), []byte(headerTok)) != 1 {
			fail(c, http.StatusForbidden, "CSRF 校验失败，请刷新页面后重试")
			c.Abort()
			return
		}
		c.Next()
	}
}

func isRequestSecure(c *gin.Context, cfg *config.Config) bool {
	switch cfg.CookieSecureMode {
	case "true":
		return true
	case "false":
		return false
	default:
		if c.Request.TLS != nil {
			return true
		}
		if strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https") {
			return true
		}
		return strings.HasPrefix(strings.ToLower(cfg.BaseURL), "https://")
	}
}

func setAdminCookies(c *gin.Context, cfg *config.Config, sessionToken, csrfToken string, maxAge int) {
	secure := isRequestSecure(c, cfg)
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     AdminSessionCookie,
		Value:    sessionToken,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     CSRFCookieName,
		Value:    csrfToken,
		Path:     "/",
		MaxAge:   maxAge,
		HttpOnly: false, // readable by frontend JS for X-CSRF-Token header
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
	})
}

func currentAdmin(c *gin.Context) string {
	v, _ := c.Get(ctxAdminUserKey)
	s, _ := v.(string)
	return s
}
