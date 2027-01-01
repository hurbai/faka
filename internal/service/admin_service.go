package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"faka/internal/repository"
	"faka/internal/security"
)

const (
	maxAdminLoginFailures = 5
	adminLockoutDuration  = 15 * time.Minute
)

type ThemeOption struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Subtitle    string `json:"subtitle"`
	Description string `json:"description"`
	DefaultMode string `json:"default_mode"`
}

var AvailableThemes = []ThemeOption{
	{
		ID:          "faka-warm",
		Name:        "卡片网格",
		Subtitle:    "经典卡片网格风",
		Description: "三列暖羊皮纸商品卡片网格，支持封面图与矿物粉彩插画，兼顾深浅双色模式。",
		DefaultMode: "light",
	},
	{
		ID:          "faka-minimal",
		Name:        "极简列表",
		Subtitle:    "紧凑台账列表风",
		Description: "单列清爽商品列表，点击直达详情选购，同样支持深浅双色模式。",
		DefaultMode: "light",
	},
}

// ResolveThemeSettings returns normalized (theme, defaultColorMode) from site_settings.
// Backward compatibility: legacy "faka-dark" maps to ("faka-warm", "dark") unless default_color_mode is explicitly set.
func ResolveThemeSettings(settings map[string]string) (string, string) {
	rawTheme := strings.TrimSpace(settings["theme"])
	if rawTheme == "" {
		rawTheme = strings.TrimSpace(settings["store_theme"])
	}
	rawMode := strings.ToLower(strings.TrimSpace(settings["default_color_mode"]))

	theme := "faka-warm"
	mode := "system"

	switch rawTheme {
	case "faka-minimal":
		theme = "faka-minimal"
	case "faka-dark":
		theme = "faka-warm"
		mode = "dark"
	default:
		theme = "faka-warm"
	}

	if rawMode == "light" || rawMode == "dark" || rawMode == "system" {
		mode = rawMode
	}
	return theme, mode
}

type AdminService struct {
	repo     *repository.Repository
	cipher   *security.Cipher
	emailSvc *EmailService
}

func NewAdminService(repo *repository.Repository, cipher *security.Cipher) *AdminService {
	return &AdminService{
		repo:     repo,
		cipher:   cipher,
		emailSvc: NewEmailService(repo, cipher),
	}
}

func (s *AdminService) Email() *EmailService {
	return s.emailSvc
}

func (s *AdminService) Login(ctx context.Context, username, password, ip string) (*repository.Admin, error) {
	username = strings.TrimSpace(username)
	if username == "" || password == "" {
		return nil, errors.New("请输入用户名和密码")
	}

	admin, err := s.repo.GetAdminByUsername(ctx, username)
	if err != nil {
		_ = s.repo.InsertAuditLog(ctx, username, "login_failed", username, "user not found", ip)
		return nil, errors.New("用户名或密码错误")
	}

	if admin.LockedUntil != nil && time.Now().Before(*admin.LockedUntil) {
		remain := int(time.Until(*admin.LockedUntil).Minutes()) + 1
		_ = s.repo.InsertAuditLog(ctx, username, "login_failed", username, "account locked", ip)
		return nil, fmt.Errorf("连续登录失败过多，账号已锁定，请 %d 分钟后再试", remain)
	}

	if !security.VerifyPassword(admin.PasswordHash, password) {
		failures := admin.FailedAttempts + 1
		var lockedUntil *time.Time
		if failures >= maxAdminLoginFailures {
			t := time.Now().Add(adminLockoutDuration)
			lockedUntil = &t
		}
		_ = s.repo.UpdateAdminLoginFailure(ctx, admin.ID, failures, lockedUntil)
		_ = s.repo.InsertAuditLog(ctx, username, "login_failed", username, fmt.Sprintf("attempts=%d", failures), ip)
		if lockedUntil != nil {
			return nil, errors.New("连续登录失败 5 次，账号已锁定 15 分钟")
		}
		return nil, errors.New("用户名或密码错误")
	}

	_ = s.repo.ResetAdminLoginFailures(ctx, admin.ID)
	_ = s.repo.InsertAuditLog(ctx, admin.Username, "login_success", admin.Username, "", ip)
	return admin, nil
}

func (s *AdminService) ChangePassword(ctx context.Context, username, oldPwd, newPwd, ip string) error {
	if len(newPwd) < 8 || len(newPwd) > 72 {
		return errors.New("新密码长度需在 8-72 位之间")
	}
	admin, err := s.repo.GetAdminByUsername(ctx, username)
	if err != nil {
		return errors.New("管理员账号不存在")
	}
	if !security.VerifyPassword(admin.PasswordHash, oldPwd) {
		return errors.New("原密码不正确")
	}
	newHash, err := security.HashPassword(newPwd)
	if err != nil {
		return err
	}
	if err := s.repo.UpdateAdminPassword(ctx, username, newHash); err != nil {
		return err
	}
	_ = s.repo.InsertAuditLog(ctx, username, "password_change", username, "password updated", ip)
	return nil
}

type ImportCardsResult struct {
	Imported      int      `json:"imported"`
	Duplicates    int      `json:"duplicates"`
	SkippedEmpty  int      `json:"skipped_empty"`
	DuplicateKeys []string `json:"duplicate_keys"`
}

func (s *AdminService) ImportCards(ctx context.Context, skuID int64, rawText, batchNote, actor, ip string, allowDuplicates ...bool) (*ImportCardsResult, error) {
	if skuID <= 0 {
		return nil, errors.New("请选择目标规格")
	}
	if _, _, err := s.repo.GetSKUWithProduct(ctx, skuID); err != nil {
		return nil, errors.New("目标规格不存在")
	}

	type lineEntry struct {
		plain        string
		isInBatchDup bool
		itemIdx      int
	}

	allowDup := len(allowDuplicates) > 0 && allowDuplicates[0]
	lines := strings.Split(strings.ReplaceAll(rawText, "\r\n", "\n"), "\n")
	skippedEmpty := 0
	seen := make(map[string]struct{})
	entries := make([]lineEntry, 0, len(lines))
	items := make([]struct{ Ciphertext, KeyHash string }, 0, len(lines))

	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			skippedEmpty++
			continue
		}
		var kh string
		if allowDup {
			randBuf := make([]byte, 8)
			if _, err := rand.Read(randBuf); err != nil {
				return nil, fmt.Errorf("生成卡密索引失败: %w", err)
			}
			kh = s.cipher.CardDedupHash(skuID, trimmed+":dup:"+hex.EncodeToString(randBuf))
		} else {
			kh = s.cipher.CardDedupHash(skuID, trimmed)
			if _, dup := seen[kh]; dup {
				entries = append(entries, lineEntry{plain: trimmed, isInBatchDup: true, itemIdx: -1})
				continue
			}
			seen[kh] = struct{}{}
		}
		ct, err := s.cipher.Encrypt(trimmed)
		if err != nil {
			return nil, fmt.Errorf("加密卡密失败: %w", err)
		}
		itemIdx := len(items)
		items = append(items, struct{ Ciphertext, KeyHash string }{Ciphertext: ct, KeyHash: kh})
		entries = append(entries, lineEntry{plain: trimmed, isInBatchDup: false, itemIdx: itemIdx})
	}

	duplicateKeys := make([]string, 0)
	if len(items) == 0 {
		return &ImportCardsResult{
			SkippedEmpty:  skippedEmpty,
			DuplicateKeys: duplicateKeys,
		}, nil
	}

	imported, dbDupIndices, err := s.repo.ImportCards(ctx, skuID, items, strings.TrimSpace(batchNote))
	if err != nil {
		return nil, err
	}

	dbDupSet := make(map[int]bool, len(dbDupIndices))
	for _, idx := range dbDupIndices {
		dbDupSet[idx] = true
	}
	for _, e := range entries {
		if e.isInBatchDup || (e.itemIdx >= 0 && dbDupSet[e.itemIdx]) {
			duplicateKeys = append(duplicateKeys, e.plain)
		}
	}

	totalDupes := len(duplicateKeys)
	// Audit log NEVER contains plaintext card keys or duplicate_keys
	_ = s.repo.InsertAuditLog(ctx, actor, "card_import", fmt.Sprintf("sku:%d", skuID),
		fmt.Sprintf("imported=%d duplicates=%d allow_duplicates=%v batch=%q", imported, totalDupes, allowDup, strings.TrimSpace(batchNote)), ip)

	return &ImportCardsResult{
		Imported:      imported,
		Duplicates:    totalDupes,
		SkippedEmpty:  skippedEmpty,
		DuplicateKeys: duplicateKeys,
	}, nil
}

func (s *AdminService) ListCardsMasked(ctx context.Context, skuID int64, status, q string, page, pageSize int) ([]repository.CardKey, int, error) {
	trimmedQ := strings.TrimSpace(q)
	if trimmedQ == "" {
		list, total, err := s.repo.ListCards(ctx, skuID, status, "", page, pageSize)
		if err != nil {
			return nil, 0, err
		}
		for i := range list {
			plain, err := s.cipher.Decrypt(list[i].Ciphertext)
			if err != nil {
				list[i].MaskedKey = "****(解密失败)"
			} else {
				list[i].MaskedKey = security.MaskCard(plain)
			}
		}
		return list, total, nil
	}

	// Non-empty search query: decrypt in memory only (never store/query plaintext in SQL)
	all, err := s.repo.ListAllCardsForFilter(ctx, skuID, status)
	if err != nil {
		return nil, 0, err
	}

	lowerQ := strings.ToLower(trimmedQ)
	var targetID int64
	if parsed, err := strconv.ParseInt(strings.TrimPrefix(trimmedQ, "#"), 10, 64); err == nil && parsed > 0 {
		targetID = parsed
	}

	matched := make([]repository.CardKey, 0)
	for _, ck := range all {
		plain, decErr := s.cipher.Decrypt(ck.Ciphertext)
		if decErr != nil {
			ck.MaskedKey = "****(解密失败)"
		} else {
			ck.MaskedKey = security.MaskCard(plain)
		}

		isMatch := (targetID > 0 && ck.ID == targetID) ||
			(decErr == nil && strings.Contains(strings.ToLower(plain), lowerQ)) ||
			strings.Contains(strings.ToLower(ck.OrderNo), lowerQ) ||
			strings.Contains(strings.ToLower(ck.BatchNote), lowerQ) ||
			strings.Contains(strings.ToLower(ck.ProductName), lowerQ) ||
			strings.Contains(strings.ToLower(ck.SKUName), lowerQ)

		if isMatch {
			matched = append(matched, ck)
		}
	}

	total := len(matched)
	offset := (page - 1) * pageSize
	if offset < 0 {
		offset = 0
	}
	if offset >= total {
		return []repository.CardKey{}, total, nil
	}
	end := offset + pageSize
	if end > total {
		end = total
	}
	return matched[offset:end], total, nil
}

func (s *AdminService) RevealCard(ctx context.Context, id int64, actor, ip string) (string, error) {
	ck, err := s.repo.GetCardByID(ctx, id)
	if err != nil {
		return "", err
	}
	plain, err := s.cipher.Decrypt(ck.Ciphertext)
	if err != nil {
		return "", err
	}
	// Audit log NEVER contains plaintext card key
	_ = s.repo.InsertAuditLog(ctx, actor, "card_view", fmt.Sprintf("card:%d", id),
		fmt.Sprintf("sku_id=%d status=%s", ck.SKUID, ck.Status), ip)
	return plain, nil
}

func (s *AdminService) VoidCard(ctx context.Context, id int64, actor, ip string) error {
	if err := s.repo.VoidCard(ctx, id); err != nil {
		return err
	}
	_ = s.repo.InsertAuditLog(ctx, actor, "card_void", fmt.Sprintf("card:%d", id), "marked void", ip)
	return nil
}

func (s *AdminService) PurgeCards(ctx context.Context, skuID int64, status, actor, ip string) (int64, error) {
	deleted, err := s.repo.PurgeCards(ctx, skuID, status)
	if err != nil {
		return 0, err
	}
	_ = s.repo.InsertAuditLog(ctx, actor, "card_purge", fmt.Sprintf("sku:%d", skuID),
		fmt.Sprintf("status=%s deleted=%d", status, deleted), ip)
	return deleted, nil
}

func (s *AdminService) IsValidTheme(themeID string) bool {
	for _, t := range AvailableThemes {
		if t.ID == themeID {
			return true
		}
	}
	return false
}

// ValidateImageURL ensures a non-empty image URL uses a safe scheme or local upload path,
// blocking javascript: / data: XSS payloads.
func ValidateImageURL(u string) error {
	u = strings.TrimSpace(u)
	if u == "" {
		return nil
	}
	if strings.HasPrefix(u, "/uploads/") && !strings.Contains(u, "..") && !strings.Contains(u, "\\") {
		return nil
	}
	lower := strings.ToLower(u)
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		return nil
	}
	return errors.New("图片地址无效，仅支持已上传图片或 http(s) 链接")
}

// ValidateCoverImageURL ensures a non-empty cover_image URL uses a safe scheme or local upload path.
func (s *AdminService) ValidateCoverImageURL(u string) error {
	if err := ValidateImageURL(u); err != nil {
		return errors.New("封面图地址无效，仅支持已上传图片或 http(s) 链接")
	}
	return nil
}

// DecryptOrderQueryPassword decrypts query_pwd_ciphertext and buyer_note_ciphertext for admin order views.
// Legacy orders with empty ciphertexts leave the corresponding fields as "".
func (s *AdminService) DecryptOrderQueryPassword(o *repository.Order) {
	if o == nil {
		return
	}
	if strings.TrimSpace(o.QueryPwdCiphertext) != "" {
		if plain, err := s.cipher.Decrypt(o.QueryPwdCiphertext); err == nil {
			o.QueryPassword = plain
		}
	}
	if strings.TrimSpace(o.BuyerNoteCiphertext) != "" {
		if plain, err := s.cipher.Decrypt(o.BuyerNoteCiphertext); err == nil {
			o.BuyerNote = plain
		}
	}
}

func (s *AdminService) DecryptOrdersQueryPassword(orders []repository.Order) {
	for i := range orders {
		s.DecryptOrderQueryPassword(&orders[i])
	}
}
