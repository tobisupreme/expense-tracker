import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import { annualEquivalent, ExpenseCreate, monthlyEquivalent, type Expense, type NamedItem, type Payment } from 'shared';
import { api, ApiError } from './api';
import { indexedDbStorage } from './persist';

/*
 * Expenses added on this device that the API hasn't confirmed yet. Every new expense goes through
 * here, online or not, so adding one never waits on the network.
 *
 * Kept under its own IndexedDB key rather than in the query cache, so nothing that resets the cache
 * (its 7-day expiry, a CACHE_VERSION bump, a refetch, an expired session) can lose one. Each entry
 * carries the id the expense will have, so a create that's retried after a dropped response
 * returns the same row instead of adding a second one.
 */

export type OutboxEntry = {
  id: string;
  /** Whose it is: only sent, or shown, while that user is signed in. */
  userId: string;
  /** As parsed by ExpenseCreate: trimmed, defaults applied. */
  body: ReturnType<typeof ExpenseCreate.parse>;
  createdAt: string;
  /** Why the API turned it down. It's kept, unsent, until the user discards it. */
  error?: string;
};

const STORAGE_KEY = 'outbox';
let entries: OutboxEntry[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const loaded = indexedDbStorage.getItem(STORAGE_KEY).then(
  (saved) => {
    // Anything added before the saved list finished loading goes after it.
    if (saved) entries = [...(JSON.parse(saved) as OutboxEntry[]), ...entries];
    notify();
  },
  () => {}, // IndexedDB unavailable (blocked by the browser): the outbox lasts for this visit only.
);

function change(next: OutboxEntry[]) {
  entries = next;
  notify();
  void loaded.then(() => indexedDbStorage.setItem(STORAGE_KEY, JSON.stringify(entries))).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** This user's unsent expenses, oldest first. */
export function useOutbox(userId: string | undefined) {
  const all = useSyncExternalStore(subscribe, () => entries);
  return all.filter((entry) => entry.userId === userId);
}

export const pendingFor = (userId: string) => entries.filter((entry) => entry.userId === userId);
export const discard = (id: string) => change(entries.filter((entry) => entry.id !== id));
export const discardAllFor = (userId: string) => change(entries.filter((entry) => entry.userId !== userId));

/** randomUUID exists only on HTTPS and localhost; the LAN dev setup (http://<host>.local) has neither. */
function newId(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Queues a new expense and returns its id at once. Checked against the API's own schema first, so
 * field errors still show on the form; it then syncs in the background.
 */
export function addExpense(userId: string, input: ExpenseCreate): string {
  const parsed = ExpenseCreate.safeParse(input);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]));
    throw new ApiError(400, 'Please fix the highlighted fields', fields);
  }
  const id = newId();
  change([...entries, { id, userId, body: parsed.data, createdAt: new Date().toISOString() }]);
  return id;
}

/** No answer worth acting on: offline, signed out, rate-limited or the API is down. Try again later. */
const tryLater = (error: unknown) =>
  !(error instanceof ApiError) || [401, 408, 429].includes(error.status) || error.status >= 500;

let syncing = false;

/** Sends this user's entries in order. Exported for the test; components use useOutboxSync. */
export async function sync(queryClient: QueryClient, userId: string) {
  if (syncing) return;
  syncing = true;
  try {
    await loaded;
    const next = () => entries.find((entry) => entry.userId === userId && !entry.error);
    for (let entry = next(); entry; entry = next()) {
      const { id, body } = entry;
      try {
        const saved = await api<Expense>('/expenses', { body: { ...body, id } });
        queryClient.setQueryData<Expense[]>(['expenses'], (list) => list && [...list.filter((expense) => expense.id !== id), saved]);
        // A paid one-off also made a payment: fetch it before the local copy goes, so totals don't flicker.
        if (body.kind === 'one_off' && body.paidOn) await queryClient.refetchQueries({ queryKey: ['payments'] });
        void queryClient.invalidateQueries({ queryKey: ['analytics'] });
        discard(id);
      } catch (error) {
        if (tryLater(error)) return; // stop, so later entries still go in the order they were added
        const message = error instanceof ApiError ? error.message : 'Couldn’t save';
        change(entries.map((queued) => (queued.id === id ? { ...queued, error: message } : queued)));
      }
    }
  } finally {
    syncing = false;
  }
}

/** Sends the outbox while signed in: now, after each new entry, on reconnecting, and every 30 seconds. */
export function useOutboxSync(userId: string | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const run = () => void sync(queryClient, userId);
    run();
    const stopOutbox = subscribe(run);
    const stopOnline = onlineManager.subscribe((online) => online && run());
    // ponytail: a fixed 30s retry, for when the API was down while the browser stayed online.
    const timer = setInterval(run, 30_000);
    return () => {
      stopOutbox();
      stopOnline();
      clearInterval(timer);
    };
  }, [queryClient, userId]);
}

const anchored = (unit: string) => unit === 'month' || unit === 'year';
const named = (items: NamedItem[] | undefined, id: string | null | undefined) =>
  (id && items?.find((item) => item.id === id)) || null;

function pendingExpense({ id, body, createdAt }: OutboxEntry, category: NamedItem | null, paymentMethod: NamedItem | null): Expense {
  const schedule =
    body.kind === 'recurring'
      ? {
          ...body.schedule,
          anchorDay: anchored(body.schedule.unit) && body.nextDueDate ? Number(body.nextDueDate.slice(8, 10)) : null,
        }
      : null;
  const paid = body.kind === 'one_off' && !!body.paidOn;
  return {
    id,
    kind: body.kind,
    name: body.name,
    category,
    provider: body.provider,
    amountMinor: body.amountMinor,
    currency: body.currency,
    paymentMethod,
    autoRenew: body.autoRenew,
    status: body.status,
    notes: body.notes,
    schedule,
    nextDueDate: body.nextDueDate ?? null,
    missedPeriods: 0,
    monthlyEquivalentMinor: schedule ? monthlyEquivalent(body.amountMinor, schedule.unit, schedule.count) : null,
    annualEquivalentMinor: schedule ? annualEquivalent(body.amountMinor, schedule.unit, schedule.count) : null,
    settledAt: paid ? createdAt : null,
    source: 'manual',
    createdAt,
  };
}

/**
 * The expense (and, for a paid one-off, the payment) each entry will become, built the way the API
 * builds them, so screens show it before it syncs. Missed periods are counted on read (queries.ts).
 */
export function pendingRows(queued: OutboxEntry[], categories?: NamedItem[], paymentMethods?: NamedItem[]) {
  const expenses: Expense[] = [];
  const payments: Payment[] = [];
  for (const entry of queued) {
    const { id, body, createdAt } = entry;
    const category = named(categories, body.categoryId);
    expenses.push(pendingExpense(entry, category, named(paymentMethods, body.paymentMethodId)));
    if (body.kind === 'one_off' && body.paidOn) {
      payments.push({
        id: `pending-${id}`,
        expenseId: id,
        expenseName: body.name,
        categoryName: category?.name ?? null,
        paidOn: body.paidOn,
        amountMinor: body.amountMinor,
        currency: body.currency,
        forDueDate: null,
        note: null,
        createdAt,
      });
    }
  }
  return { expenses, payments };
}
