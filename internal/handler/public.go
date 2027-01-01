package handler

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/service"
)

type PublicHandler struct {
	cfg        *config.Config
	repo       *repository.Repository
	orderSvc   *service.OrderService
	paymentSvc *service.PaymentService
}

func NewPublicHandler(
	cfg *config.Config,
	repo *repository.Repository,
	orderSvc *service.OrderService,
	paymentSvc *service.PaymentService,
) *PublicHandler {
	return &PublicHandler{
		cfg:        cfg,
		repo:       repo,
		orderSvc:   orderSvc,
		paymentSvc: paymentSvc,
	}
}

func (h *PublicHandler) Health(c *gin.Context) {
	ok(c, gin.H{"status": "ok"})
}

func (h *PublicHandler) GetSiteConfig(c *gin.Context) {
	settings, err := h.repo.GetAllSettings(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载站点配置失败")
		return
	}
	channels, err := h.paymentSvc.GetPublicChannels(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载支付渠道失败")
		return
	}

	theme, defaultColorMode := service.ResolveThemeSettings(settings)

	ok(c, gin.H{
		"site_name":               settings["site_name"],
		"site_subtitle":           settings["site_subtitle"],
		"announcement":            settings["announcement"],
		"contact_info":            settings["contact_info"],
		"seo_keywords":            settings["seo_keywords"],
		"seo_description":         settings["seo_description"],
		"theme":                   theme,
		"default_color_mode":      defaultColorMode,
		"allow_buyer_dark_toggle": strings.EqualFold(defaultStr(settings["allow_buyer_dark_toggle"], "true"), "true"),
		"payment_channels":        channels,
	})
}

func (h *PublicHandler) ListCategories(c *gin.Context) {
	list, err := h.repo.ListCategories(c.Request.Context(), true)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载分类失败")
		return
	}
	ok(c, list)
}

func (h *PublicHandler) ListProducts(c *gin.Context) {
	var catID int64
	if raw := strings.TrimSpace(c.Query("category_id")); raw != "" {
		if parsed, err := strconv.ParseInt(raw, 10, 64); err == nil && parsed > 0 {
			catID = parsed
		}
	}
	q := strings.TrimSpace(c.Query("q"))

	list, err := h.repo.ListProducts(c.Request.Context(), true, catID, q)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载商品列表失败")
		return
	}
	ok(c, list)
}

func (h *PublicHandler) GetProductBySlug(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	prod, err := h.repo.GetProductBySlug(c.Request.Context(), slug, true)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "商品不存在或已下架")
			return
		}
		fail(c, http.StatusInternalServerError, "加载商品详情失败")
		return
	}
	ok(c, prod)
}

func (h *PublicHandler) CreateOrder(c *gin.Context) {
	var input service.CreateOrderInput
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}

	res, err := h.orderSvc.CreateOrder(c.Request.Context(), input, c.ClientIP())
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, res)
}

func (h *PublicHandler) GetOrderStatus(c *gin.Context) {
	orderNo := strings.TrimSpace(c.Param("order_no"))
	token := strings.TrimSpace(c.Query("token"))

	res, err := h.orderSvc.GetOrderStatus(c.Request.Context(), orderNo, token)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "订单不存在")
			return
		}
		fail(c, http.StatusInternalServerError, "查询订单状态失败")
		return
	}
	ok(c, res)
}

func (h *PublicHandler) QueryOrders(c *gin.Context) {
	var input service.QueryOrdersInput
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}

	res, err := h.orderSvc.QueryOrders(c.Request.Context(), input)
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, res)
}

func (h *PublicHandler) MockPay(c *gin.Context) {
	if !h.cfg.EnableMockPay {
		fail(c, http.StatusForbidden, "模拟支付未启用")
		return
	}

	var req struct {
		OrderNo string `json:"order_no"`
		Token   string `json:"token"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}

	res, err := h.orderSvc.HandleMockPay(c.Request.Context(), strings.TrimSpace(req.OrderNo), strings.TrimSpace(req.Token))
	if err != nil {
		if errors.Is(err, payment.ErrProviderDisabled) {
			fail(c, http.StatusForbidden, "模拟支付未启用")
			return
		}
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, res)
}

func (h *PublicHandler) NotifyAlipayF2F(c *gin.Context) {
	if _, err := h.orderSvc.HandlePaymentNotify(c.Request.Context(), "alipay_f2f", c.Request, c.ClientIP()); err != nil {
		c.String(http.StatusBadRequest, "failure")
		return
	}
	c.String(http.StatusOK, "success")
}

func (h *PublicHandler) NotifyEpay(c *gin.Context) {
	if _, err := h.orderSvc.HandlePaymentNotify(c.Request.Context(), "epay", c.Request, c.ClientIP()); err != nil {
		c.String(http.StatusBadRequest, "fail")
		return
	}
	c.String(http.StatusOK, "success")
}

func (h *PublicHandler) ReturnEpay(c *gin.Context) {
	orderNo := strings.TrimSpace(c.Query("out_trade_no"))
	res, err := h.orderSvc.HandlePaymentNotify(c.Request.Context(), "epay", c.Request, c.ClientIP())
	if err == nil && res != nil && res.OrderNo != "" {
		tok := h.orderSvc.SignOrderDeliveryToken(res.OrderNo)
		c.Redirect(http.StatusFound, "/order/"+url.PathEscape(res.OrderNo)+"?token="+url.QueryEscape(tok))
		return
	}
	if orderNo != "" {
		c.Redirect(http.StatusFound, "/order/"+url.PathEscape(orderNo))
		return
	}
	c.Redirect(http.StatusFound, "/query")
}

func defaultStr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}
