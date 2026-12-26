package payment

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
)

var (
	ErrProviderDisabled = errors.New("payment provider is disabled")
	ErrUnsupportedQuery = errors.New("payment provider does not support active query")
)

type CreatePaymentRequest struct {
	OrderNo    string
	Subject    string
	AmountFen  int64
	PayChannel string // alipay_f2f | epay_alipay | epay_wxpay | epay_qqpay | mock
	ClientIP   string
	NotifyURL  string
	ReturnURL  string
	ExpireMin  int
}

type CreatePaymentResult struct {
	PayMode string // qrcode | redirect | mock
	PayURL  string
	QRCode  string
	TradeNo string
}

type NotifyResult struct {
	OrderNo       string
	TradeNo       string
	PaidAmountFen int64
	RawStatus     string
}

type QueryResult struct {
	Paid          bool
	OrderNo       string
	TradeNo       string
	PaidAmountFen int64
	RawStatus     string
}

// PaymentProvider is the unified abstraction for payment gateways. All amounts are int64 fen.
type PaymentProvider interface {
	Name() string
	CreatePayment(ctx context.Context, req CreatePaymentRequest) (*CreatePaymentResult, error)
	VerifyNotify(ctx context.Context, r *http.Request) (*NotifyResult, error)
	QueryPayment(ctx context.Context, orderNo string) (*QueryResult, error)
}

// FenToYuan formats integer fen as a 2-decimal yuan string (e.g. 1990 -> "19.90").
func FenToYuan(fen int64) string {
	sign := ""
	if fen < 0 {
		sign = "-"
		fen = -fen
	}
	return fmt.Sprintf("%s%d.%02d", sign, fen/100, fen%100)
}

// YuanToFen parses a decimal yuan string into integer fen without floating-point rounding.
func YuanToFen(s string) (int64, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0, errors.New("empty amount")
	}
	if strings.HasPrefix(s, "-") || strings.HasPrefix(s, "+") {
		return 0, fmt.Errorf("invalid amount sign: %q", s)
	}
	parts := strings.Split(s, ".")
	if len(parts) > 2 {
		return 0, fmt.Errorf("invalid amount format: %q", s)
	}
	yuanPart := parts[0]
	if yuanPart == "" {
		yuanPart = "0"
	}
	yuan, err := strconv.ParseInt(yuanPart, 10, 64)
	if err != nil || yuan < 0 || yuan > 1_000_000_000 {
		return 0, fmt.Errorf("invalid yuan part: %q", s)
	}

	var fenPart int64
	if len(parts) == 2 {
		frac := parts[1]
		if len(frac) == 0 {
			fenPart = 0
		} else if len(frac) == 1 {
			v, err := strconv.ParseInt(frac, 10, 64)
			if err != nil || v < 0 {
				return 0, fmt.Errorf("invalid fraction part: %q", s)
			}
			fenPart = v * 10
		} else if len(frac) == 2 {
			v, err := strconv.ParseInt(frac, 10, 64)
			if err != nil || v < 0 {
				return 0, fmt.Errorf("invalid fraction part: %q", s)
			}
			fenPart = v
		} else {
			return 0, fmt.Errorf("too many decimal places: %q", s)
		}
	}
	return yuan*100 + fenPart, nil
}
