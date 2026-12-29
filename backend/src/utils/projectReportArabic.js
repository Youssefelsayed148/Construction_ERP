// The project report in Arabic, for its PDF. The same words as the Reports screen (frontend/src/locales/ar/reports.json and
// enums.json), kept here because the server image does not carry the frontend; project-report-pdf.pg.test.js compares them.
'use strict';

const SECTIONS = {
  executive_summary: 'الملخص التنفيذي',
  progress: 'الإنجاز',
  schedule: 'الجدول الزمني',
  milestones: 'المراحل الرئيسية',
  manpower: 'القوى العاملة اليوم',
  equipment: 'المعدات في الموقع',
  quantities: 'الكميات المعتمدة',
  procurement: 'المشتريات',
  materials: 'فحص المواد',
  quality: 'الجودة',
  safety: 'السلامة',
  rfis: 'طلبات المعلومات',
  submittals: 'التقديمات',
  consultant_observations: 'ملاحظات الاستشاري',
  variations: 'التغييرات',
  financial_status: 'الوضع المالي',
  photos: 'الصور',
  key_risks: 'المخاطر الرئيسية',
  actions: 'المهام المفتوحة',
};

const LINES = {
  status: 'الحالة: {status}',
  progress: 'نسبة الإنجاز: {percent}%',
  contractValue: 'قيمة العقد: {value}',
  activities: 'الأنشطة: {total}، المكتملة: {completed}',
  averageProgress: 'متوسط الإنجاز: {percent}%',
  delayedActivities: 'الأنشطة المتأخرة: {count}',
  criticalOpen: 'الأنشطة الحرجة المفتوحة: {count}',
  milestones: 'الإجمالي: {total}، المتحققة: {achieved}، المتأخرة: {late}',
  present: 'الحاضرون والمتأخرون: {count}',
  activeAssignments: 'المعدات المخصصة حالياً: {count}',
  measurements: 'القياسات: {count}، إجمالي الكمية: {quantity}',
  prs: 'طلبات الشراء: {total} (المفتوحة {open})',
  pos: 'أوامر الشراء: {total} (الصادرة {issued})',
  mirs: 'طلبات فحص المواد: {total}، المعلقة: {pending}',
  wirs: 'طلبات فحص الأعمال: {total} (المفتوحة {open})',
  tests: 'الاختبارات: {total}، الراسبة: {failed}',
  ncrsOpen: 'تقارير عدم المطابقة المفتوحة: {count}',
  openIncidents: 'الحوادث المفتوحة: {count}',
  ltis: 'الإصابات المضيعة للوقت: {count}',
  activePermits: 'التصاريح السارية: {count}',
  openOfTotal: 'المفتوحة: {open} / {total}',
  underReview: 'قيد المراجعة: {open} / {total}',
  countValue: 'العدد: {count}، القيمة: {value}',
  count: 'العدد: {count}',
  invoiced: 'المفوتر: {value}',
  collected: 'المحصل: {value}',
  expenses: 'المصروفات: {value}',
  totalPhotos: 'إجمالي الصور: {count}',
  lateMilestones: 'المعالم المتأخرة: {count}',
};

const PROJECT_STATUS = {
  planning: 'تخطيط',
  active: 'نشط',
  on_hold: 'معلق',
  completed: 'مكتمل',
  closed: 'مغلق',
};

const numbers = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 3 });
const localized = (value) => (value !== '' && value != null && Number.isFinite(Number(value)) ? numbers.format(Number(value)) : String(value));

function lineText({ key, params }) {
  const values = key === 'status' ? { status: PROJECT_STATUS[params.status] || params.status } : params;
  return LINES[key].replace(/\{(\w+)\}/g, (match, name) => localized(values[name]));
}

// The specification utils/procurementPdf.js renders; `sections` as autoProjectReport returns them.
function arabicProjectReport({ sections, projectName, userName, date }) {
  return {
    locale: 'ar',
    docType: `تقرير المشروع — ${projectName}`,
    number: `PR-${date.toISOString().slice(0, 10)}`,
    date,
    meta: [['المشروع', projectName], ['أُعد لصالح', userName], ['عدد الأقسام', numbers.format(sections.length)]],
    columns: ['القسم', 'أهم الأرقام'],
    // Not the middle dot of the English report: it reads as the Arabic zero.
    rows: sections.map((section) => [SECTIONS[section.key], section.items.slice(0, 4).map(lineText).join(' | ') || '-']),
  };
}

module.exports = { arabicProjectReport, SECTIONS, LINES, PROJECT_STATUS };
