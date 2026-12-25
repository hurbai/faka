package payment

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type BinancePayConfig struct {
	BinanceUID string `json:"binance_uid"`
	QRImage    string `json:"qr_image"`
	CNYRate    string `json:"cny_rate"`
	APIBaseURL string `json:"api_base_url"`
	APIKey     string `json:"-"`
	APISecret  string `json:"-"`
}

// SignBinanceQuery signs a Binance SAPI query string with HMAC-SHA256 (lowercase hex).
func SignBinanceQuery(query, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(query))
	return hex.EncodeToString(mac.Sum(nil))
}

// QueryBinancePayTransactions queries GET <apiBaseURL>/sapi/v1/pay/transactions using a personal
// read-only Binance API key and matches incoming USDT transfers by (note contains orderNo AND amount >= expected)
// OR exact microUSDT amount match, with transactionTime >= createdAfter.
func QueryBinancePayTransactions(
	ctx context.Context,
	apiBaseURL, apiKey, apiSecret, orderNo, expectedAmount string,
	createdAfter time.Time,
) (bool, string, error) {
	apiBaseURL = strings.TrimRight(strings.TrimSpace(apiBaseURL), "/")
	if apiBaseURL == "" {
		apiBaseURL = "https://api.binance.com"
	}
	apiKey = strings.TrimSpace(apiKey)
	apiSecret = strings.TrimSpace(apiSecret)
	if apiKey == "" || apiSecret == "" {
		return false, "", errors.New("binance_pay api_key and api_secret are required")
	}

	expectedMicro, err := ParseMicroUSDT(expectedAmount)
	if err != nil {
		return false, "", err
	}

	query := fmt.Sprintf("timestamp=%d&recvWindow=10000", time.Now().UnixMilli())
	sig := SignBinanceQuery(query, apiSecret)
	endpoint := fmt.Sprintf("%s/sapi/v1/pay/transactions?%s&signature=%s", apiBaseURL, query, sig)

	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, "", err
	}
	req.Header.Set("X-MBX-APIKEY", apiKey)

	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return false, "", fmt.Errorf("binance pay request: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return false, "", err
	}
	if resp.StatusCode != http.StatusOK {
		return false, "", fmt.Errorf("binance pay status %d", resp.StatusCode)
	}

	var parsed struct {
		Code    string `json:"code"`
		Message string `json:"message"`
		Data    []struct {
			OrderType       string `json:"orderType"`
			TransactionID   string `json:"transactionId"`
			TransactionTime int64  `json:"transactionTime"`
			Amount          string `json:"amount"`
			Currency        string `json:"currency"`
			Note            string `json:"note"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return false, "", fmt.Errorf("binance pay parse: %w", err)
	}
	if parsed.Code != "" && parsed.Code != "000000" {
		return false, "", fmt.Errorf("binance pay api error: code=%s msg=%s", parsed.Code, parsed.Message)
	}

	minMS := createdAfter.UnixMilli()
	for _, tx := range parsed.Data {
		if tx.TransactionTime < minMS {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(tx.Currency), "USDT") {
			continue
		}
		amtStr := strings.TrimSpace(tx.Amount)
		// Incoming transfers have positive amount; skip outgoing ("-...")
		if amtStr == "" || strings.HasPrefix(amtStr, "-") {
			continue
		}
		txMicro, err := ParseMicroUSDT(amtStr)
		if err != nil || txMicro <= 0 {
			continue
		}

		// Match 1: buyer wrote orderNo in transfer note AND amount >= expected
		if orderNo != "" && strings.Contains(tx.Note, orderNo) && txMicro >= expectedMicro {
			return true, tx.TransactionID, nil
		}
		// Match 2: exact unique microUSDT amount match
		if txMicro == expectedMicro {
			return true, tx.TransactionID, nil
		}
	}
	return false, "", nil
}
