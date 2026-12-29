import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import Layout from './components/layout/Layout';
import { mainMenuItems } from './components/layout/Sidebar';
import { portalFamilyOf, portalLandingPath } from './utils/portalFamily';
import { can, canOpenPage, isMenuItemVisible } from './utils/access';
import { canOpenProjectPage } from './utils/projectNav';
import { NotFound, RequireAccess, whenKnown } from './components/common/AccessPages';
import Login from './pages/Login';
import ProjectShell from './components/project/ProjectShell';
import AdminWorkspace, { ADMIN_AREAS, canAccessAdminArea, permittedAdminAreas } from './pages/AdminWorkspace';
import lazyPage from './utils/lazyPage';
import { authService } from './services/api';
import { useAuth, useSessionUser } from './store/AuthContext';
import { useSessionRefresh } from './store/useSessionRefresh';
import './styles/index.css';
import './styles/portal.css';
import './styles/shell.css';

// Each page's code loads when it is first opened (administration comes with the menu, which reads its area list).
const Dashboard = lazyPage(() => import('./pages/Dashboard'));
const Items = lazyPage(() => import('./pages/Items'));
const Suppliers = lazyPage(() => import('./pages/Suppliers'));
const Clients = lazyPage(() => import('./pages/Clients'));
const Legal = lazyPage(() => import('./pages/Legal'));
const MyActions = lazyPage(() => import('./pages/MyActions'));
const LocationDashboard = lazyPage(() => import('./pages/LocationDashboard'));
const QuantityReview = lazyPage(() => import('./pages/QuantityReview'));
const Expenses = lazyPage(() => import('./pages/Expenses'));
const Invoices = lazyPage(() => import('./pages/Invoices'));
const CashFlow = lazyPage(() => import('./pages/CashFlow'));
const Reservations = lazyPage(() => import('./pages/Reservations'));
const Warehouses = lazyPage(() => import('./pages/Warehouses'));
const Deliveries = lazyPage(() => import('./pages/Deliveries'));
const StockDocuments = lazyPage(() => import('./pages/StockDocuments'));
const CompanyRecords = lazyPage(() => import('./pages/CompanyRecords'));
const NotificationPreferences = lazyPage(() => import('./pages/NotificationPreferences'));
const Assets = lazyPage(() => import('./pages/Assets'));
const HR = lazyPage(() => import('./pages/HR'));
const Payroll = lazyPage(() => import('./pages/Payroll'));
const Projects = lazyPage(() => import('./pages/Projects'));
const ProjectWizard = lazyPage(() => import('./pages/ProjectWizard'));
const ProjectDetail = lazyPage(() => import('./pages/ProjectDetail'));
const BOQ = lazyPage(() => import('./pages/BOQ'));
const WorkOrders = lazyPage(() => import('./pages/WorkOrders'));
const SiteManagement = lazyPage(() => import('./pages/SiteManagement'));
const QHSE = lazyPage(() => import('./pages/QHSE'));
const HSE = lazyPage(() => import('./pages/HSE'));
const Schedule = lazyPage(() => import('./pages/Schedule'));
const Reports = lazyPage(() => import('./pages/Reports'));
const Handover = lazyPage(() => import('./pages/Handover'));
const ProjectDocuments = lazyPage(() => import('./pages/ProjectDocuments'));
const UnitsSales = lazyPage(() => import('./pages/UnitsSales'));
const PortalDashboard = lazyPage(() => import('./pages/PortalDashboard'));
const ProcurementReview = lazyPage(() => import('./pages/ProcurementReview'));
const AgentActivity = lazyPage(() => import('./pages/AgentActivity'));
const ProjectOperations = lazyPage(() => import('./pages/ProjectOperations'));
const Settings = lazyPage(() => import('./pages/Settings'));
const ChangePassword = lazyPage(() => import('./pages/ChangePassword'));

// The daily report works without a connection, so its screen is fetched while there still is one.
function OfflinePages() {
  const mayReport = can(useSessionUser(), 'site');
  useEffect(() => {
    if (!mayReport) return undefined;
    const timer = setTimeout(() => SiteManagement.preload(), 3000);
    return () => clearTimeout(timer);
  }, [mayReport]);
  return null;
}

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
// A portal belongs to its own family. Internal users reach one through its grant, the same one its API asks for.
const portal = (kind, module, element) => guarded((user) => (portalFamilyOf(user?.role)
  ? portalFamilyOf(user.role) === kind
  : whenKnown((u) => can(u, module))(user)), element);

function ApprovalsRedirect() {
  const params = new URLSearchParams(useLocation().search);
  params.set('tab', 'approvals');
  return <Navigate to={`/my-actions?${params}`} replace />;
}

// The day's site summary is the first section of the Site page.
function SiteWorkspaceRedirect() {
  const { id } = useParams();
  return <Navigate to={`/projects/${id}/site?tab=today`} replace />;
}

// The stock documents left the administration; old links keep their filters, and ?type= names the tab.
const STOCK_DOCUMENTS = 'inventory-documents';
function StockDocumentsRedirect() {
  const params = new URLSearchParams(useLocation().search);
  if (params.has('type') && !params.has('tab')) params.set('tab', params.get('type'));
  params.delete('type');
  const query = params.toString();
  return <Navigate to={`/inventory/documents${query ? `?${query}` : ''}`} replace />;
}

function AdminIndex() {
  // Stock documents have their own page; the administration opens on an area that is still here, when there is one.
  const areas = permittedAdminAreas(useSessionUser());
  const first = areas.find((area) => area !== STOCK_DOCUMENTS) || areas[0];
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
      <OfflinePages />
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
          <Route path="inventory/documents" element={guarded((user) => canAccessAdminArea(user, STOCK_DOCUMENTS), <StockDocuments />)} />
          <Route path="procurement/comparison" element={page('/procurement/comparison', <ProcurementReview />)} />
          <Route path="suppliers" element={page('/suppliers', <Suppliers />)} />
          <Route path="clients" element={page('/clients', <Clients />)} />
          <Route path="legal" element={page('/legal', <Legal />)} />
          {/* Approvals are a tab of My Work; old links and bookmarks still arrive. */}
          <Route path="approvals" element={<ApprovalsRedirect />} />
          <Route path="my-actions" element={page('/my-actions', <MyActions />)} />
          <Route path="expenses" element={page('/expenses', <Expenses />)} />
          <Route path="invoices" element={page('/invoices', <Invoices />)} />
          <Route path="cash-flow" element={page('/cash-flow', <CashFlow />)} />
          <Route path="deliveries" element={page('/deliveries', <Deliveries />)} />
          <Route path="warehouses" element={page('/warehouses', <Warehouses />)} />
          <Route path="reservations" element={page('/reservations', <Reservations />)} />
          <Route path="notification-preferences" element={page('/notification-preferences', <NotificationPreferences />)} />
          <Route path="assets" element={page('/assets', <Assets />)} />
          <Route path="hr" element={page('/hr', <HR />)} />
          <Route path="hr/payroll" element={page('/hr/payroll', <Payroll />)} />
          <Route path="projects" element={page('/projects', <Projects />)} />
          {/* Phase 5: the 11-step creation wizard. Declared before the :id
              route so "new" is never read as a project id. */}
          <Route path="projects/new" element={guarded((user) => isInternal(user) && whenKnown((u) => can(u, 'projects', 'create'))(user), <ProjectWizard />)} />
          {/* Project page: header and two rows of navigation (utils/projectNav.js); sub-page URLs are unchanged. */}
          <Route path="projects/:id" element={<ProjectShell />}>
            <Route index element={projectPage('', <ProjectDetail />)} />
            <Route path="boq" element={projectPage('boq', <BOQ />)} />
            <Route path="work-orders" element={projectPage('work-orders', <WorkOrders />)} />
            <Route path="site" element={projectPage('site', <SiteManagement />)} />
            <Route path="quantities" element={projectPage('quantities', <QuantityReview />)} />
            <Route path="site-workspace" element={projectPage('site-workspace', <SiteWorkspaceRedirect />)} />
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
          <Route path="company" element={guarded((user) => canAccessAdminArea(user, 'company'), <CompanyRecords />)} />
          <Route path="settings" element={page('/settings', <Settings />)} />
          <Route path="admin" element={<AdminIndex />} />
          <Route path={`admin/${STOCK_DOCUMENTS}`} element={<StockDocumentsRedirect />} />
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
