import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type SdTheme = 'dark' | 'light' | 'high-contrast';

export function GlassCard({
  children,
  className = '',
  hover = false,
  spotlight = false,
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  spotlight?: boolean;
  onClick?: () => void;
}) {
  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!spotlight && !hover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };
  return (
    <div
      onClick={onClick}
      onMouseMove={handleMove}
      className={`sd-card ${hover ? 'sd-card-hover' : ''} ${spotlight || hover ? 'sd-spotlight' : ''} ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--sd-text)]">{title}</h1>
        {subtitle && <p className="text-xs text-[var(--sd-text-muted)] mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
    </div>
  );
}

export function Pill({
  children,
  tone = 'cyan',
  dot = false,
  className = '',
}: {
  children: React.ReactNode;
  tone?: 'cyan' | 'amber' | 'mint' | 'danger' | 'slate';
  dot?: boolean;
  className?: string;
}) {
  const styles: Record<string, string> = {
    cyan: 'bg-[var(--sd-cyan-soft)] text-[var(--sd-cyan-text)] border-[var(--sd-border-strong)]',
    amber: 'bg-[var(--sd-amber-soft)] text-[var(--sd-amber-text)] border-[var(--sd-amber)]/35',
    mint: 'bg-[var(--sd-mint-soft)] text-[var(--sd-mint-text)] border-[var(--sd-mint)]/35',
    danger: 'bg-[var(--sd-danger-soft)] text-[var(--sd-danger-text)] border-[var(--sd-danger)]/40',
    slate: 'bg-[var(--sd-hover-wash)] text-[var(--sd-text-dim)] border-[var(--sd-border-subtle)]',
  };
  const dots: Record<string, string> = {
    cyan: 'bg-[var(--sd-cyan)]',
    amber: 'bg-[var(--sd-amber)]',
    mint: 'bg-[var(--sd-mint)]',
    danger: 'bg-[var(--sd-danger)]',
    slate: 'bg-[var(--sd-text-muted)]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 h-5 px-2 rounded-full text-[11px] font-medium leading-none border whitespace-nowrap ${styles[tone]} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dots[tone]}`} />}
      {children}
    </span>
  );
}

export function Btn({
  children,
  onClick,
  variant = 'secondary',
  size = 'md',
  disabled = false,
  type = 'button',
  title,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'amber' | 'mint';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  type?: 'button' | 'submit';
  title?: string;
  className?: string;
}) {
  const vs: Record<string, string> = {
    primary: 'bg-[var(--sd-cyan)] hover:opacity-90 text-[var(--sd-text-on-accent)] font-semibold',
    secondary: 'bg-[var(--sd-panel-2)] hover:bg-[var(--sd-panel-hover)] text-[var(--sd-text)] border border-[var(--sd-border)] hover:border-[var(--sd-border-strong)]',
    ghost: 'bg-transparent hover:bg-[var(--sd-hover-wash)] text-[var(--sd-text-dim)] hover:text-[var(--sd-text)]',
    danger: 'bg-[var(--sd-danger)] hover:opacity-90 text-white font-semibold',
    amber: 'bg-[var(--sd-amber-soft)] hover:opacity-90 text-[var(--sd-amber-text)] border border-[var(--sd-amber)]/40',
    mint: 'bg-[var(--sd-mint-soft)] hover:opacity-90 text-[var(--sd-mint-text)] border border-[var(--sd-mint)]/38',
  };
  const ss: Record<string, string> = {
    sm: 'h-7 px-2.5 text-[11px] rounded-lg gap-1.5',
    md: 'h-9 px-3.5 text-xs rounded-xl gap-2',
    lg: 'h-10 px-4 text-sm rounded-xl gap-2',
  };
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`sd-tactile inline-flex items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${vs[variant]} ${ss[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function SelectMenu<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
  size = 'sm',
}: {
  value: T;
  options: Array<{ value: T; label: string; meta?: string }>;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const selected = options.find((opt) => opt.value === value) ?? options[0];
  const heightCls = size === 'sm' ? 'h-7 px-2.5 text-[11px] rounded-lg' : 'h-8 px-3 text-xs rounded-xl';

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className={`inline-flex items-center justify-between gap-2 ${heightCls} bg-[var(--sd-inset)] border border-[var(--sd-border)] hover:border-[var(--sd-border-strong)] text-[var(--sd-text)] font-medium transition cursor-pointer whitespace-nowrap sd-tabular`}
      >
        <span className="truncate">{selected?.label ?? String(value)}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-[var(--sd-text-muted)] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="sd-spring-pop absolute right-0 mt-1.5 min-w-[200px] z-50 rounded-xl bg-[var(--sd-panel)] border border-[var(--sd-border-strong)] p-1 sd-overlay-blur"
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={active}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-lg text-left text-[11.5px] transition cursor-pointer sd-tabular ${
                  active
                    ? 'bg-[var(--sd-cyan-soft)] text-[var(--sd-cyan-text)] font-medium'
                    : 'text-[var(--sd-text-dim)] hover:bg-[var(--sd-hover-wash)] hover:text-[var(--sd-text)]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{opt.label}</div>
                  {opt.meta && <div className="text-[10px] text-[var(--sd-text-muted)] truncate">{opt.meta}</div>}
                </div>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`sd-switch-track relative w-10 h-5.5 rounded-full transition duration-150 shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
        checked ? 'bg-[var(--sd-cyan)]' : 'bg-[var(--sd-panel-2)] border border-[var(--sd-border-subtle)]'
      }`}
    >
      <span
        className={`sd-switch-thumb absolute top-0.5 left-0.5 w-4.5 h-4.5 rounded-full bg-white shadow transition-all duration-150 ${
          checked ? 'translate-x-4.5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="w-12 h-12 rounded-2xl bg-[var(--sd-cyan-soft)] border border-[var(--sd-border)] flex items-center justify-center text-[var(--sd-cyan-text)] mb-3">
        {icon}
      </div>
      <div className="text-sm font-semibold text-[var(--sd-text)]">{title}</div>
      <div className="text-xs text-[var(--sd-text-muted)] max-w-sm mt-1">{description}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
