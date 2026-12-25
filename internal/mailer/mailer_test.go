package mailer

import (
	"strings"
	"testing"
)

func TestIsValidEmail(t *testing.T) {
	valid := []string{
		"buyer@example.com",
		"user.name+tag@sub.domain.co",
		"test_123@qq.com",
	}
	for _, e := range valid {
		if !IsValidEmail(e) {
			t.Errorf("expected %q to be valid email", e)
		}
	}

	invalid := []string{
		"",
		"not-an-email",
		"user@localhost",
		"user@.com",
		"user@domain.",
		"user@a..b.com",
		"victim@example.com\r\nBcc: attacker@evil.com",
		"victim@example.com\nSubject: injected",
		"Display Name <user@example.com>",
	}
	for _, e := range invalid {
		if IsValidEmail(e) {
			t.Errorf("expected %q to be rejected as invalid email", e)
		}
	}
}

func TestRenderCardDeliveryHTMLEscaping(t *testing.T) {
	out := RenderCardDeliveryHTML(CardDeliveryEmailData{
		SiteName:    `<script>alert("site")</script>`,
		OrderNo:     "FK202612250001",
		ProductName: `Pro <b>Pack</b>`,
		SKUName:     "",
		Quantity:    1,
		AmountYuan:  "19.90",
		ContactInfo: `<img src=x onerror=alert(1)>`,
		Cards:       []string{`KEY-<script>evil()</script>-1234`},
	})

	if strings.Contains(out, "<script>") || strings.Contains(out, "<img src=x") {
		t.Fatalf("expected HTML special characters to be escaped, got: %s", out)
	}
	if !strings.Contains(out, "&lt;script&gt;evil()&lt;/script&gt;") {
		t.Fatalf("expected escaped card key in HTML output")
	}
	if !strings.Contains(out, "FK202612250001") || !strings.Contains(out, "¥19.90") {
		t.Fatalf("expected order no and amount in HTML output")
	}
	if strings.Contains(out, " · ") {
		t.Fatalf("expected no dangling separator when SKUName is empty")
	}
}
