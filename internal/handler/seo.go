package handler

import (
	"encoding/json"
	"encoding/xml"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"faka/internal/config"
	"faka/internal/payment"
	"faka/internal/repository"
	"faka/internal/service"
)

var crawlerUAKeywords = []string{
	"bot", "spider", "crawl", "slurp",
	"baiduspider", "bytespider", "sogou", "360spider", "yisouspider",
	"googlebot", "bingbot", "bingpreview", "yandex", "duckduckbot", "petalbot",
	"telegrambot", "twitterbot", "facebookexternalhit", "whatsapp",
	"lighthouse", "curl", "wget",
}

func isSearchCrawler(userAgent string) bool {
	ua := strings.ToLower(strings.TrimSpace(userAgent))
	if ua == "" {
		return false
	}
	for _, kw := range crawlerUAKeywords {
		if strings.Contains(ua, kw) {
			return true
		}
	}
	return false
}

var titleTagRe = regexp.MustCompile(`(?is)<title>.*?</title>`)

func resolveBaseURL(cfg *config.Config, r *http.Request) string {
	if cfg != nil {
		if b := strings.TrimRight(strings.TrimSpace(cfg.BaseURL), "/"); b != "" {
			return b
		}
	}
	scheme := "http"
	if r != nil {
		if proto := strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")); proto != "" {
			scheme = strings.ToLower(strings.Split(proto, ",")[0])
		} else if r.TLS != nil {
			scheme = "https"
		}
		if r.Host != "" {
			return scheme + "://" + r.Host
		}
	}
	return "http://localhost:8080"
}

func resolveAbsoluteURL(baseURL, raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	lower := strings.ToLower(raw)
	if strings.HasPrefix(lower, "https://") || strings.HasPrefix(lower, "http://") {
		return raw
	}
	if strings.HasPrefix(raw, "/") {
		return baseURL + raw
	}
	return baseURL + "/" + raw
}

// RobotsTxt serves GET /robots.txt.
func (h *PublicHandler) RobotsTxt(c *gin.Context) {
	baseURL := resolveBaseURL(h.cfg, c.Request)
	body := fmt.Sprintf("User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api\nDisallow: /order\n\nSitemap: %s/sitemap.xml\n", baseURL)
	c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(body))
}

type sitemapURLSet struct {
	XMLName xml.Name     `xml:"urlset"`
	Xmlns   string       `xml:"xmlns,attr"`
	URLs    []sitemapURL `xml:"url"`
}

type sitemapURL struct {
	Loc        string `xml:"loc"`
	LastMod    string `xml:"lastmod,omitempty"`
	ChangeFreq string `xml:"changefreq,omitempty"`
	Priority   string `xml:"priority,omitempty"`
}

// SitemapXML serves GET /sitemap.xml with /, /query, and all active products.
func (h *PublicHandler) SitemapXML(c *gin.Context) {
	baseURL := resolveBaseURL(h.cfg, c.Request)
	today := time.Now().Format("2006-01-02")

	urls := []sitemapURL{
		{Loc: baseURL + "/", LastMod: today, ChangeFreq: "daily", Priority: "1.0"},
		{Loc: baseURL + "/query", LastMod: today, ChangeFreq: "weekly", Priority: "0.5"},
	}

	if products, err := h.repo.ListProducts(c.Request.Context(), true, 0, ""); err == nil {
		for _, p := range products {
			lastmod := today
			if !p.UpdatedAt.IsZero() {
				lastmod = p.UpdatedAt.Format("2006-01-02")
			}
			urls = append(urls, sitemapURL{
				Loc:        baseURL + "/product/" + url.PathEscape(p.Slug),
				LastMod:    lastmod,
				ChangeFreq: "daily",
				Priority:   "0.8",
			})
		}
	}

	doc := sitemapURLSet{
		Xmlns: "http://www.sitemaps.org/schemas/sitemap/0.9",
		URLs:  urls,
	}
	out, err := xml.MarshalIndent(doc, "", "  ")
	if err != nil {
		c.String(http.StatusInternalServerError, "sitemap generation failed")
		return
	}
	payload := append([]byte(xml.Header), out...)
	c.Data(http.StatusOK, "application/xml; charset=utf-8", payload)
}

// RenderIndexHTML injects dynamic title, meta description/keywords, canonical, Open Graph,
// Twitter Card, and Schema.org Product JSON-LD into index.html before </head>.
func (h *PublicHandler) RenderIndexHTML(c *gin.Context, rawHTML string) string {
	ctx := c.Request.Context()
	reqPath := c.Request.URL.Path
	baseURL := resolveBaseURL(h.cfg, c.Request)

	settings, _ := h.repo.GetAllSettings(ctx)
	siteName := defaultStr(settings["site_name"], "Faka")
	siteSubtitle := strings.TrimSpace(settings["site_subtitle"])
	seoKeywords := strings.TrimSpace(settings["seo_keywords"])
	seoDescription := strings.TrimSpace(settings["seo_description"])
	themeID, colorMode := service.ResolveThemeSettings(settings)
	crawler := isSearchCrawler(c.Request.UserAgent())

	var title string
	var tags strings.Builder

	// 1. Private/transactional routes: noindex, nofollow (leave #root empty)
	if reqPath == "/admin" || strings.HasPrefix(reqPath, "/admin/") {
		title = "管理后台 - " + siteName
		tags.WriteString(`<meta name="robots" content="noindex, nofollow" />` + "\n")
		return injectHeadSEO(rawHTML, title, tags.String(), "", "")
	}
	if reqPath == "/order" || strings.HasPrefix(reqPath, "/order/") {
		title = "订单详情 - " + siteName
		tags.WriteString(`<meta name="robots" content="noindex, nofollow" />` + "\n")
		return injectHeadSEO(rawHTML, title, tags.String(), "", "")
	}

	// 2. Product detail route: /product/:slug
	if strings.HasPrefix(reqPath, "/product/") {
		slug := strings.Trim(strings.TrimPrefix(reqPath, "/product/"), "/")
		if slug != "" && !strings.Contains(slug, "/") {
			if decoded, err := url.PathUnescape(slug); err == nil {
				slug = decoded
			}
			if prod, err := h.repo.GetProductBySlug(ctx, slug, true); err == nil && prod != nil {
				title = prod.Name + " - " + siteName
				desc := strings.TrimSpace(prod.SEODescription)
				if desc == "" {
					desc = strings.TrimSpace(prod.Summary)
				}
				if desc == "" {
					desc = seoDescription
				}
				if desc == "" {
					desc = siteSubtitle
				}
				prodKeywords := strings.TrimSpace(prod.SEOKeywords)
				if prodKeywords == "" {
					prodKeywords = seoKeywords
				}
				canonical := baseURL + "/product/" + url.PathEscape(prod.Slug)
				imgURL := resolveAbsoluteURL(baseURL, prod.CoverImage)

				writeMeta(&tags, "description", desc)
				if prodKeywords != "" {
					writeMeta(&tags, "keywords", prodKeywords)
				}
				tags.WriteString(fmt.Sprintf(`<link rel="canonical" href="%s" />`+"\n", html.EscapeString(canonical)))

				writeOG(&tags, "og:type", "product")
				writeOG(&tags, "og:title", title)
				writeOG(&tags, "og:description", desc)
				writeOG(&tags, "og:url", canonical)
				writeOG(&tags, "og:site_name", siteName)
				if imgURL != "" {
					writeOG(&tags, "og:image", imgURL)
				}

				twCard := "summary"
				if imgURL != "" {
					twCard = "summary_large_image"
				}
				writeMeta(&tags, "twitter:card", twCard)
				writeMeta(&tags, "twitter:title", title)
				writeMeta(&tags, "twitter:description", desc)
				if imgURL != "" {
					writeMeta(&tags, "twitter:image", imgURL)
				}

				// Schema.org Product + Offer/AggregateOffer JSON-LD
				ld := map[string]any{
					"@context":    "https://schema.org",
					"@type":       "Product",
					"name":        prod.Name,
					"description": desc,
					"url":         canonical,
				}
				if imgURL != "" {
					ld["image"] = imgURL
				}
				if len(prod.SKUs) > 0 {
					minFen := prod.SKUs[0].PriceFen
					maxFen := prod.SKUs[0].PriceFen
					totalStock := 0
					for _, s := range prod.SKUs {
						if s.PriceFen < minFen {
							minFen = s.PriceFen
						}
						if s.PriceFen > maxFen {
							maxFen = s.PriceFen
						}
						totalStock += s.Stock
					}
					avail := "https://schema.org/OutOfStock"
					if totalStock > 0 {
						avail = "https://schema.org/InStock"
					}
					if len(prod.SKUs) == 1 {
						ld["offers"] = map[string]any{
							"@type":         "Offer",
							"priceCurrency": "CNY",
							"price":         payment.FenToYuan(minFen),
							"availability":  avail,
							"url":           canonical,
						}
					} else {
						ld["offers"] = map[string]any{
							"@type":         "AggregateOffer",
							"priceCurrency": "CNY",
							"lowPrice":      payment.FenToYuan(minFen),
							"highPrice":     payment.FenToYuan(maxFen),
							"offerCount":    len(prod.SKUs),
							"availability":  avail,
							"url":           canonical,
						}
					}
				}
				if ldBytes, err := json.Marshal(ld); err == nil {
					safeJSON := strings.ReplaceAll(string(ldBytes), "</", `<\/`)
					tags.WriteString(`<script type="application/ld+json">` + safeJSON + `</script>` + "\n")
				}

				writeBootScript(&tags, buildBootPayload(settings, themeID, colorMode, 0, true, nil))

				semanticHTML := renderProductBodyHTML(siteName, prod)
				if crawler {
					return injectHeadSEO(rawHTML, title, tags.String(), semanticHTML, "")
				}
				return injectHeadSEO(rawHTML, title, tags.String(), renderSkeletonHTML(skeletonOptions{
					Kind:      "product",
					ThemeID:   themeID,
					ColorMode: colorMode,
				}), semanticHTML)
			}
		}
	}

	// 3. Home (/), Query (/query), and general storefront pages
	desc := seoDescription
	if desc == "" {
		desc = siteSubtitle
	}
	canonical := baseURL + "/"
	var semanticHTML string
	skeletonOpts := skeletonOptions{
		Kind:         "home",
		ThemeID:      themeID,
		ColorMode:    colorMode,
		Announcement: strings.TrimSpace(settings["announcement"]),
		ShowSKUChips: true,
	}
	if reqPath == "/query" {
		title = "订单查询 - " + siteName
		canonical = baseURL + "/query"
		semanticHTML = renderQueryBodyHTML(siteName)
		skeletonOpts.Kind = "query"
	} else {
		if siteSubtitle != "" {
			title = siteName + " - " + siteSubtitle
		} else {
			title = siteName
		}
		categories, _ := h.repo.ListCategories(ctx, true)
		products, _ := h.repo.ListProducts(ctx, true, 0, "")
		skeletonOpts.Categories = categories
		skeletonOpts.ProductCount = len(products)
		skeletonOpts.ShowSKUChips = productsHaveVisibleSKUChips(products)
		semanticHTML = renderHomeBodyHTML(siteName, siteSubtitle, skeletonOpts.Announcement, products)
	}

	if desc != "" {
		writeMeta(&tags, "description", desc)
	}
	if seoKeywords != "" {
		writeMeta(&tags, "keywords", seoKeywords)
	}
	tags.WriteString(fmt.Sprintf(`<link rel="canonical" href="%s" />`+"\n", html.EscapeString(canonical)))
	writeOG(&tags, "og:type", "website")
	writeOG(&tags, "og:title", title)
	if desc != "" {
		writeOG(&tags, "og:description", desc)
	}
	writeOG(&tags, "og:url", canonical)
	writeOG(&tags, "og:site_name", siteName)
	writeMeta(&tags, "twitter:card", "summary")
	writeMeta(&tags, "twitter:title", title)
	if desc != "" {
		writeMeta(&tags, "twitter:description", desc)
	}

	writeBootScript(&tags, buildBootPayload(settings, themeID, colorMode, skeletonOpts.ProductCount, skeletonOpts.ShowSKUChips, skeletonOpts.Categories))

	if crawler {
		return injectHeadSEO(rawHTML, title, tags.String(), semanticHTML, "")
	}
	return injectHeadSEO(rawHTML, title, tags.String(), renderSkeletonHTML(skeletonOpts), semanticHTML)
}

func injectHeadSEO(rawHTML, title, metaTags, rootHTML, noscriptHTML string) string {
	escapedTitle := "<title>" + html.EscapeString(title) + "</title>"
	out := rawHTML
	if titleTagRe.MatchString(out) {
		out = titleTagRe.ReplaceAllString(out, escapedTitle)
	} else {
		metaTags = escapedTitle + "\n" + metaTags
	}

	if idx := strings.Index(strings.ToLower(out), "</head>"); idx >= 0 {
		out = out[:idx] + metaTags + out[idx:]
	}
	if rootHTML != "" || noscriptHTML != "" {
		replacement := `<div id="root">` + rootHTML + `</div>`
		if noscriptHTML != "" {
			replacement += `<noscript>` + noscriptHTML + `</noscript>`
		}
		out = strings.Replace(out, `<div id="root"></div>`, replacement, 1)
	}
	return out
}

type bootSiteConfig struct {
	SiteName             string `json:"site_name"`
	SiteSubtitle         string `json:"site_subtitle"`
	SEOKeywords          string `json:"seo_keywords,omitempty"`
	SEODescription       string `json:"seo_description,omitempty"`
	Announcement         string `json:"announcement"`
	ContactInfo          string `json:"contact_info"`
	Theme                string `json:"theme"`
	DefaultColorMode     string `json:"default_color_mode"`
	AllowBuyerDarkToggle bool   `json:"allow_buyer_dark_toggle"`
}

type bootPayload struct {
	SiteConfig   *bootSiteConfig       `json:"site_config"`
	Categories   []repository.Category `json:"categories,omitempty"`
	ProductCount int                   `json:"product_count,omitempty"`
	ShowSKUChips bool                  `json:"show_sku_chips"`
}

func buildBootPayload(settings map[string]string, themeID, colorMode string, productCount int, showSKUChips bool, categories []repository.Category) bootPayload {
	allowToggle := true
	if raw, ok := settings["allow_buyer_dark_toggle"]; ok && strings.TrimSpace(raw) != "" {
		allowToggle = strings.EqualFold(strings.TrimSpace(raw), "true") || strings.TrimSpace(raw) == "1"
	}
	return bootPayload{
		SiteConfig: &bootSiteConfig{
			SiteName:             defaultStr(settings["site_name"], "Faka"),
			SiteSubtitle:         strings.TrimSpace(settings["site_subtitle"]),
			SEOKeywords:          strings.TrimSpace(settings["seo_keywords"]),
			SEODescription:       strings.TrimSpace(settings["seo_description"]),
			Announcement:         strings.TrimSpace(settings["announcement"]),
			ContactInfo:          strings.TrimSpace(settings["contact_info"]),
			Theme:                themeID,
			DefaultColorMode:     colorMode,
			AllowBuyerDarkToggle: allowToggle,
		},
		Categories:   categories,
		ProductCount: productCount,
		ShowSKUChips: showSKUChips,
	}
}

func writeBootScript(tags *strings.Builder, payload bootPayload) {
	if raw, err := json.Marshal(payload); err == nil {
		safeJSON := strings.ReplaceAll(string(raw), "</", `<\/`)
		tags.WriteString(`<script>window.__FAKA_BOOT__=` + safeJSON + `;(function(){try{var c=window.__FAKA_BOOT__.site_config;if(!c)return;var m=c.default_color_mode==='dark'?'dark':(c.default_color_mode==='system'?(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):'light');if(c.allow_buyer_dark_toggle){var s=localStorage.getItem('faka_buyer_color_mode');if(s==='light'||s==='dark')m=s;}var r=document.documentElement;r.setAttribute('data-ui-preset',c.theme==='faka-minimal'?'faka-minimal':'faka-warm');r.setAttribute('data-theme',m);r.style.colorScheme=m;if(m==='dark')r.classList.add('dark');else r.classList.remove('dark');}catch(e){}})();</script>` + "\n")
	}
}

func productsHaveVisibleSKUChips(products []repository.Product) bool {
	if len(products) == 0 {
		return true
	}
	for _, p := range products {
		if len(p.SKUs) == 0 {
			continue
		}
		if len(p.SKUs) == 1 && strings.TrimSpace(p.SKUs[0].Name) == "" {
			continue
		}
		return true
	}
	return false
}

type skeletonOptions struct {
	Kind         string
	ThemeID      string
	ColorMode    string
	Announcement string
	Categories   []repository.Category
	ProductCount int
	ShowSKUChips bool
}

func estimateAnnouncementLines(text string) int {
	text = strings.TrimSpace(text)
	if text == "" {
		return 0
	}
	lines := 0
	for _, rawLine := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		n := len([]rune(strings.TrimSpace(rawLine)))
		if n == 0 {
			lines++
			continue
		}
		wrapped := (n + 69) / 70
		if wrapped < 1 {
			wrapped = 1
		}
		lines += wrapped
	}
	if lines < 1 {
		lines = 1
	}
	if lines > 6 {
		lines = 6
	}
	return lines
}

func estimateTabWidthPx(label string) int {
	units := 0.0
	for _, r := range strings.TrimSpace(label) {
		if r > 127 {
			units += 1.0
		} else if r == ' ' {
			units += 0.35
		} else {
			units += 0.58
		}
	}
	w := int(units*13.0+0.5) + 28 // px-3.5 (14px * 2)
	if w < 56 {
		w = 56
	}
	if w > 180 {
		w = 180
	}
	return w
}

func renderSkeletonHTML(opts skeletonOptions) string {
	bg := "var(--ui-bg, #FAF9F5)"
	surface := "var(--ui-surface, #FFFFFF)"
	shimmer := "var(--ui-bg-subtle, #F3F1EB)"
	border := "var(--ui-border, #E8E5DD)"
	borderStrong := "var(--ui-border-strong, #DFDBD0)"
	tabTrack := "var(--ui-tab-track, #F0EEE6)"
	tabActive := "var(--ui-tab-active, #FFFFFF)"
	accent := "var(--ui-accent, #D97757)"
	if opts.ColorMode == "dark" {
		bg = "var(--ui-bg, #1C1B18)"
		surface = "var(--ui-surface, #24231F)"
		shimmer = "var(--ui-bg-subtle, #272622)"
		border = "var(--ui-border, #33312B)"
		borderStrong = "var(--ui-border-strong, #3F3D36)"
		tabTrack = "var(--ui-tab-track, #252420)"
		tabActive = "var(--ui-tab-active, #35332D)"
	}

	var b strings.Builder
	b.WriteString(`<style>` +
		`html{scrollbar-gutter:stable}` +
		`@keyframes faka-pulse{0%,100%{opacity:1}50%{opacity:.45}}` +
		`.faka-sk{animation:faka-pulse 1.6s ease-in-out infinite}` +
		`.faka-sk-nav{max-width:1160px;height:100%;margin:0 auto;padding:0 16px;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box}` +
		`.faka-sk-main{max-width:1160px;margin:0 auto;padding:24px 16px 64px;box-sizing:border-box}` +
		`.faka-sk-gap{margin-bottom:24px}` +
		`.faka-sk-grid{display:grid;grid-template-columns:1fr;gap:20px}` +
		`.faka-sk-prod{display:grid;grid-template-columns:1fr;gap:24px;align-items:start}` +
		`.faka-sk-row{padding:16px}` +
		`@media(min-width:640px){.faka-sk-nav{padding:0 32px}.faka-sk-main{padding:40px 32px 64px}.faka-sk-gap{margin-bottom:32px}.faka-sk-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}.faka-sk-row{padding:20px 24px}}` +
		`@media(min-width:1024px){.faka-sk-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.faka-sk-prod{grid-template-columns:7fr 5fr}}` +
		`</style>`)
	b.WriteString(fmt.Sprintf(`<div style="min-height:100vh;background:%s;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC',sans-serif;">`, bg))
	// Top nav skeleton: exact 64px (h-16 with box-sizing:border-box)
	b.WriteString(fmt.Sprintf(`<div style="height:64px;box-sizing:border-box;border-bottom:1px solid %s;background:%s;"><div class="faka-sk-nav"><div class="faka-sk" style="width:112px;height:22px;border-radius:8px;background:%s;"></div><div style="display:flex;gap:12px;"><div class="faka-sk" style="width:68px;height:36px;border-radius:10px;background:%s;"></div><div class="faka-sk" style="width:36px;height:36px;border-radius:10px;background:%s;"></div></div></div></div>`, border, bg, shimmer, shimmer, shimmer))
	// Main container
	b.WriteString(`<div class="faka-sk-main">`)

	switch opts.Kind {
	case "product":
		b.WriteString(fmt.Sprintf(`<div class="faka-sk" style="width:96px;height:16px;border-radius:6px;background:%s;margin-bottom:20px;"></div>`, shimmer))
		b.WriteString(`<div class="faka-sk-prod">`)
		// Left column: 16/7 cover + title + description card
		b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:14px;overflow:hidden;"><div class="faka-sk" style="aspect-ratio:16/7;width:100%%;background:%s;"></div><div style="padding:24px;"><div class="faka-sk" style="width:55%%;height:26px;border-radius:6px;background:%s;margin-bottom:12px;"></div><div class="faka-sk" style="width:90%%;height:15px;border-radius:6px;background:%s;margin-bottom:8px;"></div><div class="faka-sk" style="width:72%%;height:15px;border-radius:6px;background:%s;margin-bottom:22px;"></div><div class="faka-sk" style="height:120px;border-radius:10px;background:%s;"></div></div></div>`, surface, border, shimmer, shimmer, shimmer, shimmer, shimmer))
		// Right column: checkout card
		b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:14px;padding:24px;"><div class="faka-sk" style="width:42%%;height:28px;border-radius:6px;background:%s;margin-bottom:18px;"></div><div class="faka-sk" style="height:44px;border-radius:10px;background:%s;margin-bottom:12px;"></div><div class="faka-sk" style="height:44px;border-radius:10px;background:%s;margin-bottom:12px;"></div><div class="faka-sk" style="height:44px;border-radius:10px;background:%s;margin-bottom:18px;"></div><div class="faka-sk" style="height:44px;border-radius:10px;background:%s;"></div></div>`, surface, border, shimmer, shimmer, shimmer, shimmer, shimmer))
		b.WriteString(`</div>`)
	case "query":
		b.WriteString(fmt.Sprintf(`<div style="max-width:640px;margin:16px auto;background:%s;border:1px solid %s;border-radius:14px;padding:28px;"><div class="faka-sk" style="width:140px;height:24px;border-radius:6px;background:%s;margin-bottom:18px;"></div><div class="faka-sk" style="height:40px;border-radius:10px;background:%s;margin-bottom:12px;"></div><div class="faka-sk" style="height:40px;border-radius:10px;background:%s;margin-bottom:18px;"></div><div class="faka-sk" style="height:42px;border-radius:10px;background:%s;"></div></div>`, surface, border, shimmer, shimmer, shimmer, shimmer))
	default:
		// Pure-shimmer announcement skeleton matching exact HomePage announcement height (no raw text flash)
		if lines := estimateAnnouncementLines(opts.Announcement); lines > 0 {
			b.WriteString(fmt.Sprintf(`<aside class="faka-sk-gap" style="border-radius:10px;padding:14px 16px;background:%s;border:1px solid %s;border-left:3px solid %s;box-sizing:border-box;"><div class="faka-sk" style="width:78px;height:16px;border-radius:5px;background:%s;margin-bottom:8px;"></div>`, shimmer, border, accent, borderStrong))
			for i := 0; i < lines; i++ {
				w := "82%"
				if i == lines-1 && lines > 1 {
					w = "54%"
				} else if lines == 1 {
					w = "52%"
				}
				mb := "0"
				if i < lines-1 {
					mb = "9px"
				}
				b.WriteString(fmt.Sprintf(`<div class="faka-sk" style="width:%s;height:15px;border-radius:5px;background:%s;margin-bottom:%s;"></div>`, w, borderStrong, mb))
			}
			b.WriteString(`</aside>`)
		}
		// Pure-shimmer segmented category tabs matching exact SegmentedTabs width & height (no raw text flash)
		b.WriteString(`<div class="faka-sk-gap" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">`)
		b.WriteString(fmt.Sprintf(`<div style="display:inline-flex;align-items:center;height:36px;padding:3.5px;border-radius:12px;background:%s;border:1px solid %s;box-sizing:border-box;max-width:100%%;overflow:hidden;">`, tabTrack, borderStrong))
		allW := estimateTabWidthPx("全部商品")
		b.WriteString(fmt.Sprintf(`<span style="display:inline-flex;align-items:center;justify-content:center;width:%dpx;height:100%%;border-radius:9px;background:%s;box-shadow:0 1px 2px rgba(20,20,19,0.06);flex-shrink:0;"><span class="faka-sk" style="width:%dpx;height:12px;border-radius:5px;background:%s;"></span></span>`, allW, tabActive, allW-28, shimmer))
		for _, cat := range opts.Categories {
			cw := estimateTabWidthPx(cat.Name)
			innerW := cw - 28
			if innerW < 28 {
				innerW = 28
			}
			b.WriteString(fmt.Sprintf(`<span style="display:inline-flex;align-items:center;justify-content:center;width:%dpx;height:100%%;border-radius:9px;flex-shrink:0;"><span class="faka-sk" style="width:%dpx;height:12px;border-radius:5px;background:%s;"></span></span>`, cw, innerW, borderStrong))
		}
		b.WriteString(`</div>`)
		b.WriteString(fmt.Sprintf(`<div class="faka-sk" style="width:260px;max-width:100%%;height:36px;border-radius:10px;background:%s;"></div></div>`, shimmer))

		n := opts.ProductCount
		if n < 1 {
			n = 1
		}
		if n > 6 {
			n = 6
		}

		if opts.ThemeID == "faka-minimal" {
			// Exact rounded-[20px] + p-4 sm:px-6 sm:py-5 compact list rows
			b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:20px;overflow:hidden;">`, surface, borderStrong))
			for i := 0; i < n; i++ {
				rowBorder := ""
				if i > 0 {
					rowBorder = fmt.Sprintf("border-top:1px solid %s;", border)
				}
				b.WriteString(fmt.Sprintf(`<div class="faka-sk-row" style="%sbox-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:16px;"><div style="display:flex;align-items:center;gap:14px;flex:1;min-width:0;"><div class="faka-sk" style="width:44px;height:44px;border-radius:10px;background:%s;flex-shrink:0;"></div><div style="flex:1;min-width:0;"><div class="faka-sk" style="width:160px;max-width:65%%;height:20px;border-radius:6px;background:%s;margin-bottom:8px;"></div><div class="faka-sk" style="width:256px;max-width:90%%;height:14px;border-radius:6px;background:%s;"></div></div></div><div style="display:flex;align-items:center;gap:16px;flex-shrink:0;"><div class="faka-sk" style="width:64px;height:20px;border-radius:6px;background:%s;"></div><div class="faka-sk" style="width:64px;height:36px;border-radius:10px;background:%s;"></div></div></div>`, rowBorder, shimmer, shimmer, shimmer, shimmer, shimmer))
			}
			b.WriteString(`</div>`)
		} else {
			// Exact aspect-ratio:16/10 cover + padding:20px body matching HomePage faka-warm card
			b.WriteString(`<div class="faka-sk-grid">`)
			skuRowHTML := ""
			if opts.ShowSKUChips {
				skuRowHTML = fmt.Sprintf(`<div style="margin-top:14px;margin-bottom:16px;display:flex;gap:6px;"><div class="faka-sk" style="width:64px;height:22px;border-radius:8px;background:%s;"></div><div class="faka-sk" style="width:76px;height:22px;border-radius:8px;background:%s;"></div></div>`, shimmer, shimmer)
			}
			for i := 0; i < n; i++ {
				b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:22px;overflow:hidden;display:flex;flex-direction:column;"><div class="faka-sk" style="aspect-ratio:16/10;width:100%%;background:%s;"></div><div style="padding:20px;flex:1;display:flex;flex-direction:column;"><div class="faka-sk" style="width:66%%;height:26px;border-radius:6px;background:%s;"></div><div style="margin-top:6px;min-height:44px;"><div class="faka-sk" style="width:96%%;height:14px;border-radius:6px;background:%s;margin-bottom:8px;"></div><div class="faka-sk" style="width:76%%;height:14px;border-radius:6px;background:%s;"></div></div>%s<div style="margin-top:auto;border-top:1px solid %s;padding-top:16px;display:flex;justify-content:space-between;align-items:flex-end;"><div class="faka-sk" style="width:80px;height:24px;border-radius:6px;background:%s;"></div><div class="faka-sk" style="width:64px;height:24px;border-radius:999px;background:%s;"></div></div></div></div>`, surface, borderStrong, shimmer, shimmer, shimmer, shimmer, skuRowHTML, border, shimmer, shimmer))
			}
			b.WriteString(`</div>`)
		}
	}

	b.WriteString(`</div></div>`)
	return b.String()
}

const ssrMainStyle = `max-width:1160px;margin:0 auto;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC',sans-serif;color:#141413;background:#FAF9F5`

func renderHomeBodyHTML(siteName, subtitle, announcement string, products []repository.Product) string {
	var b strings.Builder
	b.WriteString(`<main style="` + ssrMainStyle + `">`)
	b.WriteString(`<header style="margin-bottom:24px;">`)
	b.WriteString(`<h1>` + html.EscapeString(siteName) + `</h1>`)
	if subtitle != "" {
		b.WriteString(`<p>` + html.EscapeString(subtitle) + `</p>`)
	}
	if announcement != "" {
		b.WriteString(`<p>` + html.EscapeString(announcement) + `</p>`)
	}
	b.WriteString(`<nav><a href="/query">订单查询</a></nav>`)
	b.WriteString(`</header><section>`)
	for _, p := range products {
		href := "/product/" + url.PathEscape(p.Slug)
		b.WriteString(`<article style="margin-bottom:20px;">`)
		b.WriteString(`<h2><a href="` + html.EscapeString(href) + `">` + html.EscapeString(p.Name) + `</a></h2>`)
		if strings.TrimSpace(p.Summary) != "" {
			b.WriteString(`<p>` + html.EscapeString(p.Summary) + `</p>`)
		}
		if len(p.SKUs) > 0 {
			minFen := p.SKUs[0].PriceFen
			for _, s := range p.SKUs[1:] {
				if s.PriceFen < minFen {
					minFen = s.PriceFen
				}
			}
			b.WriteString(`<p>¥` + html.EscapeString(payment.FenToYuan(minFen)) + `</p>`)
		}
		b.WriteString(`</article>`)
	}
	b.WriteString(`</section></main>`)
	return b.String()
}

func renderProductBodyHTML(siteName string, prod *repository.Product) string {
	var b strings.Builder
	b.WriteString(`<main style="` + ssrMainStyle + `">`)
	b.WriteString(`<nav style="margin-bottom:16px;"><a href="/">` + html.EscapeString(siteName) + `</a></nav>`)
	b.WriteString(`<h1>` + html.EscapeString(prod.Name) + `</h1>`)
	if strings.TrimSpace(prod.CoverImage) != "" {
		b.WriteString(`<img src="` + html.EscapeString(prod.CoverImage) + `" alt="` + html.EscapeString(prod.Name) + `" style="max-width:320px;border-radius:12px;" />`)
	}
	if strings.TrimSpace(prod.Summary) != "" {
		b.WriteString(`<p>` + html.EscapeString(prod.Summary) + `</p>`)
	}
	if len(prod.SKUs) > 0 {
		b.WriteString(`<ul>`)
		for _, s := range prod.SKUs {
			stockText := "已售罄"
			if s.Stock > 0 {
				stockText = "有货"
			}
			b.WriteString(`<li>`)
			if strings.TrimSpace(s.Name) != "" {
				b.WriteString(html.EscapeString(s.Name) + ` — `)
			}
			b.WriteString(`¥` + html.EscapeString(payment.FenToYuan(s.PriceFen)) + ` (` + stockText + `)`)
			b.WriteString(`</li>`)
		}
		b.WriteString(`</ul>`)
	}
	if strings.TrimSpace(prod.DescriptionMD) != "" {
		b.WriteString(`<section style="white-space:pre-wrap;">` + html.EscapeString(prod.DescriptionMD) + `</section>`)
	}
	b.WriteString(`</main>`)
	return b.String()
}

func renderQueryBodyHTML(siteName string) string {
	return `<main style="` + ssrMainStyle + `"><h1>订单查询 - ` + html.EscapeString(siteName) + `</h1><p>输入订单号或邮箱及查单密码自助提取卡密。</p></main>`
}

func writeMeta(b *strings.Builder, name, content string) {
	if strings.TrimSpace(content) == "" {
		return
	}
	b.WriteString(fmt.Sprintf(`<meta name="%s" content="%s" />`+"\n", html.EscapeString(name), html.EscapeString(content)))
}

func writeOG(b *strings.Builder, prop, content string) {
	if strings.TrimSpace(content) == "" {
		return
	}
	b.WriteString(fmt.Sprintf(`<meta property="%s" content="%s" />`+"\n", html.EscapeString(prop), html.EscapeString(content)))
}
