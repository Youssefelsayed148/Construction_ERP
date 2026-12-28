// The three or four things each role does most, shown on top of My Work. A shortcut appears only when the user holds the
// grants of its action and its screen passes the route guard, so this file never widens anything.
import {
  AlertTriangle, Banknote, BookOpen, Boxes, Building2, CalendarClock, CalendarRange, ClipboardCheck, ClipboardList,
  Coins, FileText, Flame, FlaskConical, HardHat, KeyRound, MapPin, MessageSquareWarning, PackageCheck, PackageMinus, PackageOpen,
  Plus, Receipt, Scale, ShieldAlert, TrendingUp, Truck, UserCheck, Users, Wallet, Wrench,
} from 'lucide-react';
import { mainMenuItems } from '../../components/layout/Sidebar';
import { can, canOpenPage, grantsKnown } from '../../utils/access';
import { canOpenProjectPage, hasProjectPermission } from '../../utils/projectNav';
import { portalFamilyOf } from '../../utils/portalFamily';
import { CANONICAL_FOR } from '../../utils/roles';
import { canAccessAdminArea } from '../AdminWorkspace';

// needs: the grants of the action itself. One target each: `page` (a menu page), `project` (a page inside a project),
// or `admin` (an administration area; with `perProject` it opens for one project). `path` replaces the address, not the guard.
export const SHORTCUTS = {
  myApprovals: { icon: ClipboardCheck, needs: ['approvals:view'], page: '/my-actions', query: 'tab=approvals' },
  projectsAtRisk: { icon: AlertTriangle, needs: ['dashboard:view', 'projects:view'], page: '/dashboard' },
  projects: { icon: Building2, needs: ['projects:view'], page: '/projects' },
  newProject: { icon: Plus, needs: ['projects:create'], page: '/projects', path: '/projects/new' },

  dailyReport: { icon: ClipboardList, needs: ['site:create'], project: 'site', query: 'tab=reports' },
  siteInstruction: { icon: HardHat, needs: ['site:create'], project: 'site', query: 'tab=instructions' },
  requestInspection: { icon: ClipboardCheck, needs: ['qhse:create'], project: 'qhse', query: 'tab=wirs' },
  raiseNcr: { icon: MessageSquareWarning, needs: ['qhse:create'], project: 'qhse', query: 'tab=ncrs' },
  qualityTest: { icon: FlaskConical, needs: ['qhse:create'], project: 'qhse', query: 'tab=tests' },
  reportIncident: { icon: ShieldAlert, needs: ['hse:create'], project: 'hse', query: 'tab=incidents' },
  nearMiss: { icon: AlertTriangle, needs: ['hse:create'], project: 'hse', query: 'tab=nearmisses' },
  workPermit: { icon: Flame, needs: ['hse:create'], project: 'hse', query: 'tab=permits' },
  workOrders: { icon: Wrench, needs: ['work-orders:view'], project: 'work-orders' },
  schedule: { icon: CalendarRange, needs: ['schedule:view'], project: 'schedule' },
  boq: { icon: BookOpen, needs: ['boq:view'], project: 'boq' },
  locations: { icon: MapPin, needs: ['locations:view'], project: 'locations' },
  addDocument: { icon: FileText, needs: ['docs:create'], project: 'documents' },
  projectReports: { icon: TrendingUp, needs: ['reports:view'], project: 'reports' },
  units: { icon: KeyRound, needs: ['sales:view'], project: 'units' },
  handover: { icon: KeyRound, needs: ['handover:view'], project: 'handover' },
  variations: { icon: Scale, needs: ['commercial:create'], admin: 'variations', perProject: true },

  receiveDelivery: { icon: PackageCheck, needs: ['procurement:receive'], page: '/deliveries' },
  issueMaterial: { icon: PackageMinus, needs: ['inventory:create'], admin: 'inventory-documents', path: '/inventory/documents', query: 'tab=issues&new=1' },
  returnMaterial: { icon: PackageOpen, needs: ['inventory:create'], admin: 'inventory-documents', path: '/inventory/documents', query: 'tab=returns&new=1' },
  reserveStock: { icon: Boxes, needs: ['warehouses:create'], page: '/reservations' },
  inventory: { icon: Boxes, needs: ['inventory:view', 'items:view'], page: '/inventory' },
  comparePrices: { icon: Scale, needs: ['procurement:see_supplier_value'], page: '/procurement/comparison' },
  suppliers: { icon: Truck, needs: ['suppliers:view'], page: '/suppliers' },

  recordPayment: { icon: Banknote, needs: ['invoices:view', 'payments:create'], page: '/invoices' },
  overdueInvoices: { icon: CalendarClock, needs: ['invoices:view'], page: '/invoices', query: 'status=overdue' },
  createInvoice: { icon: Receipt, needs: ['invoices:create'], page: '/invoices' },
  addExpense: { icon: Coins, needs: ['expenses:create'], page: '/expenses' },
  cashFlow: { icon: TrendingUp, needs: ['finance-ledger:view'], page: '/cash-flow' },

  attendance: { icon: UserCheck, needs: ['hr:create'], page: '/hr', query: 'tab=attendance' },
  employees: { icon: Users, needs: ['hr:view'], page: '/hr' },
  preparePayroll: { icon: Wallet, needs: ['payroll:create'], page: '/hr/payroll' },
  addClient: { icon: Users, needs: ['clients:create'], page: '/clients' },
  legalDocument: { icon: FileText, needs: ['legal:create'], page: '/legal' },
  planMaintenance: { icon: CalendarClock, needs: ['maintenance:create'], admin: 'maintenance' },
  equipment: { icon: Wrench, needs: ['assets:view'], page: '/assets' },
};

export const ROLE_SHORTCUTS = {
  owner_ceo: ['myApprovals', 'projectsAtRisk', 'cashFlow', 'overdueInvoices'],
  coo: ['myApprovals', 'projectsAtRisk', 'newProject', 'overdueInvoices'],
  projects_director: ['projectsAtRisk', 'myApprovals', 'schedule', 'newProject'],
  project_manager: ['myApprovals', 'projectsAtRisk', 'dailyReport', 'schedule'],
  construction_manager: ['dailyReport', 'workOrders', 'requestInspection', 'receiveDelivery'],
  site_manager: ['dailyReport', 'siteInstruction', 'requestInspection', 'reportIncident'],
  site_engineer: ['dailyReport', 'requestInspection', 'reportIncident', 'workOrders'],
  planning_engineer: ['schedule', 'locations', 'boq', 'projectReports'],
  technical_office_engineer: ['addDocument', 'boq', 'locations'],
  quantity_surveyor: ['boq', 'variations', 'comparePrices', 'myApprovals'],
  commercial_manager: ['myApprovals', 'variations', 'createInvoice', 'cashFlow'],
  contracts_manager: ['myApprovals', 'legalDocument', 'variations'],
  procurement_manager: ['myApprovals', 'comparePrices', 'receiveDelivery', 'suppliers'],
  procurement_officer: ['comparePrices', 'receiveDelivery', 'suppliers', 'inventory'],
  storekeeper: ['receiveDelivery', 'issueMaterial', 'returnMaterial', 'reserveStock'],
  finance_manager: ['myApprovals', 'recordPayment', 'overdueInvoices', 'cashFlow'],
  accountant_ap: ['recordPayment', 'overdueInvoices', 'addExpense', 'cashFlow'],
  accountant_ar: ['createInvoice', 'recordPayment', 'overdueInvoices', 'cashFlow'],
  qa_qc_manager: ['requestInspection', 'raiseNcr', 'qualityTest', 'handover'],
  hse_manager: ['workPermit', 'reportIncident', 'nearMiss', 'projectReports'],
  document_controller: ['addDocument', 'projects'],
  equipment_manager: ['planMaintenance', 'equipment', 'myApprovals', 'inventory'],
  hr_manager: ['attendance', 'preparePayroll', 'employees'],
  business_development: ['addClient', 'units', 'projects'],
  viewer: ['projects'],
};

// Any other role: the first of these that its grants allow.
export const DEFAULT_SHORTCUTS = ['myApprovals', 'dailyReport', 'receiveDelivery', 'recordPayment', 'reportIncident', 'comparePrices', 'addDocument', 'projects'];
export const MAX_SHORTCUTS = 4;

export const needsProject = (shortcut) => Boolean(shortcut.project || shortcut.perProject);

export function shortcutPath(shortcut, projectId) {
  const params = new URLSearchParams(shortcut.query);
  if (shortcut.perProject) params.set('project_id', projectId);
  const query = params.toString();
  const path = shortcut.project ? `/projects/${projectId}/${shortcut.project}`
    : shortcut.path || (shortcut.admin ? `/admin/${shortcut.admin}` : shortcut.page);
  return query ? `${path}?${query}` : path;
}

const needsOf = (shortcut) => shortcut.needs.map((need) => need.split(':'));

// The projects in which this user may do it (grants can be limited to a project).
export const allowedInProject = (user, shortcut, projectId) => needsOf(shortcut).every(([module, action]) => hasProjectPermission(user, module, action, projectId))
  && (shortcut.project ? canOpenProjectPage(user, projectId, shortcut.project) : canAccessAdminArea(user, shortcut.admin));

export function isShortcutAllowed(user, shortcut) {
  if (!grantsKnown(user) || portalFamilyOf(user.role)) return false;
  if (!needsOf(shortcut).every(([module, action]) => can(user, module, action))) return false;
  if (needsProject(shortcut)) {
    // The project list itself needs projects:view. Project 0 stands for "any project" and matches company-wide grants only.
    const projects = new Set(user.policy_permissions.map((grant) => Number(grant.project_id ?? 0)));
    return can(user, 'projects') && [...projects].some((id) => allowedInProject(user, shortcut, id));
  }
  if (shortcut.admin) return canAccessAdminArea(user, shortcut.admin);
  return canOpenPage(user, mainMenuItems.find((item) => item.path === shortcut.page));
}

export function shortcutsFor(user) {
  const role = user?.role;
  const allowed = (keys) => keys.filter((key) => isShortcutAllowed(user, SHORTCUTS[key])).slice(0, MAX_SHORTCUTS)
    .map((key) => ({ key, ...SHORTCUTS[key] }));
  // A replaced role key (engineer) works like the role that took its place (site_engineer).
  const own = allowed(ROLE_SHORTCUTS[role] || ROLE_SHORTCUTS[CANONICAL_FOR[role]?.[0]] || []);
  return own.length ? own : allowed(DEFAULT_SHORTCUTS);
}
