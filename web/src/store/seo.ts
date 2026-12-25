/**
 * Updates document.title and <meta name="description"> dynamically on client-side
 * storefront route transitions so browser tabs and metadata stay aligned with
 * server-rendered SEO tags.
 */
export function setPageMeta(title: string, description?: string): void {
  if (title && title.trim()) {
    document.title = title.trim();
  }

  if (typeof description === 'string') {
    const trimmed = description.trim();
    if (!trimmed) return;

    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', trimmed);
  }
}
