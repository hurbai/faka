package payment

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCNYFenToBaseMicroUSDT(t *testing.T) {
	// 1500 fen = 15.00 CNY / 7.25 = 2.0689655... -> ceil 4 decimals = 20690 (2.0690 USDT)
	micro, err := CNYFenToBaseMicroUSDT(1500, "7.25")
	if err != nil || micro != 20690 {
		t.Fatalf("CNYFenToBaseMicroUSDT(1500, 7.25) = (%d, %v), want 20690", micro, err)
	}
	if _, err := CNYFenToBaseMicroUSDT(1500, "0"); err == nil {
		t.Fatal("expected error for zero rate")
	}
}

func TestQueryTRC20Exact6DecimalMatching(t *testing.T) {
	now := time.Now()
	addr := "TTestMerchantAddress1234567890"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("TRON-PRO-API-KEY") != "my-tron-key" {
			t.Errorf("expected TRON-PRO-API-KEY header, got %q", r.Header.Get("TRON-PRO-API-KEY"))
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]any{
				{
					// Old tx before createdAfter -> must be ignored
					"transaction_id":  "tx_old",
					"to":              addr,
					"value":           "2070100",
					"block_timestamp": now.Add(-10 * time.Minute).UnixMilli(),
					"token_info":      map[string]any{"address": trc20USDTContract, "decimals": 6},
				},
				{
					// Underpayment (2.0700 instead of 2.0701) -> must be ignored
					"transaction_id":  "tx_underpaid",
					"to":              addr,
					"value":           "2070000",
					"block_timestamp": now.Add(10 * time.Second).UnixMilli(),
					"token_info":      map[string]any{"address": trc20USDTContract, "decimals": 6},
				},
				{
					// Exact match: 2.0701 USDT = 2070100 (6 decimals)
					"transaction_id":  "tx_exact_match",
					"to":              addr,
					"value":           "2070100",
					"block_timestamp": now.Add(30 * time.Second).UnixMilli(),
					"token_info":      map[string]any{"address": trc20USDTContract, "decimals": 6},
				},
			},
		})
	}))
	defer srv.Close()

	origBase := tronGridBaseURL
	tronGridBaseURL = srv.URL
	defer func() { tronGridBaseURL = origBase }()

	paid, txHash, err := QueryTRC20(context.Background(), addr, "2.0701", now, "my-tron-key")
	if err != nil || !paid || txHash != "tx_exact_match" {
		t.Fatalf("QueryTRC20 exact match got (%v, %q, %v), want (true, tx_exact_match, nil)", paid, txHash, err)
	}

	// Non-matching amount must return paid=false
	paid2, _, err2 := QueryTRC20(context.Background(), addr, "2.0702", now, "my-tron-key")
	if err2 != nil || paid2 {
		t.Fatalf("QueryTRC20 non-match got (%v, %v), want (false, nil)", paid2, err2)
	}
}

func TestQueryBEP20Exact18DecimalBigIntMatching(t *testing.T) {
	now := time.Now()
	addr := "0x1234567890abcdef1234567890abcdef12345678"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"status":  "1",
			"message": "OK",
			"result": []map[string]any{
				{
					// Underpayment: 2.0700 * 10^18
					"hash":            "0xunderpaid",
					"to":              addr,
					"value":           "2070000000000000000",
					"timeStamp":       fmt.Sprintf("%d", now.Add(5*time.Second).Unix()),
					"contractAddress": bep20USDTContract,
				},
				{
					// Exact 18-decimal match: 2.0701 * 10^18 = 2070100000000000000
					"hash":            "0xexactbep20",
					"to":              addr,
					"value":           "2070100000000000000",
					"timeStamp":       fmt.Sprintf("%d", now.Add(15*time.Second).Unix()),
					"contractAddress": bep20USDTContract,
				},
			},
		})
	}))
	defer srv.Close()

	origBase := bscScanBaseURL
	bscScanBaseURL = srv.URL
	defer func() { bscScanBaseURL = origBase }()

	paid, txHash, err := QueryBEP20(context.Background(), addr, "2.0701", now, "bsc-key")
	if err != nil || !paid || txHash != "0xexactbep20" {
		t.Fatalf("QueryBEP20 exact match got (%v, %q, %v), want (true, 0xexactbep20, nil)", paid, txHash, err)
	}

	paid2, _, err2 := QueryBEP20(context.Background(), addr, "2.0705", now, "bsc-key")
	if err2 != nil || paid2 {
		t.Fatalf("QueryBEP20 underpaid/mismatch got (%v, %v), want (false, nil)", paid2, err2)
	}
}

func TestBinancePaySigningAndTransactionMatching(t *testing.T) {
	secret := "binance-test-secret-key"
	sig := SignBinanceQuery("timestamp=1700000000000&recvWindow=10000", secret)
	if len(sig) != 64 {
		t.Fatalf("expected 64-char hex HMAC-SHA256, got %q", sig)
	}

	now := time.Now()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-MBX-APIKEY") != "my-binance-key" {
			t.Errorf("missing X-MBX-APIKEY")
		}
		q := r.URL.Query()
		gotSig := q.Get("signature")
		rawQuery := fmt.Sprintf("timestamp=%s&recvWindow=%s", q.Get("timestamp"), q.Get("recvWindow"))
		if gotSig != SignBinanceQuery(rawQuery, secret) {
			t.Errorf("invalid Binance signature")
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"code": "000000",
			"data": []map[string]any{
				{
					// Wrong currency -> reject
					"transactionId":   "bp_wrong_curr",
					"transactionTime": now.Add(10 * time.Second).UnixMilli(),
					"amount":          "2.0701",
					"currency":        "BUSD",
					"note":            "FK20261225ORDER1",
				},
				{
					// Outgoing transfer (negative) -> reject
					"transactionId":   "bp_outgoing",
					"transactionTime": now.Add(10 * time.Second).UnixMilli(),
					"amount":          "-2.0701",
					"currency":        "USDT",
					"note":            "FK20261225ORDER1",
				},
				{
					// Old timestamp -> reject
					"transactionId":   "bp_old",
					"transactionTime": now.Add(-5 * time.Minute).UnixMilli(),
					"amount":          "2.0701",
					"currency":        "USDT",
					"note":            "FK20261225ORDER1",
				},
				{
					// Underpayment even with order note -> reject
					"transactionId":   "bp_underpaid",
					"transactionTime": now.Add(10 * time.Second).UnixMilli(),
					"amount":          "2.0000",
					"currency":        "USDT",
					"note":            "FK20261225ORDER_UNDER",
				},
				{
					// Match via note + amount >= expected
					"transactionId":   "bp_note_match",
					"transactionTime": now.Add(20 * time.Second).UnixMilli(),
					"amount":          "2.1000",
					"currency":        "USDT",
					"note":            "Pay for FK20261225ORDER_NOTE",
				},
				{
					// Match via exact unique microUSDT amount without note
					"transactionId":   "bp_exact_match",
					"transactionTime": now.Add(25 * time.Second).UnixMilli(),
					"amount":          "2.0703",
					"currency":        "USDT",
					"note":            "",
				},
			},
		})
	}))
	defer srv.Close()

	// 1. Note match (amount >= expected)
	paid, txID, err := QueryBinancePayTransactions(context.Background(), srv.URL, "my-binance-key", secret, "FK20261225ORDER_NOTE", "2.0701", now)
	if err != nil || !paid || txID != "bp_note_match" {
		t.Fatalf("Binance note match got (%v, %q, %v), want (true, bp_note_match, nil)", paid, txID, err)
	}

	// 2. Exact micro-amount match (no note)
	paid2, txID2, err2 := QueryBinancePayTransactions(context.Background(), srv.URL, "my-binance-key", secret, "FK20261225ORDER_EXACT", "2.0703", now)
	if err2 != nil || !paid2 || txID2 != "bp_exact_match" {
		t.Fatalf("Binance exact match got (%v, %q, %v), want (true, bp_exact_match, nil)", paid2, txID2, err2)
	}

	// 3. Underpayment even with matching note must fail
	paid3, _, err3 := QueryBinancePayTransactions(context.Background(), srv.URL, "my-binance-key", secret, "FK20261225ORDER_UNDER", "2.0701", now)
	if err3 != nil || paid3 {
		t.Fatalf("Binance underpayment got (%v, %v), want (false, nil)", paid3, err3)
	}

	// 4. Note written for ORDER_NOTE (amount 2.1000) must NOT match a different order expecting 2.1000
	paidCross, _, errCross := QueryBinancePayTransactions(context.Background(), srv.URL, "my-binance-key", secret, "FK20261225ORDER_OTHER", "2.1000", now)
	if errCross != nil || paidCross {
		t.Fatalf("Binance transfer noted for another order must not cross-match by amount: got (%v, %v)", paidCross, errCross)
	}

	// 5. Excluded already-consumed txID must be skipped
	paidExcluded, _, errExcluded := QueryBinancePayTransactions(
		context.Background(), srv.URL, "my-binance-key", secret, "FK20261225ORDER_EXACT", "2.0703", now,
		map[string]bool{"bp_exact_match": true},
	)
	if errExcluded != nil || paidExcluded {
		t.Fatalf("Excluded Binance txID should be skipped, got (%v, %v)", paidExcluded, errExcluded)
	}
}
