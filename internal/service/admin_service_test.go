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
	// Default empty
	if th, mode := ResolveThemeSettings(map[string]string{}); th != "dahui-warm" || mode != "light" {
		t.Fatalf("empty settings got (%q, %q), want (dahui-warm, light)", th, mode)
	}
	// Legacy dahui-dark without explicit default_color_mode -> dahui-warm + dark
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "dahui-dark"}); th != "dahui-warm" || mode != "dark" {
		t.Fatalf("legacy dahui-dark got (%q, %q), want (dahui-warm, dark)", th, mode)
	}
	// Legacy dahui-dark with explicit light -> dahui-warm + light
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "dahui-dark", "default_color_mode": "light"}); th != "dahui-warm" || mode != "light" {
		t.Fatalf("legacy dahui-dark + light got (%q, %q), want (dahui-warm, light)", th, mode)
	}
	// dahui-minimal + dark
	if th, mode := ResolveThemeSettings(map[string]string{"theme": "dahui-minimal", "default_color_mode": "dark"}); th != "dahui-minimal" || mode != "dark" {
		t.Fatalf("dahui-minimal + dark got (%q, %q), want (dahui-minimal, dark)", th, mode)
	}
}
