import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import Layout from './components/layout/Layout';
import { mainMenuItems } from './components/layout/Sidebar';
import { portalFamilyOf, portalLandingPath } from './utils/portalFamily';
import { roleMatches } from './utils/roles';
import { can, canOpenPage, isMenuItemVisible } from './utils/access';
import { canOpenProjectPage } from './utils/projectNav';
import { NotFound, RequireAccess, whenKnown } from './components/common/AccessPages';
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
import Deliveries from './pages/Deliveries';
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
import AdminWorkspace, { ADMIN_AREAS, canAccessAdminArea, permittedAdminAreas } from './pages/AdminWorkspace';
import ChangePassword from './pages/ChangePassword';
import { authService } from './services/api';
import { useAuth, useSessionUser } from './store/AuthContext';
import { useSessionRefresh } from './store/useSessionRefresh';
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
  // Several roles have no dashboard grant: they start on the first tab they do have.
  const first = mainMenuItems.find((item) => isMenuItemVisible(user, item));
  return <Navigate to={first ? first.path : '/dashboard'} replace />;
}

const isInternal = (user) => !portalFamilyOf(user?.role);
const guarded = (allow, element) => <RequireAccess allow={allow}>{element}</RequireAccess>;
// A page follows the grants of its menu item, a project sub-page those of its project tab.
const page = (path, element) => {
  const item = mainMenuItems.find((entry) => entry.path === path);
  return guarded((user) => isInternal(user) && whenKnown((u) => canOpenPage(u, item))(user), element);
};
const projectPage = (path, element) => guarded(
  (user, { id }) => isInternal(user) && whenKnown((u) => canOpenProjectPage(u, id, path))(user), element);
// A portal belongs to its own family. Internal users reach one through a grant; the client portal also hosts the
// preview that PortalDashboard offers to the owner, the administrator and the project manager.
const portal = (kind, module, element) => guarded((user) => (portalFamilyOf(user?.role)
  ? portalFamilyOf(user.role) === kind
  : (kind === 'client' && roleMatches(user?.role, ['owner', 'admin', 'project_manager'])) || whenKnown((u) => can(u, module))(user)), element);

function AdminIndex() {
  const [first] = permittedAdminAreas(useSessionUser());
  return guarded(() => first !== undefined, <Navigate to={`/admin/${first}`} replace />);
}

function AdminArea() {
  const { area } = useParams();
  if (!Object.hasOwn(ADMIN_AREAS, area)) return <NotFound />;
  return guarded((user) => canAccessAdminArea(user, area), <AdminWorkspace />);
}

function ApiSessionRedirect() {
  const { logout } = useAuth();
  useSessionRefresh();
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
          <Route path="dashboard" element={page('/dashboard', <Dashboard />)} />
          <Route path="consultant-portal" element={portal('consultant', 'consultant', <PortalDashboard kind="consultant" />)} />
          <Route path="client-portal" element={portal('client', 'client-portal', <PortalDashboard kind="client" />)} />
          <Route path="subcontractor-portal" element={portal('subcontractor', 'portal', <PortalDashboard kind="subcontractor" />)} />
          <Route path="supplier-portal" element={portal('supplier', 'portal', <PortalDashboard kind="supplier" />)} />
          <Route path="inventory" element={page('/inventory', <Items />)} />
          <Route path="procurement/comparison" element={page('/procurement/comparison', <ProcurementReview />)} />
          <Route path="suppliers" element={page('/suppliers', <Suppliers />)} />
          <Route path="clients" element={page('/clients', <Clients />)} />
          <Route path="legal" element={page('/legal', <Legal />)} />
          <Route path="approvals" element={page('/approvals', <Approvals />)} />
          <Route path="my-actions" element={page('/my-actions', <MyActions />)} />
          <Route path="expenses" element={page('/expenses', <Expenses />)} />
          <Route path="invoices" element={page('/invoices', <Invoices />)} />
          <Route path="cash-flow" element={page('/cash-flow', <CashFlow />)} />
          <Route path="deliveries" element={page('/deliveries', <Deliveries />)} />
          <Route path="reservations" element={page('/reservations', <Reservations />)} />
          <Route path="notification-preferences" element={page('/notification-preferences', <NotificationPreferences />)} />
          <Route path="assets" element={page('/assets', <Assets />)} />
          <Route path="hr" element={page('/hr', <HR />)} />
          <Route path="hr/payroll" element={page('/hr/payroll', <Payroll />)} />
          <Route path="projects" element={page('/projects', <Projects />)} />
          {/* Phase 5: the 11-step creation wizard. Declared before the :id
              route so "new" is never read as a project id. */}
          <Route path="projects/new" element={guarded((user) => isInternal(user) && whenKnown((u) => can(u, 'projects', 'create'))(user), <ProjectWizard />)} />
          {/* Project page: tabbed shell (six groups, utils/projectNav.js); sub-page URLs are unchanged. */}
          <Route path="projects/:id" element={<ProjectShell />}>
            <Route index element={projectPage('', <ProjectDetail />)} />
            <Route path="boq" element={projectPage('boq', <BOQ />)} />
            <Route path="work-orders" element={projectPage('work-orders', <WorkOrders />)} />
            <Route path="site" element={projectPage('site', <SiteManagement />)} />
            <Route path="site-workspace" element={projectPage('site-workspace', <SiteWorkspace />)} />
            <Route path="operations" element={projectPage('operations', <ProjectOperations />)} />
            <Route path="locations" element={projectPage('locations', <LocationDashboard />)} />
            <Route path="qhse" element={projectPage('qhse', <QHSE />)} />
            <Route path="hse" element={projectPage('hse', <HSE />)} />
            <Route path="schedule" element={projectPage('schedule', <Schedule />)} />
            <Route path="reports" element={projectPage('reports', <Reports />)} />
            <Route path="handover" element={projectPage('handover', <Handover />)} />
            <Route path="documents" element={projectPage('documents', <ProjectDocuments />)} />
            <Route path="units" element={projectPage('units', <UnitsSales />)} />
          </Route>
          <Route path="settings" element={page('/settings', <Settings />)} />
          <Route path="admin" element={<AdminIndex />} />
          <Route path="admin/:area" element={<AdminArea />} />
          {/* Every role, portal users included: reached from the sidebar footer. */}
          <Route path="account/password" element={<ChangePassword />} />
          {/* Phase 27 — Agent Activity (owner/admin; backend enforces) */}
          <Route path="agent-activity" element={page('/agent-activity', <AgentActivity />)} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
