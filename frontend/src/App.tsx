import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import AppLayout from './layouts/AppLayout';
import { Spinner } from './components/ui';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import { OwnerApp } from './owner/OwnerApp';
import ChangePassword from './pages/auth/ChangePassword';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const EmployeeList = lazy(() => import('./pages/employees/EmployeeList'));
const EmployeeForm = lazy(() => import('./pages/employees/EmployeeForm'));
const EmployeeProfile = lazy(() => import('./pages/employees/EmployeeProfile'));
const Attendance = lazy(() => import('./pages/Attendance'));
const Leave = lazy(() => import('./pages/Leave'));
const PayrollHome = lazy(() => import('./pages/payroll/PayrollHome'));
const PayrollRun = lazy(() => import('./pages/payroll/PayrollRun'));
const Reimbursements = lazy(() => import('./pages/Reimbursements'));
const Payslips = lazy(() => import('./pages/Payslips'));
const Tax = lazy(() => import('./pages/Tax'));
const Contractors = lazy(() => import('./pages/Contractors'));
const Letters = lazy(() => import('./pages/Letters'));
const Reports = lazy(() => import('./pages/Reports'));
const Approvals = lazy(() => import('./pages/Approvals'));
const SettingsPage = lazy(() => import('./pages/settings/Settings'));

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="grid h-full place-items-center"><Spinner label="Loading PayOre…" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (user.mustChangePassword && loc.pathname !== '/change-password') return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}

function NotFound() {
  return <div className="py-24 text-center"><p className="text-5xl font-bold text-sage-400">404</p><p className="mt-2 text-muted">This page does not exist.</p></div>;
}

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/setup" element={<Navigate to="/register" replace />} />
        <Route path="/owner/*" element={<OwnerApp />} />
        <Route element={<Protected><AppLayout /></Protected>}>
          <Route index element={<Dashboard />} />
          <Route path="change-password" element={<ChangePassword />} />
          <Route path="employees" element={<EmployeeList />} />
          <Route path="employees/new" element={<EmployeeForm />} />
          <Route path="employees/:id" element={<EmployeeProfile />} />
          <Route path="employees/:id/edit" element={<EmployeeForm />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="leave" element={<Leave />} />
          <Route path="payroll" element={<PayrollHome />} />
          <Route path="payroll/:tab" element={<PayrollHome />} />
          <Route path="payroll/runs/:id" element={<PayrollRun />} />
          <Route path="reimbursements" element={<Reimbursements />} />
          <Route path="payslips" element={<Payslips />} />
          <Route path="tax" element={<Tax />} />
          <Route path="contractors" element={<Contractors />} />
          <Route path="contractors/:id" element={<Contractors />} />
          <Route path="letters" element={<Letters />} />
          <Route path="reports" element={<Reports />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/:tab" element={<SettingsPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
