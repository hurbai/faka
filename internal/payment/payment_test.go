package payment

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"testing"
)

func TestYuanToFenAndFenToYuan(t *testing.T) {
	cases := []struct {
		yuan string
		fen  int64
	}{
		{"0.01", 1},
		{"19.90", 1990},
		{"19.9", 1990},
		{"100", 10000},
		{"1234.56", 123456},
	}
	for _, tc := range cases {
		got, err := YuanToFen(tc.yuan)
		if err != nil || got != tc.fen {
			t.Fatalf("YuanToFen(%q) = (%d, %v), want %d", tc.yuan, got, err, tc.fen)
		}
	}
	if _, err := YuanToFen("-1.00"); err == nil {
		t.Fatal("expected error for negative amount")
	}
	if _, err := YuanToFen("1.234"); err == nil {
		t.Fatal("expected error for >2 decimal places")
	}
	if got := FenToYuan(1990); got != "19.90" {
		t.Fatalf("FenToYuan(1990) = %q, want 19.90", got)
	}
}

func TestAlipayRSA2SignVerifyAndKeyFormats(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate rsa key: %v", err)
	}

	// PKCS#1 PEM
	pkcs1PEM := string(pem.EncodeToMemory(&pem.Block{
		Type:  "RSA PRIVATE KEY",
		Bytes: x509.MarshalPKCS1PrivateKey(priv),
	}))
	if _, err := ParseRSAPrivateKey(pkcs1PEM); err != nil {
		t.Fatalf("ParseRSAPrivateKey PKCS#1 PEM failed: %v", err)
	}

	// PKCS#8 raw base64
	pkcs8DER, err := x509.MarshalPKCS8PrivateKey(priv)
	if err != nil {
		t.Fatalf("marshal pkcs8: %v", err)
	}
	pkcs8Raw := base64.StdEncoding.EncodeToString(pkcs8DER)
	if _, err := ParseRSAPrivateKey(pkcs8Raw); err != nil {
		t.Fatalf("ParseRSAPrivateKey PKCS#8 raw base64 failed: %v", err)
	}

	// Public key raw base64
	pubDER, err := x509.MarshalPKIXPublicKey(&priv.PublicKey)
	if err != nil {
		t.Fatalf("marshal pkix pub: %v", err)
	}
	pubRaw := base64.StdEncoding.EncodeToString(pubDER)

	provider, err := NewAlipayF2FProvider(AlipayF2FConfig{
		AppID:           "2021000123456789",
		PrivateKey:      pkcs8Raw,
		AlipayPublicKey: pubRaw,
	})
	if err != nil {
		t.Fatalf("NewAlipayF2FProvider failed: %v", err)
	}

	notifyParams := map[string]string{
		"app_id":       "2021000123456789",
		"out_trade_no": "FK20261224AABBCCDD11223344",
		"trade_no":     "2026122422001400001",
		"trade_status": "TRADE_SUCCESS",
		"total_amount": "15.00",
		"sign_type":    "RSA2",
	}
	// Alipay async notify signs without sign_type
	signContentParams := map[string]string{
		"app_id":       notifyParams["app_id"],
		"out_trade_no": notifyParams["out_trade_no"],
		"trade_no":     notifyParams["trade_no"],
		"trade_status": notifyParams["trade_status"],
		"total_amount": notifyParams["total_amount"],
	}
	sig, err := SignAlipayRSA2(priv, signContentParams)
	if err != nil {
		t.Fatalf("SignAlipayRSA2 failed: %v", err)
	}
	notifyParams["sign"] = sig

	res, err := provider.VerifyNotifyParams(notifyParams)
	if err != nil {
		t.Fatalf("VerifyNotifyParams failed: %v", err)
	}
	if res.OrderNo != "FK20261224AABBCCDD11223344" || res.PaidAmountFen != 1500 {
		t.Fatalf("unexpected notify result: %+v", res)
	}

	// Tampered amount must fail
	notifyParams["total_amount"] = "0.01"
	if _, err := provider.VerifyNotifyParams(notifyParams); err == nil {
		t.Fatal("expected tampered notify to fail signature verification")
	}
}

func TestEpayMD5SignAndVerify(t *testing.T) {
	provider, err := NewEpayProvider(EpayConfig{
		GatewayURL:  "https://pay.example.com",
		PID:         "1001",
		MerchantKey: "super-secret-merchant-key",
	})
	if err != nil {
		t.Fatalf("NewEpayProvider failed: %v", err)
	}

	params := map[string]string{
		"pid":          "1001",
		"trade_no":     "EPAY20261224001",
		"out_trade_no": "FK202612241122334455667788",
		"type":         "alipay",
		"name":         "Test Product",
		"money":        "29.90",
		"trade_status": "TRADE_SUCCESS",
		"sign_type":    "MD5",
	}
	params["sign"] = SignEpayMD5(params, "super-secret-merchant-key")

	res, err := provider.VerifyNotifyParams(params)
	if err != nil {
		t.Fatalf("VerifyNotifyParams failed: %v", err)
	}
	if res.PaidAmountFen != 2990 || res.OrderNo != "FK202612241122334455667788" {
		t.Fatalf("unexpected epay result: %+v", res)
	}

	params["money"] = "0.01"
	if _, err := provider.VerifyNotifyParams(params); err == nil {
		t.Fatal("expected tampered epay notify to fail")
	}
}
