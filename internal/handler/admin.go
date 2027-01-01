package handler

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/repository"
	"faka/internal/security"
	"faka/internal/service"
)

type AdminHandler struct {
	cfg        *config.Config
	repo       *repository.Repository
	adminSvc   *service.AdminService
	orderSvc   *service.OrderService
	paymentSvc *service.PaymentService
}

func NewAdminHandler(
	cfg *config.Config,
	repo *repository.Repository,
	adminSvc *service.AdminService,
	orderSvc *service.OrderService,
	paymentSvc *service.PaymentService,
) *AdminHandler {
	return &AdminHandler{
		cfg:        cfg,
		repo:       repo,
		adminSvc:   adminSvc,
		orderSvc:   orderSvc,
		paymentSvc: paymentSvc,
	}
}

// ---------- Auth ----------

func (h *AdminHandler) Login(c *gin.Context) {
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}

	admin, err := h.adminSvc.Login(c.Request.Context(), req.Username, req.Password, c.ClientIP())
	if err != nil {
		fail(c, http.StatusUnauthorized, err.Error())
		return
	}

	sessionTok := security.SignAdminSession(h.cfg.SessionSecret, admin.Username, h.cfg.AdminSessionTTL, admin.PasswordHash)
	csrfTok, err := security.GenerateCSRFToken()
	if err != nil {
		fail(c, http.StatusInternalServerError, "创建会话失败")
		return
	}
	setAdminCookies(c, h.cfg, sessionTok, csrfTok, int(h.cfg.AdminSessionTTL.Seconds()))

	ok(c, gin.H{
		"username":             admin.Username,
		"must_change_password": admin.MustChangePassword,
	})
}

func (h *AdminHandler) Logout(c *gin.Context) {
	setAdminCookies(c, h.cfg, "", "", -1)
	ok(c, gin.H{"logged_out": true})
}

func (h *AdminHandler) Me(c *gin.Context) {
	username := currentAdmin(c)
	admin, err := h.repo.GetAdminByUsername(c.Request.Context(), username)
	if err != nil {
		fail(c, http.StatusUnauthorized, "管理员账号不存在")
		return
	}
	// Ensure CSRF cookie exists for already-authenticated browser sessions
	if tok, err := c.Cookie(CSRFCookieName); err != nil || tok == "" {
		if csrfTok, err := security.GenerateCSRFToken(); err == nil {
			http.SetCookie(c.Writer, &http.Cookie{
				Name:     CSRFCookieName,
				Value:    csrfTok,
				Path:     "/",
				MaxAge:   int(h.cfg.AdminSessionTTL.Seconds()),
				HttpOnly: false,
				Secure:   isRequestSecure(c, h.cfg),
				SameSite: http.SameSiteLaxMode,
			})
		}
	}

	ok(c, gin.H{
		"username":             admin.Username,
		"must_change_password": admin.MustChangePassword,
	})
}

func (h *AdminHandler) ChangePassword(c *gin.Context) {
	var req struct {
		OldPassword string `json:"old_password"`
		NewPassword string `json:"new_password"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	username := currentAdmin(c)
	if err := h.adminSvc.ChangePassword(c.Request.Context(), username, req.OldPassword, req.NewPassword, c.ClientIP()); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	// Rotate current browser's session & CSRF cookies so it remains logged in while all other sessions are revoked
	if updatedAdmin, err := h.repo.GetAdminByUsername(c.Request.Context(), username); err == nil && updatedAdmin != nil {
		sessionTok := security.SignAdminSession(h.cfg.SessionSecret, updatedAdmin.Username, h.cfg.AdminSessionTTL, updatedAdmin.PasswordHash)
		if csrfTok, err := security.GenerateCSRFToken(); err == nil {
			setAdminCookies(c, h.cfg, sessionTok, csrfTok, int(h.cfg.AdminSessionTTL.Seconds()))
		}
	}
	ok(c, gin.H{"updated": true})
}

// ---------- Dashboard ----------

func (h *AdminHandler) Dashboard(c *gin.Context) {
	stats, err := h.repo.GetDashboardStats(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载概览数据失败")
		return
	}
	h.adminSvc.DecryptOrdersQueryPassword(stats.RecentOrders)
	ok(c, stats)
}

// ---------- Categories ----------

func (h *AdminHandler) ListCategories(c *gin.Context) {
	list, err := h.repo.ListCategories(c.Request.Context(), false)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载分类失败")
		return
	}
	ok(c, list)
}

func (h *AdminHandler) CreateCategory(c *gin.Context) {
	var req struct {
		Name        string `json:"name"`
		Slug        string `json:"slug"`
		Description string `json:"description"`
		SortOrder   int    `json:"sort_order"`
		IsActive    *bool  `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Slug = strings.TrimSpace(req.Slug)
	if req.Name == "" || req.Slug == "" {
		fail(c, http.StatusBadRequest, "分类名称和标识不能为空")
		return
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	cat := &repository.Category{
		Name:        req.Name,
		Slug:        req.Slug,
		Description: strings.TrimSpace(req.Description),
		SortOrder:   req.SortOrder,
		IsActive:    active,
	}
	if err := h.repo.CreateCategory(c.Request.Context(), cat); err != nil {
		fail(c, http.StatusBadRequest, "创建分类失败，请检查标识是否重复")
		return
	}
	ok(c, cat)
}

func (h *AdminHandler) UpdateCategory(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的分类 ID")
		return
	}
	var req struct {
		Name        string `json:"name"`
		Slug        string `json:"slug"`
		Description string `json:"description"`
		SortOrder   int    `json:"sort_order"`
		IsActive    bool   `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	cat := &repository.Category{
		ID:          id,
		Name:        strings.TrimSpace(req.Name),
		Slug:        strings.TrimSpace(req.Slug),
		Description: strings.TrimSpace(req.Description),
		SortOrder:   req.SortOrder,
		IsActive:    req.IsActive,
	}
	if cat.Name == "" || cat.Slug == "" {
		fail(c, http.StatusBadRequest, "分类名称和标识不能为空")
		return
	}
	if err := h.repo.UpdateCategory(c.Request.Context(), cat); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "分类不存在")
			return
		}
		fail(c, http.StatusBadRequest, "更新分类失败")
		return
	}
	ok(c, cat)
}

func (h *AdminHandler) DeleteCategory(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的分类 ID")
		return
	}
	if err := h.repo.DeleteCategory(c.Request.Context(), id); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "分类不存在")
			return
		}
		fail(c, http.StatusBadRequest, "该分类下仍有商品，无法删除")
		return
	}
	ok(c, gin.H{"deleted": true})
}

// ---------- Products & SKUs ----------

func (h *AdminHandler) ListProducts(c *gin.Context) {
	list, err := h.repo.ListProducts(c.Request.Context(), false, 0, "")
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载商品失败")
		return
	}
	ok(c, list)
}

func (h *AdminHandler) CreateProduct(c *gin.Context) {
	var req struct {
		CategoryID    int64  `json:"category_id"`
		Name          string `json:"name"`
		Slug          string `json:"slug"`
		Summary          string `json:"summary"`
		DescriptionMD    string `json:"description_md"`
		DeliveryNote     string `json:"delivery_note"`
		DeliveryType     string `json:"delivery_type"`
		ManualNotePrompt string `json:"manual_note_prompt"`
		ManualPaidNote   string `json:"manual_paid_note"`
		StockDisplayMode string `json:"stock_display_mode"`
		SEOKeywords      string `json:"seo_keywords"`
		SEODescription   string `json:"seo_description"`
		CoverTone        string `json:"cover_tone"`
		CoverImage    string `json:"cover_image"`
		Badge         string `json:"badge"`
		SortOrder     int    `json:"sort_order"`
		IsActive      *bool  `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	req.Slug = strings.TrimSpace(req.Slug)
	req.CoverImage = strings.TrimSpace(req.CoverImage)
	if req.CategoryID <= 0 || req.Name == "" || req.Slug == "" {
		fail(c, http.StatusBadRequest, "分类、商品名称与标识不能为空")
		return
	}
	if err := h.adminSvc.ValidateCoverImageURL(req.CoverImage); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	tone := defaultStr(req.CoverTone, "oat")
	prod := &repository.Product{
		CategoryID:    req.CategoryID,
		Name:          req.Name,
		Slug:          req.Slug,
		Summary:          strings.TrimSpace(req.Summary),
		DescriptionMD:    req.DescriptionMD,
		DeliveryNote:     strings.TrimSpace(req.DeliveryNote),
		DeliveryType:     repository.NormalizeDeliveryType(req.DeliveryType),
		ManualNotePrompt: strings.TrimSpace(req.ManualNotePrompt),
		ManualPaidNote:   strings.TrimSpace(req.ManualPaidNote),
		StockDisplayMode: repository.NormalizeStockDisplayMode(req.StockDisplayMode),
		SEOKeywords:      strings.TrimSpace(req.SEOKeywords),
		SEODescription:   strings.TrimSpace(req.SEODescription),
		CoverTone:        tone,
		CoverImage:    req.CoverImage,
		Badge:         strings.TrimSpace(req.Badge),
		SortOrder:     req.SortOrder,
		IsActive:      active,
		SKUs:          make([]repository.SKU, 0),
	}
	if err := h.repo.CreateProduct(c.Request.Context(), prod); err != nil {
		fail(c, http.StatusBadRequest, "创建商品失败，请检查标识是否重复")
		return
	}
	ok(c, prod)
}

func (h *AdminHandler) UpdateProduct(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的商品 ID")
		return
	}
	var req struct {
		CategoryID    int64  `json:"category_id"`
		Name          string `json:"name"`
		Slug          string `json:"slug"`
		Summary          string `json:"summary"`
		DescriptionMD    string `json:"description_md"`
		DeliveryNote     string `json:"delivery_note"`
		DeliveryType     string `json:"delivery_type"`
		ManualNotePrompt string `json:"manual_note_prompt"`
		ManualPaidNote   string `json:"manual_paid_note"`
		StockDisplayMode string `json:"stock_display_mode"`
		SEOKeywords      string `json:"seo_keywords"`
		SEODescription   string `json:"seo_description"`
		CoverTone        string `json:"cover_tone"`
		CoverImage    string `json:"cover_image"`
		Badge         string `json:"badge"`
		SortOrder     int    `json:"sort_order"`
		IsActive      bool   `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.CoverImage = strings.TrimSpace(req.CoverImage)
	if err := h.adminSvc.ValidateCoverImageURL(req.CoverImage); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	prod := &repository.Product{
		ID:            id,
		CategoryID:    req.CategoryID,
		Name:          strings.TrimSpace(req.Name),
		Slug:          strings.TrimSpace(req.Slug),
		Summary:          strings.TrimSpace(req.Summary),
		DescriptionMD:    req.DescriptionMD,
		DeliveryNote:     strings.TrimSpace(req.DeliveryNote),
		DeliveryType:     repository.NormalizeDeliveryType(req.DeliveryType),
		ManualNotePrompt: strings.TrimSpace(req.ManualNotePrompt),
		ManualPaidNote:   strings.TrimSpace(req.ManualPaidNote),
		StockDisplayMode: repository.NormalizeStockDisplayMode(req.StockDisplayMode),
		SEOKeywords:      strings.TrimSpace(req.SEOKeywords),
		SEODescription:   strings.TrimSpace(req.SEODescription),
		CoverTone:        defaultStr(req.CoverTone, "oat"),
		CoverImage:    req.CoverImage,
		Badge:         strings.TrimSpace(req.Badge),
		SortOrder:     req.SortOrder,
		IsActive:      req.IsActive,
	}
	if prod.CategoryID <= 0 || prod.Name == "" || prod.Slug == "" {
		fail(c, http.StatusBadRequest, "分类、商品名称与标识不能为空")
		return
	}
	if err := h.repo.UpdateProduct(c.Request.Context(), prod); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "商品不存在")
			return
		}
		fail(c, http.StatusBadRequest, "更新商品失败")
		return
	}
	ok(c, prod)
}

func (h *AdminHandler) DeleteProduct(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的商品 ID")
		return
	}
	if err := h.repo.DeleteProduct(c.Request.Context(), id); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "商品不存在")
			return
		}
		fail(c, http.StatusBadRequest, "该商品已存在关联订单，无法删除（可设为下架）")
		return
	}
	ok(c, gin.H{"deleted": true})
}

func (h *AdminHandler) CreateSKU(c *gin.Context) {
	productID, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的商品 ID")
		return
	}
	var req struct {
		Name              string `json:"name"`
		PriceFen          int64  `json:"price_fen"`
		OriginalPriceFen  int64  `json:"original_price_fen"`
		MaxPerOrder       int    `json:"max_per_order"`
		LowStockThreshold int    `json:"low_stock_threshold"`
		SortOrder         int    `json:"sort_order"`
		IsActive          *bool  `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.PriceFen <= 0 || req.PriceFen > 100_000_000 {
		fail(c, http.StatusBadRequest, "价格需在 0.01 元至 1,000,000.00 元之间")
		return
	}
	if req.OriginalPriceFen < 0 || req.OriginalPriceFen > 100_000_000 {
		fail(c, http.StatusBadRequest, "划线原价不能为负数或超出上限")
		return
	}
	if req.MaxPerOrder <= 0 {
		req.MaxPerOrder = 10
	}
	if req.MaxPerOrder > 10000 {
		fail(c, http.StatusBadRequest, "单笔限购数量不能超过 10000")
		return
	}
	if req.LowStockThreshold < 0 {
		req.LowStockThreshold = 5
	}
	active := true
	if req.IsActive != nil {
		active = *req.IsActive
	}
	sku := &repository.SKU{
		ProductID:         productID,
		Name:              req.Name,
		PriceFen:          req.PriceFen,
		OriginalPriceFen:  req.OriginalPriceFen,
		MaxPerOrder:       req.MaxPerOrder,
		LowStockThreshold: req.LowStockThreshold,
		SortOrder:         req.SortOrder,
		IsActive:          active,
	}
	if err := h.repo.CreateSKU(c.Request.Context(), sku); err != nil {
		fail(c, http.StatusBadRequest, "创建规格失败")
		return
	}
	ok(c, sku)
}

func (h *AdminHandler) UpdateSKU(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的规格 ID")
		return
	}
	var req struct {
		Name              string `json:"name"`
		PriceFen          int64  `json:"price_fen"`
		OriginalPriceFen  int64  `json:"original_price_fen"`
		MaxPerOrder       int    `json:"max_per_order"`
		LowStockThreshold int    `json:"low_stock_threshold"`
		SortOrder         int    `json:"sort_order"`
		IsActive          bool   `json:"is_active"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.PriceFen <= 0 || req.PriceFen > 100_000_000 {
		fail(c, http.StatusBadRequest, "价格需在 0.01 元至 1,000,000.00 元之间")
		return
	}
	if req.OriginalPriceFen < 0 || req.OriginalPriceFen > 100_000_000 {
		fail(c, http.StatusBadRequest, "划线原价不能为负数或超出上限")
		return
	}
	if req.MaxPerOrder <= 0 {
		req.MaxPerOrder = 10
	}
	if req.MaxPerOrder > 10000 {
		fail(c, http.StatusBadRequest, "单笔限购数量不能超过 10000")
		return
	}
	if req.LowStockThreshold < 0 {
		req.LowStockThreshold = 0
	}
	sku := &repository.SKU{
		ID:                id,
		Name:              req.Name,
		PriceFen:          req.PriceFen,
		OriginalPriceFen:  req.OriginalPriceFen,
		MaxPerOrder:       req.MaxPerOrder,
		LowStockThreshold: req.LowStockThreshold,
		SortOrder:         req.SortOrder,
		IsActive:          req.IsActive,
	}
	if err := h.repo.UpdateSKU(c.Request.Context(), sku); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "规格不存在")
			return
		}
		fail(c, http.StatusBadRequest, "更新规格失败")
		return
	}
	ok(c, sku)
}

func (h *AdminHandler) DeleteSKU(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的规格 ID")
		return
	}
	if err := h.repo.DeleteSKU(c.Request.Context(), id); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "规格不存在")
			return
		}
		fail(c, http.StatusBadRequest, "该规格已存在关联订单，无法删除")
		return
	}
	ok(c, gin.H{"deleted": true})
}

// ---------- Card Keys ----------

func (h *AdminHandler) ListCards(c *gin.Context) {
	var skuID int64
	if raw := strings.TrimSpace(c.Query("sku_id")); raw != "" {
		skuID, _ = strconv.ParseInt(raw, 10, 64)
	}
	status := strings.TrimSpace(c.Query("status"))
	q := strings.TrimSpace(c.Query("q"))
	page, pageSize := parsePagination(c, 20, 100)

	items, total, err := h.adminSvc.ListCardsMasked(c.Request.Context(), skuID, status, q, page, pageSize)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载卡密列表失败")
		return
	}
	ok(c, gin.H{
		"items":     items,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

func (h *AdminHandler) ImportCards(c *gin.Context) {
	var req struct {
		SKUID           int64  `json:"sku_id"`
		RawText         string `json:"raw_text"`
		BatchNote       string `json:"batch_note"`
		AllowDuplicates bool   `json:"allow_duplicates"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	res, err := h.adminSvc.ImportCards(c.Request.Context(), req.SKUID, req.RawText, req.BatchNote, currentAdmin(c), c.ClientIP(), req.AllowDuplicates)
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, res)
}

func (h *AdminHandler) RevealCard(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的卡密 ID")
		return
	}
	plain, err := h.adminSvc.RevealCard(c.Request.Context(), id, currentAdmin(c), c.ClientIP())
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "卡密不存在")
			return
		}
		fail(c, http.StatusInternalServerError, "解密卡密失败")
		return
	}
	ok(c, gin.H{"id": id, "plaintext": plain})
}

func (h *AdminHandler) VoidCard(c *gin.Context) {
	id, err := parseIDParam(c, "id")
	if err != nil {
		fail(c, http.StatusBadRequest, "无效的卡密 ID")
		return
	}
	if err := h.adminSvc.VoidCard(c.Request.Context(), id, currentAdmin(c), c.ClientIP()); err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			fail(c, http.StatusNotFound, "卡密不存在或不可作废")
			return
		}
		fail(c, http.StatusInternalServerError, "作废卡密失败")
		return
	}
	ok(c, gin.H{"voided": true})
}

func (h *AdminHandler) PurgeCards(c *gin.Context) {
	var skuID int64
	if raw := strings.TrimSpace(c.Query("sku_id")); raw != "" {
		skuID, _ = strconv.ParseInt(raw, 10, 64)
	}
	status := defaultStr(c.Query("status"), "void")
	deleted, err := h.adminSvc.PurgeCards(c.Request.Context(), skuID, status, currentAdmin(c), c.ClientIP())
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, gin.H{"deleted": deleted})
}

// ---------- Orders ----------

func (h *AdminHandler) ListOrders(c *gin.Context) {
	status := strings.TrimSpace(c.Query("status"))
	q := strings.TrimSpace(c.Query("q"))
	page, pageSize := parsePagination(c, 20, 100)

	items, total, err := h.repo.ListOrdersAdmin(c.Request.Context(), status, q, page, pageSize)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载订单列表失败")
		return
	}
	h.adminSvc.DecryptOrdersQueryPassword(items)
	ok(c, gin.H{
		"items":     items,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

func (h *AdminHandler) DeliverOrder(c *gin.Context) {
	orderNo := strings.TrimSpace(c.Param("order_no"))
	var req struct {
		DeliveryContent string `json:"delivery_content"`
	}
	if c.Request.ContentLength > 0 {
		if err := c.ShouldBindJSON(&req); err != nil && !errors.Is(err, io.EOF) {
			fail(c, http.StatusBadRequest, "请求参数格式错误")
			return
		}
	}
	res, err := h.orderSvc.AdminManualDeliver(c.Request.Context(), orderNo, currentAdmin(c), c.ClientIP(), req.DeliveryContent)
	if err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	h.adminSvc.DecryptOrderQueryPassword(res.Order)
	ok(c, res.Order)
}

func (h *AdminHandler) CloseOrder(c *gin.Context) {
	orderNo := strings.TrimSpace(c.Param("order_no"))
	if err := h.repo.ClosePendingOrder(c.Request.Context(), orderNo); err != nil {
		fail(c, http.StatusBadRequest, "仅待支付状态的订单可以关闭")
		return
	}
	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "order_close", orderNo, "closed pending order", c.ClientIP())
	ok(c, gin.H{"closed": true})
}

// ---------- Theme ----------

func (h *AdminHandler) GetTheme(c *gin.Context) {
	settings, err := h.repo.GetAllSettings(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载主题配置失败")
		return
	}
	theme, defaultColorMode := service.ResolveThemeSettings(settings)
	ok(c, gin.H{
		"theme":                   theme,
		"default_color_mode":      defaultColorMode,
		"allow_buyer_dark_toggle": strings.EqualFold(defaultStr(settings["allow_buyer_dark_toggle"], "true"), "true"),
		"available_themes":        service.AvailableThemes,
	})
}

func (h *AdminHandler) UpdateTheme(c *gin.Context) {
	var req struct {
		Theme                string `json:"theme"`
		DefaultColorMode     string `json:"default_color_mode"`
		AllowBuyerDarkToggle bool   `json:"allow_buyer_dark_toggle"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}

	theme := strings.TrimSpace(req.Theme)
	mode := strings.ToLower(strings.TrimSpace(req.DefaultColorMode))

	// Backward compatibility: legacy faka-dark maps to faka-warm + dark
	if theme == "faka-dark" {
		theme = "faka-warm"
		if mode == "" {
			mode = "dark"
		}
	}
	if !h.adminSvc.IsValidTheme(theme) {
		fail(c, http.StatusBadRequest, "不支持的主题标识")
		return
	}
	if mode == "" {
		mode = "system"
	}
	if mode != "light" && mode != "dark" && mode != "system" {
		fail(c, http.StatusBadRequest, "默认明暗模式仅支持 light、dark 或 system")
		return
	}

	toggleStr := "false"
	if req.AllowBuyerDarkToggle {
		toggleStr = "true"
	}
	if err := h.repo.SetSettings(c.Request.Context(), map[string]string{
		"theme":                   theme,
		"default_color_mode":      mode,
		"allow_buyer_dark_toggle": toggleStr,
	}); err != nil {
		fail(c, http.StatusInternalServerError, "保存主题配置失败")
		return
	}
	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "theme_update", theme,
		fmt.Sprintf("default_color_mode=%s allow_buyer_dark_toggle=%s", mode, toggleStr), c.ClientIP())
	ok(c, gin.H{
		"theme":                   theme,
		"default_color_mode":      mode,
		"allow_buyer_dark_toggle": req.AllowBuyerDarkToggle,
	})
}

// ---------- Payments ----------

func (h *AdminHandler) ListPayments(c *gin.Context) {
	res, err := h.paymentSvc.ListAdminPayments(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载支付配置失败")
		return
	}
	ok(c, res)
}

func (h *AdminHandler) UpdatePayment(c *gin.Context) {
	provider := strings.TrimSpace(c.Param("provider"))
	var input service.UpdatePaymentConfigInput
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	if err := h.paymentSvc.UpdateAdminPayment(c.Request.Context(), provider, input, currentAdmin(c), c.ClientIP()); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, gin.H{"updated": true})
}

// ---------- Audit Logs ----------

func (h *AdminHandler) ListAuditLogs(c *gin.Context) {
	action := strings.TrimSpace(c.Query("action"))
	page, pageSize := parsePagination(c, 30, 100)

	items, total, err := h.repo.ListAuditLogs(c.Request.Context(), action, page, pageSize)
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载审计日志失败")
		return
	}
	ok(c, gin.H{
		"items":     items,
		"total":     total,
		"page":      page,
		"page_size": pageSize,
	})
}

// ---------- Settings & Backup ----------

func (h *AdminHandler) GetSettings(c *gin.Context) {
	settings, err := h.repo.GetAllSettings(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载站点设置失败")
		return
	}
	ok(c, gin.H{
		"site_name":       settings["site_name"],
		"site_subtitle":   settings["site_subtitle"],
		"announcement":    settings["announcement"],
		"contact_info":    settings["contact_info"],
		"seo_keywords":    settings["seo_keywords"],
		"seo_description": settings["seo_description"],
	})
}

func (h *AdminHandler) UpdateSettings(c *gin.Context) {
	var req struct {
		SiteName       string `json:"site_name"`
		SiteSubtitle   string `json:"site_subtitle"`
		Announcement   string `json:"announcement"`
		ContactInfo    string `json:"contact_info"`
		SEOKeywords    string `json:"seo_keywords"`
		SEODescription string `json:"seo_description"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	req.SiteName = strings.TrimSpace(req.SiteName)
	if req.SiteName == "" {
		fail(c, http.StatusBadRequest, "站点名称不能为空")
		return
	}
	if err := h.repo.SetSettings(c.Request.Context(), map[string]string{
		"site_name":       req.SiteName,
		"site_subtitle":   strings.TrimSpace(req.SiteSubtitle),
		"announcement":    strings.TrimSpace(req.Announcement),
		"contact_info":    strings.TrimSpace(req.ContactInfo),
		"seo_keywords":    strings.TrimSpace(req.SEOKeywords),
		"seo_description": strings.TrimSpace(req.SEODescription),
	}); err != nil {
		fail(c, http.StatusInternalServerError, "保存站点设置失败")
		return
	}
	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "settings_update", "site_settings", "updated", c.ClientIP())
	ok(c, gin.H{"updated": true})
}

func (h *AdminHandler) DownloadBackup(c *gin.Context) {
	tmpDir, err := os.MkdirTemp("", "faka-backup-*")
	if err != nil {
		fail(c, http.StatusInternalServerError, "创建备份临时目录失败")
		return
	}
	defer os.RemoveAll(tmpDir)

	filename := fmt.Sprintf("faka-backup-%s.db", time.Now().Format("20060102-150405"))
	destPath := filepath.Join(tmpDir, filename)

	if err := h.repo.Backup(c.Request.Context(), destPath); err != nil {
		fail(c, http.StatusInternalServerError, "生成数据库备份失败")
		return
	}
	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "backup_download", filename, "VACUUM INTO snapshot", c.ClientIP())

	c.Header("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	c.Header("Content-Type", "application/octet-stream")
	c.File(destPath)
}

// ---------- Uploads ----------

const maxImageUploadBytes = 5 << 20 // 5MB

func uploadsDir(dbPath string) string {
	if dbPath == "" || dbPath == ":memory:" {
		return filepath.Join(os.TempDir(), "faka-uploads")
	}
	return filepath.Join(filepath.Dir(dbPath), "uploads")
}

func (h *AdminHandler) UploadImage(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxImageUploadBytes+(1<<20))

	fh, err := c.FormFile("file")
	if err != nil {
		fail(c, http.StatusBadRequest, "请选择要上传的图片文件（不超过 5MB）")
		return
	}
	if fh.Size > maxImageUploadBytes {
		fail(c, http.StatusBadRequest, "图片大小不能超过 5MB")
		return
	}

	f, err := fh.Open()
	if err != nil {
		fail(c, http.StatusBadRequest, "读取上传文件失败")
		return
	}
	defer f.Close()

	data, err := io.ReadAll(io.LimitReader(f, maxImageUploadBytes+1))
	if err != nil {
		fail(c, http.StatusBadRequest, "读取上传文件失败")
		return
	}
	if len(data) == 0 {
		fail(c, http.StatusBadRequest, "上传文件不能为空")
		return
	}
	if len(data) > maxImageUploadBytes {
		fail(c, http.StatusBadRequest, "图片大小不能超过 5MB")
		return
	}

	mimeType := http.DetectContentType(data)
	var ext string
	switch mimeType {
	case "image/jpeg":
		ext = ".jpg"
	case "image/png":
		ext = ".png"
	case "image/webp":
		ext = ".webp"
	case "image/gif":
		ext = ".gif"
	default:
		fail(c, http.StatusBadRequest, "仅支持 JPG、PNG、WebP、GIF 格式图片")
		return
	}

	randBytes := make([]byte, 8)
	if _, err := rand.Read(randBytes); err != nil {
		fail(c, http.StatusInternalServerError, "生成文件名失败")
		return
	}
	filename := "prod_" + hex.EncodeToString(randBytes) + ext

	dir := uploadsDir(h.cfg.DBPath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fail(c, http.StatusInternalServerError, "创建上传目录失败")
		return
	}
	destPath := filepath.Join(dir, filename)
	if err := os.WriteFile(destPath, data, 0o644); err != nil {
		fail(c, http.StatusInternalServerError, "保存图片失败")
		return
	}

	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "image_upload", filename,
		fmt.Sprintf("size=%d mime=%s", len(data), mimeType), c.ClientIP())

	ok(c, gin.H{"url": "/uploads/" + filename})
}

type uploadedImageItem struct {
	Filename  string    `json:"filename"`
	URL       string    `json:"url"`
	SizeBytes int64     `json:"size_bytes"`
	CreatedAt time.Time `json:"created_at"`
	UsedBy    []string  `json:"used_by"`
}

func isAllowedImageExt(name string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif":
		return true
	default:
		return false
	}
}

func isSafeUploadFilename(name string) bool {
	if name == "" || name == "." || name == ".." {
		return false
	}
	if strings.Contains(name, "/") || strings.Contains(name, "\\") || strings.Contains(name, "..") || strings.ContainsRune(name, '\x00') {
		return false
	}
	return filepath.Base(name) == name
}

func (h *AdminHandler) ListUploadedImages(c *gin.Context) {
	dir := uploadsDir(h.cfg.DBPath)
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			ok(c, []uploadedImageItem{})
			return
		}
		fail(c, http.StatusInternalServerError, "读取上传目录失败")
		return
	}

	ctx := c.Request.Context()
	products, _ := h.repo.ListProducts(ctx, false, 0, "")
	payConfigs, _ := h.repo.ListPaymentConfigs(ctx)

	items := make([]uploadedImageItem, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !isSafeUploadFilename(name) || !isAllowedImageExt(name) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}

		imgURL := "/uploads/" + name
		usedBy := make([]string, 0)
		for _, p := range products {
			if strings.TrimSpace(p.CoverImage) == imgURL {
				usedBy = append(usedBy, "商品封面："+p.Name)
			}
			if strings.Contains(p.DescriptionMD, imgURL) {
				usedBy = append(usedBy, "商品详情："+p.Name)
			}
		}
		for _, pc := range payConfigs {
			if strings.Contains(pc.ConfigJSON, imgURL) {
				usedBy = append(usedBy, "支付收款码")
				break
			}
		}

		items = append(items, uploadedImageItem{
			Filename:  name,
			URL:       imgURL,
			SizeBytes: info.Size(),
			CreatedAt: info.ModTime(),
			UsedBy:    usedBy,
		})
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].CreatedAt.Equal(items[j].CreatedAt) {
			return items[i].Filename > items[j].Filename
		}
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})

	ok(c, items)
}

func (h *AdminHandler) DeleteUploadedImage(c *gin.Context) {
	name := c.Param("filename")
	if !isSafeUploadFilename(name) || !isAllowedImageExt(name) {
		fail(c, http.StatusBadRequest, "无效的文件名")
		return
	}

	dir, err := filepath.Abs(uploadsDir(h.cfg.DBPath))
	if err != nil {
		fail(c, http.StatusInternalServerError, "解析上传目录失败")
		return
	}
	target := filepath.Clean(filepath.Join(dir, name))
	if !strings.HasPrefix(target, dir+string(os.PathSeparator)) {
		fail(c, http.StatusBadRequest, "无效的文件路径")
		return
	}

	info, err := os.Lstat(target)
	if err != nil {
		if os.IsNotExist(err) {
			fail(c, http.StatusNotFound, "图片不存在")
			return
		}
		fail(c, http.StatusInternalServerError, "读取图片信息失败")
		return
	}
	if !info.Mode().IsRegular() {
		fail(c, http.StatusBadRequest, "无效的图片文件")
		return
	}

	if err := os.Remove(target); err != nil {
		fail(c, http.StatusInternalServerError, "删除图片失败")
		return
	}

	_ = h.repo.InsertAuditLog(c.Request.Context(), currentAdmin(c), "image_delete", name, "deleted uploaded image", c.ClientIP())
	ok(c, gin.H{"deleted": true})
}

// ---------- Email (SMTP) ----------

func (h *AdminHandler) GetEmailConfig(c *gin.Context) {
	cfg, err := h.adminSvc.Email().GetAdminConfig(c.Request.Context())
	if err != nil {
		fail(c, http.StatusInternalServerError, "加载邮件配置失败")
		return
	}
	ok(c, cfg)
}

func (h *AdminHandler) UpdateEmailConfig(c *gin.Context) {
	var input service.UpdateEmailConfigInput
	if err := c.ShouldBindJSON(&input); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	if err := h.adminSvc.Email().UpdateAdminConfig(c.Request.Context(), input, currentAdmin(c), c.ClientIP()); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	if cfg, err := h.adminSvc.Email().GetAdminConfig(c.Request.Context()); err == nil && cfg != nil {
		ok(c, cfg)
		return
	}
	ok(c, gin.H{"updated": true})
}

func (h *AdminHandler) SendTestEmail(c *gin.Context) {
	var req struct {
		To string `json:"to"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		fail(c, http.StatusBadRequest, "请求参数格式错误")
		return
	}
	if err := h.adminSvc.Email().SendTestEmail(c.Request.Context(), req.To, currentAdmin(c), c.ClientIP()); err != nil {
		fail(c, http.StatusBadRequest, err.Error())
		return
	}
	ok(c, gin.H{"sent": true})
}

// ---------- Helpers ----------

func parseIDParam(c *gin.Context, name string) (int64, error) {
	return strconv.ParseInt(strings.TrimSpace(c.Param(name)), 10, 64)
}

func parsePagination(c *gin.Context, defaultSize, maxSize int) (int, int) {
	page := 1
	if p, err := strconv.Atoi(c.Query("page")); err == nil && p > 0 {
		page = p
	}
	pageSize := defaultSize
	if ps, err := strconv.Atoi(c.Query("page_size")); err == nil && ps > 0 {
		pageSize = ps
	}
	if pageSize > maxSize {
		pageSize = maxSize
	}
	return page, pageSize
}
