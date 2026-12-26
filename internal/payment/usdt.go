package payment

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"math/big"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const (
	trc20USDTContract = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
	bep20USDTContract = "0x55d398326f99059fF775485246999027B3197955"
)

var (
	// Overridable in unit tests
	tronGridBaseURL = "https://api.trongrid.io"
	bscScanBaseURL  = "https://api.bscscan.com/api"
)

type USDTConfig struct {
	EnableTRC20    bool   `json:"enable_trc20"`
	TRC20Address   string `json:"trc20_address"`
	EnableBEP20    bool   `json:"enable_bep20"`
	BEP20Address   string `json:"bep20_address"`
	CNYRate        string `json:"cny_rate"`
	TronGridAPIKey string `json:"-"`
	BSCScanAPIKey  string `json:"-"`
}

// CNYFenToBaseMicroUSDT converts integer CNY fen to integer microUSDT (1/10000 USDT = 4 decimals),
// rounding up so the merchant never loses precision.
func CNYFenToBaseMicroUSDT(amountFen int64, rateStr string) (int64, error) {
	if amountFen <= 0 {
		return 0, errors.New("amount must be positive")
	}
	rateStr = strings.TrimSpace(rateStr)
	if rateStr == "" {
		rateStr = "7.25"
	}
	rate, err := strconv.ParseFloat(rateStr, 64)
	if err != nil || rate <= 0 || math.IsNaN(rate) || math.IsInf(rate, 0) {
		return 0, fmt.Errorf("invalid cny_rate: %q", rateStr)
	}
	// yuan = amountFen / 100.0; usdt = yuan / rate; microUSDT = ceil(usdt * 10000)
	micro := int64(math.Ceil((float64(amountFen) / 100.0 / rate) * 10000.0))
	if micro < 1 {
		micro = 1
	}
	return micro, nil
}

// ParseMicroUSDT parses a decimal USDT string (up to 4 decimals) into exact integer microUSDT (1/10000 USDT).
func ParseMicroUSDT(s string) (int64, error) {
	s = strings.TrimSpace(s)
	if s == "" || strings.HasPrefix(s, "-") || strings.HasPrefix(s, "+") {
		return 0, fmt.Errorf("invalid USDT amount: %q", s)
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 {
		return 0, fmt.Errorf("invalid USDT amount: %q", s)
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || whole < 0 {
		return 0, fmt.Errorf("invalid USDT whole part: %q", s)
	}
	var frac int64
	if len(parts) == 2 {
		f := parts[1]
		if len(f) > 4 {
			// Ensure trailing digits beyond 4 decimals are zero if any
			for _, ch := range f[4:] {
				if ch != '0' {
					return 0, fmt.Errorf("USDT amount has >4 non-zero decimals: %q", s)
				}
			}
			f = f[:4]
		}
		for len(f) < 4 {
			f += "0"
		}
		v, err := strconv.ParseInt(f, 10, 64)
		if err != nil || v < 0 {
			return 0, fmt.Errorf("invalid USDT fraction part: %q", s)
		}
		frac = v
	}
	return whole*10000 + frac, nil
}

// QueryTRC20 checks TronGrid confirmed TRC20 USDT transfers to address matching expectedAmount (6 decimals)
// with block_timestamp >= createdAfter, skipping any transaction IDs present in excludeTxIDs.
func QueryTRC20(ctx context.Context, address, expectedAmount string, createdAfter time.Time, apiKey string, excludeTxIDs ...map[string]bool) (bool, string, error) {
	address = strings.TrimSpace(address)
	if address == "" {
		return false, "", errors.New("trc20 address is empty")
	}
	expectedMicro, err := ParseMicroUSDT(expectedAmount)
	if err != nil {
		return false, "", err
	}
	// TRC20 USDT has 6 decimals: microUSDT (4 decimals) * 100
	expectedRaw := new(big.Int).Mul(big.NewInt(expectedMicro), big.NewInt(100))

	endpoint := fmt.Sprintf("%s/v1/accounts/%s/transactions/trc20?only_confirmed=true&only_to=true&limit=50&contract_address=%s",
		strings.TrimRight(tronGridBaseURL, "/"), url.PathEscape(address), trc20USDTContract)

	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, "", err
	}
	if k := strings.TrimSpace(apiKey); k != "" {
		req.Header.Set("TRON-PRO-API-KEY", k)
	}

	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return false, "", fmt.Errorf("trongrid request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, "", fmt.Errorf("trongrid status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return false, "", err
	}

	var parsed struct {
		Data []struct {
			TransactionID  string `json:"transaction_id"`
			To             string `json:"to"`
			Value          string `json:"value"`
			BlockTimestamp int64  `json:"block_timestamp"`
			TokenInfo      struct {
				Address  string `json:"address"`
				Decimals int    `json:"decimals"`
			} `json:"token_info"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return false, "", fmt.Errorf("trongrid parse: %w", err)
	}

	var excluded map[string]bool
	if len(excludeTxIDs) > 0 {
		excluded = excludeTxIDs[0]
	}
	minMS := createdAfter.UnixMilli()
	for _, tx := range parsed.Data {
		txID := strings.TrimSpace(tx.TransactionID)
		if txID == "" || (excluded != nil && excluded[txID]) {
			continue
		}
		if tx.BlockTimestamp < minMS {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(tx.To), address) {
			continue
		}
		if tx.TokenInfo.Address != "" && tx.TokenInfo.Address != trc20USDTContract {
			continue
		}
		val, ok := new(big.Int).SetString(strings.TrimSpace(tx.Value), 10)
		if !ok {
			continue
		}
		if val.Cmp(expectedRaw) == 0 {
			return true, txID, nil
		}
	}
	return false, "", nil
}

// QueryBEP20 checks BSCScan-compatible BEP20 USDT transfers to address matching expectedAmount (18 decimals)
// with timestamp >= createdAfter, skipping any transaction hashes present in excludeTxIDs.
func QueryBEP20(ctx context.Context, address, expectedAmount string, createdAfter time.Time, apiKey string, excludeTxIDs ...map[string]bool) (bool, string, error) {
	address = strings.TrimSpace(address)
	if address == "" {
		return false, "", errors.New("bep20 address is empty")
	}
	expectedMicro, err := ParseMicroUSDT(expectedAmount)
	if err != nil {
		return false, "", err
	}
	// BEP20 USDT has 18 decimals: microUSDT (4 decimals) * 10^14
	scale := new(big.Int).Exp(big.NewInt(10), big.NewInt(14), nil)
	expectedRaw := new(big.Int).Mul(big.NewInt(expectedMicro), scale)

	q := url.Values{}
	q.Set("module", "account")
	q.Set("action", "tokentx")
	q.Set("contractaddress", bep20USDTContract)
	q.Set("address", address)
	q.Set("sort", "desc")
	q.Set("page", "1")
	q.Set("offset", "50")
	if k := strings.TrimSpace(apiKey); k != "" {
		q.Set("apikey", k)
	}

	endpoint := strings.TrimRight(bscScanBaseURL, "/") + "?" + q.Encode()

	reqCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, "", err
	}
	resp, err := (&http.Client{Timeout: 10 * time.Second}).Do(req)
	if err != nil {
		return false, "", fmt.Errorf("bscscan request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return false, "", fmt.Errorf("bscscan status %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if err != nil {
		return false, "", err
	}

	var parsed struct {
		Status  string          `json:"status"`
		Message string          `json:"message"`
		Result  json.RawMessage `json:"result"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return false, "", fmt.Errorf("bscscan parse: %w", err)
	}

	var txs []struct {
		Hash            string `json:"hash"`
		To              string `json:"to"`
		Value           string `json:"value"`
		TimeStamp       string `json:"timeStamp"`
		ContractAddress string `json:"contractAddress"`
	}
	if err := json.Unmarshal(parsed.Result, &txs); err != nil {
		// BSCScan returns string message when no transactions found
		if parsed.Status == "0" && strings.Contains(strings.ToLower(parsed.Message), "no transactions") {
			return false, "", nil
		}
		return false, "", fmt.Errorf("bscscan result: %s", string(parsed.Result))
	}

	var excluded map[string]bool
	if len(excludeTxIDs) > 0 {
		excluded = excludeTxIDs[0]
	}
	minSec := createdAfter.Unix()
	for _, tx := range txs {
		txHash := strings.TrimSpace(tx.Hash)
		if txHash == "" || (excluded != nil && excluded[txHash]) {
			continue
		}
		ts, err := strconv.ParseInt(strings.TrimSpace(tx.TimeStamp), 10, 64)
		if err != nil || ts < minSec {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(tx.To), address) {
			continue
		}
		if tx.ContractAddress != "" && !strings.EqualFold(tx.ContractAddress, bep20USDTContract) {
			continue
		}
		val, ok := new(big.Int).SetString(strings.TrimSpace(tx.Value), 10)
		if !ok {
			continue
		}
		if val.Cmp(expectedRaw) == 0 {
			return true, txHash, nil
		}
	}
	return false, "", nil
}
