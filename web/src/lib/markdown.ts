import DOMPurify from 'dompurify';
import { marked } from 'marked';

const ALLOWED_LINK_PROTOCOLS = /^(https?:|mailto:|tel:|\/)/i;

export function renderSafeMarkdown(
  raw: string,
  options: { breaks?: boolean } = {}
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';

  const parsed = marked.parse(trimmed, {
    async: false,
    gfm: true,
    breaks: Boolean(options.breaks),
  });
  const html = typeof parsed === 'string' ? parsed : '';
  const clean = DOMPurify.sanitize(html, {
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed'],
    ADD_ATTR: ['target', 'rel'],
  });

  if (typeof document === 'undefined') return clean;

  const container = document.createElement('div');
  container.innerHTML = clean;
  container.querySelectorAll('a[href]').forEach((a) => {
    const href = (a.getAttribute('href') || '').trim();
    if (!ALLOWED_LINK_PROTOCOLS.test(href)) {
      a.removeAttribute('href');
      return;
    }
    if (/^https?:\/\//i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  });
  return container.innerHTML;
}
