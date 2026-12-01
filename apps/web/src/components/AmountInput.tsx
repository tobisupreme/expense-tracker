import { useId } from 'react';
import { COMMON_CURRENCIES, currencySymbol } from '../format';
import { Chevron } from './ui';

/** "How much?": a small currency picker beside a large amount. */
export function AmountInput({
  id,
  currency,
  amount,
  onCurrency,
  onAmount,
  amountError = false,
  currencyError = false,
  compact = false,
}: {
  id: string;
  currency: string;
  amount: string;
  onCurrency: (v: string) => void;
  onAmount: (v: string) => void;
  amountError?: boolean;
  currencyError?: boolean;
  /** The quick-add sheet keeps the phone size at every width. */
  compact?: boolean;
}) {
  const listId = useId();
  const symbol = currencySymbol(currency.trim().toUpperCase());
  return (
    <div className={`flex h-16 items-center gap-3 rounded-[14px] border bg-raised px-3 ${compact ? '' : 'sm:h-[76px] sm:px-4'} ${amountError || currencyError ? 'border-danger' : 'border-line'} has-[input:focus-visible]:border-blue has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-blue`}>
      <label className={`relative flex h-9 shrink-0 items-center gap-1 rounded-[10px] bg-canvas pr-2 pl-2.5 text-[14px] font-semibold text-ink ${compact ? '' : 'sm:h-[38px] sm:text-[15px]'}`}>
        {symbol && <span aria-hidden="true">{symbol}</span>}
        <input
          aria-label="Currency"
          list={listId}
          value={currency}
          onChange={(event) => onCurrency(event.target.value.toUpperCase())}
          maxLength={3}
          aria-invalid={currencyError}
          className="w-[3.9em] bg-transparent uppercase focus-visible:outline-none"
        />
        <Chevron className="pointer-events-none text-muted" />
      </label>
      <datalist id={listId}>{COMMON_CURRENCIES.map((code) => <option key={code} value={code} />)}</datalist>
      <input
        id={id}
        inputMode="decimal"
        required
        value={amount}
        onChange={(event) => onAmount(event.target.value)}
        placeholder="0.00"
        aria-invalid={amountError}
        aria-describedby={`${id}-msg`}
        className={`display h-full min-w-0 flex-1 bg-transparent text-[32px] tracking-[-0.02em] text-ink placeholder:text-muted focus-visible:outline-none ${compact ? '' : 'sm:text-[40px]'}`}
      />
    </div>
  );
}
