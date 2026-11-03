import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { useAuth } from './auth';
import { AppLayout } from './components/AppLayout';
import { AuthCallback, VerifyEmail } from './pages/AuthReturn';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { ForgotPassword, ResetPassword } from './pages/PasswordReset';
import { Register } from './pages/Register';
import { ExpenseDetail } from './pages/ExpenseDetail';
import { ExpenseFormPage } from './pages/ExpenseForm';
import { Expenses } from './pages/Expenses';
import { Import } from './pages/Import';
import { Payments } from './pages/Payments';
import { Settings } from './pages/Settings';

// Heavy pages (FullCalendar, charts) load on demand so the main bundle stays small.
const Analytics = lazy(() => import('./pages/Analytics').then((m) => ({ default: m.Analytics })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));
const CalendarPage = lazy(() => import('./pages/Calendar').then((m) => ({ default: m.CalendarPage })));

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <p className="p-8 text-center text-stone-500">Loading…</p>;
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}

function GuestOnly() {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/" replace /> : <Outlet />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<GuestOnly />}>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
        </Route>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/calendar" element={<Suspense fallback={<p className="text-stone-500">Loading calendar…</p>}><CalendarPage /></Suspense>} />
            <Route path="/expenses" element={<Expenses />} />
            <Route path="/expenses/new" element={<ExpenseFormPage />} />
            <Route path="/expenses/:id" element={<ExpenseDetail />} />
            <Route path="/expenses/:id/edit" element={<ExpenseFormPage key="edit" />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/admin" element={<Suspense fallback={null}><Admin /></Suspense>} />
            <Route path="/analytics" element={<Suspense fallback={null}><Analytics /></Suspense>} />
            <Route path="/import" element={<Import />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
