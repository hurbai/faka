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
)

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
	siteName := defaultStr(settings["site_name"], "大灰发卡")
	siteSubtitle := strings.TrimSpace(settings["site_subtitle"])
	seoKeywords := strings.TrimSpace(settings["seo_keywords"])

	var title string
	var tags strings.Builder

	// 1. Private/transactional routes: noindex, nofollow
	if reqPath == "/admin" || strings.HasPrefix(reqPath, "/admin/") {
		title = "管理后台 - " + siteName
		tags.WriteString(`<meta name="robots" content="noindex, nofollow" />` + "\n")
		return injectHeadSEO(rawHTML, title, tags.String())
	}
	if reqPath == "/order" || strings.HasPrefix(reqPath, "/order/") {
		title = "订单详情 - " + siteName
		tags.WriteString(`<meta name="robots" content="noindex, nofollow" />` + "\n")
		return injectHeadSEO(rawHTML, title, tags.String())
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

				return injectHeadSEO(rawHTML, title, tags.String())
			}
		}
	}

	// 3. Home (/), Query (/query), and general storefront pages
	desc := siteSubtitle
	canonical := baseURL + "/"
	if reqPath == "/query" {
		title = "订单查询 - " + siteName
		canonical = baseURL + "/query"
	} else {
		if siteSubtitle != "" {
			title = siteName + " · " + siteSubtitle
		} else {
			title = siteName
		}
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

	return injectHeadSEO(rawHTML, title, tags.String())
}

func injectHeadSEO(rawHTML, title, metaTags string) string {
	escapedTitle := "<title>" + html.EscapeString(title) + "</title>"
	out := rawHTML
	if titleTagRe.MatchString(out) {
		out = titleTagRe.ReplaceAllString(out, escapedTitle)
	} else {
		metaTags = escapedTitle + "\n" + metaTags
	}

	if idx := strings.Index(strings.ToLower(out), "</head>"); idx >= 0 {
		return out[:idx] + metaTags + out[idx:]
	}
	return out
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
