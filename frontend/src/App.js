import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Layout from './components/layout/Layout';
import { portalLandingPath } from './utils/portalFamily';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Items from './pages/Items';
import Suppliers from './pages/Suppliers';
import Clients from './pages/Clients';
import Legal from './pages/Legal';
import Approvals from './pages/Approvals';
import MyActions from './pages/MyActions';
import LocationDashboard from './pages/LocationDashboard';
import Expenses from './pages/Expenses';
import Invoices from './pages/Invoices';
import CashFlow from './pages/CashFlow';
import Reservations from './pages/Reservations';
import NotificationPreferences from './pages/NotificationPreferences';
import Assets from './pages/Assets';
import HR from './pages/HR';
import Payroll from './pages/Payroll';
import Projects from './pages/Projects';
import ProjectWizard from './pages/ProjectWizard';
import ProjectDetail from './pages/ProjectDetail';
import ProjectShell from './components/project/ProjectShell';
import BOQ from './pages/BOQ';
import WorkOrders from './pages/WorkOrders';
import SiteManagement from './pages/SiteManagement';
import SiteWorkspace from './pages/SiteWorkspace';
import QHSE from './pages/QHSE';
import HSE from './pages/HSE';
import Schedule from './pages/Schedule';
import Reports from './pages/Reports';
import Handover from './pages/Handover';
import ProjectDocuments from './pages/ProjectDocuments';
import UnitsSales from './pages/UnitsSales';
import PortalDashboard from './pages/PortalDashboard';
import ProcurementReview from './pages/ProcurementReview';
import AgentActivity from './pages/AgentActivity';
import ProjectOperations from './pages/ProjectOperations';
import Settings from './pages/Settings';
import AdminWorkspace from './pages/AdminWorkspace';
import ChangePassword from './pages/ChangePassword';
import { authService } from './services/api';
import { useAuth } from './store/AuthContext';
import './styles/index.css';
import './styles/portal.css';

function ProtectedRoute({ children }) {
  const isAuthenticated = authService.isAuthenticated();
  const { pathname } = useLocation();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  // After an administrator's reset the API refuses everything until the user picks their own password.
  if (authService.getCurrentUser()?.must_change_password && pathname !== '/account/password') return <Navigate to="/account/password" replace />;
  return children;
}

function LandingRedirect() {
  const user = authService.getCurrentUser();
  if (!user) return <Navigate to="/login" replace />;
  // Mapped canonical external roles (client_executive, consultant_coordinator, ...) land on their alias family's portal.
  const portalPath = portalLandingPath(user.role);
  if (portalPath) return <Navigate to={portalPath} replace />;
  return <Navigate to="/dashboard" replace />;
}

function ApiSessionRedirect() {
  const { logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
      if (location.pathname !== '/login') navigate('/login', { replace: true, state: { from: location } });
    };
    window.addEventListener('api:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('api:unauthorized', handleUnauthorized);
  }, [logout, location, navigate]);

  return null;
}

function App() {
  return (
    <BrowserRouter>
      <ApiSessionRedirect />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<LandingRedirect />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="consultant-portal" element={<PortalDashboard kind="consultant" />} />
          <Route path="client-portal" element={<PortalDashboard kind="client" />} />
          <Route path="subcontractor-portal" element={<PortalDashboard kind="subcontractor" />} />
          <Route path="supplier-portal" element={<PortalDashboard kind="supplier" />} />
          <Route path="inventory" element={<Items />} />
          <Route path="procurement/comparison" element={<ProcurementReview />} />
          <Route path="suppliers" element={<Suppliers />} />
          <Route path="clients" element={<Clients />} />
          <Route path="legal" element={<Legal />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="my-actions" element={<MyActions />} />
          <Route path="expenses" element={<Expenses />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="cash-flow" element={<CashFlow />} />
          <Route path="reservations" element={<Reservations />} />
          <Route path="notification-preferences" element={<NotificationPreferences />} />
          <Route path="assets" element={<Assets />} />
          <Route path="hr" element={<HR />} />
          <Route path="hr/payroll" element={<Payroll />} />
          <Route path="projects" element={<Projects />} />
          {/* Phase 5: the 11-step creation wizard. Declared before the :id
              route so "new" is never read as a project id. */}
          <Route path="projects/new" element={<ProjectWizard />} />
          {/* Project page: tabbed shell (six groups, utils/projectNav.js); sub-page URLs are unchanged. */}
          <Route path="projects/:id" element={<ProjectShell />}>
            <Route index element={<ProjectDetail />} />
            <Route path="boq" element={<BOQ />} />
            <Route path="work-orders" element={<WorkOrders />} />
            <Route path="site" element={<SiteManagement />} />
            <Route path="site-workspace" element={<SiteWorkspace />} />
            <Route path="operations" element={<ProjectOperations />} />
            <Route path="locations" element={<LocationDashboard />} />
            <Route path="qhse" element={<QHSE />} />
            <Route path="hse" element={<HSE />} />
            <Route path="schedule" element={<Schedule />} />
            <Route path="reports" element={<Reports />} />
            <Route path="handover" element={<Handover />} />
            <Route path="documents" element={<ProjectDocuments />} />
            <Route path="units" element={<UnitsSales />} />
          </Route>
          <Route path="settings" element={<Settings />} />
          {/* Every role, portal users included: reached from the sidebar footer. */}
          <Route path="account/password" element={<ChangePassword />} />
          <Route path="admin/:area" element={<AdminWorkspace />} />
          {/* Phase 27 — Agent Activity (owner/admin; backend enforces) */}
          <Route path="agent-activity" element={<AgentActivity />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
