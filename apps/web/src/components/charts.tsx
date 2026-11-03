import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

/**
 * Chart conventions (dataviz skill, reference palette; validated: blue/orange and blue/critical pass all checks).
 * Categorical slots in fixed order; status red is reserved for "failed"/"overdue" and always labelled.
 * Light mode only: the app has no dark theme yet.
 */
export const VIZ = {
  surface: '#ffffff',
  series1: '#2a78d6',
  series2: '#eb6834',
  critical: '#d03b3b',
  grid: '#e7e5e4',
  axis: '#78716c',
};

export function StatTile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-stone-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-stone-900">{value}</div>
      {sub && <div className="mt-0.5 text-sm text-stone-600">{sub}</div>}
    </div>
  );
}

/** Card + chart + a "Show as table" view (identity/values never color-alone). */
export function ChartCard({ title, subtitle, children, table, empty }: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  table: { head: string[]; rows: (string | number)[][] };
  empty?: boolean;
}) {
  return (
    <section className="rounded-lg border border-stone-200 bg-white p-4">
      <h2 className="font-semibold text-stone-900">{title}</h2>
      {subtitle && <p className="text-sm text-stone-600">{subtitle}</p>}
      {empty ? (
        <p className="py-10 text-center text-sm text-stone-500">No data in this range.</p>
      ) : (
        <>
          <div className="mt-3">{children}</div>
          <details className="mt-2 text-sm">
            <summary className="cursor-pointer text-stone-500 hover:text-stone-800">Show as table</summary>
            <table className="mt-2 w-full text-left">
              <thead className="text-stone-500"><tr>{table.head.map((h, i) => <th key={h} className={`py-1 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className="border-t border-stone-100">{r.map((c, j) => <td key={j} className={`py-1 ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}

/** Legend labels wear text ink; the swatch beside them carries the series colour. */
const legendText = (value: string) => <span style={{ color: '#44403c' }}>{value}</span>;

const axisProps = { tick: { fill: VIZ.axis, fontSize: 12 }, tickLine: false, axisLine: { stroke: VIZ.grid } } as const;
const tooltipProps = {
  cursor: { fill: 'rgba(120,113,108,0.08)' },
  contentStyle: { borderRadius: 8, border: '1px solid #e7e5e4', fontSize: 13 },
} as const;

type Series = { key: string; label: string; color: string };

/** Vertical bars over a category axis (months, weeks, days). Multiple series stack. */
export function ColumnChart({ data, x, series, format, xFormat, height = 240 }: {
  data: object[];
  x: string;
  series: Series[];
  format: (n: number) => string;
  xFormat?: (v: string) => string;
  height?: number;
}) {
  const stacked = series.length > 1;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }} barCategoryGap="30%">
        <CartesianGrid vertical={false} stroke={VIZ.grid} />
        <XAxis dataKey={x} {...axisProps} tickFormatter={xFormat} />
        <YAxis {...axisProps} axisLine={false} tickFormatter={format} width={72} />
        <Tooltip {...tooltipProps} formatter={(v) => format(Number(v))} labelFormatter={(l) => (xFormat ? xFormat(String(l)) : l)} />
        {stacked && <Legend iconType="square" wrapperStyle={{ fontSize: 13 }} formatter={legendText} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.label}
            fill={s.color}
            stackId={stacked ? 'a' : undefined}
            // 4px rounded data-end on the top segment only; 2px surface gap between segments.
            radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
            stroke={VIZ.surface}
            strokeWidth={stacked ? 2 : 0}
            maxBarSize={48}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Horizontal bars, sorted by the caller (largest first). Single series: no legend; the title names it. */
export function BarList({ data, label, value, format, color = VIZ.series1 }: {
  data: object[];
  label: string;
  value: string;
  format: (n: number) => string;
  color?: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(120, data.length * 36 + 24)}>
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 8, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid horizontal={false} stroke={VIZ.grid} />
        <XAxis type="number" {...axisProps} tickFormatter={format} />
        <YAxis type="category" dataKey={label} {...axisProps} axisLine={false} width={120} />
        <Tooltip {...tooltipProps} formatter={(v) => format(Number(v))} />
        <Bar dataKey={value} fill={color} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Change over time: 2px lines, markers only on hover. */
export function TrendLine({ data, x, series, format, xFormat, height = 220 }: {
  data: object[];
  x: string;
  series: Series[];
  format: (n: number) => string;
  xFormat?: (v: string) => string;
  height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={VIZ.grid} />
        <XAxis dataKey={x} {...axisProps} tickFormatter={xFormat} minTickGap={24} />
        <YAxis {...axisProps} axisLine={false} tickFormatter={format} allowDecimals={false} width={40} />
        <Tooltip contentStyle={tooltipProps.contentStyle} formatter={(v) => format(Number(v))} labelFormatter={(l) => (xFormat ? xFormat(String(l)) : l)} />
        {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 13 }} formatter={legendText} />}
        {series.map((s) => (
          <Line key={s.key} type="linear" isAnimationActive={false} dataKey={s.key} name={s.label} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: VIZ.surface, strokeWidth: 2 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
