import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expense, NamedItem } from 'shared';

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
const { addExpense, addNamed, deleteNamed, discardAllFor, pendingFor, renameNamed, sync, syncStatus, taxonomyView } = await import('./outbox');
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
    expect(pendingFor('user-1').map((entry) => entry.body.name)).toEqual(['Taxi', 'Gym']);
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
    expect(pendingFor('user-1').map((entry) => [entry.body.name, entry.error])).toEqual([['Taxi', 'Category not found']]);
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
      expect(pendingFor('user-1')[0].body).toMatchObject({ name: 'Taxi', categoryId: 'other' });
    });
  });
});
