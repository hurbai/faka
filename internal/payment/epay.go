package payment

import (
	"context"
	"crypto/md5"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

type EpayConfig struct {
	GatewayURL   string   `json:"gateway_url"`
	PID          string   `json:"pid"`
	Mode         string   `json:"mode"`     // redirect | mapi
	Channels     []string `json:"channels"` // alipay, wxpay, qqpay
	NotifyURL    string   `json:"notify_url"`
	ReturnURL    string   `json:"return_url"`
	MerchantKey  string   `json:"-"`
}

type EpayProvider struct {
	cfg        EpayConfig
	httpClient *http.Client
}

func NewEpayProvider(cfg EpayConfig) (*EpayProvider, error) {
	cfg.GatewayURL = strings.TrimRight(strings.TrimSpace(cfg.GatewayURL), "/")
	cfg.PID = strings.TrimSpace(cfg.PID)
	cfg.MerchantKey = strings.TrimSpace(cfg.MerchantKey)
	if cfg.GatewayURL == "" {
		return nil, errors.New("epay: gateway_url is required")
	}
	lowerGW := strings.ToLower(cfg.GatewayURL)
	if !strings.HasPrefix(lowerGW, "https://") && !strings.HasPrefix(lowerGW, "http://") {
		return nil, errors.New("epay: gateway_url must start with http:// or https://")
	}
	if cfg.PID == "" {
		return nil, errors.New("epay: pid is required")
	}
	if cfg.MerchantKey == "" {
		return nil, errors.New("epay: merchant_key is required")
	}
	if cfg.Mode == "" {
		cfg.Mode = "redirect"
	}
	return &EpayProvider{
		cfg:        cfg,
		httpClient: &http.Client{Timeout: 15 * time.Second},
	}, nil
}

func (p *EpayProvider) Name() string {
	return "epay"
}

func mapEpayChannel(payChannel string) string {
	switch payChannel {
	case "epay_alipay", "alipay":
		return "alipay"
	case "epay_wxpay", "wxpay":
		return "wxpay"
	case "epay_qqpay", "qqpay":
		return "qqpay"
	default:
		return "alipay"
	}
}

func (p *EpayProvider) CreatePayment(ctx context.Context, req CreatePaymentRequest) (*CreatePaymentResult, error) {
	notifyURL := strings.TrimSpace(p.cfg.NotifyURL)
	if notifyURL == "" {
		notifyURL = req.NotifyURL
	}
	returnURL := strings.TrimSpace(p.cfg.ReturnURL)
	if returnURL == "" {
		returnURL = req.ReturnURL
	}

	epayType := mapEpayChannel(req.PayChannel)
	if len(p.cfg.Channels) > 0 {
		allowed := false
		for _, ch := range p.cfg.Channels {
			if strings.EqualFold(strings.TrimSpace(ch), epayType) {
				allowed = true
				break
			}
		}
		if !allowed {
			return nil, ErrProviderDisabled
		}
	}
	params := map[string]string{
		"pid":          p.cfg.PID,
		"type":         epayType,
		"out_trade_no": req.OrderNo,
		"notify_url":   notifyURL,
		"return_url":   returnURL,
		"name":         req.Subject,
		"money":        FenToYuan(req.AmountFen),
	}

	if strings.EqualFold(p.cfg.Mode, "mapi") {
		if req.ClientIP != "" {
			params["clientip"] = req.ClientIP
		} else {
			params["clientip"] = "127.0.0.1"
		}
		params["device"] = "pc"
		params["sign"] = SignEpayMD5(params, p.cfg.MerchantKey)
		params["sign_type"] = "MD5"

		form := url.Values{}
		for k, v := range params {
			form.Set(k, v)
		}
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.cfg.GatewayURL+"/mapi.php", strings.NewReader(form.Encode()))
		if err != nil {
			return nil, err
		}
		httpReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		resp, err := p.httpClient.Do(httpReq)
		if err != nil {
			return nil, fmt.Errorf("epay mapi request: %w", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("epay mapi gateway status %d", resp.StatusCode)
		}
		body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		if err != nil {
			return nil, err
		}
		var mapiResp struct {
			Code    int    `json:"code"`
			Msg     string `json:"msg"`
			TradeNo string `json:"trade_no"`
			PayURL  string `json:"payurl"`
			QRCode  string `json:"qrcode"`
		}
		if err := json.Unmarshal(body, &mapiResp); err != nil {
			return nil, fmt.Errorf("epay mapi parse: %w", err)
		}
		if mapiResp.Code != 1 {
			return nil, fmt.Errorf("epay mapi failed: %s", mapiResp.Msg)
		}
		mode := "redirect"
		if mapiResp.QRCode != "" && mapiResp.PayURL == "" {
			mode = "qrcode"
		}
		if mapiResp.PayURL != "" {
			lowerPay := strings.ToLower(strings.TrimSpace(mapiResp.PayURL))
			if !strings.HasPrefix(lowerPay, "https://") && !strings.HasPrefix(lowerPay, "http://") {
				return nil, errors.New("epay mapi returned invalid payurl scheme")
			}
		}
		return &CreatePaymentResult{
			PayMode: mode,
			PayURL:  mapiResp.PayURL,
			QRCode:  mapiResp.QRCode,
			TradeNo: mapiResp.TradeNo,
		}, nil
	}

	// Default: submit.php redirect URL
	params["sign"] = SignEpayMD5(params, p.cfg.MerchantKey)
	params["sign_type"] = "MD5"

	q := url.Values{}
	for k, v := range params {
		if v != "" {
			q.Set(k, v)
		}
	}
	payURL := p.cfg.GatewayURL + "/submit.php?" + q.Encode()
	return &CreatePaymentResult{
		PayMode: "redirect",
		PayURL:  payURL,
	}, nil
}

func (p *EpayProvider) VerifyNotify(_ context.Context, r *http.Request) (*NotifyResult, error) {
	_ = r.ParseForm()
	params := make(map[string]string)
	for k, vals := range r.URL.Query() {
		if len(vals) > 0 {
			params[k] = vals[0]
		}
	}
	for k, vals := range r.PostForm {
		if len(vals) > 0 {
			params[k] = vals[0]
		}
	}
	return p.VerifyNotifyParams(params)
}

// VerifyNotifyParams verifies Epay async notify / sync return parameters.
func (p *EpayProvider) VerifyNotifyParams(params map[string]string) (*NotifyResult, error) {
	sign := strings.ToLower(strings.TrimSpace(params["sign"]))
	if sign == "" {
		return nil, errors.New("missing sign")
	}
	expected := SignEpayMD5(params, p.cfg.MerchantKey)
	if subtle.ConstantTimeCompare([]byte(sign), []byte(expected)) != 1 {
		return nil, errors.New("invalid signature")
	}

	if strings.TrimSpace(params["pid"]) != p.cfg.PID {
		return nil, fmt.Errorf("pid mismatch: got %q", params["pid"])
	}

	tradeStatus := strings.TrimSpace(params["trade_status"])
	if tradeStatus != "TRADE_SUCCESS" {
		return nil, fmt.Errorf("trade_status is not TRADE_SUCCESS: %q", tradeStatus)
	}

	orderNo := strings.TrimSpace(params["out_trade_no"])
	if orderNo == "" {
		return nil, errors.New("missing out_trade_no")
	}

	amountFen, err := YuanToFen(params["money"])
	if err != nil {
		return nil, fmt.Errorf("invalid money: %w", err)
	}

	return &NotifyResult{
		OrderNo:       orderNo,
		TradeNo:       strings.TrimSpace(params["trade_no"]),
		PaidAmountFen: amountFen,
		RawStatus:     tradeStatus,
	}, nil
}

func (p *EpayProvider) QueryPayment(ctx context.Context, orderNo string) (*QueryResult, error) {
	q := url.Values{}
	q.Set("act", "order")
	q.Set("pid", p.cfg.PID)
	q.Set("key", p.cfg.MerchantKey)
	q.Set("out_trade_no", orderNo)

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, p.cfg.GatewayURL+"/api.php?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	resp, err := p.httpClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("epay query request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("epay query gateway status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var apiResp struct {
		Code       int    `json:"code"`
		Msg        string `json:"msg"`
		TradeNo    string `json:"trade_no"`
		OutTradeNo string `json:"out_trade_no"`
		Money      string `json:"money"`
		Status     int    `json:"status"`
	}
	if err := json.Unmarshal(body, &apiResp); err != nil {
		return nil, fmt.Errorf("epay query parse: %w", err)
	}
	if apiResp.Code != 1 || apiResp.Status != 1 {
		return &QueryResult{Paid: false, OrderNo: orderNo, RawStatus: fmt.Sprintf("code=%d,status=%d", apiResp.Code, apiResp.Status)}, nil
	}
	if outNo := strings.TrimSpace(apiResp.OutTradeNo); outNo != "" && outNo != orderNo {
		return nil, fmt.Errorf("epay query out_trade_no mismatch: got %q", outNo)
	}
	amountFen, err := YuanToFen(apiResp.Money)
	if err != nil {
		return nil, fmt.Errorf("epay query invalid money: %w", err)
	}
	return &QueryResult{
		Paid:          true,
		OrderNo:       apiResp.OutTradeNo,
		TradeNo:       apiResp.TradeNo,
		PaidAmountFen: amountFen,
		RawStatus:     "TRADE_SUCCESS",
	}, nil
}

// SignEpayMD5 computes the standard Epay MD5 signature:
// ASCII-sorted non-empty params (excluding sign & sign_type) joined by '&', appended with merchantKey, lowercase MD5.
func SignEpayMD5(params map[string]string, merchantKey string) string {
	keys := make([]string, 0, len(params))
	for k, v := range params {
		if k == "sign" || k == "sign_type" || v == "" {
			continue
		}
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	for i, k := range keys {
		if i > 0 {
			b.WriteByte('&')
		}
		b.WriteString(k)
		b.WriteByte('=')
		b.WriteString(params[k])
	}
	b.WriteString(merchantKey)
	sum := md5.Sum([]byte(b.String()))
	return hex.EncodeToString(sum[:])
}
