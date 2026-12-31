import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expense, NamedItem, Payment } from 'shared';

vi.mock('./api', () => {
  class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
      public fields: Record<string, string> = {},
    ) {
      super(message);
    }
  }
  return { api: vi.fn(), ApiError };
});
// No IndexedDB in this environment: the outbox runs in memory, as it does when the browser blocks it.
vi.mock('./persist', () => ({
  indexedDbStorage: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
}));

const { api, ApiError } = await import('./api');
const {
  addExpense,
  addNamed,
  applyChanges,
  deleteExpense,
  deleteNamed,
  deletePayment,
  discardAllFor,
  editedExpense,
  editExpense,
  editPayment,
  entryName,
  pendingFor,
  pendingRows,
  payExpense,
  renameNamed,
  skipExpense,
  sync,
  syncStatus,
  taxonomyView,
  undoPay,
} = await import('./outbox');
const apiMock = vi.mocked(api);

const taxi = { kind: 'one_off', name: 'Taxi', amountMinor: 2_500, currency: 'ngn' } as const;
const gym = { kind: 'recurring', name: 'Gym', amountMinor: 9_000, currency: 'NGN', schedule: { unit: 'month', count: 1 } } as const;

let queryClient: QueryClient;
beforeEach(() => {
  discardAllFor('user-1');
  apiMock.mockReset();
  queryClient = new QueryClient();
  queryClient.setQueryData<Expense[]>(['expenses'], []);
});

describe('outbox', () => {
  it('checks the form against the API schema before queueing', () => {
    expect(() => addExpense('user-1', { ...taxi, name: ' ' })).toThrow(ApiError);
    expect(pendingFor('user-1')).toEqual([]);
  });

  it('sends each expense with its own id, then moves it into the expense list', async () => {
    const id = addExpense('user-1', taxi);
    apiMock.mockImplementation(async (_path, options) => ({ ...(options?.body as object), id }) as never);
    await sync(queryClient, 'user-1');
    expect(apiMock).toHaveBeenCalledWith('/expenses', { body: expect.objectContaining({ id, currency: 'NGN' }) });
    expect(queryClient.getQueryData<Expense[]>(['expenses'])?.map((expense) => expense.id)).toEqual([id]);
    expect(pendingFor('user-1')).toEqual([]);
  });

  it('stops at the first one when offline, keeping every entry in order', async () => {
    addExpense('user-1', taxi);
    addExpense('user-1', gym);
    apiMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await sync(queryClient, 'user-1');
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(pendingFor('user-1').map(entryName)).toEqual(['Taxi', 'Gym']);
    expect(syncStatus()).toEqual({ stalled: true, running: false });
    apiMock.mockReset().mockImplementation(async (_path, options) => options?.body as never);
    await sync(queryClient, 'user-1');
    expect(syncStatus()).toEqual({ stalled: false, running: false });
  });

  it('keeps going past one the API rejects, and keeps the rejected one for the user to see', async () => {
    addExpense('user-1', taxi);
    addExpense('user-1', gym);
    apiMock
      .mockRejectedValueOnce(new ApiError(400, 'Category not found'))
      .mockImplementationOnce(async (_path, options) => options?.body as never);
    await sync(queryClient, 'user-1');
    expect(pendingFor('user-1').map((entry) => [entryName(entry), entry.error])).toEqual([['Taxi', 'Category not found']]);
  });

  it('never sends another user’s entries', async () => {
    addExpense('user-2', taxi);
    await sync(queryClient, 'user-1');
    expect(apiMock).not.toHaveBeenCalled();
    discardAllFor('user-2');
  });

  it('sends a category added offline before the expense that uses it', async () => {
    const food = addNamed('user-1', 'categories', ' Food ');
    addExpense('user-1', { ...taxi, categoryId: food.id });
    queryClient.setQueryData<NamedItem[]>(['categories'], []);
    apiMock.mockImplementation(async (_path, options) => options?.body as never);
    await sync(queryClient, 'user-1');
    expect(apiMock.mock.calls.map(([path, options]) => [path, (options?.body as { id: string }).id])).toEqual([
      ['/categories', food.id],
      ['/expenses', expect.any(String)],
    ]);
    expect(apiMock.mock.calls[1][1]?.body).toMatchObject({ categoryId: food.id });
    expect(queryClient.getQueryData(['categories'])).toEqual([{ id: food.id, name: 'Food' }]);
    expect(pendingFor('user-1')).toEqual([]);
  });

  it('uses the existing category when another device took the name meanwhile', async () => {
    const food = addNamed('user-1', 'categories', 'Food');
    addExpense('user-1', { ...taxi, categoryId: food.id });
    const existing = { id: 'server-food', name: 'food' };
    apiMock
      .mockRejectedValueOnce(new ApiError(409, '"food" already exists'))
      .mockResolvedValueOnce([existing] as never)
      .mockImplementationOnce(async (_path, options) => options?.body as never);
    await sync(queryClient, 'user-1');
    expect(apiMock.mock.calls[2]).toEqual(['/expenses', { body: expect.objectContaining({ categoryId: 'server-food' }) }]);
    expect(pendingFor('user-1')).toEqual([]);
  });

  it('refuses a name the user already has, without queueing it', () => {
    expect(() => addNamed('user-1', 'payment-methods', 'cash', [{ id: 'cash', name: 'Cash' }])).toThrow('"Cash" already exists');
    expect(pendingFor('user-1')).toEqual([]);
  });

  describe('renaming and deleting', () => {
    const rent = { id: 'rent', name: 'Rent' };
    const other = { id: 'other', name: 'Other' };
    const view = () => taxonomyView(pendingFor('user-1'), 'categories', [rent, other]);

    it('shows a rename at once, sends it, and counts an item already gone as done', async () => {
      renameNamed('user-1', 'categories', rent, 'Housing', [rent, other]);
      expect(view().items.map((item) => item.name)).toEqual(['Housing', 'Other']);
      expect(view().current('rent')).toEqual({ id: 'rent', name: 'Housing' });
      apiMock.mockRejectedValueOnce(new ApiError(404, 'Not found'));
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/categories/rent', { method: 'PATCH', body: { name: 'Housing' } });
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('refuses a rename to a name the user already has', () => {
      expect(() => renameNamed('user-1', 'categories', rent, 'other', [rent, other])).toThrow('"Other" already exists');
    });

    it('moves a deleted category’s expenses to Other, adding Other first when there is none', async () => {
      deleteNamed('user-1', 'categories', rent, [rent]);
      const [created, deleted] = pendingFor('user-1');
      expect(created).toMatchObject({ op: 'create', body: { name: 'Other' } });
      expect(deleted).toMatchObject({ op: 'delete', targetId: 'rent', moveTo: created.id });
      const now = taxonomyView(pendingFor('user-1'), 'categories', [rent]);
      expect(now.items.map((item) => item.name)).toEqual(['Other']);
      expect(now.current('rent')).toEqual({ id: created.id, name: 'Other' });
      expect(now.currentName('Rent')).toBe('Other');
      apiMock.mockImplementation(async (_path, options) => options?.body as never);
      await sync(queryClient, 'user-1');
      expect(apiMock.mock.calls.map(([path]) => path)).toEqual(['/categories', '/categories/rent']);
    });

    it('leaves expenses uncategorised when Other itself is deleted', () => {
      deleteNamed('user-1', 'categories', other, [rent, other]);
      expect(view().current('other')).toBeNull();
    });

    it('changes an unsynced item’s queued create instead of queueing more', () => {
      const food = addNamed('user-1', 'categories', 'Food', [rent, other]);
      addExpense('user-1', { ...taxi, categoryId: food.id });
      renameNamed('user-1', 'categories', food, 'Groceries', [rent, other, food]);
      expect(pendingFor('user-1')[0]).toMatchObject({ id: food.id, op: 'create', body: { name: 'Groceries' } });
      deleteNamed('user-1', 'categories', { ...food, name: 'Groceries' }, [rent, other, food]);
      expect(pendingFor('user-1').map((entry) => entry.op)).toEqual(['create']);
      expect(pendingFor('user-1')[0]).toMatchObject({ body: { name: 'Taxi', categoryId: 'other' } });
    });
  });

  describe('editing expenses', () => {
    const saved: Expense = {
      id: 'gym',
      kind: 'recurring',
      name: 'Gym',
      category: null,
      provider: null,
      amountMinor: 9_000,
      currency: 'NGN',
      paymentMethod: null,
      autoRenew: false,
      status: 'active',
      notes: null,
      schedule: { unit: 'month', count: 1, anchorDay: 31, endsOn: null },
      nextDueDate: '2027-01-31',
      missedPeriods: 0,
      monthlyEquivalentMinor: 9_000,
      annualEquivalentMinor: 108_000,
      settledAt: null,
      source: 'manual',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const none = () => null;

    it('checks the edit against the API schema before queueing', () => {
      expect(() => editExpense('user-1', saved, { amountMinor: -1 })).toThrow(ApiError);
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('merges edits to one expense into a single PATCH, and replaces the cached row with what comes back', async () => {
      queryClient.setQueryData<Expense[]>(['expenses'], [saved]);
      editExpense('user-1', saved, { amountMinor: 12_000 });
      editExpense('user-1', saved, { status: 'cancelled' });
      expect(pendingFor('user-1')).toMatchObject([{ op: 'update', targetId: 'gym', name: 'Gym', body: { amountMinor: 12_000, status: 'cancelled' } }]);
      apiMock.mockImplementation(async (_path, options) => ({ ...saved, ...(options?.body as object) }) as never);
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/expenses/gym', { method: 'PATCH', body: { amountMinor: 12_000, status: 'cancelled' } });
      expect(queryClient.getQueryData<Expense[]>(['expenses'])).toMatchObject([{ id: 'gym', amountMinor: 12_000, status: 'cancelled' }]);
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('keeps an edit the API refuses (deleted on another device) for the user to see', async () => {
      editExpense('user-1', saved, { name: 'Gym membership' });
      apiMock.mockRejectedValueOnce(new ApiError(404, 'Expense not found'));
      await sync(queryClient, 'user-1');
      expect(pendingFor('user-1')).toMatchObject([{ op: 'update', name: 'Gym membership', error: 'Expense not found' }]);
    });

    it('changes an unsynced expense’s queued create, sending it after a category added since', () => {
      const id = addExpense('user-1', gym);
      const food = addNamed('user-1', 'categories', 'Food');
      editExpense('user-1', { id, name: 'Gym' }, { categoryId: food.id, amountMinor: 12_000 });
      expect(pendingFor('user-1').map((entry) => [entry.kind, entry.op])).toEqual([
        ['categories', 'create'],
        ['expenses', 'create'],
      ]);
      expect(pendingFor('user-1')[1]).toMatchObject({ id, body: { categoryId: food.id, amountMinor: 12_000 } });
    });

    it('sends a paid one-off made recurring as an edit after its create, so its payment is kept', () => {
      const id = addExpense('user-1', { ...taxi, paidOn: '2026-12-01' });
      editExpense('user-1', { id, name: 'Taxi' }, { kind: 'recurring', schedule: { unit: 'week', count: 1 }, nextDueDate: '2027-01-05' });
      expect(pendingFor('user-1').map((entry) => entry.op)).toEqual(['create', 'update']);
    });

    it('shows an edit as the API will make it, derived values included', () => {
      const yearly = editedExpense(saved, { amountMinor: 120_000, schedule: { unit: 'year', count: 1 } }, none, none);
      expect(yearly).toMatchObject({ monthlyEquivalentMinor: 10_000, annualEquivalentMinor: 120_000, schedule: { unit: 'year', anchorDay: 31 } });
      expect(editedExpense(saved, { nextDueDate: '2027-02-14' }, none, none)).toMatchObject({ nextDueDate: '2027-02-14', schedule: { anchorDay: 14 } });
      expect(editedExpense(saved, { kind: 'one_off', nextDueDate: null }, none, none)).toMatchObject({
        kind: 'one_off',
        schedule: null,
        nextDueDate: null,
        monthlyEquivalentMinor: null,
      });
      const finished = { ...saved, settledAt: '2027-01-31T00:00:00.000Z', schedule: { ...saved.schedule!, endsOn: '2027-01-31' } };
      expect(editedExpense(finished, { schedule: { unit: 'month', count: 1, endsOn: null } }, none, none)).toMatchObject({
        settledAt: null,
        nextDueDate: '2027-02-28',
      });
    });
  });

  describe('deleting expenses and changing payments', () => {
    const gymRow = { id: 'gym', name: 'Gym' } as Expense;
    const gymPayment = { id: 'payment-1', expenseId: 'gym', expenseName: 'Gym', amountMinor: 9_000, note: null } as Payment;
    const none = () => null;

    it('drops an expense’s queued edits, sends the delete, and counts one already gone as done', async () => {
      queryClient.setQueryData<Expense[]>(['expenses'], [gymRow]);
      queryClient.setQueryData<Payment[]>(['payments'], [gymPayment]);
      editExpense('user-1', gymRow, { amountMinor: 12_000 });
      deleteExpense('user-1', gymRow);
      expect(pendingFor('user-1')).toMatchObject([{ op: 'delete', targetId: 'gym' }]);
      expect(pendingRows(pendingFor('user-1'), none, none).deleted).toEqual(new Set(['gym']));
      apiMock.mockRejectedValueOnce(new ApiError(404, 'Expense not found'));
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/expenses/gym', { method: 'DELETE' });
      expect(queryClient.getQueryData(['expenses'])).toEqual([]);
      expect(queryClient.getQueryData(['payments'])).toEqual([]);
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('drops an unsynced expense’s queued create, and everything queued against it, instead of sending a delete', () => {
      const id = addExpense('user-1', gym);
      editExpense('user-1', { id, name: 'Gym' }, { kind: 'one_off' });
      deleteExpense('user-1', { id, name: 'Gym' });
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('merges edits to a payment, shows them at once, and keeps one the API refuses', async () => {
      editPayment('user-1', gymPayment, { amountMinor: 8_000 });
      editPayment('user-1', gymPayment, { note: 'Cash' });
      expect(pendingRows(pendingFor('user-1'), none, none).paymentEdits.get('payment-1')).toEqual({ amountMinor: 8_000, note: 'Cash' });
      apiMock.mockRejectedValueOnce(new ApiError(404, 'Payment not found'));
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/payments/payment-1', { method: 'PATCH', body: { amountMinor: 8_000, note: 'Cash' } });
      expect(pendingFor('user-1')).toMatchObject([{ kind: 'payments', op: 'update', error: 'Payment not found' }]);
    });

    it('drops a payment’s queued edits when it’s deleted', async () => {
      queryClient.setQueryData<Payment[]>(['payments'], [gymPayment]);
      editPayment('user-1', gymPayment, { amountMinor: 8_000, note: null });
      deletePayment('user-1', gymPayment);
      expect(pendingFor('user-1')).toMatchObject([{ kind: 'payments', op: 'delete', targetId: 'payment-1' }]);
      apiMock.mockResolvedValueOnce(undefined as never);
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/payments/payment-1', { method: 'DELETE' });
      expect(queryClient.getQueryData(['payments'])).toEqual([]);
    });
  });

  describe('Mark paid, Skip and Undo', () => {
    const insurance: Expense = {
      id: 'insurance',
      kind: 'recurring',
      name: 'Insurance',
      category: { id: 'bills', name: 'Bills' },
      provider: null,
      amountMinor: 5_000,
      currency: 'NGN',
      paymentMethod: null,
      autoRenew: false,
      status: 'active',
      notes: null,
      schedule: { unit: 'month', count: 1, anchorDay: 31, endsOn: null },
      nextDueDate: '2027-01-31',
      missedPeriods: 0,
      monthlyEquivalentMinor: 5_000,
      annualEquivalentMinor: 60_000,
      settledAt: null,
      source: 'manual',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    const none = () => null;
    const shown = () => {
      const rows = pendingRows(pendingFor('user-1'), none, none);
      return { ...rows, expense: applyChanges(insurance, rows.changes.get('insurance') ?? [], none, none) };
    };

    it('shows a payment at once, moves the bill on once, and sends it with its own id', async () => {
      const paymentId = payExpense('user-1', insurance, { paidOn: '2027-01-30' });
      expect(shown().expense.nextDueDate).toBe('2027-02-28');
      expect(shown().payments).toMatchObject([{ id: paymentId, expenseId: 'insurance', amountMinor: 5_000, currency: 'NGN', forDueDate: '2027-01-31' }]);
      // The API's copy has already moved on: it isn't moved again.
      const moved = { ...insurance, nextDueDate: '2027-02-28' };
      expect(applyChanges(moved, shown().changes.get('insurance')!, none, none).nextDueDate).toBe('2027-02-28');
      queryClient.setQueryData<Expense[]>(['expenses'], [insurance]);
      apiMock.mockResolvedValueOnce({ expense: moved, payment: { id: paymentId } } as never);
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/expenses/insurance/pay', {
        body: expect.objectContaining({ id: paymentId, paidOn: '2027-01-30', amountMinor: 5_000, forDueDate: '2027-01-31' }),
      });
      expect(queryClient.getQueryData(['expenses'])).toEqual([moved]);
    });

    it('keeps an edit made after Mark paid apart from one made before, so each goes in its order', () => {
      editExpense('user-1', insurance, { amountMinor: 6_000 });
      payExpense('user-1', insurance, { paidOn: '2027-01-30' });
      editExpense('user-1', insurance, { nextDueDate: '2027-03-15' });
      expect(pendingFor('user-1').map((entry) => entry.op)).toEqual(['update', 'pay', 'update']);
      expect(shown().expense).toMatchObject({ amountMinor: 6_000, nextDueDate: '2027-03-15' });
    });

    it('drops a payment still queued on Undo, with the changes made to it since', () => {
      const paymentId = payExpense('user-1', insurance, { paidOn: '2027-01-30' });
      editPayment('user-1', { id: paymentId, expenseName: 'Insurance' }, { note: 'Late fee waived' });
      undoPay('user-1', paymentId, insurance);
      expect(pendingFor('user-1')).toEqual([]);
    });

    it('undoes a payment already sent, putting the bill back as the API will', async () => {
      undoPay('user-1', 'payment-1', insurance);
      const paid = { ...insurance, nextDueDate: '2027-02-28' };
      const rows = pendingRows(pendingFor('user-1'), none, none);
      expect(rows.deleted).toEqual(new Set(['payment-1']));
      expect(applyChanges(paid, rows.changes.get('insurance')!, none, none).nextDueDate).toBe('2027-01-31');
      apiMock.mockResolvedValueOnce(undefined as never).mockResolvedValueOnce([insurance] as never);
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/payments/payment-1?undo=true', { method: 'DELETE' });
    });

    it('skips the bill on screen', async () => {
      skipExpense('user-1', insurance);
      expect(shown().expense.nextDueDate).toBe('2027-02-28');
      expect(shown().payments).toEqual([]);
      apiMock.mockResolvedValueOnce({ ...insurance, nextDueDate: '2027-02-28' } as never);
      await sync(queryClient, 'user-1');
      expect(apiMock).toHaveBeenCalledWith('/expenses/insurance/skip', { body: { forDueDate: '2027-01-31' } });
    });

    it('drops an unsynced expense’s Mark paid, and its payment’s changes, when the expense is deleted', () => {
      const id = addExpense('user-1', gym);
      const created = { ...insurance, id, nextDueDate: '2027-01-31' };
      const paymentId = payExpense('user-1', created, { paidOn: '2027-01-30' });
      deletePayment('user-1', { id: paymentId, expenseName: 'Gym' });
      deleteExpense('user-1', created);
      expect(pendingFor('user-1')).toEqual([]);
    });
  });
});
