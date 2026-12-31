import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useSyncExternalStore } from 'react';
import {
  advance,
  annualEquivalent,
  ExpenseCreate,
  ExpenseUpdate,
  monthlyEquivalent,
  NamedItemRequest,
  nextDue,
  PaymentUpdate,
  PayRequest,
  type Expense,
  type NamedItem,
  type Payment,
  type PayResponse,
} from 'shared';
import { api, ApiError } from './api';
import { indexedDbStorage } from './persist';
import type { Taxonomy } from './queries';

/*
 * Changes made on this device that the API hasn't confirmed yet: new, edited and deleted expenses,
 * Mark paid, Skip and Undo, edited and deleted payments, and new, renamed or deleted categories and
 * payment methods. They all go through here, online or not, so none waits on
 * the network. They're sent in the order they were made, so a category added offline reaches the API
 * before the expense that uses it. Screens show them as already done (queries.ts).
 *
 * Kept under its own IndexedDB key rather than in the query cache, so nothing that resets the cache
 * (its 7-day expiry, a CACHE_VERSION bump, a refetch, an expired session) can lose one. Each entry
 * carries the id its row will have, so a create that's retried after a dropped response returns the
 * same row instead of adding a second one, and queued expenses can point at a queued category.
 */

type Queued = {
  id: string;
  /** Whose it is: only sent, or shown, while that user is signed in. */
  userId: string;
  createdAt: string;
  /** Why the API turned it down. It's kept, unsent, until the user discards it. */
  error?: string;
};
/** `kind` is the API collection it goes to. Bodies are as parsed by the API's schema: trimmed, defaults applied. */
export type ExpenseCreateEntry = Queued & { kind: 'expenses'; op: 'create'; body: ReturnType<typeof ExpenseCreate.parse> };
/** A PATCH body: only the fields that change. */
export type ExpenseChanges = ReturnType<typeof ExpenseUpdate.parse>;
/** An edit to `targetId`. `name` is the expense's, for the banner (the body has one only when it's renamed). */
export type ExpenseUpdateEntry = Queued & { kind: 'expenses'; op: 'update'; targetId: string; name: string; body: ExpenseChanges };
export type ExpenseDeleteEntry = Queued & { kind: 'expenses'; op: 'delete'; targetId: string; name: string };
/**
 * Mark paid. `id` is the payment's own, so a resend returns it instead of paying again; `forDueDate`
 * is the bill on screen. `currency` and `categoryName` show the payment before it syncs.
 */
export type ExpensePayEntry = Queued & {
  kind: 'expenses';
  op: 'pay';
  targetId: string;
  name: string;
  currency: string;
  categoryName: string | null;
  body: ReturnType<typeof PayRequest.parse> & { paidOn: string; amountMinor: number; forDueDate: string };
};
export type ExpenseSkipEntry = Queued & { kind: 'expenses'; op: 'skip'; targetId: string; name: string; body: { forDueDate: string } };
export type ExpenseEntry = ExpenseCreateEntry | ExpenseUpdateEntry | ExpenseDeleteEntry | ExpensePayEntry | ExpenseSkipEntry;
export type PaymentChanges = ReturnType<typeof PaymentUpdate.parse>;
/** A change to the payment `targetId`. `name` is its expense's, for the banner. */
export type PaymentEntry =
  | (Queued & { kind: 'payments'; op: 'update'; targetId: string; name: string; body: PaymentChanges })
  /** `undo`: the Undo after Mark paid, which also puts the expense back on the bill the payment covered. */
  | (Queued & { kind: 'payments'; op: 'delete'; targetId: string; name: string; undo?: { expenseId: string; forDueDate: string } });
/** For a create, `id` is the item's own; renames and deletes name theirs in `targetId`. `body.name` is always its name. */
type NamedBase = Queued & { kind: Taxonomy; body: { name: string } };
export type NamedEntry =
  | (NamedBase & { op: 'create' })
  | (NamedBase & { op: 'rename'; targetId: string })
  /** `moveTo`: the category its expenses move to ("Other", as the API picks it); none: they're left without one. */
  | (NamedBase & { op: 'delete'; targetId: string; moveTo?: string });
export type OutboxEntry = ExpenseEntry | PaymentEntry | NamedEntry;
export type OutboxOp = OutboxEntry['op'];
/** What the banner calls it. */
export const entryName = (entry: OutboxEntry) => ('name' in entry ? entry.name : entry.body.name);

const STORAGE_KEY = 'outbox';
let entries: OutboxEntry[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const loaded = indexedDbStorage.getItem(STORAGE_KEY).then(
  (saved) => {
    // Anything added before the saved list finished loading goes after it.
    // Entries saved before categories could be queued have no kind or op: they're all new expenses.
    const upgrade = (entry: OutboxEntry) => ({ ...entry, kind: entry.kind ?? 'expenses', op: entry.op ?? 'create' }) as OutboxEntry;
    if (saved) entries = [...(JSON.parse(saved) as OutboxEntry[]).map(upgrade), ...entries];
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

/** This user's unsent changes, oldest first. */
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

type Issues = { issues: { path: PropertyKey[]; message: string }[] };
const invalid = ({ issues }: Issues) =>
  new ApiError(400, 'Please fix the highlighted fields', Object.fromEntries(issues.map((issue) => [issue.path.join('.'), issue.message])));

type Unstamped<Entry> = Entry extends OutboxEntry ? Omit<Entry, 'createdAt'> : never;
function queue(entry: Unstamped<OutboxEntry>) {
  change([...entries, { ...entry, createdAt: new Date().toISOString() } as OutboxEntry]);
}

/**
 * Queues a new expense and returns its id at once. Checked against the API's own schema first, so
 * field errors still show on the form; it then syncs in the background.
 */
export function addExpense(userId: string, input: ExpenseCreate): string {
  const parsed = ExpenseCreate.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error);
  const id = newId();
  queue({ id, userId, kind: 'expenses', op: 'create', body: parsed.data });
  return id;
}

/**
 * Queues an edit to an expense (`input` is a PATCH: only the fields that change), checked against the
 * API's schema first like addExpense. When the last thing queued for it is an edit, this merges into
 * it (and retries it, if it was turned down); when that's its create (it hasn't synced), the create
 * changes instead. Either moves to the end of the queue, so a category added since is sent before it.
 * Anything else queued for it since (Mark paid, say) keeps them apart, so each goes in its order.
 */
export function editExpense(userId: string, expense: Pick<Expense, 'id' | 'name'>, input: ExpenseUpdate) {
  const parsed = ExpenseUpdate.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error);
  const changes = parsed.data;
  const last = entries.findLast((entry) => touches(entry, expense.id));
  if (last?.kind === 'expenses' && last.id !== sending && last.op === 'update') {
    const body = { ...last.body, ...changes };
    if (body.kind === 'one_off') delete body.schedule; // the API refuses a schedule on a one-off
    return requeue({ ...last, body, name: changes.name ?? last.name, error: undefined });
  }
  // A paid one-off made recurring keeps its payment on the API: only a create sent as a one-off makes one.
  if (last?.kind === 'expenses' && last.id !== sending && last.op === 'create' && !(changes.kind && last.body.kind === 'one_off' && last.body.paidOn)) {
    const folded = ExpenseCreate.safeParse({ ...last.body, ...changes });
    if (!folded.success) throw invalid(folded.error);
    return requeue({ ...last, body: folded.data, error: undefined });
  }
  queue({ id: newId(), userId, kind: 'expenses', op: 'update', targetId: expense.id, name: changes.name ?? expense.name, body: changes });
}

const requeue = (entry: OutboxEntry) => change([...entries.filter((queued) => queued.id !== entry.id), entry]);
const targetOf = (entry: OutboxEntry) => ('targetId' in entry ? entry.targetId : undefined);
const isExpenseEdit = (entry: OutboxEntry, id: string) => entry.kind === 'expenses' && entry.op === 'update' && entry.targetId === id;
/** Whether an entry creates or changes this expense. */
const touches = (entry: OutboxEntry, expenseId: string) =>
  entry.id === expenseId || targetOf(entry) === expenseId || (entry.kind === 'payments' && entry.op === 'delete' && entry.undo?.expenseId === expenseId);

/**
 * Queues an expense's delete (its payments go with it), dropping its queued edits. One that hasn't
 * synced just has its queued create dropped, with everything queued against it.
 */
export function deleteExpense(userId: string, expense: Pick<Expense, 'id' | 'name'>) {
  if (unsentCreate(expense.id)) {
    // With it go the changes to the payments its queued Mark paid would have made.
    const dropped = new Set(entries.filter((entry) => touches(entry, expense.id)).map((entry) => entry.id));
    change(entries.filter((entry) => !dropped.has(entry.id) && !(entry.kind === 'payments' && dropped.has(entry.targetId))));
  } else {
    change(entries.filter((entry) => !isExpenseEdit(entry, expense.id)));
    queue({ id: newId(), userId, kind: 'expenses', op: 'delete', targetId: expense.id, name: expense.name });
  }
}

/**
 * Queues Mark paid for the bill on screen (`expense.nextDueDate`), checked against the API's schema
 * first, and returns the payment's id (for Undo). The amount defaults to the expense's.
 */
export function payExpense(userId: string, expense: Expense, input: { paidOn: string; amountMinor?: number; note?: string | null }) {
  const parsed = PayRequest.safeParse({ ...input, amountMinor: input.amountMinor ?? expense.amountMinor, forDueDate: expense.nextDueDate });
  if (!parsed.success) throw invalid(parsed.error);
  const id = newId();
  const { currency, category } = expense;
  const body = { ...parsed.data, paidOn: input.paidOn, amountMinor: parsed.data.amountMinor!, forDueDate: expense.nextDueDate! };
  queue({ id, userId, kind: 'expenses', op: 'pay', targetId: expense.id, name: expense.name, currency, categoryName: category?.name ?? null, body });
  return id;
}

/** Queues Skip for the bill on screen. */
export function skipExpense(userId: string, expense: Pick<Expense, 'id' | 'name' | 'nextDueDate'>) {
  queue({ id: newId(), userId, kind: 'expenses', op: 'skip', targetId: expense.id, name: expense.name, body: { forDueDate: expense.nextDueDate! } });
}

/**
 * The Undo after Mark paid (`expense` as it was before). A payment still queued is just dropped, with
 * anything queued for it; otherwise it's deleted, and the expense goes back to the bill it covered.
 */
export function undoPay(userId: string, paymentId: string, expense: Pick<Expense, 'id' | 'name' | 'nextDueDate'>) {
  const unsent = paymentId !== sending && entries.some((entry) => entry.id === paymentId);
  change(entries.filter((entry) => !(entry.kind === 'payments' && entry.targetId === paymentId) && !(unsent && entry.id === paymentId)));
  if (unsent) return;
  const undo = { expenseId: expense.id, forDueDate: expense.nextDueDate! };
  queue({ id: newId(), userId, kind: 'payments', op: 'delete', targetId: paymentId, name: expense.name, undo });
}

/** Queues an edit to a payment, checked against the API's schema first. A second one merges into the first. */
export function editPayment(userId: string, payment: Pick<Payment, 'id' | 'expenseName'>, input: PaymentUpdate) {
  const parsed = PaymentUpdate.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error);
  const changes = parsed.data;
  const earlier = entries.find((entry) => entry.kind === 'payments' && entry.op === 'update' && entry.targetId === payment.id && entry.id !== sending);
  if (earlier?.kind === 'payments' && earlier.op === 'update') {
    // In place: nothing it sends depends on what's queued after it.
    change(entries.map((entry) => (entry === earlier ? { ...earlier, body: { ...earlier.body, ...changes }, error: undefined } : entry)));
  } else {
    queue({ id: newId(), userId, kind: 'payments', op: 'update', targetId: payment.id, name: payment.expenseName, body: changes });
  }
}

/**
 * Queues a payment's delete (the due date stays where it is), dropping its queued edits. A payment
 * still queued (Mark paid) keeps its id, so its edits and delete simply follow it.
 */
export function deletePayment(userId: string, payment: Pick<Payment, 'id' | 'expenseName'>) {
  change(entries.filter((entry) => !(entry.kind === 'payments' && entry.targetId === payment.id)));
  queue({ id: newId(), userId, kind: 'payments', op: 'delete', targetId: payment.id, name: payment.expenseName });
}

const sameName = (one: string, other: string) => one.toLowerCase() === other.toLowerCase();
export const byName = (items: NamedItem[]) => [...items].sort((one, other) => one.name.localeCompare(other.name));

/**
 * Checks a name as the API would. A name the user already has (in `existing`, the list on screen) is
 * refused here, since offline the API can't.
 */
function checkName(input: string, existing: NamedItem[], exceptId?: string) {
  const parsed = NamedItemRequest.safeParse({ name: input });
  if (!parsed.success) throw invalid(parsed.error);
  const { name } = parsed.data;
  const clash = existing.find((item) => item.id !== exceptId && sameName(item.name, name));
  if (clash) throw new ApiError(409, `"${clash.name}" already exists`, { name: `"${clash.name}" already exists` });
  return name;
}

/** Queues a new category or payment method and returns it at once. */
export function addNamed(userId: string, kind: Taxonomy, input: string, existing: NamedItem[] = []): NamedItem {
  const name = checkName(input, existing);
  const id = newId();
  queue({ id, userId, kind, op: 'create', body: { name } });
  return { id, name };
}

/** The queued create of an item that hasn't synced, unless it's being sent right now. */
const unsentCreate = (id: string) =>
  id === sending ? undefined : entries.find((entry) => entry.id === id && entry.op === 'create');

/** Queues a rename. An item that hasn't synced yet just has its queued create renamed (and retried, if it was turned down). */
export function renameNamed(userId: string, kind: Taxonomy, item: NamedItem, input: string, existing: NamedItem[]) {
  const name = checkName(input, existing, item.id);
  if (unsentCreate(item.id)) {
    change(entries.map((entry) => (entry.id === item.id && entry.kind === kind ? { ...entry, body: { name }, error: undefined } : entry)));
  } else {
    queue({ id: newId(), userId, kind, op: 'rename', targetId: item.id, body: { name } });
  }
}

/**
 * Queues a delete, doing what the API will: a deleted category's expenses move to "Other" (added if
 * the user has none; deleting "Other" itself leaves them uncategorised), a payment method's are left
 * without one. An item that hasn't synced yet just has its queued create dropped, and queued expenses
 * that use it move the same way.
 */
export function deleteNamed(userId: string, kind: Taxonomy, item: NamedItem, existing: NamedItem[]) {
  let moveTo: string | undefined;
  if (kind === 'categories' && !sameName(item.name, 'Other')) {
    moveTo = existing.find((other) => sameName(other.name, 'Other'))?.id ?? addNamed(userId, kind, 'Other', existing).id;
  }
  if (unsentCreate(item.id)) {
    change(entries.filter((entry) => entry.id !== item.id));
    remapId(kind, item.id, moveTo);
  } else {
    queue({ id: newId(), userId, kind, op: 'delete', targetId: item.id, body: { name: item.name }, ...(moveTo && { moveTo }) });
  }
}

const refField = { categories: 'categoryId', 'payment-methods': 'paymentMethodId' } as const;

/** Points every queued change that names one item at another instead (`to` undefined: at none). */
function remapId(kind: Taxonomy, from: string, to: string | undefined) {
  const field = refField[kind];
  const swap = (id: string | undefined) => (id === from ? to : id);
  change(
    entries.map((entry) => {
      if (entry.kind === 'expenses' && (entry.op === 'create' || entry.op === 'update')) {
        return entry.body[field] === from ? ({ ...entry, body: { ...entry.body, [field]: to ?? null } } as ExpenseEntry) : entry;
      }
      if (entry.kind !== kind || entry.op === 'create') return entry;
      return { ...entry, targetId: swap(entry.targetId)!, ...(entry.op === 'delete' && { moveTo: swap(entry.moveTo) }) };
    }),
  );
}

/** No answer worth acting on: offline, signed out, rate-limited or the API is down. Try again later. */
const tryLater = (error: unknown) =>
  !(error instanceof ApiError) || [401, 408, 429].includes(error.status) || error.status >= 500;

let syncing = false;
/** The entry being sent right now: it can't be changed in place any more. */
let sending: string | undefined;

/**
 * `stalled`: the last send stopped early (offline, or the API unreachable or down) and is waiting for
 * a retry. `running`: a send is under way. Its own listeners: the outbox's would start another send.
 */
let status = { stalled: false, running: false };
const statusListeners = new Set<() => void>();
function setStatus(next: Partial<typeof status>) {
  status = { ...status, ...next };
  statusListeners.forEach((listener) => listener());
}
const subscribeStatus = (listener: () => void) => {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
};
export const syncStatus = () => status;
export const useSyncStatus = () => useSyncExternalStore(subscribeStatus, syncStatus);

/** Sends this user's entries in order. Exported for the test; components use useOutboxSync. */
export async function sync(queryClient: QueryClient, userId: string) {
  if (syncing) return;
  syncing = true;
  let stalled = false;
  setStatus({ running: true });
  try {
    await loaded;
    const next = () => entries.find((entry) => entry.userId === userId && !entry.error);
    for (let entry = next(); entry; entry = next()) {
      const { id } = entry;
      sending = id;
      try {
        await send(queryClient, entry);
        discard(id);
      } catch (error) {
        if (tryLater(error)) {
          stalled = true;
          return; // stop, so later entries still go in the order they were added
        }
        const message = error instanceof ApiError ? error.message : 'Couldn’t save';
        change(entries.map((queued) => (queued.id === id ? { ...queued, error: message } : queued)));
      }
    }
  } finally {
    syncing = false;
    sending = undefined;
    setStatus({ stalled, running: false });
  }
}

function send(queryClient: QueryClient, entry: OutboxEntry) {
  if (entry.kind === 'payments') return sendPayment(queryClient, entry);
  if (entry.kind === 'expenses') {
    if (entry.op === 'create') return sendExpense(queryClient, entry);
    if (entry.op === 'pay') return sendPay(queryClient, entry);
    if (entry.op === 'skip') return sendSkip(queryClient, entry);
    return entry.op === 'update' ? sendEdit(queryClient, entry) : sendExpenseDelete(queryClient, entry);
  }
  if (entry.op === 'create') return sendNamed(queryClient, entry);
  return sendChange(queryClient, entry);
}

async function sendExpense(queryClient: QueryClient, { id, body }: ExpenseCreateEntry) {
  const saved = await api<Expense>('/expenses', { body: { ...body, id } });
  queryClient.setQueryData<Expense[]>(['expenses'], (list) => list && [...list.filter((expense) => expense.id !== id), saved]);
  // A paid one-off also made a payment: fetch it before the local copy goes, so totals don't flicker.
  if (body.kind === 'one_off' && body.paidOn) await queryClient.refetchQueries({ queryKey: ['payments'] });
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

/**
 * Safe to send twice: the API sets the fields it's given. Gone (deleted on another device) is a
 * refusal the user sees, not done: the edit was never saved.
 */
async function sendEdit(queryClient: QueryClient, { targetId, body }: ExpenseUpdateEntry) {
  const saved = await api<Expense>(`/expenses/${targetId}`, { method: 'PATCH', body });
  queryClient.setQueryData<Expense[]>(['expenses'], (list) => list?.map((expense) => (expense.id === targetId ? saved : expense)));
  // Payments carry its name and category: fetch them before the local change goes, so nothing flickers.
  if (body.name !== undefined || body.categoryId !== undefined) await queryClient.refetchQueries({ queryKey: ['payments'] });
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

/** Already gone (deleted on another device) counts as done. Its payments go with it. */
async function sendExpenseDelete(queryClient: QueryClient, { targetId }: ExpenseDeleteEntry) {
  await api(`/expenses/${targetId}`, { method: 'DELETE' }).catch(goneIsDone);
  queryClient.setQueryData<Expense[]>(['expenses'], (list) => list?.filter((expense) => expense.id !== targetId));
  queryClient.setQueryData<Payment[]>(['payments'], (list) => list?.filter((payment) => payment.expenseId !== targetId));
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

/**
 * Safe to send twice: the API returns the payment this id already made. A bill already paid or
 * skipped (on another device) is refused: the user sees it rather than paying the next one.
 */
async function sendPay(queryClient: QueryClient, { id, targetId, body }: ExpensePayEntry) {
  const { expense, payment } = await api<PayResponse>(`/expenses/${targetId}/pay`, { body: { ...body, id } });
  queryClient.setQueryData<Expense[]>(['expenses'], (list) => list?.map((row) => (row.id === targetId ? expense : row)));
  queryClient.setQueryData<Payment[]>(['payments'], (list) => list && [...list.filter((row) => row.id !== id), payment]);
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

/** Safe to send twice: once the expense is past the bill, the API counts it as done. */
async function sendSkip(queryClient: QueryClient, { targetId, body }: ExpenseSkipEntry) {
  const saved = await api<Expense>(`/expenses/${targetId}/skip`, { body });
  queryClient.setQueryData<Expense[]>(['expenses'], (list) => list?.map((row) => (row.id === targetId ? saved : row)));
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

/** An edit (safe to send twice: it sets fields; gone is a refusal) or a delete (gone counts as done). */
async function sendPayment(queryClient: QueryClient, entry: PaymentEntry) {
  const path = `/payments/${entry.targetId}`;
  if (entry.op === 'update') {
    const saved = await api<Payment>(path, { method: 'PATCH', body: entry.body });
    queryClient.setQueryData<Payment[]>(['payments'], (list) => list?.map((payment) => (payment.id === saved.id ? saved : payment)));
  } else {
    await api(entry.undo ? `${path}?undo=true` : path, { method: 'DELETE' }).catch(goneIsDone);
    queryClient.setQueryData<Payment[]>(['payments'], (list) => list?.filter((payment) => payment.id !== entry.targetId));
    // Undo moved its due date back: fetch it before the local change goes, so nothing flickers.
    if (entry.undo) await queryClient.refetchQueries({ queryKey: ['expenses'] });
  }
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
}

function goneIsDone(error: unknown) {
  if (!(error instanceof ApiError && error.status === 404)) throw error;
}

async function sendNamed(queryClient: QueryClient, { id, kind, body }: NamedEntry) {
  let saved: NamedItem;
  try {
    saved = await api<NamedItem>(`/${kind}`, { body: { ...body, id } });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) throw error;
    // The name was taken while this waited (added on another device): use that one instead,
    // in every change queued with this one.
    const taken = (await api<NamedItem[]>(`/${kind}`)).find((item) => sameName(item.name, body.name));
    if (!taken) throw error;
    saved = taken;
    remapId(kind, id, taken.id);
  }
  queryClient.setQueryData<NamedItem[]>([kind], (list) => list && byName([...list.filter((item) => item.id !== id && item.id !== saved.id), saved]));
}

/** A rename or delete. Already gone (deleted on another device) counts as done. */
async function sendChange(queryClient: QueryClient, entry: Extract<NamedEntry, { targetId: string }>) {
  const path = `/${entry.kind}/${entry.targetId}`;
  await (entry.op === 'rename' ? api(path, { method: 'PATCH', body: entry.body }) : api(path, { method: 'DELETE' })).catch(goneIsDone);
  // Expenses and payments carry its name: fetch them before the local change goes, so nothing flickers.
  await Promise.all([entry.kind, 'expenses', 'payments'].map((key) => queryClient.refetchQueries({ queryKey: [key] })));
  void queryClient.invalidateQueries({ queryKey: ['analytics'] });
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

/** What something pointing at an item shows: its current name, "Other" once a category is deleted, or none. */
export type Lookup = (id: string | null | undefined, knownName?: string) => NamedItem | null;

/**
 * A list as it will be once the queue is sent (`confirmed` is the API's copy), and `current` for
 * whatever points at one of its items. `changed` says whether queued renames or deletes touch an item.
 */
export function taxonomyView(queued: OutboxEntry[], kind: Taxonomy, confirmed: NamedItem[] = []) {
  const names = new Map(confirmed.map((item) => [item.id, item.name]));
  const renamed = new Map<string, string>();
  const movedTo = new Map<string, string | undefined>();
  for (const entry of queued) {
    if (entry.kind !== kind) continue;
    if (entry.op === 'create') names.set(entry.id, entry.body.name);
    else if (entry.op === 'rename') renamed.set(entry.targetId, entry.body.name);
    else movedTo.set(entry.targetId, entry.moveTo);
  }
  // Ends: a delete only moves to "Other", and "Other" itself moves nowhere.
  const current: Lookup = (id, knownName) => {
    if (!id) return null;
    if (movedTo.has(id)) return current(movedTo.get(id));
    const name = renamed.get(id) ?? names.get(id) ?? knownName;
    return name === undefined ? null : { id, name };
  };
  const changed = (id: string | null | undefined) => !!id && (renamed.has(id) || movedTo.has(id));
  const items = byName([...names.keys()].filter((id) => !movedTo.has(id)).map((id) => current(id)!));
  /** A name as the API sent it (payments carry only the category's name) → what it shows now. */
  const currentName = (name: string | null) => {
    const item = name === null ? undefined : confirmed.find((candidate) => sameName(candidate.name, name));
    return item && changed(item.id) ? (current(item.id)?.name ?? null) : name;
  };
  return { items, current, changed, currentName };
}

const anchored = (unit: string) => unit === 'month' || unit === 'year';
const dayOf = (date: string) => Number(date.slice(8, 10));

function pendingExpense({ id, body, createdAt }: ExpenseCreateEntry, category: NamedItem | null, paymentMethod: NamedItem | null): Expense {
  const schedule =
    body.kind === 'recurring'
      ? {
          ...body.schedule,
          anchorDay: anchored(body.schedule.unit) && body.nextDueDate ? dayOf(body.nextDueDate) : null,
          endsOn: body.schedule.endsOn ?? null,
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

const PLAIN_FIELDS = ['name', 'provider', 'amountMinor', 'currency', 'autoRenew', 'status', 'notes'] as const;

/** An expense as a queued edit will leave it, worked out the way the API's update does. */
export function editedExpense(expense: Expense, changes: ExpenseChanges, category: Lookup, paymentMethod: Lookup): Expense {
  const kind = changes.kind ?? expense.kind;
  const plain = Object.fromEntries(PLAIN_FIELDS.filter((key) => changes[key] !== undefined).map((key) => [key, changes[key]]));
  const next: Expense = { ...expense, ...plain, kind };
  if (changes.categoryId !== undefined) next.category = category(changes.categoryId);
  if (changes.paymentMethodId !== undefined) next.paymentMethod = paymentMethod(changes.paymentMethodId);
  const switched = kind !== expense.kind;
  let due = changes.nextDueDate;
  const schedule = changes.schedule ?? expense.schedule;
  if (kind !== 'one_off' && schedule) due = rescheduled(expense, changes, next, { ...schedule, endsOn: schedule.endsOn ?? null }, switched);
  // (A one-off made recurring without a schedule: the API refuses it, so it stays as it was.)
  else if (switched) Object.assign(next, { schedule: null, autoRenew: false });
  if (due !== undefined) next.nextDueDate = due ?? null;
  next.monthlyEquivalentMinor = next.schedule ? monthlyEquivalent(next.amountMinor, next.schedule.unit, next.schedule.count) : null;
  next.annualEquivalentMinor = next.schedule ? annualEquivalent(next.amountMinor, next.schedule.unit, next.schedule.count) : null;
  return next;
}

type EditedSchedule = Pick<NonNullable<Expense['schedule']>, 'unit' | 'count' | 'endsOn'>;

/** A recurring expense's edit: sets `next`'s schedule (with its anchor day), and returns the due date the edit sets, if any. */
function rescheduled(expense: Expense, changes: ExpenseChanges, next: Expense, schedule: EditedSchedule, switched: boolean) {
  let due = changes.nextDueDate;
  if (switched) {
    next.settledAt = null;
    // A paid one-off's old due date is spent.
    if (expense.settledAt && due === undefined) due = null;
  }
  const stored = expense.nextDueDate;
  let anchorDay = expense.schedule?.anchorDay ?? null;
  if (changes.schedule) {
    if (!switched && due === undefined) reopen(expense, next, { ...changes.schedule, anchorDay });
    anchorDay = anchored(schedule.unit) && stored ? (anchorDay ?? dayOf(stored)) : null;
  }
  if (due) anchorDay = anchored(schedule.unit) ? dayOf(due) : null;
  else if (due === null) anchorDay = null;
  next.schedule = { unit: schedule.unit, count: schedule.count, endsOn: schedule.endsOn, anchorDay };
  return due;
}

/** A finished recurring expense given a later end reopens at its next date. */
function reopen(expense: Expense, next: Expense, schedule: Parameters<typeof advance>[1] & { endsOn?: string | null }) {
  const stored = expense.nextDueDate;
  if (!expense.settledAt || !stored) return;
  const reopenOn = advance(stored, schedule);
  if (!schedule.endsOn || reopenOn <= schedule.endsOn) Object.assign(next, { settledAt: null, nextDueDate: reopenOn });
}

/**
 * The expense (and, for a paid one-off, the payment) each create will become, built the way the API
 * builds them, so screens show it before it syncs, with the payments Mark paid makes; each
 * expense's queued changes (`changes`, applied with applyChanges; `edits` merges just its edits) and
 * each payment's (`paymentEdits`); and the expenses and payments queued for deletion (`deleted`). Missed periods are counted on read (queries.ts).
 */
export function pendingRows(queued: OutboxEntry[], category: Lookup, paymentMethod: Lookup) {
  const expenses: Expense[] = [];
  const payments: Payment[] = [];
  const edits = new Map<string, ExpenseChanges>();
  /** Each expense's queued changes, in order (applyChanges). */
  const changes = new Map<string, ExpenseChange[]>();
  const addChange = (expenseId: string, step: ExpenseChange) => changes.set(expenseId, [...(changes.get(expenseId) ?? []), step]);
  /** Expense and payment ids queued for deletion. */
  const deleted = new Set<string>();
  const paymentEdits = new Map<string, PaymentChanges>();
  for (const entry of queued) {
    if (entry.op === 'delete' && entry.kind !== 'categories' && entry.kind !== 'payment-methods') deleted.add(entry.targetId);
    if (entry.kind === 'payments') {
      if (entry.op === 'update') paymentEdits.set(entry.targetId, { ...paymentEdits.get(entry.targetId), ...entry.body });
      else if (entry.undo) addChange(entry.undo.expenseId, { op: 'undo', forDueDate: entry.undo.forDueDate });
    }
    if (entry.kind !== 'expenses') continue;
    switch (entry.op) {
      case 'create': {
        const categoryNow = category(entry.body.categoryId);
        expenses.push(pendingExpense(entry, categoryNow, paymentMethod(entry.body.paymentMethodId)));
        payments.push(...paidOneOffPayment(entry, categoryNow));
        break;
      }
      case 'update':
        addChange(entry.targetId, entry);
        edits.set(entry.targetId, { ...edits.get(entry.targetId), ...entry.body });
        break;
      case 'pay': {
        addChange(entry.targetId, entry);
        const { id, targetId, name, currency, categoryName, body, createdAt } = entry;
        payments.push({ id, expenseId: targetId, expenseName: name, categoryName, ...body, currency, note: body.note, createdAt });
        break;
      }
      case 'skip':
        addChange(entry.targetId, entry);
        break;
    }
  }
  return { expenses, payments, edits, changes, deleted, paymentEdits };
}

/** The payment the API makes for a one-off created as paid (none otherwise). */
function paidOneOffPayment({ id, body, createdAt }: ExpenseCreateEntry, category: NamedItem | null): Payment[] {
  if (body.kind !== 'one_off' || !body.paidOn) return [];
  return [
    {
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
    },
  ];
}

/** An expense's queued change, as pendingRows lists them: an edit, Mark paid, Skip or Undo. */
type ExpenseChange = ExpenseUpdateEntry | ExpensePayEntry | ExpenseSkipEntry | { op: 'undo'; forDueDate: string };

/** An expense as its queued changes will leave it, each worked out the way the API does it. */
export function applyChanges(expense: Expense, queued: ExpenseChange[], category: Lookup, paymentMethod: Lookup): Expense {
  return queued.reduce((current, step) => {
    if (step.op === 'update') return editedExpense(current, step.body, category, paymentMethod);
    if (step.op === 'undo') return unpaid(current, step.forDueDate);
    // Only while it's still on that bill: the API refuses it otherwise (and once sent, it's moved on).
    const due = current.status !== 'cancelled' && !current.settledAt ? current.nextDueDate : null;
    return due === step.body.forDueDate ? movedOn(current, due) : current;
  }, expense);
}

/** Mark paid or Skip: on to the next date, or settled (a one-off, or a recurring one's last). */
function movedOn(expense: Expense, due: string): Expense {
  const after = expense.schedule && nextDue(due, expense.schedule);
  return after ? { ...expense, nextDueDate: after } : { ...expense, settledAt: new Date().toISOString() };
}

/** Undo: back on the bill the payment covered, if nothing's moved since (as the API checks). */
function unpaid(expense: Expense, covered: string): Expense {
  const { schedule, settledAt, nextDueDate } = expense;
  if (schedule && !settledAt && nextDueDate === advance(covered, schedule)) return { ...expense, nextDueDate: covered };
  if (settledAt && (!schedule || nextDueDate === covered)) return { ...expense, settledAt: null };
  return expense;
}
