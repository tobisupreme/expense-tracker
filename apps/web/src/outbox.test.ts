import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expense } from 'shared';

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
const { addExpense, discardAllFor, pendingFor, sync } = await import('./outbox');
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
});
