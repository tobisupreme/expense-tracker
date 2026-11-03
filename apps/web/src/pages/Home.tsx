import { useAuth } from '../auth';
import { Card } from '../components/ui';

// ponytail: placeholder until the dashboard lands in M4.
export function Home() {
  const { user } = useAuth();
  return (
    <Card title={`Welcome, ${user?.name}`}>
      <p className="text-sm text-stone-600">Expenses and the due dashboard arrive in the next milestones.</p>
    </Card>
  );
}
