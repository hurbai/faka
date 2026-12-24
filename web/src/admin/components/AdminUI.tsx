import React, { useEffect, useState } from 'react';
import { X, Copy, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '../../components/ui/Toast';

/* ---------- Toggle Switch ---------- */
interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className="relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-colors duration-150 focus:outline-none disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
    style={{
      backgroundColor: checked ? 'var(--ui-primary)' : 'var(--ui-surface-muted)',
    }}
  >
    <span
      className="inline-block h-[16px] w-[16px] rounded-full transition-transform duration-150"
      style={{
        backgroundColor: checked ? 'var(--ui-fg-on-primary)' : 'var(--ui-surface)',
        transform: checked ? 'translateX(21px)' : 'translateX(3px)',
        boxShadow: 'var(--ui-shadow-xs)',
      }}
    />
  </button>
);

/* ---------- Save Button (Pristine #959595 vs Dirty #141413) ---------- */
interface SaveButtonProps {
  dirty: boolean;
  saving?: boolean;
  onClick?: () => void;
  type?: 'button' | 'submit';
  label?: string;
  savingLabel?: string;
  className?: string;
}

export const SaveButton: React.FC<SaveButtonProps> = ({
  dirty,
  saving = false,
  onClick,
  type = 'button',
  label = '保存更改',
  savingLabel = '保存中…',
  className = '',
}) => (
  <button
    type={type}
    onClick={onClick}
    disabled={!dirty || saving}
    className={`inline-flex items-center justify-center gap-1.5 h-[38px] px-4 rounded-[10px] text-[13.5px] font-medium transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed ${className}`}
    style={{
      backgroundColor: dirty ? 'var(--ui-primary)' : 'var(--ui-disabled-bg)',
      color: dirty ? 'var(--ui-fg-on-primary)' : 'var(--ui-disabled-fg)',
    }}
  >
    {saving ? savingLabel : label}
  </button>
);

/* ---------- Two-Step Danger Confirmation Button ---------- */
interface ConfirmTextButtonProps {
  label: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  variant?: 'text' | 'soft';
  className?: string;
}

export const ConfirmTextButton: React.FC<ConfirmTextButtonProps> = ({
  label,
  confirmLabel,
  onConfirm,
  disabled = false,
  variant = 'text',
  className = '',
}) => {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const t = window.setTimeout(() => setConfirming(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirming]);

  const handleClick = async () => {
    if (disabled || busy) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  if (variant === 'soft') {
    return (
      <button
        type="button"
        disabled={disabled || busy}
        onClick={handleClick}
        className={`inline-flex items-center justify-center h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${className}`}
        style={{
          color: 'var(--ui-danger)',
          backgroundColor: confirming ? 'var(--ui-danger-subtle)' : 'var(--ui-danger-subtle)',
          border: confirming
            ? '1px solid var(--ui-danger)'
            : '1px solid var(--ui-danger-border)',
        }}
      >
        {busy ? '处理中…' : confirming ? confirmLabel || `确认${label}？` : label}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={handleClick}
      className={`text-[13px] font-medium px-2 py-1 rounded-[8px] transition-colors cursor-pointer disabled:opacity-50 ${className}`}
      style={{
        color: 'var(--ui-danger)',
        backgroundColor: confirming ? 'var(--ui-danger-subtle)' : 'transparent',
      }}
    >
      {busy ? '处理中…' : confirming ? confirmLabel || `确认${label}？` : label}
    </button>
  );
};

/* ---------- Status Badge ---------- */
type BadgeTone = 'success' | 'warning' | 'danger' | 'accent' | 'neutral' | 'info';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
  dot?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ tone, label, dot = false }) => {
  const styles: Record<BadgeTone, { bg: string; color: string }> = {
    success: { bg: 'var(--ui-success-subtle)', color: 'var(--ui-success)' },
    warning: { bg: 'var(--ui-warning-subtle)', color: 'var(--ui-warning)' },
    danger: { bg: 'var(--ui-danger-subtle)', color: 'var(--ui-danger)' },
    accent: { bg: 'var(--ui-accent-wash)', color: 'var(--ui-accent-fg)' },
    info: { bg: 'var(--ui-info-subtle)', color: 'var(--ui-info)' },
    neutral: { bg: 'var(--ui-bg-subtle)', color: 'var(--ui-fg-secondary)' },
  };
  const s = styles[tone];

  if (dot) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium" style={{ color: s.color }}>
        <span className="w-[6px] h-[6px] rounded-full shrink-0" style={{ backgroundColor: s.color }} />
        {label}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium whitespace-nowrap"
      style={{ backgroundColor: s.bg, color: s.color }}
    >
      {label}
    </span>
  );
};

/* ---------- Copyable Mono Text ---------- */
export const CopyMonoText: React.FC<{ value: string; display?: string; className?: string }> = ({
  value,
  display,
  className = '',
}) => {
  const [copied, setCopied] = useState(false);
  const { showToast } = useToast();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      showToast('已复制到剪贴板', 'success');
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      showToast('复制失败，请手动复制', 'error');
    }
  };

  return (
    <span className={`inline-flex items-center gap-1.5 max-w-full ${className}`}>
      <span className="ui-mono ui-tabular text-[12px] truncate" title={value}>
        {display ?? value}
      </span>
      <button
        type="button"
        onClick={handleCopy}
        className="p-1 rounded-[6px] opacity-60 hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
        style={{ color: 'var(--ui-fg-muted)' }}
        aria-label="复制"
        title="复制"
      >
        {copied ? <Check className="w-3.5 h-3.5" style={{ color: 'var(--ui-success)' }} /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </span>
  );
};

/* ---------- Centered Modal Dialog ---------- */
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  width = 560,
  footer,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex flex-col w-full max-h-[85vh] rounded-[20px] overflow-hidden"
        style={{
          maxWidth: `min(calc(100vw - 2rem), ${width}px)`,
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
          boxShadow: 'var(--ui-shadow-lg)',
        }}
      >
        <div
          className="flex items-start justify-between gap-3 px-6 py-4 shrink-0"
          style={{ borderBottom: '1px solid var(--ui-border)' }}
        >
          <div className="min-w-0">
            <h2 className="ui-serif text-[20px] font-semibold leading-snug" style={{ color: 'var(--ui-fg)' }}>
              {title}
            </h2>
            {subtitle && (
              <p className="text-[12.5px] mt-0.5 truncate" style={{ color: 'var(--ui-fg-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-[10px] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            style={{ color: 'var(--ui-fg-muted)' }}
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <div
            className="px-6 py-4 shrink-0 flex flex-wrap items-center justify-between gap-3"
            style={{
              borderTop: '1px solid var(--ui-border)',
              backgroundColor: 'var(--ui-surface)',
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

/* ---------- Empty State ---------- */
interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ title, description, action }) => (
  <div className="py-12 px-6 text-center">
    <p className="text-[14.5px] font-medium" style={{ color: 'var(--ui-fg)' }}>
      {title}
    </p>
    {description && (
      <p className="text-[13px] mt-1.5" style={{ color: 'var(--ui-fg-muted)' }}>
        {description}
      </p>
    )}
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

/* ---------- Pagination ---------- */
interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({ page, pageSize, total, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize && page === 1) return null;

  return (
    <div
      className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
      style={{ borderTop: '1px solid var(--ui-border)', color: 'var(--ui-fg-muted)' }}
    >
      <span className="ui-tabular">
        共 {total} 条 · 第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 h-[32px] px-2.5 rounded-[10px] text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            border: '1px solid var(--ui-border-strong)',
            color: 'var(--ui-fg)',
            backgroundColor: 'var(--ui-surface)',
          }}
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          上一页
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 h-[32px] px-2.5 rounded-[10px] text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          style={{
            border: '1px solid var(--ui-border-strong)',
            color: 'var(--ui-fg)',
            backgroundColor: 'var(--ui-surface)',
          }}
        >
          下一页
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

/* ---------- Order Status Helper ---------- */
export function getOrderStatusMeta(status: string): { label: string; tone: BadgeTone; dot?: boolean } {
  switch (status) {
    case 'delivered':
      return { label: '已发货', tone: 'success', dot: true };
    case 'paid':
      return { label: '已支付', tone: 'info', dot: true };
    case 'pending':
      return { label: '待支付', tone: 'warning' };
    case 'expired':
      return { label: '已超时', tone: 'neutral' };
    case 'closed':
      return { label: '已关闭', tone: 'neutral' };
    case 'refunded':
      return { label: '已退款', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export function getCardStatusMeta(status: string): { label: string; tone: BadgeTone; dot?: boolean } {
  switch (status) {
    case 'available':
      return { label: '可用', tone: 'success', dot: true };
    case 'locked':
      return { label: '锁定中', tone: 'warning' };
    case 'sold':
      return { label: '已售出', tone: 'neutral' };
    case 'void':
      return { label: '已作废', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}
