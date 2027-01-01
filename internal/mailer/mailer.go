package mailer

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"html"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

type Config struct {
	Enabled   bool   `json:"enabled"`
	Host      string `json:"host"`
	Port      int    `json:"port"`
	Username  string `json:"username"`
	Password  string `json:"-"`
	FromEmail string `json:"from_email"`
	FromName  string `json:"from_name"`
	TLSMode   string `json:"tls_mode"` // "ssl" | "starttls" | "none"
}

type CardDeliveryEmailData struct {
	SiteName    string
	OrderNo     string
	ProductName string
	SKUName     string
	Quantity    int
	AmountYuan  string
	ContactInfo     string
	Cards           []string
	DeliveryType    string
	DeliveryContent string
	DeliveryNote    string
}

// IsValidEmail strictly validates an email address and blocks header/CRLF injection.
func IsValidEmail(s string) bool {
	s = strings.TrimSpace(s)
	if s == "" || len(s) > 254 {
		return false
	}
	if strings.ContainsAny(s, "\r\n\x00") {
		return false
	}
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s {
		return false
	}
	local, domain, ok := strings.Cut(addr.Address, "@")
	if !ok || local == "" || domain == "" {
		return false
	}
	if !strings.Contains(domain, ".") ||
		strings.HasPrefix(domain, ".") ||
		strings.HasSuffix(domain, ".") ||
		strings.Contains(domain, "..") {
		return false
	}
	return true
}

// SendHTML sends an HTML email over SMTP supporting ssl (465), starttls (587), and none (25).
func SendHTML(ctx context.Context, cfg Config, to, subject, htmlBody string) error {
	to = strings.TrimSpace(to)
	if !IsValidEmail(to) {
		return errors.New("收件人邮箱格式无效")
	}
	host := strings.TrimSpace(cfg.Host)
	if host == "" {
		return errors.New("SMTP 服务器地址未配置")
	}
	port := cfg.Port
	if port <= 0 || port > 65535 {
		return errors.New("SMTP 端口无效")
	}
	fromAddr := strings.TrimSpace(cfg.FromEmail)
	if fromAddr == "" {
		fromAddr = strings.TrimSpace(cfg.Username)
	}
	if !IsValidEmail(fromAddr) {
		return errors.New("发件人邮箱格式无效")
	}

	tlsMode := strings.ToLower(strings.TrimSpace(cfg.TLSMode))
	if tlsMode == "" {
		tlsMode = "ssl"
	}

	msg := buildHTMLMessage(fromAddr, strings.TrimSpace(cfg.FromName), to, subject, htmlBody)
	addr := net.JoinHostPort(host, fmt.Sprintf("%d", port))

	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var conn net.Conn
	var err error

	switch tlsMode {
	case "ssl":
		rawConn, dialErr := dialer.DialContext(ctx, "tcp", addr)
		if dialErr != nil {
			return fmt.Errorf("连接 SMTP 服务器失败: %w", dialErr)
		}
		tlsConn := tls.Client(rawConn, &tls.Config{
			ServerName: host,
			MinVersion: tls.VersionTLS12,
		})
		if hsErr := tlsConn.HandshakeContext(ctx); hsErr != nil {
			_ = rawConn.Close()
			return fmt.Errorf("SMTP TLS 握手失败: %w", hsErr)
		}
		conn = tlsConn
	case "starttls", "none":
		conn, err = dialer.DialContext(ctx, "tcp", addr)
		if err != nil {
			return fmt.Errorf("连接 SMTP 服务器失败: %w", err)
		}
	default:
		return fmt.Errorf("不支持的加密模式: %s", tlsMode)
	}
	defer conn.Close()

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	} else {
		_ = conn.SetDeadline(time.Now().Add(15 * time.Second))
	}

	client, err := smtp.NewClient(conn, host)
	if err != nil {
		return fmt.Errorf("初始化 SMTP 客户端失败: %w", err)
	}
	defer client.Close()

	if tlsMode == "starttls" {
		if ok, _ := client.Extension("STARTTLS"); ok {
			if err := client.StartTLS(&tls.Config{
				ServerName: host,
				MinVersion: tls.VersionTLS12,
			}); err != nil {
				return fmt.Errorf("SMTP STARTTLS 升级失败: %w", err)
			}
		} else {
			return errors.New("SMTP 服务器不支持 STARTTLS")
		}
	}

	if strings.TrimSpace(cfg.Username) != "" {
		var auth smtp.Auth
		if tlsMode == "none" {
			auth = unencryptedPlainAuth{username: cfg.Username, password: cfg.Password}
		} else {
			auth = smtp.PlainAuth("", cfg.Username, cfg.Password, host)
		}
		if err := client.Auth(auth); err != nil {
			return fmt.Errorf("SMTP 身份认证失败: %w", err)
		}
	}

	if err := client.Mail(fromAddr); err != nil {
		return fmt.Errorf("SMTP MAIL FROM 失败: %w", err)
	}
	if err := client.Rcpt(to); err != nil {
		return fmt.Errorf("SMTP RCPT TO 失败: %w", err)
	}

	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("SMTP DATA 失败: %w", err)
	}
	if _, err := w.Write(msg); err != nil {
		_ = w.Close()
		return fmt.Errorf("写入邮件内容失败: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("提交邮件失败: %w", err)
	}
	_ = client.Quit()
	return nil
}

// RenderCardDeliveryHTML renders a Faka UI warm parchment HTML email with strictly HTML-escaped fields.
func RenderCardDeliveryHTML(data CardDeliveryEmailData) string {
	siteName := html.EscapeString(defaultStr(data.SiteName, "Faka"))
	orderNo := html.EscapeString(data.OrderNo)
	prodTitle := html.EscapeString(data.ProductName)
	if strings.TrimSpace(data.SKUName) != "" {
		prodTitle += " · " + html.EscapeString(data.SKUName)
	}
	amount := html.EscapeString(data.AmountYuan)
	contact := html.EscapeString(strings.TrimSpace(data.ContactInfo))

	headerSubtitle := "您的订单已自动发货，请查收以下卡密"
	if data.DeliveryType == "manual" {
		headerSubtitle = "您的订单已完成发货，请查收以下交付内容"
	}

	var deliveryBodyBuf bytes.Buffer
	if len(data.Cards) > 0 {
		deliveryBodyBuf.WriteString(`<div style="font-size:13px;font-weight:600;color:#141413;margin-bottom:10px;">卡密内容</div>`)
		for _, card := range data.Cards {
			deliveryBodyBuf.WriteString(`<div style="padding:10px 14px;margin-bottom:8px;background:#F3F1EB;border:1px solid #E5E1D8;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:14px;color:#141413;word-break:break-all;">`)
			deliveryBodyBuf.WriteString(html.EscapeString(card))
			deliveryBodyBuf.WriteString(`</div>`)
		}
	}
	if content := strings.TrimSpace(data.DeliveryContent); content != "" {
		deliveryBodyBuf.WriteString(`<div style="font-size:13px;font-weight:600;color:#141413;margin-bottom:10px;">发货内容</div>`)
		deliveryBodyBuf.WriteString(`<div style="padding:12px 14px;margin-bottom:8px;background:#F3F1EB;border:1px solid #E5E1D8;border-radius:8px;font-size:13.5px;color:#141413;line-height:1.65;white-space:pre-wrap;word-break:break-word;">`)
		deliveryBodyBuf.WriteString(html.EscapeString(content))
		deliveryBodyBuf.WriteString(`</div>`)
	} else if len(data.Cards) == 0 && data.DeliveryType == "manual" {
		deliveryBodyBuf.WriteString(`<div style="padding:12px 14px;margin-bottom:8px;background:#F3F1EB;border:1px solid #E5E1D8;border-radius:8px;font-size:13.5px;color:#4A4843;line-height:1.65;">商家已完成您的手动发货处理，请查收并核对权益。</div>`)
	}

	deliveryNoteBlock := ""
	if note := strings.TrimSpace(data.DeliveryNote); note != "" {
		deliveryNoteBlock = fmt.Sprintf(`<div style="margin-top:16px;padding:12px 14px;background:#FAF9F5;border:1px solid #E8E5DD;border-left:3px solid #D97757;border-radius:8px;"><div style="font-size:13px;font-weight:600;color:#141413;margin-bottom:6px;">使用说明</div><div style="font-size:13px;color:#4A4843;line-height:1.65;white-space:pre-wrap;word-break:break-word;">%s</div></div>`, html.EscapeString(note))
	}

	footerContact := ""
	if contact != "" {
		footerContact = fmt.Sprintf(`<p style="margin:6px 0 0;font-size:12px;color:#6B6860;">如需售后协助，请联系：%s</p>`, contact)
	}

	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background:#FAF9F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;color:#141413;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E5DD;border-radius:12px;overflow:hidden;">
    <div style="padding:20px 24px;border-bottom:1px solid #EFECE5;">
      <div style="font-size:18px;font-weight:600;color:#141413;letter-spacing:-0.01em;">
        <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#D97757;margin-right:8px;vertical-align:middle;"></span>%s
      </div>
      <div style="margin-top:4px;font-size:13px;color:#6B6860;">%s</div>
    </div>
    <div style="padding:22px 24px;">
      <table style="width:100%%;border-collapse:collapse;font-size:13px;margin-bottom:18px;">
        <tr>
          <td style="padding:6px 0;color:#6B6860;width:84px;">订单编号</td>
          <td style="padding:6px 0;color:#141413;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">%s</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#6B6860;">商品规格</td>
          <td style="padding:6px 0;color:#141413;font-weight:500;">%s</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#6B6860;">购买数量</td>
          <td style="padding:6px 0;color:#141413;">%d 件</td>
        </tr>
        <tr>
          <td style="padding:6px 0;color:#6B6860;">实付金额</td>
          <td style="padding:6px 0;color:#141413;font-weight:600;">¥%s</td>
        </tr>
      </table>
      %s
      %s
      <p style="margin:14px 0 0;font-size:12px;color:#6B6860;line-height:1.6;">请妥善保管您的交付信息，切勿泄露给他人。您也可随时使用订单号与查单密码在网站自助查单。</p>
    </div>
    <div style="padding:14px 24px;background:#FAF9F5;border-top:1px solid #EFECE5;font-size:12px;color:#8A867E;">
      <p style="margin:0;">此邮件由系统自动发送，请勿直接回复。</p>
      %s
    </div>
  </div>
</body>
</html>`, siteName, headerSubtitle, orderNo, prodTitle, data.Quantity, amount, deliveryBodyBuf.String(), deliveryNoteBlock, footerContact)
}

// RenderTestEmailHTML renders a Faka UI warm parchment test email.
func RenderTestEmailHTML(siteName string) string {
	safeSite := html.EscapeString(defaultStr(siteName, "Faka"))
	return fmt.Sprintf(`<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px 12px;background:#FAF9F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Microsoft YaHei',sans-serif;color:#141413;">
  <div style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E5DD;border-radius:12px;padding:24px;">
    <div style="font-size:18px;font-weight:600;color:#141413;">
      <span style="display:inline-block;width:8px;height:8px;border-radius:999px;background:#D97757;margin-right:8px;vertical-align:middle;"></span>%s · SMTP 邮件发信测试
    </div>
    <p style="margin:14px 0 0;font-size:14px;color:#4A4843;line-height:1.65;">
      如果您收到了这封测试邮件，说明您的 SMTP 发信配置已验证成功。订单自动发货后，系统将向填写了有效邮箱的买家自动投递卡密。
    </p>
  </div>
</body>
</html>`, safeSite)
}

func buildHTMLMessage(fromAddr, fromName, to, subject, htmlBody string) []byte {
	cleanSubject := stripCRLF(subject)
	cleanFromName := stripCRLF(fromName)

	fromHeader := fmt.Sprintf("<%s>", fromAddr)
	if cleanFromName != "" {
		fromHeader = fmt.Sprintf("%s <%s>", mime.BEncoding.Encode("utf-8", cleanFromName), fromAddr)
	}

	var buf bytes.Buffer
	buf.WriteString("From: " + fromHeader + "\r\n")
	buf.WriteString("To: <" + to + ">\r\n")
	buf.WriteString("Subject: " + mime.BEncoding.Encode("utf-8", cleanSubject) + "\r\n")
	buf.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	buf.WriteString("MIME-Version: 1.0\r\n")
	buf.WriteString("Content-Type: text/html; charset=UTF-8\r\n")
	buf.WriteString("Content-Transfer-Encoding: base64\r\n")
	buf.WriteString("\r\n")

	encoded := base64.StdEncoding.EncodeToString([]byte(htmlBody))
	for i := 0; i < len(encoded); i += 76 {
		end := i + 76
		if end > len(encoded) {
			end = len(encoded)
		}
		buf.WriteString(encoded[i:end] + "\r\n")
	}
	return buf.Bytes()
}

func stripCRLF(s string) string {
	s = strings.ReplaceAll(s, "\r", "")
	s = strings.ReplaceAll(s, "\n", "")
	return s
}

func defaultStr(v, fallback string) string {
	if strings.TrimSpace(v) == "" {
		return fallback
	}
	return v
}

// unencryptedPlainAuth allows PLAIN auth only when the admin explicitly selects tls_mode="none".
type unencryptedPlainAuth struct {
	username string
	password string
}

func (a unencryptedPlainAuth) Start(_ *smtp.ServerInfo) (string, []byte, error) {
	resp := []byte("\x00" + a.username + "\x00" + a.password)
	return "PLAIN", resp, nil
}

func (a unencryptedPlainAuth) Next(_ []byte, more bool) ([]byte, error) {
	if more {
		return nil, errors.New("unexpected SMTP server challenge")
	}
	return nil, nil
}
