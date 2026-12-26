import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Menu,
  MenuButton,
  MenuItem,
  MenuItems,
  Switch,
} from '@headlessui/react';
import {
  X,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  Info,
  MoreVertical,
  Loader2,
} from 'lucide-react';
import { useToast } from './Toast';
import { copyToClipboard } from '../../lib/api';

/* ---------- Unified Faka UI Button ---------- */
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
      ? 'h-[30px] px-2.5 text-[12px] leading-none rounded-[8px]'
      : size === 'lg'
        ? 'h-[40px] px-5 text-[14px] leading-none rounded-[10px]'
        : 'h-[36px] px-3.5 text-[13px] leading-none rounded-[10px]';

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
      className={`inline-flex items-center justify-center gap-1.5 font-medium transition-all duration-150 hover:opacity-90 active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${sizeClass} ${className}`}
      style={{ ...variantStyle, ...style }}
      {...rest}
    />
  );
};

/* ---------- Unified Table Card Wrapper (Claude Platform Console) ---------- */
export interface TableCardProps {
  children: React.ReactNode;
  className?: string;
}

export const TableCard: React.FC<TableCardProps> = ({ children, className = '' }) => (
  <section
    className={`rounded-[10px] overflow-hidden ${className}`}
    style={{
      backgroundColor: 'var(--ui-surface)',
      border: '1px solid var(--ui-border-strong)',
    }}
  >
    {children}
  </section>
);

/* ---------- Crisp Neutral Tag Chip (e.g. Category / Type) ---------- */
export const TagChip: React.FC<{ label: string; className?: string }> = ({
  label,
  className = '',
}) => (
  <span
    className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[12px] font-medium whitespace-nowrap ${className}`}
    style={{
      backgroundColor: 'var(--ui-surface)',
      border: '1px solid var(--ui-border-strong)',
      color: 'var(--ui-fg-secondary)',
    }}
  >
    {label}
  </span>
);

/* ---------- Headless UI Row Action Menu (⋮) ---------- */
export interface ActionMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export interface ActionMenuProps {
  items: ActionMenuItem[];
  ariaLabel?: string;
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  items,
  ariaLabel = '更多操作',
}) => {
  const visibleItems = items.filter(Boolean);
  if (visibleItems.length === 0) return null;

  return (
    <Menu as="div" className="relative inline-block text-left">
      <MenuButton
        aria-label={ariaLabel}
        className="w-8 h-8 rounded-[8px] inline-flex items-center justify-center transition-colors cursor-pointer text-[var(--ui-fg-muted)] hover:text-[var(--ui-fg)] hover:bg-[var(--ui-surface-hover)] focus:outline-none"
      >
        <MoreVertical className="w-4 h-4" />
      </MenuButton>

      <MenuItems
        anchor={{ to: 'bottom end', gap: 6, padding: 8 }}
        className="z-[9990] min-w-[148px] rounded-[10px] p-1 whitespace-normal text-left focus:outline-none"
        style={{
          backgroundColor: 'var(--ui-surface)',
          border: '1px solid var(--ui-border-strong)',
          boxShadow: 'var(--ui-shadow-md)',
        }}
      >
        {visibleItems.map((item) => (
          <MenuItem key={item.label} disabled={item.disabled}>
            {({ focus }) => (
              <button
                type="button"
                disabled={item.disabled}
                onClick={item.onClick}
                className="w-full rounded-[7px] px-2.5 py-2 text-[13px] flex items-center gap-2 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: focus ? 'var(--ui-surface-hover)' : 'transparent',
                  color: item.danger ? 'var(--ui-danger)' : 'var(--ui-fg)',
                }}
              >
                {item.icon && <span className="w-3.5 h-3.5 shrink-0 flex items-center justify-center opacity-80">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </button>
            )}
          </MenuItem>
        ))}
      </MenuItems>
    </Menu>
  );
};

/* ---------- Smooth Sliding SegmentedTabs ---------- */
export interface SegmentedTabOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
}

export interface SegmentedTabsProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: SegmentedTabOption<T>[];
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  ariaLabel?: string;
}

export function SegmentedTabs<T extends string = string>({
  value,
  onChange,
  options,
  fullWidth = false,
  size = 'md',
  className = '',
  ariaLabel,
}: SegmentedTabsProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [indicator, setIndicator] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });
  const [animate, setAnimate] = useState(false);

  const measure = () => {
    const btn = btnRefs.current.get(value);
    if (!btn) return;
    setIndicator({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    if (animate) {
      const btn = btnRefs.current.get(value);
      btn?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length, fullWidth, size]);

  useEffect(() => {
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setAnimate(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(track);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, options.length]);

  const heightClass = size === 'sm' ? 'h-[30px]' : 'h-[36px]';
  const trackRadiusClass = size === 'sm' ? 'rounded-[9px]' : 'rounded-[12px]';
  const innerRadiusClass = size === 'sm' ? 'rounded-[6.5px]' : 'rounded-[9px]';
  const paddingClass = size === 'sm' ? 'p-[2.5px]' : 'p-[3.5px]';
  const pillInsetClass = size === 'sm' ? 'top-[2.5px] bottom-[2.5px]' : 'top-[3.5px] bottom-[3.5px]';
  const btnSizeClass = size === 'sm' ? 'px-2.5 text-[12px]' : 'px-3.5 text-[13px]';

  return (
    <div
      ref={trackRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative ${trackRadiusClass} ${heightClass} ${paddingClass} ${
        fullWidth
          ? 'grid w-full'
          : 'inline-flex items-center overflow-x-auto max-w-full no-scrollbar'
      } ${className}`}
      style={{
        backgroundColor: 'var(--ui-tab-track)',
        border: '1px solid var(--ui-border-strong)',
        gridTemplateColumns: fullWidth
          ? `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`
          : undefined,
      }}
    >
      <span
        aria-hidden="true"
        className={`absolute ${pillInsetClass} left-0 ${innerRadiusClass} pointer-events-none`}
        style={{
          transform: `translateX(${indicator.left}px)`,
          width: `${indicator.width}px`,
          opacity: indicator.ready ? 1 : 0,
          transition: animate
            ? 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1), width 280ms cubic-bezier(0.22, 1, 0.36, 1)'
            : 'none',
          backgroundColor: 'var(--ui-tab-active)',
          boxShadow: '0 0 0 1px var(--ui-tab-active-border), var(--ui-shadow-xs)',
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              if (el) btnRefs.current.set(opt.value, el);
              else btnRefs.current.delete(opt.value);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 h-full ${innerRadiusClass} whitespace-nowrap cursor-pointer transition-all duration-200 active:scale-[0.98] ${btnSizeClass} ${
              active
                ? 'font-medium text-[var(--ui-fg)]'
                : 'font-normal text-[var(--ui-fg-muted)] hover:text-[var(--ui-fg)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- Custom Faka UI Select (Headless UI Listbox) ---------- */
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
  const selectedOption = options.find((o) => o.value === value) || null;
  const sizeClasses =
    size === 'sm' ? 'h-[32px] px-2.5 text-[12.5px]' : 'h-[36px] px-3 text-[13px]';

  return (
    <Listbox value={value} onChange={onChange} disabled={disabled}>
      {({ open }) => (
        <div className={`relative inline-block ${className}`}>
          <ListboxButton
            aria-label={ariaLabel}
            className={`w-full inline-flex items-center justify-between gap-2 rounded-[10px] transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none ${sizeClasses}`}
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
          </ListboxButton>

          <ListboxOptions
            anchor={{ to: 'bottom start', gap: 6, padding: 8 }}
            className="z-[9990] min-w-[var(--button-width)] max-w-[calc(100vw-16px)] max-h-[260px] overflow-y-auto rounded-[12px] p-1 whitespace-normal text-left focus:outline-none"
            style={{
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
              options.map((opt) => (
                <ListboxOption key={opt.value} value={opt.value} as={React.Fragment}>
                  {({ focus, selected }) => (
                    <button
                      type="button"
                      className={`w-full rounded-[8px] px-2.5 py-2 text-[13px] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                        selected ? 'font-medium' : 'font-normal'
                      }`}
                      style={{
                        backgroundColor: selected
                          ? 'var(--ui-bg-subtle)'
                          : focus
                            ? 'var(--ui-surface-hover)'
                            : 'transparent',
                        color: 'var(--ui-fg)',
                      }}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--ui-accent)' }}
                        />
                      )}
                    </button>
                  )}
                </ListboxOption>
              ))
            )}
          </ListboxOptions>
        </div>
      )}
    </Listbox>
  );
};

/* ---------- Toggle Switch (Headless UI Switch) ---------- */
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
  <Switch
    checked={checked}
    onChange={onChange}
    disabled={disabled}
    aria-label={label}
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
  </Switch>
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
    className={`inline-flex items-center justify-center gap-1.5 h-[36px] px-3.5 rounded-[10px] text-[13px] font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer disabled:cursor-not-allowed ${className}`}
    style={{
      backgroundColor: dirty ? 'var(--ui-primary)' : 'var(--ui-disabled-bg)',
      color: dirty ? 'var(--ui-fg-on-primary)' : 'var(--ui-disabled-fg)',
    }}
  >
    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
    {saving ? savingLabel : label}
  </button>
);

/* ---------- Centered Portal Modal Dialog (Headless UI Dialog) ---------- */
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
  zIndexClass = 'z-[60]',
  footer,
  children,
}) => {
  return (
    <Dialog
      open={open}
      onClose={() => {
        // Anti-accidental-dismissal safeguard: close ONLY via top-right × or explicit in-modal actions
      }}
      className={`relative ${zIndexClass} whitespace-normal text-left`}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-[2px] transition-opacity duration-150"
        aria-hidden="true"
      />
      <div className="fixed inset-0 flex items-center justify-center p-4 whitespace-normal text-left">
        <DialogPanel
          transition
          className="relative z-10 flex flex-col w-full max-h-[85vh] rounded-[14px] overflow-hidden whitespace-normal text-left transition duration-150 ease-out data-[closed]:opacity-0 data-[closed]:scale-95"
          style={{
            maxWidth: `min(calc(100vw - 2rem), ${width}px)`,
            backgroundColor: 'var(--ui-surface)',
            border: '1px solid var(--ui-border-strong)',
            boxShadow: 'var(--ui-shadow-lg)',
          }}
        >
          <div
            className="flex items-start justify-between gap-3 px-5 py-4 shrink-0"
            style={{ borderBottom: '1px solid var(--ui-border)' }}
          >
            <div className="min-w-0">
              <DialogTitle
                as="h2"
                className="ui-serif text-[19px] font-semibold leading-snug break-words"
                style={{ color: 'var(--ui-fg)' }}
              >
                {title}
              </DialogTitle>
              {subtitle && (
                <p
                  className="text-[12.5px] mt-0.5 truncate"
                  style={{ color: 'var(--ui-fg-muted)' }}
                >
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-[10px] flex items-center justify-center transition-colors shrink-0 cursor-pointer hover:bg-[var(--ui-surface-hover)]"
              style={{ color: 'var(--ui-fg-muted)' }}
              aria-label="关闭弹窗"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 whitespace-normal text-left">
            {children}
          </div>
          {footer && (
            <div
              className="px-5 py-3.5 shrink-0 flex flex-wrap items-center justify-between gap-3"
              style={{
                borderTop: '1px solid var(--ui-border)',
                backgroundColor: 'var(--ui-surface)',
              }}
            >
              {footer}
            </div>
          )}
        </DialogPanel>
      </div>
    </Dialog>
  );
};

/* ---------- Controlled Confirmation Modal ---------- */
export interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  onClose,
  title,
  description,
  confirmLabel = '确认执行',
  danger = true,
  onConfirm,
}) => {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const cleanConfirmText = confirmLabel.replace(/[？?]$/, '');
  const modalDesc =
    description ||
    (danger ? '此操作不可撤销，请确认是否继续执行。' : '请确认是否立即执行此操作。');

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      width={420}
      zIndexClass="z-[70]"
      footer={
        <div className="w-full flex items-center justify-end gap-2.5">
          <Button variant="secondary" size="md" disabled={busy} onClick={onClose}>
            取消
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="md"
            disabled={busy}
            onClick={handleConfirm}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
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
  size?: 'sm' | 'md';
  icon?: React.ReactNode;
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
  size = 'sm',
  icon,
  className = '',
}) => {
  const [open, setOpen] = useState(false);

  const btnSizeClass =
    size === 'md'
      ? 'h-[36px] px-3.5 text-[13px] rounded-[10px]'
      : 'h-[30px] px-2.5 text-[12px] rounded-[8px]';

  const triggerButton =
    variant === 'primary' ? (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center gap-1.5 font-medium transition-opacity hover:opacity-90 cursor-pointer disabled:opacity-50 ${btnSizeClass} ${className}`}
        style={{
          backgroundColor: 'var(--ui-primary)',
          color: 'var(--ui-fg-on-primary)',
        }}
      >
        {icon}
        {label}
      </button>
    ) : variant === 'soft' ? (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center gap-1.5 font-medium transition-colors cursor-pointer disabled:opacity-50 ${btnSizeClass} ${className}`}
        style={{
          color: 'var(--ui-danger)',
          backgroundColor: 'var(--ui-danger-subtle)',
          border: '1px solid var(--ui-danger-border)',
        }}
      >
        {icon}
        {label}
      </button>
    ) : (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center justify-center gap-1.5 text-[13px] font-medium px-2 py-1 rounded-[8px] transition-colors cursor-pointer disabled:opacity-50 hover:bg-[var(--ui-danger-subtle)] ${className}`}
        style={{
          color: danger ? 'var(--ui-danger)' : 'var(--ui-fg)',
        }}
      >
        {icon}
        {label}
      </button>
    );

  return (
    <>
      {triggerButton}
      <ConfirmModal
        open={open}
        onClose={() => setOpen(false)}
        title={title || `确认${label}`}
        description={description}
        confirmLabel={confirmLabel || `确认${label}`}
        danger={danger}
        onConfirm={onConfirm}
      />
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
      className="inline-flex items-center px-2 py-0.5 rounded-[6px] text-[12px] font-medium whitespace-nowrap"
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
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(true);
      showToast('已复制到剪贴板', 'success');
      window.setTimeout(() => setCopied(false), 1600);
    } else {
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

/* ---------- Table Loading State ---------- */
export const TableLoading: React.FC<{ label?: string }> = ({ label = '正在加载数据…' }) => (
  <div
    className="py-12 px-6 flex items-center justify-center gap-2 text-[13px]"
    style={{ color: 'var(--ui-fg-muted)' }}
  >
    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
    <span>{label}</span>
  </div>
);

/* ---------- Empty State (Editorial Ink-Line + Terracotta Spot Illustration) ---------- */
export type EmptyIllustrationType =
  | 'default'
  | 'products'
  | 'categories'
  | 'cards'
  | 'images'
  | 'orders'
  | 'logs';

export interface EmptyStateProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
  illustration?: EmptyIllustrationType;
}

const EmptySpotIllustration: React.FC<{ type: EmptyIllustrationType }> = ({ type }) => {
  const sparkle = (
    <>
      <circle cx="53" cy="14" r="9.5" fill="var(--ui-accent-wash)" />
      <path
        d="M53 9.5L54.15 12.85L57.5 14L54.15 15.15L53 18.5L51.85 15.15L48.5 14L51.85 12.85L53 9.5Z"
        fill="var(--ui-accent)"
      />
    </>
  );

  if (type === 'products') {
    return (
      <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
        {sparkle}
        <path
          d="M17 22L36 14L55 22V41L36 49L17 41V22Z"
          fill="var(--ui-surface)"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M17 22L36 30L55 22"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M36 30V49"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path
          d="M26.5 18L45.5 26"
          stroke="var(--ui-fg-muted)"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    );
  }

  if (type === 'categories') {
    return (
      <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
        {sparkle}
        <path
          d="M15 20C15 18.3431 16.3431 17 18 17H28.5L32.5 21H54C55.6569 21 57 22.3431 57 24V44C57 45.6569 55.6569 47 54 47H18C16.3431 47 15 45.6569 15 44V20Z"
          fill="var(--ui-surface)"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M15 27H57"
          stroke="var(--ui-fg)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path
          d="M23 34H37M23 39.5H31"
          stroke="var(--ui-fg-muted)"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    );
  }

  if (type === 'cards') {
    return (
      <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
        {sparkle}
        <rect
          x="14"
          y="18"
          width="44"
          height="29"
          rx="5"
          fill="var(--ui-surface)"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
        />
        <path
          d="M14 26.5H58"
          stroke="var(--ui-fg)"
          strokeWidth="1.6"
        />
        <circle cx="24" cy="36.5" r="3" stroke="var(--ui-fg)" strokeWidth="1.6" />
        <path
          d="M27 36.5H36M33 36.5V39.5M36 36.5V39"
          stroke="var(--ui-fg)"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M42 36.5H50"
          stroke="var(--ui-fg-muted)"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    );
  }

  if (type === 'images') {
    return (
      <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
        {sparkle}
        <rect
          x="15"
          y="16"
          width="42"
          height="31"
          rx="5"
          fill="var(--ui-surface)"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
        />
        <circle cx="26" cy="25.5" r="2.6" stroke="var(--ui-fg-muted)" strokeWidth="1.5" />
        <path
          d="M16 42L27.5 31.5L35 38L42.5 30.5L56 42"
          stroke="var(--ui-fg)"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (type === 'logs') {
    return (
      <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
        {sparkle}
        <path
          d="M36 14L52 20V31.5C52 40.5 45.2 46.8 36 50C26.8 46.8 20 40.5 20 31.5V20L36 14Z"
          fill="var(--ui-surface)"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <path
          d="M29.5 31.5L34 36L43 27"
          stroke="var(--ui-fg)"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Default & Orders: Editorial open ledger book
  return (
    <svg width="72" height="58" viewBox="0 0 72 58" fill="none" aria-hidden="true">
      {sparkle}
      <path
        d="M36 22C31.5 18.2 24 17 16.5 18.2C15.6 18.35 15 19.1 15 20V43.5C15 44.4 15.8 45.1 16.7 45C24 43.9 31.5 45.1 36 48.5C40.5 45.1 48 43.9 55.3 45C56.2 45.1 57 44.4 57 43.5V20C57 19.1 56.4 18.35 55.5 18.2C48 17 40.5 18.2 36 22Z"
        fill="var(--ui-surface)"
        stroke="var(--ui-fg)"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M36 22V48.5"
        stroke="var(--ui-fg)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M21.5 25.5C25.2 24.9 28.6 25.5 31 27M21.5 31.5C25.2 30.9 28.6 31.5 31 33M21.5 37.5C25.2 36.9 28.6 37.5 31 39"
        stroke="var(--ui-fg-muted)"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.7"
      />
      <path
        d="M50.5 25.5C46.8 24.9 43.4 25.5 41 27M50.5 31.5C46.8 30.9 43.4 31.5 41 33M50.5 37.5C46.8 36.9 43.4 37.5 41 39"
        stroke="var(--ui-fg-muted)"
        strokeWidth="1.45"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  );
};

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  action,
  illustration = 'default',
}) => (
  <div className="py-16 sm:py-20 px-6 flex flex-col items-center justify-center text-center">
    <div className="mb-4 select-none">
      <EmptySpotIllustration type={illustration} />
    </div>
    <p
      className="ui-serif text-[19px] sm:text-[20px] font-medium tracking-tight"
      style={{ color: 'var(--ui-fg)' }}
    >
      {title}
    </p>
    {description && (
      <p
        className="mt-2.5 max-w-[380px] text-[13.5px] leading-[1.7]"
        style={{ color: 'var(--ui-fg-muted)' }}
      >
        {description}
      </p>
    )}
    {action && <div className="mt-6 flex items-center justify-center gap-2.5">{action}</div>}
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
      className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[12.5px]"
      style={{ color: 'var(--ui-fg-muted)' }}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="上一页"
          title="上一页"
          className="inline-flex items-center justify-center w-[32px] h-[32px] rounded-[10px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--ui-surface-hover)]"
          style={{
            border: '1px solid var(--ui-border-strong)',
            color: 'var(--ui-fg)',
            backgroundColor: 'var(--ui-surface)',
          }}
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="下一页"
          title="下一页"
          className="inline-flex items-center justify-center w-[32px] h-[32px] rounded-[10px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[var(--ui-surface-hover)]"
          style={{
            border: '1px solid var(--ui-border-strong)',
            color: 'var(--ui-fg)',
            backgroundColor: 'var(--ui-surface)',
          }}
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      <span className="ui-tabular">
        共 {total} 条 · 第 {page} / {totalPages} 页
      </span>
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
