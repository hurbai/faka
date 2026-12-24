package payment

import (
	"context"
	"errors"
	"net/http"
)

// MockProvider is strictly gated by FAKA_ENABLE_MOCK_PAY=true.
type MockProvider struct {
	envEnabled bool
}

func NewMockProvider(envEnabled bool) *MockProvider {
	return &MockProvider{envEnabled: envEnabled}
}

func (p *MockProvider) Name() string {
	return "mock"
}

func (p *MockProvider) CreatePayment(_ context.Context, req CreatePaymentRequest) (*CreatePaymentResult, error) {
	if !p.envEnabled {
		return nil, ErrProviderDisabled
	}
	return &CreatePaymentResult{
		PayMode: "mock",
		TradeNo: "MOCK-" + req.OrderNo,
	}, nil
}

func (p *MockProvider) VerifyNotify(_ context.Context, _ *http.Request) (*NotifyResult, error) {
	return nil, errors.New("mock provider does not use async notify")
}

func (p *MockProvider) QueryPayment(_ context.Context, _ string) (*QueryResult, error) {
	return nil, ErrUnsupportedQuery
}
