import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Expense, NamedItem, PayRequest, PayResponse, Payment } from 'shared';
import { api } from './api';

export type Taxonomy = 'categories' | 'payment-methods';

export const useTaxonomy = (kind: Taxonomy) =>
  useQuery({ queryKey: [kind], queryFn: () => api<NamedItem[]>(`/${kind}`), staleTime: 60_000 });

export const useExpenses = (params: Record<string, string | undefined> = {}) => {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return useQuery({ queryKey: ['expenses', qs], queryFn: () => api<Expense[]>(`/expenses${qs && `?${qs}`}`) });
};

export const useExpense = (id: string | undefined) =>
  useQuery({ queryKey: ['expense', id], queryFn: () => api<Expense>(`/expenses/${id}`), enabled: !!id });

export const usePayments = (params: Record<string, string | undefined> = {}, enabled = true) => {
  const qs = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return useQuery({ queryKey: ['payments', qs], queryFn: () => api<Payment[]>(`/payments${qs && `?${qs}`}`), enabled });
};

/** Anything that changes an expense or payment refreshes every view of them. */
export function useInvalidateMoney() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      ['expenses', 'expense', 'payments', 'dashboard', 'calendar', 'analytics'].map((k) =>
        qc.invalidateQueries({ queryKey: [k] }),
      ),
    );
}

export function usePay() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: ({ id, body = {} }: { id: string; body?: PayRequest }) =>
      api<PayResponse>(`/expenses/${id}/pay`, { body }),
    onSuccess: invalidate,
  });
}

export function useSkip() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: (id: string) => api<Expense>(`/expenses/${id}/skip`, { method: 'POST' }),
    onSuccess: invalidate,
  });
}

/** Undo a Mark paid: deletes the payment and (if nothing moved since) restores the due date. */
export function useUndoPayment() {
  const invalidate = useInvalidateMoney();
  return useMutation({
    mutationFn: (paymentId: string) => api(`/payments/${paymentId}?undo=true`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });
}
