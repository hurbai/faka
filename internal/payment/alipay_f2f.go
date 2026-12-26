package payment

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"
)

const (
	alipayProdGateway    = "https://openapi.alipay.com/gateway.do"
	alipaySandboxGateway = "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
)

type AlipayF2FConfig struct {
	AppID           string `json:"app_id"`
	Sandbox         bool   `json:"sandbox"`
	NotifyURL       string `json:"notify_url"`
	PrivateKey      string `json:"-"`
	AlipayPublicKey string `json:"-"`
}

type AlipayF2FProvider struct {
	cfg        AlipayF2FConfig
	privKey    *rsa.PrivateKey
	pubKey     *rsa.PublicKey
	httpClient *http.Client
	gatewayURL string
}

func NewAlipayF2FProvider(cfg AlipayF2FConfig) (*AlipayF2FProvider, error) {
	if strings.TrimSpace(cfg.AppID) == "" {
		return nil, errors.New("alipay_f2f: app_id is required")
	}
	priv, err := ParseRSAPrivateKey(cfg.PrivateKey)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f: invalid private key: %w", err)
	}
	pub, err := ParseRSAPublicKey(cfg.AlipayPublicKey)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f: invalid alipay public key: %w", err)
	}
	gw := alipayProdGateway
	if cfg.Sandbox {
		gw = alipaySandboxGateway
	}
	return &AlipayF2FProvider{
		cfg:        cfg,
		privKey:    priv,
		pubKey:     pub,
		httpClient: &http.Client{Timeout: 15 * time.Second},
		gatewayURL: gw,
	}, nil
}

func (p *AlipayF2FProvider) Name() string {
	return "alipay_f2f"
}

func (p *AlipayF2FProvider) CreatePayment(ctx context.Context, req CreatePaymentRequest) (*CreatePaymentResult, error) {
	expireMin := req.ExpireMin
	if expireMin <= 0 {
		expireMin = 15
	}
	bizContentMap := map[string]any{
		"out_trade_no":    req.OrderNo,
		"total_amount":    FenToYuan(req.AmountFen),
		"subject":         req.Subject,
		"timeout_express": fmt.Sprintf("%dm", expireMin),
	}
	bizBytes, err := json.Marshal(bizContentMap)
	if err != nil {
		return nil, err
	}

	notifyURL := strings.TrimSpace(p.cfg.NotifyURL)
	if notifyURL == "" {
		notifyURL = req.NotifyURL
	}

	params := map[string]string{
		"app_id":      p.cfg.AppID,
		"method":      "alipay.trade.precreate",
		"format":      "JSON",
		"charset":     "utf-8",
		"sign_type":   "RSA2",
		"timestamp":   time.Now().In(cstLocation()).Format("2006-01-02 15:04:05"),
		"version":     "1.0",
		"biz_content": string(bizBytes),
	}
	if notifyURL != "" {
		params["notify_url"] = notifyURL
	}

	sign, err := SignAlipayRSA2(p.privKey, params)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f sign: %w", err)
	}
	params["sign"] = sign

	bodyBytes, err := p.doGatewayPost(ctx, params)
	if err != nil {
		return nil, err
	}

	var resp struct {
		PrecreateResp struct {
			Code       string `json:"code"`
			Msg        string `json:"msg"`
			SubCode    string `json:"sub_code"`
			SubMsg     string `json:"sub_msg"`
			OutTradeNo string `json:"out_trade_no"`
			QRCode     string `json:"qr_code"`
		} `json:"alipay_trade_precreate_response"`
	}
	if err := json.Unmarshal(bodyBytes, &resp); err != nil {
		return nil, fmt.Errorf("alipay_f2f parse response: %w", err)
	}
	if resp.PrecreateResp.Code != "10000" {
		return nil, fmt.Errorf("alipay_f2f precreate failed: code=%s msg=%s sub_code=%s sub_msg=%s",
			resp.PrecreateResp.Code, resp.PrecreateResp.Msg, resp.PrecreateResp.SubCode, resp.PrecreateResp.SubMsg)
	}
	if resp.PrecreateResp.QRCode == "" {
		return nil, errors.New("alipay_f2f precreate returned empty qr_code")
	}

	return &CreatePaymentResult{
		PayMode: "qrcode",
		QRCode:  resp.PrecreateResp.QRCode,
	}, nil
}

func (p *AlipayF2FProvider) VerifyNotify(_ context.Context, r *http.Request) (*NotifyResult, error) {
	if err := r.ParseForm(); err != nil {
		return nil, fmt.Errorf("parse form: %w", err)
	}
	params := make(map[string]string, len(r.PostForm))
	for k, vals := range r.PostForm {
		if len(vals) > 0 {
			params[k] = vals[0]
		}
	}
	if len(params) == 0 {
		for k, vals := range r.Form {
			if len(vals) > 0 {
				params[k] = vals[0]
			}
		}
	}

	return p.VerifyNotifyParams(params)
}

// VerifyNotifyParams verifies Alipay async notify key-value parameters.
func (p *AlipayF2FProvider) VerifyNotifyParams(params map[string]string) (*NotifyResult, error) {
	sign := params["sign"]
	signType := params["sign_type"]
	if sign == "" {
		return nil, errors.New("missing sign")
	}
	if signType != "" && !strings.EqualFold(signType, "RSA2") {
		return nil, fmt.Errorf("unsupported sign_type: %s", signType)
	}

	if err := VerifyAlipayRSA2(p.pubKey, params, sign); err != nil {
		return nil, fmt.Errorf("invalid signature: %w", err)
	}

	if params["app_id"] != p.cfg.AppID {
		return nil, fmt.Errorf("app_id mismatch: got %q", params["app_id"])
	}

	tradeStatus := params["trade_status"]
	if tradeStatus != "TRADE_SUCCESS" && tradeStatus != "TRADE_FINISHED" {
		return nil, fmt.Errorf("trade_status is not paid: %q", tradeStatus)
	}

	orderNo := strings.TrimSpace(params["out_trade_no"])
	if orderNo == "" {
		return nil, errors.New("missing out_trade_no")
	}

	amountFen, err := YuanToFen(params["total_amount"])
	if err != nil {
		return nil, fmt.Errorf("invalid total_amount: %w", err)
	}

	return &NotifyResult{
		OrderNo:       orderNo,
		TradeNo:       strings.TrimSpace(params["trade_no"]),
		PaidAmountFen: amountFen,
		RawStatus:     tradeStatus,
	}, nil
}

func (p *AlipayF2FProvider) QueryPayment(ctx context.Context, orderNo string) (*QueryResult, error) {
	bizBytes, err := json.Marshal(map[string]string{"out_trade_no": orderNo})
	if err != nil {
		return nil, err
	}

	params := map[string]string{
		"app_id":      p.cfg.AppID,
		"method":      "alipay.trade.query",
		"format":      "JSON",
		"charset":     "utf-8",
		"sign_type":   "RSA2",
		"timestamp":   time.Now().In(cstLocation()).Format("2006-01-02 15:04:05"),
		"version":     "1.0",
		"biz_content": string(bizBytes),
	}

	sign, err := SignAlipayRSA2(p.privKey, params)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f query sign: %w", err)
	}
	params["sign"] = sign

	bodyBytes, err := p.doGatewayPost(ctx, params)
	if err != nil {
		return nil, err
	}

	var resp struct {
		QueryResp struct {
			Code        string `json:"code"`
			Msg         string `json:"msg"`
			SubCode     string `json:"sub_code"`
			SubMsg      string `json:"sub_msg"`
			OutTradeNo  string `json:"out_trade_no"`
			TradeNo     string `json:"trade_no"`
			TradeStatus string `json:"trade_status"`
			TotalAmount string `json:"total_amount"`
		} `json:"alipay_trade_query_response"`
	}
	if err := json.Unmarshal(bodyBytes, &resp); err != nil {
		return nil, fmt.Errorf("alipay_f2f query parse: %w", err)
	}
	if resp.QueryResp.Code != "10000" {
		// ACQ.TRADE_NOT_EXIST means buyer hasn't scanned QR yet -> not paid
		if resp.QueryResp.SubCode == "ACQ.TRADE_NOT_EXIST" {
			return &QueryResult{Paid: false, OrderNo: orderNo, RawStatus: "NOT_EXIST"}, nil
		}
		return nil, fmt.Errorf("alipay_f2f query failed: code=%s sub_code=%s", resp.QueryResp.Code, resp.QueryResp.SubCode)
	}

	if resp.QueryResp.TradeStatus != "TRADE_SUCCESS" && resp.QueryResp.TradeStatus != "TRADE_FINISHED" {
		return &QueryResult{
			Paid:      false,
			OrderNo:   orderNo,
			TradeNo:   resp.QueryResp.TradeNo,
			RawStatus: resp.QueryResp.TradeStatus,
		}, nil
	}
	if outNo := strings.TrimSpace(resp.QueryResp.OutTradeNo); outNo != "" && outNo != orderNo {
		return nil, fmt.Errorf("alipay_f2f query out_trade_no mismatch: got %q", outNo)
	}

	amountFen, err := YuanToFen(resp.QueryResp.TotalAmount)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f query invalid total_amount: %w", err)
	}

	return &QueryResult{
		Paid:          true,
		OrderNo:       resp.QueryResp.OutTradeNo,
		TradeNo:       resp.QueryResp.TradeNo,
		PaidAmountFen: amountFen,
		RawStatus:     resp.QueryResp.TradeStatus,
	}, nil
}

func (p *AlipayF2FProvider) doGatewayPost(ctx context.Context, params map[string]string) ([]byte, error) {
	form := url.Values{}
	for k, v := range params {
		form.Set(k, v)
	}
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, p.gatewayURL, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/x-www-form-urlencoded;charset=utf-8")

	resp, err := p.httpClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("alipay_f2f request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("alipay_f2f gateway status %d", resp.StatusCode)
	}
	return body, nil
}

// BuildAlipaySignContent builds the canonical ASCII-sorted k=v&... string excluding sign (and sign_type when excludeSignType is true).
func BuildAlipaySignContent(params map[string]string, excludeSignType bool) string {
	keys := make([]string, 0, len(params))
	for k, v := range params {
		if k == "sign" || v == "" {
			continue
		}
		if excludeSignType && k == "sign_type" {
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
	return b.String()
}

// SignAlipayRSA2 signs request parameters with RSA2 (SHA256withRSA).
func SignAlipayRSA2(priv *rsa.PrivateKey, params map[string]string) (string, error) {
	content := BuildAlipaySignContent(params, false)
	sum := sha256.Sum256([]byte(content))
	sig, err := rsa.SignPKCS1v15(rand.Reader, priv, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(sig), nil
}

// VerifyAlipayRSA2 verifies an Alipay async notify RSA2 signature.
func VerifyAlipayRSA2(pub *rsa.PublicKey, params map[string]string, signB64 string) error {
	sigBytes, err := base64.StdEncoding.DecodeString(signB64)
	if err != nil {
		return fmt.Errorf("decode sign base64: %w", err)
	}
	content := BuildAlipaySignContent(params, true)
	sum := sha256.Sum256([]byte(content))
	return rsa.VerifyPKCS1v15(pub, crypto.SHA256, sum[:], sigBytes)
}

// ParseRSAPrivateKey parses PKCS#1 or PKCS#8 RSA private keys in PEM or raw base64 format.
func ParseRSAPrivateKey(raw string) (*rsa.PrivateKey, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("empty private key")
	}

	var der []byte
	if block, _ := pem.Decode([]byte(raw)); block != nil {
		der = block.Bytes
	} else {
		cleaned := stripKeyWhitespace(raw)
		decoded, err := base64.StdEncoding.DecodeString(cleaned)
		if err != nil {
			return nil, fmt.Errorf("decode base64 private key: %w", err)
		}
		der = decoded
	}

	if k, err := x509.ParsePKCS1PrivateKey(der); err == nil {
		return k, nil
	}
	if kAny, err := x509.ParsePKCS8PrivateKey(der); err == nil {
		if k, ok := kAny.(*rsa.PrivateKey); ok {
			return k, nil
		}
		return nil, errors.New("pkcs8 key is not RSA")
	}
	return nil, errors.New("unsupported private key format (expected PKCS#1 or PKCS#8 RSA)")
}

// ParseRSAPublicKey parses PKIX or PKCS#1 RSA public keys in PEM or raw base64 format.
func ParseRSAPublicKey(raw string) (*rsa.PublicKey, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("empty public key")
	}

	var der []byte
	if block, _ := pem.Decode([]byte(raw)); block != nil {
		der = block.Bytes
	} else {
		cleaned := stripKeyWhitespace(raw)
		decoded, err := base64.StdEncoding.DecodeString(cleaned)
		if err != nil {
			return nil, fmt.Errorf("decode base64 public key: %w", err)
		}
		der = decoded
	}

	if kAny, err := x509.ParsePKIXPublicKey(der); err == nil {
		if k, ok := kAny.(*rsa.PublicKey); ok {
			return k, nil
		}
		return nil, errors.New("pkix key is not RSA")
	}
	if k, err := x509.ParsePKCS1PublicKey(der); err == nil {
		return k, nil
	}
	return nil, errors.New("unsupported public key format (expected PKIX or PKCS#1 RSA)")
}

func stripKeyWhitespace(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r != ' ' && r != '\n' && r != '\r' && r != '\t' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func cstLocation() *time.Location {
	return time.FixedZone("CST", 8*3600)
}
