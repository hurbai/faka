package events

import (
	"context"
	"log"
	"time"
)

// OrderPaidEvent is emitted when an order payment is confirmed.
type OrderPaidEvent struct {
	OrderNo        string
	ProductName    string
	SKUName        string
	Quantity       int
	TotalAmountFen int64
	PayChannel     string
	BuyerEmail     string
	PaidAt         time.Time
}

// CardDeliveredEvent is emitted when digital cards are delivered for an order.
// It intentionally excludes plaintext card keys to prevent accidental leakage.
type CardDeliveredEvent struct {
	OrderNo     string
	ProductName string
	SKUName     string
	Quantity    int
	BuyerEmail  string
	DeliveredAt time.Time
}

// LowStockEvent is emitted when a SKU's available card count falls at or below its threshold.
type LowStockEvent struct {
	SKUID       int64
	ProductName string
	SKUName     string
	Remaining   int
	Threshold   int
}

// Notifier defines extension hooks for external notifications (e.g., Telegram Bot, Webhook, Email).
type Notifier interface {
	OnOrderPaid(ctx context.Context, ev OrderPaidEvent)
	OnCardDelivered(ctx context.Context, ev CardDeliveredEvent)
	OnLowStock(ctx context.Context, ev LowStockEvent)
}

// LogNotifier is the default Notifier that records structured operational logs without sensitive data.
type LogNotifier struct{}

func NewLogNotifier() *LogNotifier {
	return &LogNotifier{}
}

func (n *LogNotifier) OnOrderPaid(_ context.Context, ev OrderPaidEvent) {
	log.Printf("[EVENT][OrderPaid] order=%s product=%q sku=%q qty=%d amount_fen=%d channel=%s",
		ev.OrderNo, ev.ProductName, ev.SKUName, ev.Quantity, ev.TotalAmountFen, ev.PayChannel)
}

func (n *LogNotifier) OnCardDelivered(_ context.Context, ev CardDeliveredEvent) {
	log.Printf("[EVENT][CardDelivered] order=%s product=%q sku=%q qty=%d",
		ev.OrderNo, ev.ProductName, ev.SKUName, ev.Quantity)
}

func (n *LogNotifier) OnLowStock(_ context.Context, ev LowStockEvent) {
	log.Printf("[EVENT][LowStock] sku_id=%d product=%q sku=%q remaining=%d threshold=%d",
		ev.SKUID, ev.ProductName, ev.SKUName, ev.Remaining, ev.Threshold)
}
