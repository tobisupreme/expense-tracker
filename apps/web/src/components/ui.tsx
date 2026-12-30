import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { useId } from 'react';

type Variant = 'primary' | 'secondary' | 'dark' | 'danger' | 'ghost';
const variants: Record<Variant, string> = {
  primary: 'bg-blue text-on-blue hover:brightness-110',
  secondary: 'border border-line bg-raised text-ink hover:bg-canvas',
  dark: 'bg-inverse text-on-inverse hover:opacity-85',
  danger: 'bg-danger-soft text-danger-text hover:brightness-95',
  ghost: 'text-text hover:bg-canvas hover:text-ink',
};
const sizes = { md: 'px-4 py-2.5 text-[15px]', sm: 'px-3.5 py-1.5 text-sm' };

/** Button look for links too: never nest <button> inside <a>. */
export const buttonClass = (variant: Variant = 'primary', extra = '', size: keyof typeof sizes = 'md') =>
  `inline-flex items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50 ${sizes[size]} ${variants[variant]} ${extra}`;

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: keyof typeof sizes }) {
  return <button className={buttonClass(variant, className, size)} {...props} />;
}

const inputCls =
  'mt-1.5 block h-11 w-full rounded-xl border border-line bg-raised px-3.5 text-[15px] text-ink placeholder:text-muted aria-invalid:border-danger';

type FieldProps = { label: string; error?: string; hint?: ReactNode };

export function Field({ label, error, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink">
        {label}
      </label>
      <input id={id} aria-invalid={!!error} aria-describedby={`${id}-msg`} className={inputCls} {...props} />
      <FieldMessage id={`${id}-msg`} error={error} hint={hint} />
    </div>
  );
}

export function SelectField({ label, error, hint, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-semibold text-ink">
        {label}
      </label>
      <div className="relative">
        <select id={id} aria-invalid={!!error} aria-describedby={`${id}-msg`} className={`${inputCls} appearance-none pr-10`} {...props}>
          {children}
        </select>
        <Chevron className="pointer-events-none absolute top-1/2 right-3.5 mt-0.75 -translate-y-1/2 text-muted" />
      </div>
      <FieldMessage id={`${id}-msg`} error={error} hint={hint} />
    </div>
  );
}

export function Chevron({ className = '' }: Readonly<{ className?: string }>) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function FieldMessage({ id, error, hint }: Readonly<{ id: string; error?: string; hint?: ReactNode }>) {
  if (error) return <p id={id} className="mt-1.5 text-sm text-danger-text">{error}</p>;
  if (hint) return <p id={id} className="mt-1.5 text-[13px] text-muted">{hint}</p>;
  return null;
}

/** Glyph paths for the alert badges (drawn on a 24px grid, stroked). */
const alertGlyphs = {
  error: 'M12 7v6M12 17h.01',
  success: 'm7 12.5 3.5 3.5L17 9',
  info: 'M12 11v6M12 7h.01',
  warning: 'M12 7v6M12 17h.01',
};
const alertBadges = {
  error: 'bg-danger text-surface',
  success: 'bg-mint text-surface',
  info: 'bg-blue text-surface',
  warning: 'bg-inverse text-on-inverse', // yellow is reserved for "today"
};

/** A neutral card with ink text; the tone lives in a small round badge, like the app's status dots, not in a tinted fill. */
export function Alert({ tone = 'error', children }: Readonly<{ tone?: 'error' | 'success' | 'info' | 'warning'; children: ReactNode }>) {
  // Errors interrupt (role=alert); anything else is a polite live region (<output>).
  const Live = tone === 'error' ? AlertBox : 'output';
  return (
    <Live className="flex gap-3 rounded-2xl border border-line bg-raised px-4 py-3.5 text-[15px] text-ink">
      <span aria-hidden="true" className={`mt-px grid size-[22px] shrink-0 place-items-center rounded-full ${alertBadges[tone]}`}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d={alertGlyphs[tone]} />
        </svg>
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </Live>
  );
}

/** A titled section. Sections sit on the page, separated by space, not boxed in shadows. */
export function Card({ title, children, actions }: Readonly<{ title?: string; children: ReactNode; actions?: ReactNode }>) {
  return (
    <section className="rounded-[20px] border border-line bg-raised p-5 sm:p-6">
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-4">
          {title && <h2 className="display text-xl">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** Page title (display type) with an optional line under it and actions on the right. */
export function PageHeader({ title, sub, actions, back }: Readonly<{ title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: ReactNode }>) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back}
        <h1 className="display text-[34px] tracking-[-0.03em] sm:text-[40px] lg:text-[48px]">{title}</h1>
        {sub && <p className="mt-2 text-base text-text sm:text-[17px]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

const pillTones = {
  overdue: 'bg-danger-soft text-danger-text',
  today: 'bg-sun text-on-sun',
  upcoming: 'bg-canvas text-text',
  paid: 'bg-mint-soft text-mint-text',
  active: 'bg-mint-soft text-mint-text',
  muted: 'bg-canvas text-muted',
  info: 'bg-blue-soft text-blue-text',
};
export type PillTone = keyof typeof pillTones;

export function Pill({ tone, children }: Readonly<{ tone: PillTone; children: ReactNode }>) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-semibold whitespace-nowrap ${pillTones[tone]}`}>{children}</span>;
}

/**
 * Single-choice chips. Real radio inputs underneath, so arrow keys, focus and screen readers work as a radio group.
 * Wraps on wide screens; pass `scroll` to keep one row that scrolls sideways (long lists on small screens).
 */
export function ChipGroup<T extends string>({
  legend,
  hint,
  options,
  value,
  onChange,
  scroll = false,
  error,
}: Readonly<{
  legend: string;
  hint?: string;
  options: { value: T; label: ReactNode; icon?: ReactNode }[];
  value: T | null;
  onChange: (v: T) => void;
  scroll?: boolean;
  error?: string;
}>) {
  const name = useId();
  return (
    <fieldset className="min-w-0">
      <legend className="flex items-baseline gap-2.5 text-base font-semibold text-ink sm:text-[17px]">
        {legend}
        {hint && <span className="text-[13px] font-normal text-muted sm:text-sm">{hint}</span>}
      </legend>
      <div className={`relative mt-2.5 flex gap-2 ${scroll ? 'scroll-fade -mx-5 -my-1 overflow-x-auto px-5 py-1 sm:mx-0 sm:my-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:py-0' : 'flex-wrap'}`}>
        {options.map((o) => (
          <label
            key={o.value}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 py-2 text-sm font-medium text-ink transition select-none hover:bg-canvas has-checked:border-inverse has-checked:bg-inverse has-checked:font-semibold has-checked:text-on-inverse has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-blue sm:px-4 sm:py-2.5 sm:text-[15px]"
          >
            <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.icon}
            {o.label}
          </label>
        ))}
      </div>
      {error && <p className="mt-1.5 text-sm text-danger-text">{error}</p>}
    </fieldset>
  );
}

/** A small either/or switch (Repeats | One-off, This week | This month). Radio inputs underneath, like ChipGroup. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className = '',
}: Readonly<{
  label: string;
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`inline-flex rounded-full bg-canvas p-1 ${className}`}>
      {options.map((option) => (
        <label
          key={option.value}
          className="flex-1 cursor-pointer rounded-full px-3.5 py-1.5 text-center text-sm font-semibold whitespace-nowrap text-text transition select-none hover:text-ink has-checked:bg-raised has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-blue sm:text-[15px]"
        >
          <input type="radio" name={name} className="sr-only" checked={value === option.value} onChange={() => onChange(option.value)} />
          {option.label}
        </label>
      ))}
    </div>
  );
}

const AlertBox = (props: HTMLAttributes<HTMLDivElement>) => <div role="alert" {...props} />;
