import { useSyncExternalStore, type ReactNode } from 'react';
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Icon } from './Icon';

/**
 * Chart colours are the theme tokens themselves (SVG fills accept `var(...)`), so charts follow light/dark.
 * One bold blue series; the secondary series is blue-soft (or ink when it needs to stand apart);
 * red is reserved for overdue/failed and always named in a legend or label.
 */
export const VIZ = {
  surface: 'var(--color-surface)',
  series1: 'var(--color-blue)',
  series2: 'var(--color-blue-soft)',
  ink: 'var(--color-ink)',
  good: 'var(--color-mint)',
  critical: 'var(--color-danger)',
  grid: 'var(--color-line)',
  axis: 'var(--color-muted)',
};

/** Analytics KPI: hairline on top, label, big number, quiet line under it. */
export function StatTile({ label, value, sub }: Readonly<{ label: string; value: ReactNode; sub?: ReactNode }>) {
  return (
    <div className="min-w-0 border-t border-line pt-4">
      <div className="text-sm font-semibold text-ink">{label}</div>
      <div className="display mt-1.5 text-2xl tabular-nums sm:text-[36px]">{value}</div>
      {sub && <div className="mt-1.5 text-[13px] text-muted sm:text-sm">{sub}</div>}
    </div>
  );
}

export type LegendItem = { label: string; color: string; outlined?: boolean };

export function Legend({ items }: { items: LegendItem[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={`size-3 rounded-[3px] ${i.outlined ? 'border border-line' : ''}`} style={{ background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/**
 * A chart section with a "Show as table" alternative (values never colour-alone).
 * `size="lg"` is the Analytics look (big title, sits on the page); `md` is the Admin look (smaller title, hairline on top).
 */
export function ChartCard({ title, subtitle, children, table, empty, legend, figure, size = 'lg' }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  table: { head: string[]; rows: TableRow[] };
  empty?: boolean;
  legend?: LegendItem[];
  figure?: ReactNode;
  size?: 'lg' | 'md';
}) {
  const lg = size === 'lg';
  return (
    <section className={`min-w-0 ${lg ? 'space-y-4 sm:space-y-5' : 'space-y-4 border-t border-line pt-5'}`}>
      <div className={`flex flex-col gap-4 ${lg ? 'sm:flex-row sm:items-end sm:justify-between' : ''}`}>
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className={`display ${lg ? 'text-[22px] sm:text-[28px]' : 'text-[22px]'}`}>{title}</h2>
            {subtitle && <p className={`mt-1 text-muted ${lg ? 'text-[15px]' : 'text-sm'}`}>{subtitle}</p>}
          </div>
          {figure && <div className="shrink-0 pt-1 text-sm font-semibold text-ink">{figure}</div>}
        </div>
        {legend && <Legend items={legend} />}
      </div>
      {empty ? (
        <p className="rounded-2xl bg-canvas py-10 text-center text-sm text-muted">No data in this range.</p>
      ) : (
        <>
          {children}
          <details className="group text-sm">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 font-semibold text-blue-text [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Show as table</span>
              <span className="hidden group-open:inline">Hide table</span>
              <Icon name="chevron-down" size={14} className="transition group-open:rotate-180" />
            </summary>
            <div className="mt-3 overflow-x-auto">
              <DataTable head={table.head} rows={table.rows} />
            </div>
          </details>
        </>
      )}
    </section>
  );
}

/** A table row: `key` identifies it (a month, a name, an id), `cells` line up with the head. */
export type TableRow = { key: string; cells: ReactNode[] };

/** Plain data table: muted head, hairline-separated rows, numbers right-aligned. Column names must be unique. */
export function DataTable({ head, rows }: Readonly<{ head: string[]; rows: TableRow[] }>) {
  const first = head[0];
  return (
    <table className="w-full text-left text-[15px]">
      <thead>
        <tr>
          {head.map((column) => (
            <th key={column} className={`pb-2.5 text-[13px] font-semibold text-muted ${column === first ? '' : 'pl-3 text-right'}`}>{column}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-line">
            {head.map((column, columnIndex) => (
              <td key={column} className={`py-3 ${column === first ? 'font-semibold text-ink' : 'pl-3 text-right whitespace-nowrap text-text tabular-nums'}`}>
                {row.cells[columnIndex]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const axisTick = { fill: VIZ.axis, fontSize: 12 };
const tooltipProps = {
  cursor: { fill: 'var(--color-canvas)' },
  contentStyle: {
    borderRadius: 12,
    border: '1px solid var(--color-line)',
    background: 'var(--color-raised)',
    color: 'var(--color-ink)',
    fontSize: 13,
    boxShadow: '0 8px 24px rgb(0 0 0 / 0.08)',
  },
  labelStyle: { color: 'var(--color-ink)', fontWeight: 600, marginBottom: 2 },
  itemStyle: { color: 'var(--color-text)', padding: 0 },
} as const;

type Series = { key: string; label: string; color: string };

/** True at the `sm` breakpoint and up; column labels only fit there. */
const smQuery = '(min-width: 640px)';
const useWide = () =>
  useSyncExternalStore(
    (cb) => {
      const m = matchMedia(smQuery);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => matchMedia(smQuery).matches,
  );

/**
 * Vertical bars over a category axis (months, weeks, days). Multiple series stack, 2px apart,
 * with the rounded end on the top segment. No y-axis: `labels` prints each column's total above it,
 * and the tooltip and table carry exact values.
 */
export function ColumnChart({ data, x, series, format, xFormat, height = 240, labels = false, xAxis = true, minTickGap = 8 }: {
  data: object[];
  x: string;
  series: Series[];
  format: (n: number) => string;
  xFormat?: (v: string) => string;
  height?: number;
  labels?: boolean;
  xAxis?: boolean;
  minTickGap?: number;
}) {
  const stacked = series.length > 1;
  labels = useWide() && labels;
  // The column total is printed above whichever series is the topmost non-zero segment of that column.
  const rows = labels
    ? (data as Record<string, unknown>[]).map((d) => {
        const vals = series.map((s) => Number(d[s.key] ?? 0));
        const top = vals.reduce((t, v, k) => (v ? k : t), -1);
        const total = vals.reduce((t, v) => t + v, 0);
        return { ...d, ...Object.fromEntries(series.map((_, k) => [`__label${k}`, k === top ? total : null])) };
      })
    : data;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} margin={{ top: labels ? 20 : 4, right: 0, left: 0, bottom: 0 }} barCategoryGap={data.length > 20 ? '18%' : '22%'}>
        <XAxis
          dataKey={x}
          hide={!xAxis}
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: VIZ.grid }}
          tickFormatter={xFormat}
          interval="preserveStartEnd"
          minTickGap={minTickGap}
          tickMargin={8}
        />
        <Tooltip {...tooltipProps} formatter={(v) => format(Number(v))} labelFormatter={(l) => (xFormat ? xFormat(String(l)) : l)} />
        {series.map((s, k) => {
          const top = k === series.length - 1;
          return (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color}
              stackId={stacked ? 'a' : undefined}
              radius={top ? [4, 4, 0, 0] : 0}
              stroke={stacked ? VIZ.surface : undefined}
              strokeWidth={stacked ? 2 : 0}
              isAnimationActive={false}
            >
              {labels && (
                <LabelList dataKey={`__label${k}`} position="top" offset={6} formatter={(v: unknown) => (v == null ? '' : format(Number(v)))} style={{ fill: VIZ.axis, fontSize: 11 }} />
              )}
            </Bar>
          );
        })}
      </BarChart>
    </ResponsiveContainer>
  );
}

/**
 * Horizontal bars, sorted by the caller (largest first). Plain HTML so labels and values stay real text:
 * label | bar | value on wide screens, label and value over the bar on phones.
 */
export function BarList({ data, label, value, format, color = VIZ.series1 }: Readonly<{
  data: object[];
  label: string;
  value: string;
  format: (n: number) => string;
  color?: string;
}>) {
  const rows = data as Record<string, string | number>[];
  const max = Math.max(1, ...rows.map((r) => Number(r[value])));
  return (
    <ul className="space-y-3.5 sm:space-y-3">
      {rows.map((r) => {
        const v = Number(r[value]);
        return (
          <li key={String(r[label])} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 text-sm sm:grid-cols-[110px_1fr_120px]">
            <span className="truncate text-ink">{r[label]}</span>
            <span className="h-3.5 sm:order-none sm:h-5 col-span-2 order-last sm:col-span-1">
              <span className="block h-full rounded-r" style={{ width: `${Math.max(1, (v / max) * 100)}%`, background: color }} />
            </span>
            <span className="text-right font-semibold text-ink tabular-nums">{format(v)}</span>
          </li>
        );
      })}
    </ul>
  );
}
