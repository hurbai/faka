import type { ApiResponse } from '../types/api';

function getCookie(name: string): string {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : '';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const csrf = getCookie('faka_csrf_token');
    if (csrf) {
      headers.set('X-CSRF-Token', csrf);
    }
  }

  const res = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: 'include',
  });

  let payload: ApiResponse<T> | null = null;
  try {
    payload = await res.json();
  } catch {
    if (!res.ok) {
      throw new ApiError(`请求失败 (${res.status})`, res.status);
    }
    throw new ApiError('服务器返回格式异常', res.status);
  }

  if (!res.ok || !payload || !payload.success) {
    throw new ApiError(payload?.error || `请求失败 (${res.status})`, res.status);
  }

  return payload.data;
}

export function formatYuan(fen: number): string {
  const val = (fen || 0) / 100;
  return `¥${val.toFixed(2)}`;
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Copies text to clipboard reliably on BOTH HTTPS/localhost (Clipboard API)
 * and plain HTTP IP deployments (execCommand fallback mounted inside the active
 * dialog if present so Headless UI focus traps never block selection).
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  try {
    const activeDialog =
      (document.activeElement instanceof HTMLElement
        ? document.activeElement.closest('[role="dialog"]')
        : null) || document.querySelector('[role="dialog"]');
    const container = activeDialog instanceof HTMLElement ? activeDialog : document.body;

    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    container.appendChild(ta);

    const prevFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);

    const ok = document.execCommand('copy');
    container.removeChild(ta);
    if (prevFocused && prevFocused.isConnected) {
      prevFocused.focus({ preventScroll: true });
    }
    return ok;
  } catch {
    return false;
  }
}
