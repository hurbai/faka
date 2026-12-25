package service

import (
	"context"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"faka/internal/repository"
	"faka/internal/security"
)

func TestAdminService_ListCardsMaskedSearchByCardKey(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "cards-search.db")

	db, err := repository.OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB failed: %v", err)
	}
	defer db.Close()

	cipher, err := security.NewCipher("test-card-search-key-32-bytes!!!", false)
	if err != nil {
		t.Fatalf("NewCipher failed: %v", err)
	}

	repo := repository.New(db)
	if err := repo.Seed(ctx, cipher); err != nil {
		t.Fatalf("Seed failed: %v", err)
	}

	adminSvc := NewAdminService(repo, cipher)

	// 1. Search by full seeded card key
	items, total, err := adminSvc.ListCardsMasked(ctx, 0, "", "TEAM-365D-B5N4-M3L2", 1, 20)
	if err != nil {
		t.Fatalf("ListCardsMasked full key failed: %v", err)
	}
	if total != 1 || len(items) != 1 {
		t.Fatalf("expected 1 match for full card key, got total=%d len=%d", total, len(items))
	}
	if items[0].MaskedKey != "****M3L2" {
		t.Fatalf("expected masked key ****M3L2, got %q", items[0].MaskedKey)
	}

	// 2. Search by case-insensitive partial card key
	items2, total2, err := adminSvc.ListCardsMasked(ctx, 0, "", "  b5n4  ", 1, 20)
	if err != nil {
		t.Fatalf("ListCardsMasked partial key failed: %v", err)
	}
	if total2 != 1 || len(items2) != 1 || items2[0].ID != items[0].ID {
		t.Fatalf("expected 1 match for partial key b5n4, got total=%d len=%d", total2, len(items2))
	}

	// 3. Verify DB still stores only AES-256-GCM ciphertext (zero plaintext in SQLite)
	var rawCiphertext string
	if err := db.QueryRowContext(ctx, `SELECT ciphertext FROM card_keys WHERE id = ?`, items[0].ID).Scan(&rawCiphertext); err != nil {
		t.Fatalf("query raw ciphertext: %v", err)
	}
	if strings.Contains(rawCiphertext, "TEAM-365D") || strings.Contains(rawCiphertext, "B5N4") {
		t.Fatalf("plaintext card key must never be stored in DB, got %q", rawCiphertext)
	}

	// 4. Search by #ID still works
	items3, total3, err := adminSvc.ListCardsMasked(ctx, 0, "", "#"+strconv.FormatInt(items[0].ID, 10), 1, 20)
	if err != nil || total3 != 1 || len(items3) != 1 || items3[0].ID != items[0].ID {
		t.Fatalf("expected 1 match for #ID, got total=%d len=%d err=%v", total3, len(items3), err)
	}
}

func TestResolveThemeSettings(t *testing.T) {
	// Default empty -> faka-warm + system
	if th, mode := ResolveThemeSettings(map[string]string{}); th != "faka-warm" || mode != "system" {
		t.Fatalf("empty settings got (%q, %q), want (faka-warm, system)", th, mode)
	}
	// Legacy faka-dark without explicit default_color_mode -> faka-warm + dark
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "faka-dark"}); th != "faka-warm" || mode != "dark" {
		t.Fatalf("legacy faka-dark got (%q, %q), want (faka-warm, dark)", th, mode)
	}
	// Legacy faka-dark with explicit light -> faka-warm + light
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "faka-dark", "default_color_mode": "light"}); th != "faka-warm" || mode != "light" {
		t.Fatalf("legacy faka-dark + light got (%q, %q), want (faka-warm, light)", th, mode)
	}
	// faka-minimal + dark
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "faka-minimal", "default_color_mode": "dark"}); th != "faka-minimal" || mode != "dark" {
		t.Fatalf("faka-minimal + dark got (%q, %q), want (faka-minimal, dark)", th, mode)
	}
}

func TestAdminService_ImportCardsAllowDuplicates(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "dup-cards.db")
	db, err := repository.OpenDB(dbPath)
	if err != nil {
		t.Fatalf("OpenDB: %v", err)
	}
	defer db.Close()

	cipher, err := security.NewCipher("dup-cards-test-key-32-bytes-long", false)
	if err != nil {
		t.Fatalf("NewCipher: %v", err)
	}
	repo := repository.New(db)
	if err := repo.Seed(ctx, cipher); err != nil {
		t.Fatalf("Seed: %v", err)
	}
	adminSvc := NewAdminService(repo, cipher)

	// 1. allow_duplicates=false deduplicates identical lines within batch and returns duplicate_keys
	res1, err := adminSvc.ImportCards(ctx, 1, "DUP-KEY-001\nDUP-KEY-001\n", "dedup-batch", "admin", "127.0.0.1", false)
	if err != nil {
		t.Fatalf("ImportCards(false) failed: %v", err)
	}
	if res1.Imported != 1 || res1.Duplicates != 1 || len(res1.DuplicateKeys) != 1 || res1.DuplicateKeys[0] != "DUP-KEY-001" {
		t.Fatalf("expected imported=1 duplicates=1 duplicate_keys=[DUP-KEY-001], got %+v", res1)
	}

	// 1b. allow_duplicates=false detects both DB-existing duplicate AND in-batch duplicate in input order
	res1b, err := adminSvc.ImportCards(ctx, 1, "DUP-KEY-001\nNEW-KEY-002\nNEW-KEY-002\n", "dedup-batch-2", "admin", "127.0.0.1", false)
	if err != nil {
		t.Fatalf("ImportCards(false) #2 failed: %v", err)
	}
	if res1b.Imported != 1 || res1b.Duplicates != 2 || len(res1b.DuplicateKeys) != 2 ||
		res1b.DuplicateKeys[0] != "DUP-KEY-001" || res1b.DuplicateKeys[1] != "NEW-KEY-002" {
		t.Fatalf("expected imported=1 duplicates=2 duplicate_keys=[DUP-KEY-001 NEW-KEY-002], got %+v", res1b)
	}

	// 2. allow_duplicates=true imports identical lines in same batch
	res2, err := adminSvc.ImportCards(ctx, 1, "DUP-KEY-001\nDUP-KEY-001\n", "allow-dup-1", "admin", "127.0.0.1", true)
	if err != nil {
		t.Fatalf("ImportCards(true) #1 failed: %v", err)
	}
	if res2.Imported != 2 || res2.Duplicates != 0 || len(res2.DuplicateKeys) != 0 {
		t.Fatalf("expected imported=2 duplicates=0 duplicate_keys=[], got %+v", res2)
	}

	// 3. Second call with allow_duplicates=true also imports all copies cleanly
	res3, err := adminSvc.ImportCards(ctx, 1, "DUP-KEY-001\n", "allow-dup-2", "admin", "127.0.0.1", true)
	if err != nil {
		t.Fatalf("ImportCards(true) #2 failed: %v", err)
	}
	if res3.Imported != 1 || res3.Duplicates != 0 {
		t.Fatalf("expected imported=1 duplicates=0 on second call, got %+v", res3)
	}

	// 4. Verify all 4 copies exist via in-memory decrypted search and remain encrypted in DB
	items, total, err := adminSvc.ListCardsMasked(ctx, 1, "", "DUP-KEY-001", 1, 20)
	if err != nil || total != 4 || len(items) != 4 {
		t.Fatalf("expected 4 DUP-KEY-001 cards, got total=%d len=%d err=%v", total, len(items), err)
	}
	for _, item := range items {
		var rawCT string
		if err := db.QueryRowContext(ctx, `SELECT ciphertext FROM card_keys WHERE id = ?`, item.ID).Scan(&rawCT); err != nil {
			t.Fatalf("scan ciphertext: %v", err)
		}
		if strings.Contains(rawCT, "DUP-KEY-001") {
			t.Fatalf("plaintext card key leaked in ciphertext: %q", rawCT)
		}
	}
}

func TestCalculateChannelFeeFen(t *testing.T) {
	cases := []struct {
		subtotal int64
		rate     float64
		fixed    int64
		want     int64
	}{
		{1500, 0, 0, 0},
		{1500, 2.5, 0, 38},     // 1500 * 250 / 10000 = 37.5 -> half-up = 38 fen
		{1500, 2.5, 50, 88},    // 38 + 50 = 88 fen
		{1000, 1.0, 20, 30},    // 10 + 20 = 30 fen
		{99, 0.5, 0, 0},        // 99 * 50 = 4950 < 5000 -> 0 fen
		{100, 0.5, 0, 1},       // 100 * 50 = 5000 -> 1 fen
		{1500, -5, -10, 0},     // negative clamped to 0
	}
	for _, tc := range cases {
		if got := CalculateChannelFeeFen(tc.subtotal, tc.rate, tc.fixed); got != tc.want {
			t.Fatalf("CalculateChannelFeeFen(%d, %v, %d) = %d, want %d", tc.subtotal, tc.rate, tc.fixed, got, tc.want)
		}
	}
}
