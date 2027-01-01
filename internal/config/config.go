package config

import (
	"bufio"
	"crypto/sha256"
	"fmt"
	"log"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Env               string
	Addr              string
	DBPath            string
	BaseURL           string
	CardKey           string
	SessionSecret     []byte
	EnableMockPay     bool
	SeedDemo          bool
	OrderExpireMin    int
	TrustedProxies    []string
	CookieSecureMode  string // "auto" | "true" | "false"
	AdminSessionTTL   time.Duration
	DeliveryTokenTTL  time.Duration
}

func (c *Config) IsProduction() bool {
	return strings.EqualFold(c.Env, "production")
}

// Load reads configuration from environment variables (and an optional .env file).
func Load() (*Config, error) {
	loadDotEnv(".env")

	env := strings.TrimSpace(getEnv("FAKA_ENV", "development"))
	isProd := strings.EqualFold(env, "production")

	cardKey := strings.TrimSpace(os.Getenv("FAKA_CARD_KEY"))
	if cardKey == "" && isProd {
		return nil, fmt.Errorf("FAKA_CARD_KEY must be set when FAKA_ENV=production")
	}

	sessionSecretRaw := strings.TrimSpace(os.Getenv("FAKA_SESSION_SECRET"))
	var sessionSecret []byte
	if sessionSecretRaw != "" {
		sum := sha256.Sum256([]byte("faka-session:" + sessionSecretRaw))
		sessionSecret = sum[:]
	} else if cardKey != "" {
		sum := sha256.Sum256([]byte("faka-session-derived:" + cardKey))
		sessionSecret = sum[:]
	} else {
		log.Println("[SECURITY WARNING] FAKA_SESSION_SECRET is unset; using deterministic development fallback key. DO NOT use in production.")
		sum := sha256.Sum256([]byte("faka-dev-only-session-secret-do-not-use-in-prod"))
		sessionSecret = sum[:]
	}

	orderExpireMin := 15
	if v := strings.TrimSpace(os.Getenv("FAKA_ORDER_EXPIRE_MINUTES")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 && parsed <= 1440 {
			orderExpireMin = parsed
		}
	}

	var trustedProxies []string
	if v := strings.TrimSpace(os.Getenv("FAKA_TRUSTED_PROXIES")); v != "" {
		for _, item := range strings.Split(v, ",") {
			if trimmed := strings.TrimSpace(item); trimmed != "" {
				trustedProxies = append(trustedProxies, trimmed)
			}
		}
	}

	baseURL := strings.TrimRight(strings.TrimSpace(getEnv("FAKA_BASE_URL", "http://localhost:8080")), "/")

	return &Config{
		Env:              env,
		Addr:             getEnv("FAKA_ADDR", ":8080"),
		DBPath:           getEnv("FAKA_DB_PATH", "./data/faka.db"),
		BaseURL:          baseURL,
		CardKey:          cardKey,
		SessionSecret:    sessionSecret,
		EnableMockPay:    strings.EqualFold(strings.TrimSpace(os.Getenv("FAKA_ENABLE_MOCK_PAY")), "true"),
		SeedDemo:         strings.EqualFold(strings.TrimSpace(os.Getenv("FAKA_SEED_DEMO")), "true"),
		OrderExpireMin:   orderExpireMin,
		TrustedProxies:   trustedProxies,
		CookieSecureMode: strings.ToLower(strings.TrimSpace(getEnv("FAKA_COOKIE_SECURE", "auto"))),
		AdminSessionTTL:  24 * time.Hour,
		DeliveryTokenTTL: 30 * 24 * time.Hour,
	}, nil
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// loadDotEnv loads key=value pairs from path if it exists, without overriding existing env vars.
func loadDotEnv(path string) {
	f, err := os.Open(path)
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if len(v) >= 2 && ((v[0] == '"' && v[len(v)-1] == '"') || (v[0] == '\'' && v[len(v)-1] == '\'')) {
			v = v[1 : len(v)-1]
		}
		if k != "" && os.Getenv(k) == "" {
			_ = os.Setenv(k, v)
		}
	}
}
