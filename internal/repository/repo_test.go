package repository

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"faka/internal/security"
)

func TestFulfillOrderAtomicIdempotencyAndAmountCheck(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test.db")

	db, err := OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB failed: %v", err)
	}
	defer db.Close()

	cipher, err := security.NewCipher("test-key-for-unit-tests", false)
	if err != nil {
		t.Fatalf("NewCipher failed: %v", err)
	}

	repo := New(db)
	if err := repo.Seed(ctx, cipher); err != nil {
		t.Fatalf("Seed failed: %v", err)
	}

	products, err := repo.ListProducts(ctx, true, 0, "")
	if err != nil || len(products) == 0 || len(products[0].SKUs) == 0 {
		t.Fatalf("ListProducts failed: %v", err)
	}
	prod := products[0]
	sku := prod.SKUs[0]
	initialStock := sku.Stock

	orderNo := "FK20261224TESTORDER000001"
	order := &Order{
		OrderNo:        orderNo,
		ProductID:      prod.ID,
		SKUID:          sku.ID,
		ProductName:    prod.Name,
		SKUName:        sku.Name,
		Quantity:       2,
		UnitPriceFen:   sku.PriceFen,
		TotalAmountFen: sku.PriceFen * 2,
		BuyerEmail:     "buyer@example.com",
		QueryPwdHash:   "dummy-hash",
		PayChannel:     "mock",
		PayProvider:    "mock",
		Status:         "pending",
		ExpiresAt:      time.Now().Add(15 * time.Minute),
	}
	if err := repo.CreateOrder(ctx, order); err != nil {
		t.Fatalf("CreateOrder failed: %v", err)
	}

	// 1. Amount mismatch must be rejected
	if _, err := repo.FulfillOrderAtomic(ctx, orderNo, "T1", order.TotalAmountFen-1, false); !errors.Is(err, ErrAmountMismatch) {
		t.Fatalf("expected ErrAmountMismatch, got %v", err)
	}

	// 2. Exact amount succeeds and claims 2 cards
	res, err := repo.FulfillOrderAtomic(ctx, orderNo, "T1", order.TotalAmountFen, false)
	if err != nil {
		t.Fatalf("FulfillOrderAtomic failed: %v", err)
	}
	if res.AlreadyDelivered || res.InsufficientStock || res.Order.Status != "delivered" {
		t.Fatalf("unexpected fulfill result: %+v", res)
	}
	if res.RemainingStock != initialStock-2 {
		t.Fatalf("expected remaining stock %d, got %d", initialStock-2, res.RemainingStock)
	}

	cards, err := repo.GetCardsByOrderNo(ctx, orderNo)
	if err != nil || len(cards) != 2 {
		t.Fatalf("expected 2 delivered cards, got %d (err=%v)", len(cards), err)
	}

	// 3. Repeated callback must be strictly idempotent (no additional cards claimed)
	res2, err := repo.FulfillOrderAtomic(ctx, orderNo, "T1", order.TotalAmountFen, false)
	if err != nil {
		t.Fatalf("duplicate FulfillOrderAtomic failed: %v", err)
	}
	if !res2.AlreadyDelivered {
		t.Fatal("expected AlreadyDelivered=true on duplicate callback")
	}
	cards2, err := repo.GetCardsByOrderNo(ctx, orderNo)
	if err != nil || len(cards2) != 2 {
		t.Fatalf("expected still 2 delivered cards after duplicate callback, got %d", len(cards2))
	}

	// 4. Backup via VACUUM INTO must produce a valid non-empty file
	backupPath := filepath.Join(tmpDir, "backup.db")
	if err := repo.Backup(ctx, backupPath); err != nil {
		t.Fatalf("Backup failed: %v", err)
	}
	info, err := os.Stat(backupPath)
	if err != nil || info.Size() == 0 {
		t.Fatalf("backup file invalid: err=%v info=%v", err, info)
	}

	// 5. ListCards search by order_no, batch_note, product_name, sku_name, and #ID
	byOrder, totalOrder, err := repo.ListCards(ctx, 0, "", "  "+orderNo+"  ", 1, 20)
	if err != nil || totalOrder != 2 || len(byOrder) != 2 {
		t.Fatalf("ListCards by order_no got total=%d len=%d err=%v, want 2", totalOrder, len(byOrder), err)
	}
	byID, totalID, err := repo.ListCards(ctx, 0, "", "#"+strconv.FormatInt(byOrder[0].ID, 10), 1, 20)
	if err != nil || totalID != 1 || len(byID) != 1 || byID[0].ID != byOrder[0].ID {
		t.Fatalf("ListCards by #ID got total=%d len=%d err=%v", totalID, len(byID), err)
	}
	byProd, totalProd, err := repo.ListCards(ctx, 0, "", prod.Name, 1, 20)
	if err != nil || totalProd == 0 || len(byProd) == 0 {
		t.Fatalf("ListCards by product_name got total=%d err=%v", totalProd, err)
	}
	byBatch, totalBatch, err := repo.ListCards(ctx, 0, "", "初始化示例库存", 1, 20)
	if err != nil || totalBatch == 0 || len(byBatch) == 0 {
		t.Fatalf("ListCards by batch_note got total=%d err=%v", totalBatch, err)
	}
}

func TestMigrateQueryPwdCiphertextOnLegacyDB(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "legacy.db")

	// Simulate an existing DB created before query_pwd_ciphertext existed
	db1, err := OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB 1 failed: %v", err)
	}
	if _, err := db1.Exec(`ALTER TABLE orders DROP COLUMN query_pwd_ciphertext`); err != nil {
		t.Fatalf("drop column to simulate legacy db: %v", err)
	}
	_ = db1.Close()

	// Re-opening must safely add query_pwd_ciphertext idempotently
	db2, err := OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB 2 (migration) failed: %v", err)
	}
	defer db2.Close()

	if err := migrateAddColumnIfMissing(db2, "orders", "query_pwd_ciphertext", "TEXT NOT NULL DEFAULT ''"); err != nil {
		t.Fatalf("second idempotent migration call failed: %v", err)
	}
}
