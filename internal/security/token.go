package security

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// GenerateOrderNo generates a high-entropy order number: FK + YYYYMMDD + 16 crypto/rand uppercase hex chars.
func GenerateOrderNo() (string, error) {
	buf := make([]byte, 8)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate order random bytes: %w", err)
	}
	return "FK" + time.Now().Format("20060102") + strings.ToUpper(hex.EncodeToString(buf)), nil
}

// GenerateCSRFToken generates a cryptographically random CSRF token.
func GenerateCSRFToken() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

// SignDeliveryToken creates an HMAC-SHA256 signed short-lived token bound to orderNo.
func SignDeliveryToken(secret []byte, orderNo string, ttl time.Duration) string {
	exp := time.Now().Add(ttl).Unix()
	payload := orderNo + "|" + strconv.FormatInt(exp, 10)
	sig := computeHMAC(secret, "delivery:"+payload)
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + base64.RawURLEncoding.EncodeToString(sig)
}

// VerifyDeliveryToken validates that token is a non-expired valid delivery token for orderNo.
func VerifyDeliveryToken(secret []byte, orderNo, token string) bool {
	if orderNo == "" || token == "" {
		return false
	}
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return false
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return false
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false
	}
	payload := string(payloadBytes)
	expected := computeHMAC(secret, "delivery:"+payload)
	if !hmac.Equal(sigBytes, expected) {
		return false
	}
	tokOrderNo, expStr, ok := strings.Cut(payload, "|")
	if !ok || tokOrderNo != orderNo {
		return false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil {
		return false
	}
	return time.Now().Unix() <= exp
}

// SignAdminSession creates an HMAC-SHA256 signed session cookie value for an admin user.
func SignAdminSession(secret []byte, username string, ttl time.Duration) string {
	exp := time.Now().Add(ttl).Unix()
	payload := username + "|" + strconv.FormatInt(exp, 10)
	sig := computeHMAC(secret, "admin-session:"+payload)
	return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." + base64.RawURLEncoding.EncodeToString(sig)
}

// VerifyAdminSession verifies an admin session token and returns the username if valid.
func VerifyAdminSession(secret []byte, token string) (string, bool) {
	if token == "" {
		return "", false
	}
	parts := strings.Split(token, ".")
	if len(parts) != 2 {
		return "", false
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", false
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", false
	}
	payload := string(payloadBytes)
	expected := computeHMAC(secret, "admin-session:"+payload)
	if !hmac.Equal(sigBytes, expected) {
		return "", false
	}
	username, expStr, ok := strings.Cut(payload, "|")
	if !ok || username == "" {
		return "", false
	}
	exp, err := strconv.ParseInt(expStr, 10, 64)
	if err != nil {
		return "", false
	}
	if time.Now().Unix() > exp {
		return "", false
	}
	return username, true
}

func computeHMAC(secret []byte, data string) []byte {
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(data))
	return mac.Sum(nil)
}
