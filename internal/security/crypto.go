package security

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"strings"
)

const devFallbackCardKey = "faka-dev-only-insecure-card-key-do-not-use-in-production"

// Cipher provides AES-256-GCM encryption and HMAC-SHA256 deduplication hashing.
type Cipher struct {
	key []byte
	gcm cipher.AEAD
}

// NewCipher initializes an AES-256-GCM cipher from FAKA_CARD_KEY.
// Accepts:
// - 64-char hex string (32 bytes)
// - standard/raw base64 encoding of 32 bytes
// - arbitrary passphrase (derived to 32 bytes via SHA-256)
// In production mode, an empty key returns an error (fail-fast).
// In development mode, an empty key logs a loud warning and uses a deterministic dev fallback.
func NewCipher(rawKey string, isProd bool) (*Cipher, error) {
	rawKey = strings.TrimSpace(rawKey)
	if rawKey == "" {
		if isProd {
			return nil, errors.New("FAKA_CARD_KEY is required in production mode")
		}
		log.Println("[SECURITY WARNING] FAKA_CARD_KEY is unset; using deterministic development fallback key. DO NOT use in production!")
		rawKey = devFallbackCardKey
	}

	key := deriveKey32(rawKey)
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("init aes cipher: %w", err)
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("init gcm: %w", err)
	}

	return &Cipher{key: key, gcm: gcm}, nil
}

func deriveKey32(raw string) []byte {
	if len(raw) == 64 {
		if b, err := hex.DecodeString(raw); err == nil && len(b) == 32 {
			return b
		}
	}
	if b, err := base64.StdEncoding.DecodeString(raw); err == nil && len(b) == 32 {
		return b
	}
	if b, err := base64.RawStdEncoding.DecodeString(raw); err == nil && len(b) == 32 {
		return b
	}
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

// Encrypt encrypts plaintext with AES-256-GCM and returns base64(nonce || ciphertext || tag).
func (c *Cipher) Encrypt(plaintext string) (string, error) {
	nonce := make([]byte, c.gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", fmt.Errorf("generate nonce: %w", err)
	}
	sealed := c.gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

// Decrypt decrypts base64(nonce || ciphertext || tag) produced by Encrypt.
func (c *Cipher) Decrypt(encoded string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return "", fmt.Errorf("decode ciphertext: %w", err)
	}
	nonceSize := c.gcm.NonceSize()
	if len(raw) < nonceSize {
		return "", errors.New("ciphertext too short")
	}
	nonce, ct := raw[:nonceSize], raw[nonceSize:]
	plain, err := c.gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		return "", fmt.Errorf("decrypt ciphertext: %w", err)
	}
	return string(plain), nil
}

// CardDedupHash computes HMAC-SHA256(key, fmt.Sprintf("%d:%s", skuID, plaintext)) hex-encoded.
func (c *Cipher) CardDedupHash(skuID int64, plaintext string) string {
	mac := hmac.New(sha256.New, c.key)
	_, _ = fmt.Fprintf(mac, "%d:%s", skuID, plaintext)
	return hex.EncodeToString(mac.Sum(nil))
}

// MaskCard returns a safe masked preview ("****" + last 4 characters).
func MaskCard(plaintext string) string {
	runes := []rune(plaintext)
	if len(runes) <= 4 {
		return "****"
	}
	return "****" + string(runes[len(runes)-4:])
}
