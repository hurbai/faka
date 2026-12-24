package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"faka/internal/config"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/security"
)

type PaymentChannelDTO struct {
	Code     string `json:"code"`
	Provider string `json:"provider"`
	Name     string `json:"name"`
	Mode     string `json:"mode"` // qrcode | redirect | mock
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
		switch pc.Provider {
		case "alipay_f2f":
			channels = append(channels, PaymentChannelDTO{
				Code:     "alipay_f2f",
				Provider: "alipay_f2f",
				Name:     "支付宝当面付",
				Mode:     "qrcode",
			})
		case "epay":
			var ec payment.EpayConfig
			_ = json.Unmarshal([]byte(pc.ConfigJSON), &ec)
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
						Code: "epay_alipay", Provider: "epay", Name: "易支付 · 支付宝", Mode: mode,
					})
				case "wxpay":
					channels = append(channels, PaymentChannelDTO{
						Code: "epay_wxpay", Provider: "epay", Name: "易支付 · 微信支付", Mode: mode,
					})
				case "qqpay":
					channels = append(channels, PaymentChannelDTO{
						Code: "epay_qqpay", Provider: "epay", Name: "易支付 · QQ 钱包", Mode: mode,
					})
				}
			}
		case "mock":
			if s.cfg.EnableMockPay {
				channels = append(channels, PaymentChannelDTO{
					Code:     "mock",
					Provider: "mock",
					Name:     "测试模拟支付",
					Mode:     "mock",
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
	if provider != "alipay_f2f" && provider != "epay" && provider != "mock" {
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
