package service

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"faka/internal/mailer"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/security"
)

const (
	settingSMTPConfigJSON         = "smtp_config_json"
	settingSMTPPasswordCiphertext = "smtp_password_ciphertext"
)

type AdminEmailConfigDTO struct {
	Enabled     bool   `json:"enabled"`
	Host        string `json:"host"`
	Port        int    `json:"port"`
	Username    string `json:"username"`
	FromEmail   string `json:"from_email"`
	FromName    string `json:"from_name"`
	TLSMode     string `json:"tls_mode"`
	HasPassword bool   `json:"has_password"`
}

type UpdateEmailConfigInput struct {
	Enabled   bool   `json:"enabled"`
	Host      string `json:"host"`
	Port      int    `json:"port"`
	Username  string `json:"username"`
	Password  string `json:"password"`
	FromEmail string `json:"from_email"`
	FromName  string `json:"from_name"`
	TLSMode   string `json:"tls_mode"`
}

type EmailService struct {
	repo   *repository.Repository
	cipher *security.Cipher
}

func NewEmailService(repo *repository.Repository, cipher *security.Cipher) *EmailService {
	return &EmailService{repo: repo, cipher: cipher}
}

func (s *EmailService) GetAdminConfig(ctx context.Context) (*AdminEmailConfigDTO, error) {
	settings, err := s.repo.GetAllSettings(ctx)
	if err != nil {
		return nil, err
	}

	dto := &AdminEmailConfigDTO{
		Port:    465,
		TLSMode: "ssl",
	}
	if raw := strings.TrimSpace(settings[settingSMTPConfigJSON]); raw != "" {
		var stored mailer.Config
		if err := json.Unmarshal([]byte(raw), &stored); err == nil {
			dto.Enabled = stored.Enabled
			dto.Host = stored.Host
			if stored.Port > 0 {
				dto.Port = stored.Port
			}
			dto.Username = stored.Username
			dto.FromEmail = stored.FromEmail
			dto.FromName = stored.FromName
			if stored.TLSMode != "" {
				dto.TLSMode = stored.TLSMode
			}
		}
	}
	dto.HasPassword = strings.TrimSpace(settings[settingSMTPPasswordCiphertext]) != ""
	return dto, nil
}

func (s *EmailService) UpdateAdminConfig(ctx context.Context, input UpdateEmailConfigInput, actor, ip string) error {
	tlsMode := strings.ToLower(strings.TrimSpace(input.TLSMode))
	if tlsMode == "" {
		tlsMode = "ssl"
	}
	if tlsMode != "ssl" && tlsMode != "starttls" && tlsMode != "none" {
		return errors.New("加密方式仅支持 ssl、starttls 或 none")
	}

	port := input.Port
	if port <= 0 {
		switch tlsMode {
		case "starttls":
			port = 587
		case "none":
			port = 25
		default:
			port = 465
		}
	}
	if port > 65535 {
		return errors.New("SMTP 端口号无效")
	}

	fromEmail := strings.TrimSpace(input.FromEmail)
	if fromEmail != "" && !mailer.IsValidEmail(fromEmail) {
		return errors.New("发件人邮箱格式无效")
	}

	storedCfg := mailer.Config{
		Enabled:   input.Enabled,
		Host:      strings.TrimSpace(input.Host),
		Port:      port,
		Username:  strings.TrimSpace(input.Username),
		FromEmail: fromEmail,
		FromName:  strings.TrimSpace(input.FromName),
		TLSMode:   tlsMode,
	}
	cfgBytes, err := json.Marshal(storedCfg)
	if err != nil {
		return err
	}

	kv := map[string]string{
		settingSMTPConfigJSON: string(cfgBytes),
	}

	// Only update encrypted password if a non-empty value is supplied; empty preserves existing password.
	if pwd := strings.TrimSpace(input.Password); pwd != "" {
		ct, err := s.cipher.Encrypt(pwd)
		if err != nil {
			return fmt.Errorf("加密 SMTP 密码失败: %w", err)
		}
		kv[settingSMTPPasswordCiphertext] = ct
	}

	if err := s.repo.SetSettings(ctx, kv); err != nil {
		return err
	}

	_ = s.repo.InsertAuditLog(ctx, actor, "email_config_update", "smtp",
		fmt.Sprintf("enabled=%v host=%s port=%d tls=%s", storedCfg.Enabled, storedCfg.Host, storedCfg.Port, storedCfg.TLSMode), ip)
	return nil
}

func (s *EmailService) loadMailerConfig(ctx context.Context) (mailer.Config, string, string, error) {
	settings, err := s.repo.GetAllSettings(ctx)
	if err != nil {
		return mailer.Config{}, "", "", err
	}

	var cfg mailer.Config
	if raw := strings.TrimSpace(settings[settingSMTPConfigJSON]); raw != "" {
		if err := json.Unmarshal([]byte(raw), &cfg); err != nil {
			return mailer.Config{}, "", "", err
		}
	}
	if ct := strings.TrimSpace(settings[settingSMTPPasswordCiphertext]); ct != "" {
		plain, err := s.cipher.Decrypt(ct)
		if err != nil {
			return mailer.Config{}, "", "", fmt.Errorf("解密 SMTP 密码失败: %w", err)
		}
		cfg.Password = plain
	}

	siteName := strings.TrimSpace(settings["site_name"])
	if siteName == "" {
		siteName = "Faka"
	}
	if strings.TrimSpace(cfg.FromName) == "" {
		cfg.FromName = siteName
	}
	return cfg, siteName, strings.TrimSpace(settings["contact_info"]), nil
}

// SendTestEmail sends a test email synchronously so admin gets immediate feedback.
func (s *EmailService) SendTestEmail(ctx context.Context, to, actor, ip string) error {
	to = strings.TrimSpace(to)
	if !mailer.IsValidEmail(to) {
		return errors.New("请输入有效的测试收件人邮箱")
	}

	cfg, siteName, _, err := s.loadMailerConfig(ctx)
	if err != nil {
		return err
	}
	if strings.TrimSpace(cfg.Host) == "" {
		return errors.New("请先填写并保存 SMTP 服务器地址")
	}

	sendCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	subject := fmt.Sprintf("[%s] SMTP 邮件发信测试", siteName)
	body := mailer.RenderTestEmailHTML(siteName)
	if err := mailer.SendHTML(sendCtx, cfg, to, subject, body); err != nil {
		_ = s.repo.InsertAuditLog(ctx, actor, "email_failed", "test", fmt.Sprintf("to=%s err=%v", to, err), ip)
		return err
	}
	_ = s.repo.InsertAuditLog(ctx, actor, "email_sent", "test", fmt.Sprintf("to=%s", to), ip)
	return nil
}

// SendOrderDeliveryAsync sends the delivered card keys (or manual delivery content) to the buyer's email
// in a background goroutine when the buyer provided a valid email address and SMTP delivery is enabled.
func (s *EmailService) SendOrderDeliveryAsync(order *repository.Order, cards []string, extras ...string) {
	if order == nil || !mailer.IsValidEmail(order.BuyerEmail) {
		return
	}

	// Copy slices/fields so background goroutine is decoupled from caller mutations
	orderCopy := *order
	cardsCopy := append([]string(nil), cards...)
	noteCopy := ""
	if len(extras) > 0 {
		noteCopy = strings.TrimSpace(extras[0])
	}
	contentCopy := ""
	if len(extras) > 1 {
		contentCopy = strings.TrimSpace(extras[1])
	}
	if len(cardsCopy) == 0 && contentCopy == "" && orderCopy.DeliveryType != "manual" {
		return
	}

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()

		cfg, siteName, contactInfo, err := s.loadMailerConfig(ctx)
		if err != nil || !cfg.Enabled || strings.TrimSpace(cfg.Host) == "" {
			return
		}

		subject := fmt.Sprintf("[%s] 订单 %s 卡密已发货", siteName, orderCopy.OrderNo)
		if orderCopy.DeliveryType == "manual" {
			subject = fmt.Sprintf("[%s] 订单 %s 已完成发货", siteName, orderCopy.OrderNo)
		}
		htmlBody := mailer.RenderCardDeliveryHTML(mailer.CardDeliveryEmailData{
			SiteName:        siteName,
			OrderNo:         orderCopy.OrderNo,
			ProductName:     orderCopy.ProductName,
			SKUName:         orderCopy.SKUName,
			Quantity:        orderCopy.Quantity,
			AmountYuan:      payment.FenToYuan(orderCopy.TotalAmountFen),
			ContactInfo:     contactInfo,
			Cards:           cardsCopy,
			DeliveryType:    orderCopy.DeliveryType,
			DeliveryContent: contentCopy,
			DeliveryNote:    noteCopy,
		})

		if err := mailer.SendHTML(ctx, cfg, orderCopy.BuyerEmail, subject, htmlBody); err != nil {
			// NEVER log plaintext card keys or SMTP password
			_ = s.repo.InsertAuditLog(context.Background(), "system", "email_failed", orderCopy.OrderNo,
				fmt.Sprintf("to=%s err=%v", orderCopy.BuyerEmail, err), "")
			return
		}
		_ = s.repo.InsertAuditLog(context.Background(), "system", "email_sent", orderCopy.OrderNo,
			fmt.Sprintf("to=%s", orderCopy.BuyerEmail), "")
	}()
}
