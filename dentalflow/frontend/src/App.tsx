import { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Role } from './api';
import { homeFor, useAuth } from './auth';
import { Layout } from './components';
import { TermsPage } from './policy';
import { ForgotPassword, Login, Register } from './pages/auth';
import { StaffAiReportsPage } from './pages/ai';
import { PatientAppointments, PatientBook, PatientHome, PatientProfile } from './pages/patient';
import { DentistSchedule, PatientsPage, SecretaryDashboard, SecretarySchedule } from './pages/staff';

function Guard({ role, children }: { role: Role; children: ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <p className="muted" style={{ padding: '2rem' }}>Loading…</p>;
  if (!user) return <Navigate to="/login" state={{ from: loc.pathname }} replace />; // redirect to login before booking (TC-002)
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="muted" style={{ padding: '2rem' }}>Loading…</p>;
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
}

export default function App() {
  const { user, loading } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
      <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
      <Route path="/terms" element={<TermsPage />} />

      <Route
        path="/patient"
        element={
          <Guard role="patient">
            <Layout
              links={[
                ['/patient', 'Home'],
                ['/patient/book', 'Book'],
                ['/patient/appointments', 'My appointments'],
                ['/patient/profile', 'My profile'],
              ]}
            />
          </Guard>
        }
      >
        <Route index element={<PatientHome />} />
        <Route path="book" element={<PatientBook />} />
        <Route path="appointments" element={<PatientAppointments />} />
        <Route path="profile" element={<PatientProfile />} />
      </Route>

      <Route
        path="/secretary"
        element={
          <Guard role="secretary">
            <Layout
              links={[
                ['/secretary', 'Dashboard'],
                ['/secretary/schedule', 'Schedule'],
                ['/secretary/patients', 'Patients'],
                ['/secretary/assistant', 'AI & Reports'],
              ]}
            />
          </Guard>
        }
      >
        <Route index element={<SecretaryDashboard />} />
        <Route path="schedule" element={<SecretarySchedule />} />
        <Route path="patients" element={<PatientsPage role="secretary" />} />
        <Route path="assistant" element={<StaffAiReportsPage role="secretary" />} />
      </Route>

      <Route
        path="/dentist"
        element={
          <Guard role="dentist">
            <Layout
              links={[
                ['/dentist', 'My schedule'],
                ['/dentist/patients', 'Patient records'],
                ['/dentist/assistant', 'AI & Reports'],
              ]}
            />
          </Guard>
        }
      >
        <Route index element={<DentistSchedule />} />
        <Route path="patients" element={<PatientsPage role="dentist" />} />
        <Route path="assistant" element={<StaffAiReportsPage role="dentist" />} />
      </Route>

      <Route path="*" element={loading ? null : <Navigate to={user ? homeFor(user.role) : '/login'} replace />} />
    </Routes>
  );
}
