import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router';
import { useAuth } from './auth';
import { AppLayout } from './components/AppLayout';
import { Admin } from './pages/Admin';
import { AuthCallback, VerifyEmail } from './pages/AuthReturn';
import { Home } from './pages/Home';
import { Login } from './pages/Login';
import { ForgotPassword, ResetPassword } from './pages/PasswordReset';
import { Register } from './pages/Register';
import { Settings } from './pages/Settings';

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
            <Route path="/" element={<Home />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/admin" element={<Admin />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
