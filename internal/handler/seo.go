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
				desc := strings.TrimSpace(prod.Summary)
				if desc == "" {
					desc = siteSubtitle
				}
				canonical := baseURL + "/product/" + url.PathEscape(prod.Slug)
				imgURL := resolveAbsoluteURL(baseURL, prod.CoverImage)

				writeMeta(&tags, "description", desc)
				if seoKeywords != "" {
					writeMeta(&tags, "keywords", seoKeywords)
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
	desc := siteSubtitle
	canonical := baseURL + "/"
	var semanticHTML string
	skeletonOpts := skeletonOptions{
		Kind:         "home",
		ThemeID:      themeID,
		ColorMode:    colorMode,
		Announcement: strings.TrimSpace(settings["announcement"]),
	}
	if reqPath == "/query" {
		title = "订单查询 - " + siteName
		canonical = baseURL + "/query"
		semanticHTML = renderQueryBodyHTML(siteName)
		skeletonOpts.Kind = "query"
	} else {
		if siteSubtitle != "" {
			title = siteName + " · " + siteSubtitle
		} else {
			title = siteName
		}
		products, _ := h.repo.ListProducts(ctx, true, 0, "")
		skeletonOpts.ProductCount = len(products)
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

type skeletonOptions struct {
	Kind         string
	ThemeID      string
	ColorMode    string
	Announcement string
	ProductCount int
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
		// ~52 CJK chars per line in the 1160px container
		wrapped := (n + 51) / 52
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

func renderSkeletonHTML(opts skeletonOptions) string {
	bg := "#FAF9F5"
	surface := "#FFFFFF"
	shimmer := "#F3F1EB"
	border := "#E8E5DD"
	if opts.ColorMode == "dark" {
		bg = "#1C1B18"
		surface = "#24231F"
		shimmer = "#272622"
		border = "#33312B"
	}

	var b strings.Builder
	b.WriteString(`<style>` +
		`@keyframes faka-pulse{0%,100%{opacity:1}50%{opacity:.45}}` +
		`.faka-sk{animation:faka-pulse 1.6s ease-in-out infinite}` +
		`.faka-sk-nav{max-width:1160px;height:100%;margin:0 auto;padding:0 16px;display:flex;align-items:center;justify-content:space-between}` +
		`.faka-sk-main{max-width:1160px;margin:0 auto;padding:24px 16px}` +
		`.faka-sk-grid{display:grid;grid-template-columns:1fr;gap:20px}` +
		`.faka-sk-prod{display:grid;grid-template-columns:1fr;gap:24px;align-items:start}` +
		`@media(min-width:640px){.faka-sk-nav{padding:0 32px}.faka-sk-main{padding:36px 32px}.faka-sk-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}` +
		`@media(min-width:1024px){.faka-sk-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.faka-sk-prod{grid-template-columns:7fr 5fr}}` +
		`</style>`)
	b.WriteString(fmt.Sprintf(`<div style="min-height:100vh;background:%s;">`, bg))
	// Top nav skeleton: exact 64px (h-16)
	b.WriteString(fmt.Sprintf(`<div style="height:64px;border-bottom:1px solid %s;background:%s;"><div class="faka-sk-nav"><div class="faka-sk" style="width:112px;height:22px;border-radius:8px;background:%s;"></div><div style="display:flex;gap:12px;"><div class="faka-sk" style="width:68px;height:28px;border-radius:8px;background:%s;"></div><div class="faka-sk" style="width:68px;height:28px;border-radius:8px;background:%s;"></div></div></div></div>`, border, bg, shimmer, shimmer, shimmer))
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
		// Announcement skeleton ONLY when announcement is non-empty, height = 54 + lines*23 px
		if lines := estimateAnnouncementLines(opts.Announcement); lines > 0 {
			annHeight := 54 + lines*23
			b.WriteString(fmt.Sprintf(`<div style="height:%dpx;border-radius:12px;border:1px solid %s;background:%s;padding:16px 20px;margin-bottom:24px;box-sizing:border-box;"><div class="faka-sk" style="width:72%%;height:14px;border-radius:6px;background:%s;margin-bottom:10px;"></div><div class="faka-sk" style="width:48%%;height:14px;border-radius:6px;background:%s;"></div></div>`, annHeight, border, surface, shimmer, shimmer))
		}
		// Filter pills + search toolbar skeleton
		b.WriteString(`<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:24px;flex-wrap:wrap;"><div style="display:flex;gap:10px;">`)
		for i := 0; i < 3; i++ {
			b.WriteString(fmt.Sprintf(`<div class="faka-sk" style="width:76px;height:36px;border-radius:10px;background:%s;"></div>`, shimmer))
		}
		b.WriteString(fmt.Sprintf(`</div><div class="faka-sk" style="width:220px;height:36px;border-radius:10px;background:%s;"></div></div>`, shimmer))

		n := opts.ProductCount
		if n < 1 {
			n = 1
		}
		if n > 6 {
			n = 6
		}

		if opts.ThemeID == "faka-minimal" {
			// Exact min-height:76px;padding:16px 20px compact list rows
			b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:12px;overflow:hidden;">`, surface, border))
			for i := 0; i < n; i++ {
				rowBorder := ""
				if i > 0 {
					rowBorder = fmt.Sprintf("border-top:1px solid %s;", border)
				}
				b.WriteString(fmt.Sprintf(`<div style="%smin-height:76px;padding:16px 20px;box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:16px;"><div style="flex:1;"><div class="faka-sk" style="width:36%%;height:18px;border-radius:6px;background:%s;margin-bottom:8px;"></div><div class="faka-sk" style="width:60%%;height:14px;border-radius:6px;background:%s;"></div></div><div class="faka-sk" style="width:84px;height:34px;border-radius:10px;background:%s;"></div></div>`, rowBorder, shimmer, shimmer, shimmer))
			}
			b.WriteString(`</div>`)
		} else {
			// Exact aspect-ratio:16/10 cover + padding:20px body (title 26px, 2-line summary 42px, SKU chips 52px, footer 41px)
			b.WriteString(`<div class="faka-sk-grid">`)
			for i := 0; i < n; i++ {
				b.WriteString(fmt.Sprintf(`<div style="background:%s;border:1px solid %s;border-radius:22px;overflow:hidden;"><div class="faka-sk" style="aspect-ratio:16/10;width:100%%;background:%s;"></div><div style="padding:20px;"><div class="faka-sk" style="width:66%%;height:26px;border-radius:6px;background:%s;"></div><div style="margin-top:6px;min-height:42px;"><div class="faka-sk" style="width:96%%;height:14px;border-radius:6px;background:%s;margin-bottom:8px;"></div><div class="faka-sk" style="width:76%%;height:14px;border-radius:6px;background:%s;"></div></div><div style="margin-top:14px;margin-bottom:16px;display:flex;gap:6px;"><div class="faka-sk" style="width:64px;height:22px;border-radius:8px;background:%s;"></div><div class="faka-sk" style="width:76px;height:22px;border-radius:8px;background:%s;"></div></div><div style="border-top:1px solid %s;padding-top:16px;display:flex;justify-content:space-between;align-items:flex-end;"><div class="faka-sk" style="width:80px;height:24px;border-radius:6px;background:%s;"></div><div class="faka-sk" style="width:64px;height:24px;border-radius:999px;background:%s;"></div></div></div></div>`, surface, border, shimmer, shimmer, shimmer, shimmer, shimmer, shimmer, border, shimmer, shimmer))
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
