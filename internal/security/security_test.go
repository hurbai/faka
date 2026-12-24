package security

import (
	"strings"
	"testing"
	"time"
)

func TestCipherEncryptDecryptAndFailFast(t *testing.T) {
	if _, err := NewCipher("", true); err == nil {
		t.Fatal("expected error in production mode when FAKA_CARD_KEY is empty")
	}

	c, err := NewCipher("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", true)
	if err != nil {
		t.Fatalf("NewCipher failed: %v", err)
	}

	plain := "CARD-ABCD-1234-EFGH"
	ct1, err := c.Encrypt(plain)
	if err != nil {
		t.Fatalf("Encrypt failed: %v", err)
	}
	ct2, err := c.Encrypt(plain)
	if err != nil {
		t.Fatalf("Encrypt 2 failed: %v", err)
	}
	if ct1 == ct2 {
		t.Fatal("expected random nonces to produce distinct ciphertexts")
	}

	dec, err := c.Decrypt(ct1)
	if err != nil || dec != plain {
		t.Fatalf("Decrypt got (%q, %v), want %q", dec, err, plain)
	}

	h1 := c.CardDedupHash(1, plain)
	h2 := c.CardDedupHash(1, plain)
	h3 := c.CardDedupHash(2, plain)
	if h1 != h2 || h1 == h3 {
		t.Fatalf("unexpected dedup hashes: h1=%s h2=%s h3=%s", h1, h2, h3)
	}

	if got := MaskCard("ABCD1234"); got != "****1234" {
		t.Fatalf("MaskCard got %q, want ****1234", got)
	}
}

func TestOrderNoAndTokens(t *testing.T) {
	no, err := GenerateOrderNo()
	if err != nil {
		t.Fatalf("GenerateOrderNo failed: %v", err)
	}
	if !strings.HasPrefix(no, "FK") || len(no) != 26 {
		t.Fatalf("unexpected order no format: %q (len=%d)", no, len(no))
	}

	secret := []byte("test-secret-32-bytes-long-value!")
	tok := SignDeliveryToken(secret, no, 5*time.Minute)
	if !VerifyDeliveryToken(secret, no, tok) {
		t.Fatal("expected valid delivery token")
	}
	if VerifyDeliveryToken(secret, "FK20260101OTHERORDERNO0000", tok) {
		t.Fatal("delivery token must be bound to order_no")
	}
	expired := SignDeliveryToken(secret, no, -1*time.Second)
	if VerifyDeliveryToken(secret, no, expired) {
		t.Fatal("expired delivery token must fail")
	}

	sess := SignAdminSession(secret, "admin", time.Hour)
	user, ok := VerifyAdminSession(secret, sess)
	if !ok || user != "admin" {
		t.Fatalf("VerifyAdminSession got (%q, %v), want (admin, true)", user, ok)
	}
}

func TestSlidingWindowLimiter(t *testing.T) {
	lim := NewSlidingWindowLimiter(2, 100*time.Millisecond)
	if !lim.Allow("1.2.3.4") || !lim.Allow("1.2.3.4") {
		t.Fatal("first 2 requests should be allowed")
	}
	if lim.Allow("1.2.3.4") {
		t.Fatal("3rd request within window should be blocked")
	}
	if !lim.Allow("5.6.7.8") {
		t.Fatal("different IP should be allowed")
	}
}
