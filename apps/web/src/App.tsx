import { useQuery } from '@tanstack/react-query';
import { HealthResponse } from 'shared';
import { API_URL } from './env';

async function fetchHealth() {
  const res = await fetch(`${API_URL}/v1/health`);
  return HealthResponse.parse(await res.json());
}

export function App() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false });

  const status = health.isPending
    ? 'Checking API…'
    : health.isError
      ? `API unreachable at ${API_URL}`
      : `API ${health.data.status} · database ${health.data.db}`;

  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">Expense Tracker</h1>
      <p className="mt-2 text-slate-600">Skeleton build. Features arrive milestone by milestone.</p>
      <p
        role="status"
        className={`mt-6 rounded border px-3 py-2 text-sm ${
          health.data?.db === 'ok' ? 'border-green-600 text-green-800' : 'border-amber-600 text-amber-800'
        }`}
      >
        {status}
      </p>
    </main>
  );
}
