import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { useToast } from './Toast';

/* ---------- Unified Dahui-UI Button ---------- */
export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  style,
  type = 'button',
  ...rest
}) => {
  const sizeClass =
    size === 'sm'
      ? 'h-[32px] px-3 text-[12.5px]'
      : size === 'lg'
        ? 'h-[40px] px-5 text-[14px]'
        : 'h-[36px] px-4 text-[13px]';

  const variantStyle: React.CSSProperties =
    variant === 'primary'
      ? {
          backgroundColor: 'var(--ui-primary)',
          color: 'var(--ui-fg-on-primary)',
        }
      : variant === 'danger'
        ? {
            backgroundColor: 'var(--ui-danger-subtle)',
            color: 'var(--ui-danger)',
            border: '1px solid var(--ui-danger-border)',
          }
        : variant === 'ghost'
          ? {
              backgroundColor: 'transparent',
              color: 'var(--ui-fg-secondary)',
            }
          : {
              backgroundColor: 'var(--ui-surface)',
              color: 'var(--ui-fg)',
              border: '1px solid var(--ui-border-strong)',
            };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${className}`}
      style={{ ...variantStyle, ...style }}
      {...rest}
    />
  );
};

/* ---------- Unified Table Card Wrapper ---------- */
export interface TableCardProps {
  children: React.ReactNode;
  className?: string;
}

export const TableCard: React.FC<TableCardProps> = ({ children, className = '' }) => (
  <section
    className={`rounded-[16px] overflow-hidden ${className}`}
    style={{
      backgroundColor: 'var(--ui-surface)',
      border: '1px solid var(--ui-border-strong)',
      boxShadow: 'var(--ui-shadow-xs)',
    }}
  >
    {children}
  </section>
);

/* ---------- Custom Dahui-UI Select (Portal Popover) ---------- */
export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

export const Select: React.FC<SelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '请选择',
  size = 'md',
  disabled = false,
  className = '',
  ariaLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(260, options.length * 36 + 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const width = Math.min(Math.max(rect.width, 112), window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

    if (flipUp) {
      setPos({ left, width, bottom: window.innerHeight - rect.top + 6 });
    } else {
      setPos({ left, width, top: rect.bottom + 6 });
    }
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const handleScrollOrResize = (e: Event) => {
      if (
        e.type === 'scroll' &&
        menuRef.current &&
        e.target instanceof Node &&
        menuRef.current.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [open, options.length, selectedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (options.length > 0 ? (prev + 1) % options.length : -1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        options.length > 0 ? (prev - 1 + options.length) % options.length : -1
      );
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < options.length) {
        onChange(options[activeIndex].value);
        setOpen(false);
      }
    }
  };

  const sizeClasses =
    size === 'sm' ? 'h-[32px] px-2.5 text-[12.5px]' : 'h-[36px] px-3 text-[13px]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={handleKeyDown}
        className={`inline-flex items-center justify-between gap-2 rounded-[10px] transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${sizeClasses} ${className}`}
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: `1px solid ${open ? 'var(--ui-focus-border)' : 'var(--ui-border-strong)'}`,
          boxShadow: open ? '0 0 0 3.5px var(--ui-ring)' : 'none',
          color: selectedOption ? 'var(--ui-fg)' : 'var(--ui-fg-muted)',
        }}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          style={{ color: 'var(--ui-fg-muted)' }}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="fixed z-[9990] rounded-[12px] p-1 max-h-[260px] overflow-y-auto whitespace-normal text-left"
            style={{
              left: pos.left,
              minWidth: pos.width,
              maxWidth: 'calc(100vw - 16px)',
              top: pos.top,
              bottom: pos.bottom,
              backgroundColor: 'var(--ui-surface)',
              border: '1px solid var(--ui-border-strong)',
              boxShadow: 'var(--ui-shadow-md)',
            }}
          >
            {options.length === 0 ? (
              <div className="px-2.5 py-2 text-[12.5px]" style={{ color: 'var(--ui-fg-muted)' }}>
                暂无可选项
              </div>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={`w-full rounded-[8px] px-2.5 py-2 text-[13px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                      isSelected ? 'font-medium' : 'font-normal'
                    }`}
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--ui-bg-subtle)'
                        : isActive
                          ? 'var(--ui-surface-hover)'
                          : 'transparent',
                      color: 'var(--ui-fg)',
                    }}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && (
                      <Check
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: 'var(--ui-accent)' }}
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </>
  );
};

/* ---------- Toggle Switch ---------- */
export interface ToggleSwitchProps {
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
export interface SaveButtonProps {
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

/* ---------- Centered Portal Modal Dialog ---------- */
export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: number;
  zIndexClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  width = 560,
  zIndexClass = 'z-50',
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

  return createPortal(
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-center justify-center p-4 whitespace-normal text-left`}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity"
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex flex-col w-full max-h-[85vh] rounded-[20px] overflow-hidden whitespace-normal text-left"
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
            <h2
              className="ui-serif text-[20px] font-semibold leading-snug break-words"
              style={{ color: 'var(--ui-fg)' }}
            >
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
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-6 py-5 whitespace-normal text-left">
          {children}
        </div>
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
    </div>,
    document.body
  );
};

/* ---------- Modal Confirmation Button ---------- */
export interface ConfirmTextButtonProps {
  label: string;
  confirmLabel?: string;
  title?: string;
  description?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  variant?: 'text' | 'soft' | 'primary';
  className?: string;
}

export const ConfirmTextButton: React.FC<ConfirmTextButtonProps> = ({
  label,
  confirmLabel,
  title,
  description,
  danger = true,
  onConfirm,
  disabled = false,
  variant = 'text',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    if (disabled || busy) return;
    setBusy(true);
    try {
      await onConfirm();
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const cleanConfirmText = (confirmLabel || `确认${label}`).replace(/[？?]$/, '');
  const modalTitle = title || `确认${label}`;
  const modalDesc =
    description ||
    (danger ? '此操作不可撤销，请确认是否继续执行。' : '请确认是否立即执行此操作。');

  const triggerButton =
    variant === 'primary' ? (
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50 ${className}`}
        style={{
          backgroundColor: 'var(--ui-primary)',
          color: 'var(--ui-fg-on-primary)',
        }}
      >
        {label}
      </button>
    ) : variant === 'soft' ? (
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center h-[32px] px-3 rounded-[10px] text-[12.5px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${className}`}
        style={{
          color: 'var(--ui-danger)',
          backgroundColor: 'var(--ui-danger-subtle)',
          border: '1px solid var(--ui-danger-border)',
        }}
      >
        {label}
      </button>
    ) : (
      <button
        type="button"
        disabled={disabled || busy}
        onClick={() => setOpen(true)}
        className={`text-[13px] font-medium px-2 py-1 rounded-[8px] transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-danger-subtle)] ${className}`}
        style={{
          color: danger ? 'var(--ui-danger)' : 'var(--ui-fg)',
        }}
      >
        {label}
      </button>
    );

  return (
    <>
      {triggerButton}
      <Modal
        open={open}
        onClose={() => !busy && setOpen(false)}
        title={modalTitle}
        width={420}
        zIndexClass="z-[70]"
        footer={
          <div className="w-full flex items-center justify-end gap-2.5">
            <Button
              variant="secondary"
              size="md"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button
              variant={danger ? 'danger' : 'primary'}
              size="md"
              disabled={busy}
              onClick={handleConfirm}
            >
              {busy ? '处理中…' : cleanConfirmText}
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-3">
          <span
            className="w-9 h-9 rounded-[10px] shrink-0 flex items-center justify-center mt-0.5"
            style={{
              backgroundColor: danger ? 'var(--ui-danger-subtle)' : 'var(--ui-accent-wash)',
              color: danger ? 'var(--ui-danger)' : 'var(--ui-accent-fg)',
            }}
          >
            {danger ? <AlertTriangle className="w-4 h-4" /> : <Info className="w-4 h-4" />}
          </span>
          <p
            className="min-w-0 flex-1 text-[13.5px] leading-relaxed break-words whitespace-normal text-left"
            style={{ color: 'var(--ui-fg-secondary)' }}
          >
            {modalDesc}
          </p>
        </div>
      </Modal>
    </>
  );
};

/* ---------- Status Badge ---------- */
export type BadgeTone = 'success' | 'warning' | 'danger' | 'accent' | 'neutral' | 'info';

export interface StatusBadgeProps {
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
      <span
        className="inline-flex items-center gap-1.5 text-[12.5px] font-medium"
        style={{ color: s.color }}
      >
        <span
          className="w-[6px] h-[6px] rounded-full shrink-0"
          style={{ backgroundColor: s.color }}
        />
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
        {copied ? (
          <Check className="w-3.5 h-3.5" style={{ color: 'var(--ui-success)' }} />
        ) : (
          <Copy className="w-3.5 h-3.5" />
        )}
      </button>
    </span>
  );
};

/* ---------- Empty State ---------- */
export interface EmptyStateProps {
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
export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({ page, pageSize, total, onPageChange }) => {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[12.5px]"
      style={{ borderTop: '1px solid var(--ui-border)', color: 'var(--ui-fg-muted)' }}
    >
      <span className="ui-tabular">
        共 {total} 条记录，当前第 {page}/{totalPages} 页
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

/* ---------- Status Helpers ---------- */
export function getOrderStatusMeta(status: string): {
  label: string;
  tone: BadgeTone;
  dot?: boolean;
} {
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

export function getCardStatusMeta(status: string): {
  label: string;
  tone: BadgeTone;
  dot?: boolean;
} {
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
