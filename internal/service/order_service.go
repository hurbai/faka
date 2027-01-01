package service

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"faka/internal/config"
	"faka/internal/events"
	"faka/internal/mailer"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/security"
)

type CreateOrderInput struct {
	SKUID         int64  `json:"sku_id"`
	Quantity      int    `json:"quantity"`
	BuyerEmail    string `json:"buyer_email"`
	QueryPassword string `json:"query_password"`
	PayChannel    string `json:"pay_channel"`
	BuyerNote     string `json:"buyer_note"`
}

type CreateOrderResult struct {
	OrderNo        string    `json:"order_no"`
	DeliveryToken  string    `json:"delivery_token"`
	Status         string    `json:"status"`
	ProductName    string    `json:"product_name"`
	SKUName        string    `json:"sku_name"`
	Quantity       int       `json:"quantity"`
	UnitPriceFen   int64     `json:"unit_price_fen"`
	FeeAmountFen   int64     `json:"fee_amount_fen"`
	TotalAmountFen int64     `json:"total_amount_fen"`
	PayChannel     string    `json:"pay_channel"`
	PayMode        string    `json:"pay_mode"`
	QRCode         string    `json:"qr_code"`
	PayURL         string    `json:"pay_url"`
	CryptoAmount   string    `json:"crypto_amount,omitempty"`
	CryptoCurrency string    `json:"crypto_currency,omitempty"`
	CryptoNetwork  string    `json:"crypto_network,omitempty"`
	CryptoAddress  string    `json:"crypto_address,omitempty"`
	BinanceUID     string    `json:"binance_uid,omitempty"`
	BinanceQRImage string    `json:"binance_qr_image,omitempty"`
	ExpiresAt      time.Time `json:"expires_at"`
}

type OrderStatusResult struct {
	OrderNo        string     `json:"order_no"`
	Status         string     `json:"status"`
	ProductName    string     `json:"product_name"`
	SKUName        string     `json:"sku_name"`
	Quantity       int        `json:"quantity"`
	UnitPriceFen   int64      `json:"unit_price_fen"`
	FeeAmountFen   int64      `json:"fee_amount_fen"`
	TotalAmountFen int64      `json:"total_amount_fen"`
	PayChannel     string     `json:"pay_channel"`
	PayURL         string     `json:"pay_url,omitempty"`
	QRCode         string     `json:"qr_code,omitempty"`
	CryptoAmount   string     `json:"crypto_amount,omitempty"`
	CryptoCurrency string     `json:"crypto_currency,omitempty"`
	CryptoNetwork  string     `json:"crypto_network,omitempty"`
	CryptoAddress  string     `json:"crypto_address,omitempty"`
	BinanceUID     string     `json:"binance_uid,omitempty"`
	BinanceQRImage string     `json:"binance_qr_image,omitempty"`
	PaidAt          *time.Time `json:"paid_at,omitempty"`
	DeliveredAt     *time.Time `json:"delivered_at,omitempty"`
	ExpiresAt       time.Time  `json:"expires_at"`
	CreatedAt       time.Time  `json:"created_at"`
	DeliveryType    string     `json:"delivery_type"`
	BuyerNote       string     `json:"buyer_note,omitempty"`
	Cards           []string   `json:"cards,omitempty"`
	DeliveryContent string     `json:"delivery_content,omitempty"`
	DeliveryNote    string     `json:"delivery_note,omitempty"`
	ManualPaidNote  string     `json:"manual_paid_note,omitempty"`
	DeliveryToken   string     `json:"delivery_token,omitempty"`
	TokenValid      bool       `json:"token_valid"`
}

type QueryOrdersInput struct {
	OrderNo       string `json:"order_no"`
	BuyerEmail    string `json:"buyer_email"`
	QueryPassword string `json:"query_password"`
}

type OrderService struct {
	repo       *repository.Repository
	cipher     *security.Cipher
	cfg        *config.Config
	paymentSvc *PaymentService
	emailSvc   *EmailService
	notifier   events.Notifier

	pollMu       sync.Mutex
	lastPollByNo map[string]time.Time
}

func NewOrderService(
	repo *repository.Repository,
	cipher *security.Cipher,
	cfg *config.Config,
	paymentSvc *PaymentService,
	notifier events.Notifier,
) *OrderService {
	return &OrderService{
		repo:         repo,
		cipher:       cipher,
		cfg:          cfg,
		paymentSvc:   paymentSvc,
		emailSvc:     NewEmailService(repo, cipher),
		notifier:     notifier,
		lastPollByNo: make(map[string]time.Time),
	}
}

func (s *OrderService) shouldRunActiveQuery(orderNo string) bool {
	const cooldown = 3 * time.Second
	now := time.Now()
	s.pollMu.Lock()
	defer s.pollMu.Unlock()

	if len(s.lastPollByNo) > 2048 {
		cutoff := now.Add(-2 * time.Minute)
		for k, t := range s.lastPollByNo {
			if t.Before(cutoff) {
				delete(s.lastPollByNo, k)
			}
		}
	}
	if last, ok := s.lastPollByNo[orderNo]; ok && now.Sub(last) < cooldown {
		return false
	}
	s.lastPollByNo[orderNo] = now
	return true
}

func (s *OrderService) CreateOrder(ctx context.Context, input CreateOrderInput, clientIP string) (*CreateOrderResult, error) {
	input.BuyerEmail = strings.TrimSpace(input.BuyerEmail)
	input.QueryPassword = strings.TrimSpace(input.QueryPassword)
	input.PayChannel = strings.TrimSpace(input.PayChannel)
	input.BuyerNote = strings.TrimSpace(input.BuyerNote)

	if input.SKUID <= 0 {
		return nil, errors.New("请选择商品规格")
	}
	if input.Quantity <= 0 {
		return nil, errors.New("购买数量必须大于 0")
	}
	if !mailer.IsValidEmail(input.BuyerEmail) || len(input.BuyerEmail) > 120 {
		return nil, errors.New("请输入有效的接收邮箱")
	}
	if len(input.QueryPassword) < 4 || len(input.QueryPassword) > 64 {
		return nil, errors.New("查询密码长度需在 4-64 位之间")
	}

	providerName, err := s.paymentSvc.ResolveProviderForChannel(input.PayChannel)
	if err != nil {
		return nil, err
	}

	isCryptoProvider := providerName == "usdt" || providerName == "binance_pay"
	var provider payment.PaymentProvider
	var usdtCfg *payment.USDTConfig
	var binanceCfg *payment.BinancePayConfig

	if providerName == "usdt" {
		usdtCfg, err = s.paymentSvc.LoadUSDTConfig(ctx, true)
		if err != nil {
			if errors.Is(err, payment.ErrProviderDisabled) {
				return nil, errors.New("所选支付渠道未启用")
			}
			return nil, fmt.Errorf("支付渠道初始化失败: %w", err)
		}
		if input.PayChannel == "usdt_trc20" && (!usdtCfg.EnableTRC20 || usdtCfg.TRC20Address == "") {
			return nil, errors.New("USDT TRC20 通道未启用或未配置收款地址")
		}
		if input.PayChannel == "usdt_bep20" && (!usdtCfg.EnableBEP20 || usdtCfg.BEP20Address == "") {
			return nil, errors.New("USDT BEP20 通道未启用或未配置收款地址")
		}
	} else if providerName == "binance_pay" {
		binanceCfg, err = s.paymentSvc.LoadBinancePayConfig(ctx, true)
		if err != nil {
			if errors.Is(err, payment.ErrProviderDisabled) {
				return nil, errors.New("所选支付渠道未启用")
			}
			return nil, fmt.Errorf("支付渠道初始化失败: %w", err)
		}
		if binanceCfg.BinanceUID == "" || binanceCfg.APIKey == "" || binanceCfg.APISecret == "" {
			return nil, errors.New("币安站内转账未配置完整")
		}
	} else {
		provider, err = s.paymentSvc.BuildProvider(ctx, providerName, true)
		if err != nil {
			if errors.Is(err, payment.ErrProviderDisabled) {
				return nil, errors.New("所选支付渠道未启用")
			}
			return nil, fmt.Errorf("支付渠道初始化失败: %w", err)
		}
	}

	sku, prod, err := s.repo.GetSKUWithProduct(ctx, input.SKUID)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, errors.New("商品规格不存在")
		}
		return nil, err
	}
	if !sku.IsActive || !prod.IsActive || !prod.CategoryActive {
		return nil, errors.New("该商品已下架")
	}
	if input.Quantity > sku.MaxPerOrder {
		return nil, fmt.Errorf("单笔订单最多购买 %d 件", sku.MaxPerOrder)
	}
	if prod.DeliveryType != "manual" && sku.Stock < input.Quantity {
		return nil, errors.New("库存不足，请减少购买数量或稍后再试")
	}

	var buyerNoteCiphertext string
	if prod.DeliveryType == "manual" {
		if input.BuyerNote == "" {
			return nil, errors.New("请填写发货所需的预留信息")
		}
		if len([]rune(input.BuyerNote)) > 500 {
			return nil, errors.New("预留信息不能超过 500 字")
		}
		ct, err := s.cipher.Encrypt(input.BuyerNote)
		if err != nil {
			return nil, fmt.Errorf("加密预留信息失败: %w", err)
		}
		buyerNoteCiphertext = ct
	}

	orderNo, err := security.GenerateOrderNo()
	if err != nil {
		return nil, fmt.Errorf("生成订单号失败: %w", err)
	}
	pwdHash, err := security.HashPassword(input.QueryPassword)
	if err != nil {
		return nil, fmt.Errorf("加密查询密码失败: %w", err)
	}
	pwdCiphertext, err := s.cipher.Encrypt(input.QueryPassword)
	if err != nil {
		return nil, fmt.Errorf("加密查询密码失败: %w", err)
	}

	subtotalFen := sku.PriceFen * int64(input.Quantity)
	rules := s.paymentSvc.GetChannelRules(ctx, providerName)
	feeFen := CalculateChannelFeeFen(subtotalFen, rules.FeeRatePercent, rules.FeeFixedFen)
	totalFen := subtotalFen + feeFen
	if rules.MinAmountFen > 0 && totalFen < rules.MinAmountFen {
		return nil, fmt.Errorf("该支付方式单笔最低 ¥%s，请调整数量或更换支付方式", payment.FenToYuan(rules.MinAmountFen))
	}
	if rules.MaxAmountFen > 0 && totalFen > rules.MaxAmountFen {
		return nil, fmt.Errorf("该支付方式单笔最高限额 ¥%s，请调整数量或更换支付方式", payment.FenToYuan(rules.MaxAmountFen))
	}
	expiresAt := time.Now().Add(time.Duration(s.cfg.OrderExpireMin) * time.Minute)

	var cryptoAmount, cryptoCurrency, cryptoNetwork, cryptoAddress, binanceUID, binanceQRImage string
	var baseMicroUSDT int64
	if providerName == "usdt" {
		baseMicro, err := payment.CNYFenToBaseMicroUSDT(totalFen, usdtCfg.CNYRate)
		if err != nil {
			return nil, fmt.Errorf("USDT 汇率换算失败: %w", err)
		}
		baseMicroUSDT = baseMicro
		cryptoCurrency = "USDT"
		if input.PayChannel == "usdt_bep20" {
			cryptoNetwork = "BEP20"
			cryptoAddress = usdtCfg.BEP20Address
		} else {
			cryptoNetwork = "TRC20"
			cryptoAddress = usdtCfg.TRC20Address
		}
	} else if providerName == "binance_pay" {
		baseMicro, err := payment.CNYFenToBaseMicroUSDT(totalFen, binanceCfg.CNYRate)
		if err != nil {
			return nil, fmt.Errorf("币安 USDT 汇率换算失败: %w", err)
		}
		baseMicroUSDT = baseMicro
		cryptoCurrency = "USDT"
		cryptoNetwork = "BINANCE_PAY"
		cryptoAddress = binanceCfg.BinanceUID
		binanceUID = binanceCfg.BinanceUID
		binanceQRImage = binanceCfg.QRImage
	}

	order := &repository.Order{
		OrderNo:            orderNo,
		ProductID:          prod.ID,
		SKUID:              sku.ID,
		ProductName:        prod.Name,
		SKUName:            sku.Name,
		Quantity:           input.Quantity,
		UnitPriceFen:       sku.PriceFen,
		FeeAmountFen:       feeFen,
		TotalAmountFen:     totalFen,
		BuyerEmail:         input.BuyerEmail,
		QueryPwdHash:       pwdHash,
		QueryPwdCiphertext: pwdCiphertext,
		PayChannel:         input.PayChannel,
		PayProvider:        providerName,
		CryptoCurrency:     cryptoCurrency,
		CryptoNetwork:      cryptoNetwork,
		CryptoAddress:      cryptoAddress,
		DeliveryType:        prod.DeliveryType,
		BuyerNoteCiphertext: buyerNoteCiphertext,
		Status:              "pending",
		ClientIP:           clientIP,
		ExpiresAt:          expiresAt,
	}
	if isCryptoProvider {
		if err := s.repo.CreateCryptoOrderAtomic(ctx, order, baseMicroUSDT); err != nil {
			return nil, fmt.Errorf("创建订单失败: %w", err)
		}
		cryptoAmount = order.CryptoAmount
	} else {
		if err := s.repo.CreateOrder(ctx, order); err != nil {
			return nil, fmt.Errorf("创建订单失败: %w", err)
		}
	}

	var payMode, qrCode, payURL string
	if isCryptoProvider {
		if providerName == "binance_pay" {
			payMode = "binance"
		} else {
			payMode = "crypto"
		}
	} else {
		notifyURL := fmt.Sprintf("%s/api/v1/payments/notify/%s", s.cfg.BaseURL, providerName)
		returnURL := fmt.Sprintf("%s/api/v1/payments/return/%s", s.cfg.BaseURL, providerName)
		subject := fmt.Sprintf("%s x%d", prod.Name, input.Quantity)
		if strings.TrimSpace(sku.Name) != "" {
			subject = fmt.Sprintf("%s - %s x%d", prod.Name, sku.Name, input.Quantity)
		}

		payRes, err := provider.CreatePayment(ctx, payment.CreatePaymentRequest{
			OrderNo:    orderNo,
			Subject:    subject,
			AmountFen:  totalFen,
			PayChannel: input.PayChannel,
			ClientIP:   clientIP,
			NotifyURL:  notifyURL,
			ReturnURL:  returnURL,
			ExpireMin:  s.cfg.OrderExpireMin,
		})
		if err != nil {
			_ = s.repo.ClosePendingOrder(ctx, orderNo)
			return nil, fmt.Errorf("发起支付失败: %w", err)
		}

		if err := s.repo.UpdateOrderPaymentInfo(ctx, orderNo, payRes.TradeNo, payRes.PayURL, payRes.QRCode); err != nil {
			return nil, err
		}
		payMode = payRes.PayMode
		qrCode = payRes.QRCode
		payURL = payRes.PayURL
	}

	deliveryToken := security.SignDeliveryToken(s.cfg.SessionSecret, orderNo, s.cfg.DeliveryTokenTTL)

	return &CreateOrderResult{
		OrderNo:        orderNo,
		DeliveryToken:  deliveryToken,
		Status:         order.Status,
		ProductName:    order.ProductName,
		SKUName:        order.SKUName,
		Quantity:       order.Quantity,
		UnitPriceFen:   order.UnitPriceFen,
		FeeAmountFen:   order.FeeAmountFen,
		TotalAmountFen: order.TotalAmountFen,
		PayChannel:     order.PayChannel,
		PayMode:        payMode,
		QRCode:         qrCode,
		PayURL:         payURL,
		CryptoAmount:   cryptoAmount,
		CryptoCurrency: cryptoCurrency,
		CryptoNetwork:  cryptoNetwork,
		CryptoAddress:  cryptoAddress,
		BinanceUID:     binanceUID,
		BinanceQRImage: binanceQRImage,
		ExpiresAt:      order.ExpiresAt,
	}, nil
}

// GetOrderStatus polls order status, triggers active QueryPayment compensation if pending,
// and returns decrypted cards ONLY if status == "delivered" AND delivery_token is valid for order_no.
func (s *OrderService) GetOrderStatus(ctx context.Context, orderNo, token string) (*OrderStatusResult, error) {
	order, err := s.repo.GetOrderByNo(ctx, orderNo)
	if err != nil {
		return nil, err
	}

	// Active query compensation when pending (throttled per order_no to protect upstream gateway rate limits)
	if order.Status == "pending" && order.PayProvider != "mock" && s.shouldRunActiveQuery(order.OrderNo) {
		if order.PayProvider == "usdt" || order.PayProvider == "binance_pay" {
			if updated := s.checkAndFulfillCryptoOrder(ctx, order); updated != nil {
				order = updated
			}
		} else if provider, err := s.paymentSvc.BuildProvider(ctx, order.PayProvider, false); err == nil {
			qCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			qRes, qErr := provider.QueryPayment(qCtx, order.OrderNo)
			cancel()
			if qErr == nil && qRes != nil && qRes.Paid {
				if fRes, fErr := s.fulfillAndNotify(ctx, order.OrderNo, qRes.TradeNo, qRes.PaidAmountFen, false); fErr == nil && fRes != nil {
					order = fRes.Order
				}
			}
		}
	}

	// Mark expired locally if past expires_at and still pending
	if order.Status == "pending" && time.Now().After(order.ExpiresAt) {
		_, _ = s.repo.ExpireStaleOrders(ctx)
		if refreshed, err := s.repo.GetOrderByNo(ctx, orderNo); err == nil {
			order = refreshed
		}
	}

	var binanceUID, binanceQRImage string
	if order.PayProvider == "binance_pay" {
		binanceUID = order.CryptoAddress
		if bc, err := s.paymentSvc.LoadBinancePayConfig(ctx, false); err == nil && bc != nil {
			if binanceUID == "" {
				binanceUID = bc.BinanceUID
			}
			binanceQRImage = bc.QRImage
		}
	}

	res := &OrderStatusResult{
		OrderNo:        order.OrderNo,
		Status:         order.Status,
		ProductName:    order.ProductName,
		SKUName:        order.SKUName,
		Quantity:       order.Quantity,
		UnitPriceFen:   order.UnitPriceFen,
		FeeAmountFen:   order.FeeAmountFen,
		TotalAmountFen: order.TotalAmountFen,
		PayChannel:     order.PayChannel,
		PayURL:         order.PayURL,
		QRCode:         order.QRCode,
		CryptoAmount:   order.CryptoAmount,
		CryptoCurrency: order.CryptoCurrency,
		CryptoNetwork:  order.CryptoNetwork,
		CryptoAddress:  order.CryptoAddress,
		BinanceUID:     binanceUID,
		BinanceQRImage: binanceQRImage,
		PaidAt:         order.PaidAt,
		DeliveredAt:    order.DeliveredAt,
		ExpiresAt:      order.ExpiresAt,
		CreatedAt:      order.CreatedAt,
		DeliveryType:   repository.NormalizeDeliveryType(order.DeliveryType),
	}

	hasValidToken := security.VerifyDeliveryToken(s.cfg.SessionSecret, order.OrderNo, token)
	res.TokenValid = hasValidToken
	if hasValidToken && strings.TrimSpace(order.BuyerNoteCiphertext) != "" {
		if plain, decErr := s.cipher.Decrypt(order.BuyerNoteCiphertext); decErr == nil {
			res.BuyerNote = plain
		}
	}
	if hasValidToken && order.DeliveryType == "manual" && (order.Status == "paid" || order.Status == "delivered") {
		if note, err := s.repo.GetProductManualPaidNote(ctx, order.ProductID); err == nil && note != "" {
			res.ManualPaidNote = note
		}
	}

	// Strictly require valid delivery token bound to order_no before exposing cards, manual delivery content, or delivery_note
	if order.Status == "delivered" && hasValidToken {
		cards, err := s.decryptOrderCards(ctx, order.OrderNo)
		if err != nil {
			return nil, err
		}
		res.Cards = cards
		if strings.TrimSpace(order.DeliveryContentCiphertext) != "" {
			if plain, decErr := s.cipher.Decrypt(order.DeliveryContentCiphertext); decErr == nil {
				res.DeliveryContent = plain
			}
		}
		if order.DeliveryType != "manual" {
			if note, err := s.repo.GetProductDeliveryNote(ctx, order.ProductID); err == nil && note != "" {
				res.DeliveryNote = note
			}
		}
	}

	return res, nil
}

// QueryOrders performs two-factor lookup: (order_no + query_password) OR (buyer_email + query_password).
func (s *OrderService) QueryOrders(ctx context.Context, input QueryOrdersInput) ([]OrderStatusResult, error) {
	input.OrderNo = strings.TrimSpace(input.OrderNo)
	input.BuyerEmail = strings.TrimSpace(input.BuyerEmail)
	input.QueryPassword = strings.TrimSpace(input.QueryPassword)

	if input.QueryPassword == "" {
		return nil, errors.New("请输入查询密码")
	}
	if input.OrderNo == "" && input.BuyerEmail == "" {
		return nil, errors.New("请输入订单号或下单邮箱")
	}

	var candidates []repository.Order
	if input.OrderNo != "" {
		o, err := s.repo.GetOrderByNo(ctx, input.OrderNo)
		if err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return nil, errors.New("订单不存在或查询密码错误")
			}
			return nil, err
		}
		candidates = []repository.Order{*o}
	} else {
		list, err := s.repo.ListOrdersByEmail(ctx, input.BuyerEmail)
		if err != nil {
			return nil, err
		}
		candidates = list
	}

	matched := make([]OrderStatusResult, 0)
	for _, o := range candidates {
		if !security.VerifyPassword(o.QueryPwdHash, input.QueryPassword) {
			continue
		}
		item := OrderStatusResult{
			OrderNo:        o.OrderNo,
			Status:         o.Status,
			ProductName:    o.ProductName,
			SKUName:        o.SKUName,
			Quantity:       o.Quantity,
			UnitPriceFen:   o.UnitPriceFen,
			FeeAmountFen:   o.FeeAmountFen,
			TotalAmountFen: o.TotalAmountFen,
			PayChannel:     o.PayChannel,
			PaidAt:         o.PaidAt,
			DeliveredAt:    o.DeliveredAt,
			ExpiresAt:      o.ExpiresAt,
			CreatedAt:      o.CreatedAt,
			DeliveryType:   repository.NormalizeDeliveryType(o.DeliveryType),
			DeliveryToken:  security.SignDeliveryToken(s.cfg.SessionSecret, o.OrderNo, s.cfg.DeliveryTokenTTL),
			TokenValid:     true,
		}
		if strings.TrimSpace(o.BuyerNoteCiphertext) != "" {
			if plain, decErr := s.cipher.Decrypt(o.BuyerNoteCiphertext); decErr == nil {
				item.BuyerNote = plain
			}
		}
		if o.DeliveryType == "manual" && (o.Status == "paid" || o.Status == "delivered") {
			if note, err := s.repo.GetProductManualPaidNote(ctx, o.ProductID); err == nil && note != "" {
				item.ManualPaidNote = note
			}
		}
		if o.Status == "delivered" {
			cards, err := s.decryptOrderCards(ctx, o.OrderNo)
			if err != nil {
				return nil, err
			}
			item.Cards = cards
			if strings.TrimSpace(o.DeliveryContentCiphertext) != "" {
				if plain, decErr := s.cipher.Decrypt(o.DeliveryContentCiphertext); decErr == nil {
					item.DeliveryContent = plain
				}
			}
			if o.DeliveryType != "manual" {
				if note, err := s.repo.GetProductDeliveryNote(ctx, o.ProductID); err == nil && note != "" {
					item.DeliveryNote = note
				}
			}
		}
		matched = append(matched, item)
	}

	if len(matched) == 0 {
		return nil, errors.New("未找到匹配订单或查询密码错误")
	}
	return matched, nil
}

// HandleMockPay completes a mock order when FAKA_ENABLE_MOCK_PAY=true and mock config is enabled.
func (s *OrderService) HandleMockPay(ctx context.Context, orderNo, token string) (*OrderStatusResult, error) {
	if !s.cfg.EnableMockPay {
		return nil, payment.ErrProviderDisabled
	}
	if _, err := s.paymentSvc.BuildProvider(ctx, "mock", true); err != nil {
		return nil, payment.ErrProviderDisabled
	}
	if !security.VerifyDeliveryToken(s.cfg.SessionSecret, orderNo, token) {
		return nil, errors.New("支付凭证无效或已过期")
	}
	order, err := s.repo.GetOrderByNo(ctx, orderNo)
	if err != nil {
		return nil, errors.New("订单不存在")
	}
	if order.PayProvider != "mock" {
		return nil, errors.New("该订单非模拟支付渠道")
	}

	if _, err := s.fulfillAndNotify(ctx, order.OrderNo, "MOCK-"+order.OrderNo, order.TotalAmountFen, false); err != nil {
		return nil, err
	}
	return s.GetOrderStatus(ctx, order.OrderNo, token)
}

// HandlePaymentNotify verifies an async server-to-server payment callback and atomically fulfills the order.
func (s *OrderService) HandlePaymentNotify(ctx context.Context, providerName string, r *http.Request, clientIP string) (*payment.NotifyResult, error) {
	provider, err := s.paymentSvc.BuildProvider(ctx, providerName, false)
	if err != nil {
		_ = s.repo.InsertAuditLog(ctx, "payment-callback", "payment_verify_failed", providerName,
			fmt.Sprintf("provider init failed: %v", err), clientIP)
		return nil, err
	}

	notifyRes, err := provider.VerifyNotify(ctx, r)
	if err != nil {
		_ = s.repo.InsertAuditLog(ctx, "payment-callback", "payment_verify_failed", providerName,
			fmt.Sprintf("verify failed: %v", err), clientIP)
		return nil, err
	}

	if _, err := s.fulfillAndNotify(ctx, notifyRes.OrderNo, notifyRes.TradeNo, notifyRes.PaidAmountFen, false); err != nil {
		_ = s.repo.InsertAuditLog(ctx, "payment-callback", "payment_verify_failed", notifyRes.OrderNo,
			fmt.Sprintf("fulfill failed: %v", err), clientIP)
		return nil, err
	}
	return notifyRes, nil
}

// SignOrderDeliveryToken issues a short-lived delivery token for an order (e.g. after verified sync return).
func (s *OrderService) SignOrderDeliveryToken(orderNo string) string {
	return security.SignDeliveryToken(s.cfg.SessionSecret, orderNo, s.cfg.DeliveryTokenTTL)
}

// AdminManualDeliver manually fulfills an order and logs the audit trail.
// For manual-delivery orders, it marks the order delivered with optional encrypted delivery content without touching card_keys.
func (s *OrderService) AdminManualDeliver(ctx context.Context, orderNo, actor, ip string, deliveryContent ...string) (*repository.FulfillResult, error) {
	order, err := s.repo.GetOrderByNo(ctx, orderNo)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, errors.New("订单不存在")
		}
		return nil, err
	}

	if order.DeliveryType == "manual" {
		plainContent := ""
		if len(deliveryContent) > 0 {
			plainContent = strings.TrimSpace(deliveryContent[0])
		}
		var contentCT string
		if plainContent != "" {
			ct, err := s.cipher.Encrypt(plainContent)
			if err != nil {
				return nil, fmt.Errorf("加密发货内容失败: %w", err)
			}
			contentCT = ct
		}
		fRes, err := s.repo.DeliverManualOrderAtomic(ctx, orderNo, contentCT)
		if err != nil {
			if errors.Is(err, repository.ErrOrderNotPayable) {
				return nil, errors.New("当前订单状态不支持手动发货")
			}
			return nil, err
		}
		if !fRes.AlreadyDelivered {
			o := fRes.Order
			deliveredAt := time.Now()
			if o.DeliveredAt != nil {
				deliveredAt = *o.DeliveredAt
			}
			s.notifier.OnCardDelivered(ctx, events.CardDeliveredEvent{
				OrderNo:     o.OrderNo,
				ProductName: o.ProductName,
				SKUName:     o.SKUName,
				Quantity:    o.Quantity,
				BuyerEmail:  o.BuyerEmail,
				DeliveredAt: deliveredAt,
			})
			if s.emailSvc != nil {
				manualNote, _ := s.repo.GetProductManualPaidNote(ctx, o.ProductID)
				s.emailSvc.SendOrderDeliveryAsync(o, nil, manualNote, plainContent)
			}
		}
		_ = s.repo.InsertAuditLog(ctx, actor, "order_manual_deliver", orderNo,
			fmt.Sprintf("delivery_type=manual status=%s qty=%d has_content=%v", fRes.Order.Status, fRes.Order.Quantity, plainContent != ""), ip)
		return fRes, nil
	}

	fRes, err := s.fulfillAndNotify(ctx, orderNo, "", 0, true)
	if err != nil {
		if errors.Is(err, repository.ErrInsufficientStock) {
			return nil, errors.New("当前规格可用卡密库存不足，请先补货后再执行手动发卡")
		}
		if errors.Is(err, repository.ErrOrderNotPayable) {
			return nil, errors.New("当前订单状态不支持手动补单")
		}
		if errors.Is(err, repository.ErrNotFound) {
			return nil, errors.New("订单不存在")
		}
		return nil, err
	}
	if fRes.InsufficientStock {
		return fRes, errors.New("当前规格可用卡密库存不足，请先补货后再执行手动发卡")
	}
	_ = s.repo.InsertAuditLog(ctx, actor, "order_manual_deliver", orderNo,
		fmt.Sprintf("status=%s qty=%d", fRes.Order.Status, fRes.Order.Quantity), ip)
	return fRes, nil
}

func (s *OrderService) fulfillAndNotify(ctx context.Context, orderNo, tradeNo string, paidAmountFen int64, skipAmountCheck bool) (*repository.FulfillResult, error) {
	res, err := s.repo.FulfillOrderAtomic(ctx, orderNo, tradeNo, paidAmountFen, skipAmountCheck)
	if err != nil {
		return nil, err
	}
	if res.AlreadyDelivered {
		return res, nil
	}

	o := res.Order
	if !res.AlreadyPaid {
		paidAt := time.Now()
		if o.PaidAt != nil {
			paidAt = *o.PaidAt
		}
		s.notifier.OnOrderPaid(ctx, events.OrderPaidEvent{
			OrderNo:        o.OrderNo,
			ProductName:    o.ProductName,
			SKUName:        o.SKUName,
			Quantity:       o.Quantity,
			TotalAmountFen: o.TotalAmountFen,
			PayChannel:     o.PayChannel,
			BuyerEmail:     o.BuyerEmail,
			PaidAt:         paidAt,
		})
	}

	if !res.InsufficientStock && o.Status == "delivered" {
		deliveredAt := time.Now()
		if o.DeliveredAt != nil {
			deliveredAt = *o.DeliveredAt
		}
		s.notifier.OnCardDelivered(ctx, events.CardDeliveredEvent{
			OrderNo:     o.OrderNo,
			ProductName: o.ProductName,
			SKUName:     o.SKUName,
			Quantity:    o.Quantity,
			BuyerEmail:  o.BuyerEmail,
			DeliveredAt: deliveredAt,
		})
		if s.emailSvc != nil {
			if cards, err := s.decryptOrderCards(ctx, o.OrderNo); err == nil && len(cards) > 0 {
				deliveryNote, _ := s.repo.GetProductDeliveryNote(ctx, o.ProductID)
				s.emailSvc.SendOrderDeliveryAsync(o, cards, deliveryNote)
			}
		}
	}

	if o.DeliveryType != "manual" && (res.InsufficientStock || res.RemainingStock <= res.LowStockThreshold) {
		s.notifier.OnLowStock(ctx, events.LowStockEvent{
			SKUID:       o.SKUID,
			ProductName: o.ProductName,
			SKUName:     o.SKUName,
			Remaining:   res.RemainingStock,
			Threshold:   res.LowStockThreshold,
		})
	}

	return res, nil
}

func (s *OrderService) decryptOrderCards(ctx context.Context, orderNo string) ([]string, error) {
	rows, err := s.repo.GetCardsByOrderNo(ctx, orderNo)
	if err != nil {
		return nil, err
	}
	cards := make([]string, 0, len(rows))
	for _, ck := range rows {
		plain, err := s.cipher.Decrypt(ck.Ciphertext)
		if err != nil {
			return nil, fmt.Errorf("decrypt card: %w", err)
		}
		cards = append(cards, plain)
	}
	return cards, nil
}

// PollPendingCryptoOrders checks all non-expired pending USDT & Binance Pay orders in the background
// so paid orders auto-deliver and email cards even if the buyer closes the tab.
func (s *OrderService) PollPendingCryptoOrders(ctx context.Context) {
	orders, err := s.repo.ListPendingCryptoOrders(ctx)
	if err != nil || len(orders) == 0 {
		return
	}
	for i := range orders {
		s.checkAndFulfillCryptoOrder(ctx, &orders[i])
	}
}

func (s *OrderService) checkAndFulfillCryptoOrder(ctx context.Context, order *repository.Order) *repository.Order {
	if order == nil || order.Status != "pending" || order.CryptoAmount == "" {
		return nil
	}

	qCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	var paid bool
	var txID string
	var err error

	usedTradeNos, _ := s.repo.ListUsedTradeNos(qCtx, order.PayProvider)

	switch order.PayProvider {
	case "usdt":
		uc, loadErr := s.paymentSvc.LoadUSDTConfig(qCtx, false)
		if loadErr != nil || uc == nil {
			return nil
		}
		if order.CryptoNetwork == "BEP20" {
			paid, txID, err = payment.QueryBEP20(qCtx, order.CryptoAddress, order.CryptoAmount, order.CreatedAt, uc.BSCScanAPIKey, usedTradeNos)
		} else {
			paid, txID, err = payment.QueryTRC20(qCtx, order.CryptoAddress, order.CryptoAmount, order.CreatedAt, uc.TronGridAPIKey, usedTradeNos)
		}
	case "binance_pay":
		bc, loadErr := s.paymentSvc.LoadBinancePayConfig(qCtx, false)
		if loadErr != nil || bc == nil {
			return nil
		}
		paid, txID, err = payment.QueryBinancePayTransactions(qCtx, bc.APIBaseURL, bc.APIKey, bc.APISecret, order.OrderNo, order.CryptoAmount, order.CreatedAt, usedTradeNos)
	default:
		return nil
	}

	if err != nil || !paid {
		return nil
	}
	fRes, fErr := s.fulfillAndNotify(ctx, order.OrderNo, txID, order.TotalAmountFen, false)
	if fErr != nil || fRes == nil {
		return nil
	}
	return fRes.Order
}
