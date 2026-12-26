package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"faka/internal/config"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/security"
)

type PaymentChannelDTO struct {
	Code           string  `json:"code"`
	Provider       string  `json:"provider"`
	Name           string  `json:"name"`
	Mode           string  `json:"mode"` // qrcode | redirect | crypto | binance | mock
	IconURL        string  `json:"icon_url,omitempty"`
	FeeRatePercent float64 `json:"fee_rate_percent"`
	FeeFixedFen    int64   `json:"fee_fixed_fen"`
	MinAmountFen   int64   `json:"min_amount_fen"`
	MaxAmountFen   int64   `json:"max_amount_fen"`
}

type ChannelRules struct {
	FeeRatePercent float64
	FeeFixedFen    int64
	MinAmountFen   int64
	MaxAmountFen   int64
}

// CalculateChannelFeeFen computes exact integer channel fee in fen without floating-point drift.
func CalculateChannelFeeFen(subtotalFen int64, feeRatePercent float64, feeFixedFen int64) int64 {
	if subtotalFen <= 0 {
		return 0
	}
	if feeRatePercent < 0 || math.IsNaN(feeRatePercent) || math.IsInf(feeRatePercent, 0) {
		feeRatePercent = 0
	}
	if feeFixedFen < 0 {
		feeFixedFen = 0
	}
	rateBps := int64(math.Round(feeRatePercent * 100))
	pctFee := (subtotalFen*rateBps + 5000) / 10000
	total := pctFee + feeFixedFen
	if total < 0 {
		return 0
	}
	return total
}

type AdminPaymentConfigDTO struct {
	Provider     string          `json:"provider"`
	DisplayName  string          `json:"display_name"`
	Enabled      bool            `json:"enabled"`
	Config       map[string]any  `json:"config"`
	SecretFields map[string]bool `json:"secret_fields"`
	HasSecret    bool            `json:"has_secret"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

type AdminPaymentsResponse struct {
	MockEnvEnabled bool                    `json:"mock_env_enabled"`
	Providers      []AdminPaymentConfigDTO `json:"providers"`
}

type UpdatePaymentConfigInput struct {
	DisplayName string            `json:"display_name"`
	Enabled     bool              `json:"enabled"`
	Config      map[string]any    `json:"config"`
	Secrets     map[string]string `json:"secrets"`
}

type PaymentService struct {
	repo   *repository.Repository
	cipher *security.Cipher
	cfg    *config.Config
}

func NewPaymentService(repo *repository.Repository, cipher *security.Cipher, cfg *config.Config) *PaymentService {
	return &PaymentService{repo: repo, cipher: cipher, cfg: cfg}
}

func (s *PaymentService) ResolveProviderForChannel(payChannel string) (string, error) {
	switch payChannel {
	case "alipay_f2f":
		return "alipay_f2f", nil
	case "epay_alipay", "epay_wxpay", "epay_qqpay":
		return "epay", nil
	case "usdt_trc20", "usdt_bep20":
		return "usdt", nil
	case "binance_c2c":
		return "binance_pay", nil
	case "mock":
		return "mock", nil
	default:
		return "", fmt.Errorf("不支持的支付方式: %s", payChannel)
	}
}

// GetPublicChannels returns the enabled payment channels for the storefront.
func (s *PaymentService) GetPublicChannels(ctx context.Context) ([]PaymentChannelDTO, error) {
	configs, err := s.repo.ListPaymentConfigs(ctx)
	if err != nil {
		return nil, err
	}

	channels := make([]PaymentChannelDTO, 0)
	for _, pc := range configs {
		if !pc.Enabled {
			continue
		}
		rawCfg := make(map[string]any)
		if pc.ConfigJSON != "" {
			_ = json.Unmarshal([]byte(pc.ConfigJSON), &rawCfg)
		}
		iconURL := strings.TrimSpace(asString(rawCfg["icon_url"]))
		rules := extractChannelRules(rawCfg)
		dn := strings.TrimSpace(pc.DisplayName)

		switch pc.Provider {
		case "alipay_f2f":
			secrets, _ := s.decryptSecrets(pc.SecretsCiphertext)
			appID := strings.TrimSpace(asString(rawCfg["app_id"]))
			privKey := strings.TrimSpace(secrets["private_key"])
			pubKey := strings.TrimSpace(secrets["alipay_public_key"])
			if pubKey == "" {
				pubKey = strings.TrimSpace(asString(rawCfg["alipay_public_key"]))
			}
			if appID == "" || privKey == "" || pubKey == "" {
				continue
			}
			if dn == "" {
				dn = "支付宝当面付"
			}
			channels = append(channels, PaymentChannelDTO{
				Code:           "alipay_f2f",
				Provider:       "alipay_f2f",
				Name:           dn,
				Mode:           "qrcode",
				IconURL:        iconURL,
				FeeRatePercent: rules.FeeRatePercent,
				FeeFixedFen:    rules.FeeFixedFen,
				MinAmountFen:   rules.MinAmountFen,
				MaxAmountFen:   rules.MaxAmountFen,
			})
		case "epay":
			secrets, _ := s.decryptSecrets(pc.SecretsCiphertext)
			var ec payment.EpayConfig
			_ = json.Unmarshal([]byte(pc.ConfigJSON), &ec)
			merchantKey := strings.TrimSpace(secrets["merchant_key"])
			if merchantKey == "" {
				merchantKey = strings.TrimSpace(secrets["key"])
			}
			if strings.TrimSpace(ec.GatewayURL) == "" || strings.TrimSpace(ec.PID) == "" || merchantKey == "" {
				continue
			}
			if dn == "" {
				dn = "易支付"
			}
			mode := "redirect"
			if strings.EqualFold(ec.Mode, "mapi") {
				mode = "qrcode"
			}
			chList := ec.Channels
			if len(chList) == 0 {
				chList = []string{"alipay", "wxpay"}
			}
			for _, ch := range chList {
				switch ch {
				case "alipay":
					channels = append(channels, PaymentChannelDTO{
						Code: "epay_alipay", Provider: "epay", Name: dn + " · 支付宝", Mode: mode, IconURL: iconURL,
						FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
					})
				case "wxpay":
					channels = append(channels, PaymentChannelDTO{
						Code: "epay_wxpay", Provider: "epay", Name: dn + " · 微信", Mode: mode, IconURL: iconURL,
						FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
					})
				case "qqpay":
					channels = append(channels, PaymentChannelDTO{
						Code: "epay_qqpay", Provider: "epay", Name: dn + " · QQ", Mode: mode, IconURL: iconURL,
						FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
					})
				}
			}
		case "usdt":
			if dn == "" {
				dn = "USDT"
			}
			uc := parseUSDTConfig(pc.ConfigJSON, nil)
			if uc.EnableTRC20 && uc.TRC20Address != "" {
				channels = append(channels, PaymentChannelDTO{
					Code: "usdt_trc20", Provider: "usdt", Name: dn + " · TRC20", Mode: "crypto", IconURL: iconURL,
					FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
				})
			}
			if uc.EnableBEP20 && uc.BEP20Address != "" {
				channels = append(channels, PaymentChannelDTO{
					Code: "usdt_bep20", Provider: "usdt", Name: dn + " · BEP20", Mode: "crypto", IconURL: iconURL,
					FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
				})
			}
		case "binance_pay":
			if dn == "" {
				dn = "币安站内 · 0手续费"
			}
			secrets, _ := s.decryptSecrets(pc.SecretsCiphertext)
			bc := parseBinancePayConfig(pc.ConfigJSON, secrets)
			if bc.BinanceUID != "" && bc.APIKey != "" && bc.APISecret != "" {
				channels = append(channels, PaymentChannelDTO{
					Code: "binance_c2c", Provider: "binance_pay", Name: dn, Mode: "binance", IconURL: iconURL,
					FeeRatePercent: rules.FeeRatePercent, FeeFixedFen: rules.FeeFixedFen, MinAmountFen: rules.MinAmountFen, MaxAmountFen: rules.MaxAmountFen,
				})
			}
		case "mock":
			if s.cfg.EnableMockPay {
				if dn == "" {
					dn = "测试模拟支付"
				}
				channels = append(channels, PaymentChannelDTO{
					Code:           "mock",
					Provider:       "mock",
					Name:           dn,
					Mode:           "mock",
					IconURL:        iconURL,
					FeeRatePercent: rules.FeeRatePercent,
					FeeFixedFen:    rules.FeeFixedFen,
					MinAmountFen:   rules.MinAmountFen,
					MaxAmountFen:   rules.MaxAmountFen,
				})
			}
		}
	}
	return channels, nil
}

// BuildProvider loads and decrypts the payment provider config from DB.
func (s *PaymentService) BuildProvider(ctx context.Context, providerName string, requireEnabled bool) (payment.PaymentProvider, error) {
	pc, err := s.repo.GetPaymentConfig(ctx, providerName)
	if err != nil {
		return nil, fmt.Errorf("支付渠道未配置: %s", providerName)
	}
	if requireEnabled && !pc.Enabled {
		return nil, payment.ErrProviderDisabled
	}

	secrets, err := s.decryptSecrets(pc.SecretsCiphertext)
	if err != nil {
		return nil, fmt.Errorf("解密支付密钥失败: %w", err)
	}

	switch providerName {
	case "alipay_f2f":
		var rawCfg map[string]any
		_ = json.Unmarshal([]byte(pc.ConfigJSON), &rawCfg)
		var ac payment.AlipayF2FConfig
		_ = json.Unmarshal([]byte(pc.ConfigJSON), &ac)
		ac.PrivateKey = secrets["private_key"]
		ac.AlipayPublicKey = secrets["alipay_public_key"]
		if strings.TrimSpace(ac.AlipayPublicKey) == "" {
			if pub, ok := rawCfg["alipay_public_key"].(string); ok {
				ac.AlipayPublicKey = strings.TrimSpace(pub)
			}
		}
		if strings.TrimSpace(ac.NotifyURL) == "" {
			if base, ok := rawCfg["notify_base_url"].(string); ok && strings.TrimSpace(base) != "" {
				ac.NotifyURL = strings.TrimRight(strings.TrimSpace(base), "/") + "/api/v1/payments/notify/alipay_f2f"
			}
		}
		return payment.NewAlipayF2FProvider(ac)
	case "epay":
		var ec payment.EpayConfig
		_ = json.Unmarshal([]byte(pc.ConfigJSON), &ec)
		ec.MerchantKey = secrets["key"]
		if strings.TrimSpace(ec.MerchantKey) == "" {
			ec.MerchantKey = secrets["merchant_key"]
		}
		return payment.NewEpayProvider(ec)
	case "mock":
		if !s.cfg.EnableMockPay {
			return nil, payment.ErrProviderDisabled
		}
		return payment.NewMockProvider(s.cfg.EnableMockPay), nil
	default:
		return nil, fmt.Errorf("未知支付驱动: %s", providerName)
	}
}

func (s *PaymentService) ListAdminPayments(ctx context.Context) (*AdminPaymentsResponse, error) {
	configs, err := s.repo.ListPaymentConfigs(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]AdminPaymentConfigDTO, 0, len(configs))
	for _, pc := range configs {
		cfgMap := make(map[string]any)
		if pc.ConfigJSON != "" {
			_ = json.Unmarshal([]byte(pc.ConfigJSON), &cfgMap)
		}
		secrets, _ := s.decryptSecrets(pc.SecretsCiphertext)
		status := make(map[string]bool)
		hasAny := false
		switch pc.Provider {
		case "alipay_f2f":
			status["private_key"] = strings.TrimSpace(secrets["private_key"]) != ""
			pubInCfg, _ := cfgMap["alipay_public_key"].(string)
			status["alipay_public_key"] = strings.TrimSpace(secrets["alipay_public_key"]) != "" || strings.TrimSpace(pubInCfg) != ""
			hasAny = status["private_key"] && status["alipay_public_key"]
		case "epay":
			hasKey := strings.TrimSpace(secrets["key"]) != "" || strings.TrimSpace(secrets["merchant_key"]) != ""
			status["key"] = hasKey
			status["merchant_key"] = hasKey
			hasAny = hasKey
		case "usdt":
			status["trongrid_api_key"] = strings.TrimSpace(secrets["trongrid_api_key"]) != ""
			status["bscscan_api_key"] = strings.TrimSpace(secrets["bscscan_api_key"]) != ""
			hasAny = status["trongrid_api_key"] || status["bscscan_api_key"]
		case "binance_pay":
			status["api_key"] = strings.TrimSpace(secrets["api_key"]) != ""
			status["api_secret"] = strings.TrimSpace(secrets["api_secret"]) != ""
			hasAny = status["api_key"] && status["api_secret"]
		case "mock":
			hasAny = true
		}
		out = append(out, AdminPaymentConfigDTO{
			Provider:     pc.Provider,
			DisplayName:  pc.DisplayName,
			Enabled:      pc.Enabled,
			Config:       cfgMap,
			SecretFields: status,
			HasSecret:    hasAny,
			UpdatedAt:    pc.UpdatedAt,
		})
	}
	return &AdminPaymentsResponse{
		MockEnvEnabled: s.cfg.EnableMockPay,
		Providers:      out,
	}, nil
}

func (s *PaymentService) UpdateAdminPayment(ctx context.Context, provider string, input UpdatePaymentConfigInput, actor, ip string) error {
	if provider != "alipay_f2f" && provider != "epay" && provider != "usdt" && provider != "binance_pay" && provider != "mock" {
		return errors.New("不支持的支付渠道")
	}

	existing, err := s.repo.GetPaymentConfig(ctx, provider)
	if err != nil && !errors.Is(err, repository.ErrNotFound) {
		return err
	}

	// Decrypt existing secrets so empty incoming fields preserve stored secrets
	mergedSecrets := make(map[string]string)
	if existing != nil && existing.SecretsCiphertext != "" {
		if dec, err := s.decryptSecrets(existing.SecretsCiphertext); err == nil {
			mergedSecrets = dec
		}
	}
	for k, v := range input.Secrets {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			mergedSecrets[k] = trimmed
		}
	}

	var secretsCiphertext string
	if len(mergedSecrets) > 0 {
		raw, err := json.Marshal(mergedSecrets)
		if err != nil {
			return err
		}
		ct, err := s.cipher.Encrypt(string(raw))
		if err != nil {
			return err
		}
		secretsCiphertext = ct
	}

	if input.Config == nil {
		input.Config = make(map[string]any)
	}
	if rawIcon, ok := input.Config["icon_url"]; ok {
		iconURL := strings.TrimSpace(asString(rawIcon))
		if err := ValidateImageURL(iconURL); err != nil {
			return errors.New("图标地址无效，仅支持已上传图片或 http(s) 链接")
		}
		input.Config["icon_url"] = iconURL
	}
	if rawQR, ok := input.Config["qr_image"]; ok {
		qrURL := strings.TrimSpace(asString(rawQR))
		if err := ValidateImageURL(qrURL); err != nil {
			return errors.New("收款码地址无效，仅支持已上传图片或 http(s) 链接")
		}
		input.Config["qr_image"] = qrURL
	}
	if rawRate, ok := input.Config["fee_rate_percent"]; ok {
		rate, err := parseNonNegFloat(rawRate)
		if err != nil || rate < 0 || rate > 100 {
			return errors.New("百分比手续费必须在 0 到 100 之间")
		}
		input.Config["fee_rate_percent"] = rate
	}
	if rawFixed, ok := input.Config["fee_fixed_fen"]; ok {
		fixed, err := parseNonNegInt64(rawFixed)
		if err != nil || fixed < 0 {
			return errors.New("固定手续费不能为负数")
		}
		input.Config["fee_fixed_fen"] = fixed
	}
	var minAmt, maxAmt int64
	if rawMin, ok := input.Config["min_amount_fen"]; ok {
		v, err := parseNonNegInt64(rawMin)
		if err != nil || v < 0 {
			return errors.New("单笔最低金额不能为负数")
		}
		minAmt = v
		input.Config["min_amount_fen"] = v
	}
	if rawMax, ok := input.Config["max_amount_fen"]; ok {
		v, err := parseNonNegInt64(rawMax)
		if err != nil || v < 0 {
			return errors.New("单笔最高限额不能为负数")
		}
		maxAmt = v
		input.Config["max_amount_fen"] = v
	}
	if minAmt > 0 && maxAmt > 0 && maxAmt < minAmt {
		return errors.New("单笔最高限额不能小于单笔最低金额")
	}
	if rawRate, ok := input.Config["cny_rate"]; ok {
		rateStr := strings.TrimSpace(asString(rawRate))
		if rateStr != "" {
			if r, err := strconv.ParseFloat(rateStr, 64); err != nil || r <= 0 || math.IsNaN(r) || math.IsInf(r, 0) {
				return errors.New("人民币汇率必须为大于 0 的有效数字")
			}
			input.Config["cny_rate"] = rateStr
		}
	}
	for _, urlField := range []string{"gateway_url", "notify_base_url", "api_base_url", "notify_url", "return_url"} {
		if rawU, ok := input.Config[urlField]; ok {
			u := strings.TrimSpace(asString(rawU))
			if u != "" {
				lu := strings.ToLower(u)
				if !strings.HasPrefix(lu, "https://") && !strings.HasPrefix(lu, "http://") {
					return fmt.Errorf("%s 必须以 http:// 或 https:// 开头", urlField)
				}
			}
			input.Config[urlField] = u
		}
	}

	cfgBytes, err := json.Marshal(input.Config)
	if err != nil {
		return err
	}
	displayName := strings.TrimSpace(input.DisplayName)
	if displayName == "" && existing != nil {
		displayName = existing.DisplayName
	}
	if displayName == "" {
		displayName = provider
	}

	pc := &repository.PaymentConfig{
		Provider:          provider,
		DisplayName:       displayName,
		Enabled:           input.Enabled,
		ConfigJSON:        string(cfgBytes),
		SecretsCiphertext: secretsCiphertext,
	}
	if err := s.repo.UpsertPaymentConfig(ctx, pc); err != nil {
		return err
	}

	// Audit log NEVER contains secrets
	_ = s.repo.InsertAuditLog(ctx, actor, "payment_config_update", provider,
		fmt.Sprintf("enabled=%v", input.Enabled), ip)
	return nil
}

// LoadUSDTConfig loads and decrypts the usdt payment config from DB.
func (s *PaymentService) LoadUSDTConfig(ctx context.Context, requireEnabled bool) (*payment.USDTConfig, error) {
	pc, err := s.repo.GetPaymentConfig(ctx, "usdt")
	if err != nil {
		return nil, errors.New("USDT 链上收款未配置")
	}
	if requireEnabled && !pc.Enabled {
		return nil, payment.ErrProviderDisabled
	}
	secrets, err := s.decryptSecrets(pc.SecretsCiphertext)
	if err != nil {
		return nil, fmt.Errorf("解密 USDT 配置密钥失败: %w", err)
	}
	cfg := parseUSDTConfig(pc.ConfigJSON, secrets)
	return &cfg, nil
}

// LoadBinancePayConfig loads and decrypts the binance_pay payment config from DB.
func (s *PaymentService) LoadBinancePayConfig(ctx context.Context, requireEnabled bool) (*payment.BinancePayConfig, error) {
	pc, err := s.repo.GetPaymentConfig(ctx, "binance_pay")
	if err != nil {
		return nil, errors.New("币安站内转账未配置")
	}
	if requireEnabled && !pc.Enabled {
		return nil, payment.ErrProviderDisabled
	}
	secrets, err := s.decryptSecrets(pc.SecretsCiphertext)
	if err != nil {
		return nil, fmt.Errorf("解密币安 API 密钥失败: %w", err)
	}
	cfg := parseBinancePayConfig(pc.ConfigJSON, secrets)
	return &cfg, nil
}

func parseUSDTConfig(configJSON string, secrets map[string]string) payment.USDTConfig {
	raw := make(map[string]any)
	_ = json.Unmarshal([]byte(configJSON), &raw)
	cfg := payment.USDTConfig{
		EnableTRC20:  asBool(raw["enable_trc20"]),
		TRC20Address: strings.TrimSpace(asString(raw["trc20_address"])),
		EnableBEP20:  asBool(raw["enable_bep20"]),
		BEP20Address: strings.TrimSpace(asString(raw["bep20_address"])),
		CNYRate:      strings.TrimSpace(asString(raw["cny_rate"])),
	}
	if cfg.CNYRate == "" {
		cfg.CNYRate = "7.25"
	}
	if secrets != nil {
		cfg.TronGridAPIKey = strings.TrimSpace(secrets["trongrid_api_key"])
		cfg.BSCScanAPIKey = strings.TrimSpace(secrets["bscscan_api_key"])
	}
	return cfg
}

func parseBinancePayConfig(configJSON string, secrets map[string]string) payment.BinancePayConfig {
	raw := make(map[string]any)
	_ = json.Unmarshal([]byte(configJSON), &raw)
	cfg := payment.BinancePayConfig{
		BinanceUID: strings.TrimSpace(asString(raw["binance_uid"])),
		QRImage:    strings.TrimSpace(asString(raw["qr_image"])),
		CNYRate:    strings.TrimSpace(asString(raw["cny_rate"])),
		APIBaseURL: strings.TrimRight(strings.TrimSpace(asString(raw["api_base_url"])), "/"),
	}
	if cfg.CNYRate == "" {
		cfg.CNYRate = "7.25"
	}
	if cfg.APIBaseURL == "" {
		cfg.APIBaseURL = "https://api.binance.com"
	}
	if secrets != nil {
		cfg.APIKey = strings.TrimSpace(secrets["api_key"])
		cfg.APISecret = strings.TrimSpace(secrets["api_secret"])
	}
	return cfg
}

func asString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case float64:
		return fmt.Sprintf("%g", x)
	default:
		return ""
	}
}

func asBool(v any) bool {
	b, _ := v.(bool)
	return b
}

// GetChannelRules loads fee and min/max per-order limit rules for the given provider.
func (s *PaymentService) GetChannelRules(ctx context.Context, providerName string) ChannelRules {
	pc, err := s.repo.GetPaymentConfig(ctx, providerName)
	if err != nil || pc == nil || strings.TrimSpace(pc.ConfigJSON) == "" {
		return ChannelRules{}
	}
	raw := make(map[string]any)
	if err := json.Unmarshal([]byte(pc.ConfigJSON), &raw); err != nil {
		return ChannelRules{}
	}
	return extractChannelRules(raw)
}

func extractChannelRules(raw map[string]any) ChannelRules {
	var r ChannelRules
	if v, ok := raw["fee_rate_percent"]; ok {
		if parsed, err := parseNonNegFloat(v); err == nil && parsed >= 0 && parsed <= 100 {
			r.FeeRatePercent = parsed
		}
	}
	if v, ok := raw["fee_fixed_fen"]; ok {
		if parsed, err := parseNonNegInt64(v); err == nil && parsed >= 0 {
			r.FeeFixedFen = parsed
		}
	}
	if v, ok := raw["min_amount_fen"]; ok {
		if parsed, err := parseNonNegInt64(v); err == nil && parsed >= 0 {
			r.MinAmountFen = parsed
		}
	}
	if v, ok := raw["max_amount_fen"]; ok {
		if parsed, err := parseNonNegInt64(v); err == nil && parsed >= 0 {
			r.MaxAmountFen = parsed
		}
	}
	return r
}

func parseNonNegFloat(v any) (float64, error) {
	switch x := v.(type) {
	case nil:
		return 0, nil
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return 0, errors.New("invalid float")
		}
		return x, nil
	case int:
		return float64(x), nil
	case int64:
		return float64(x), nil
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, nil
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil || math.IsNaN(f) || math.IsInf(f, 0) {
			return 0, errors.New("invalid float string")
		}
		return f, nil
	default:
		return 0, errors.New("unsupported float type")
	}
}

func parseNonNegInt64(v any) (int64, error) {
	switch x := v.(type) {
	case nil:
		return 0, nil
	case float64:
		if math.IsNaN(x) || math.IsInf(x, 0) {
			return 0, errors.New("invalid int")
		}
		return int64(math.Round(x)), nil
	case int:
		return int64(x), nil
	case int64:
		return x, nil
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, nil
		}
		return strconv.ParseInt(s, 10, 64)
	default:
		return 0, errors.New("unsupported int type")
	}
}

func (s *PaymentService) decryptSecrets(ciphertext string) (map[string]string, error) {
	out := make(map[string]string)
	if strings.TrimSpace(ciphertext) == "" {
		return out, nil
	}
	plain, err := s.cipher.Decrypt(ciphertext)
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(plain), &out); err != nil {
		return nil, err
	}
	return out, nil
}
