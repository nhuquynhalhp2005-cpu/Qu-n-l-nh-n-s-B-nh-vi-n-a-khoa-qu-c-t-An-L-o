import type {
  AttendanceLockState,
  AttendanceStatus,
  CandidateStage,
  ContractStatus,
  ContractType,
  DepartmentCategory,
  EmploymentStatus,
  HrRole,
  LeaveStatus,
  LeaveType,
  ModuleCode,
  PayrollStatus,
  PermissionAction,
  PermissionScope,
  RolePermissionEntry,
  ShiftStatus,
  ShiftType,
  StaffGroup,
  TrainingCourseFormat,
  TrainingCourseStatus,
  TrainingEnrollmentStatus,
} from '../types/hr';

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Math.round(amount || 0));
}

export function formatTimestamp(ts?: string | null): string {
  if (!ts) return '—';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return String(ts);
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDateOnly(dateStr?: string): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function daysUntil(dateStr?: string): number {
  if (!dateStr) return 9999;
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return 9999;
  return Math.ceil((target.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export function generateCode(prefix: string): string {
  const now = new Date();
  const y = String(now.getFullYear()).slice(-2);
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export function exportCsvUtf8(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function hasPerm(
  permissions: RolePermissionEntry[],
  role: HrRole,
  module: ModuleCode,
  action: PermissionAction
): boolean {
  const entry = permissions.find((p) => p.role === role && p.module === module);
  if (!entry || entry.scope === 'none') return false;
  return entry.actions.includes(action);
}

export function getPermScope(
  permissions: RolePermissionEntry[],
  role: HrRole,
  module: ModuleCode
): PermissionScope {
  const entry = permissions.find((p) => p.role === role && p.module === module);
  return entry?.scope || 'none';
}

export function canRoleViewCccd(role: HrRole): boolean {
  return role === 'super_admin' || role === 'hr_manager' || role === 'hr_staff' || role === 'accountant';
}

export function canRoleViewSalary(role: HrRole, showSalaryToHr = true): boolean {
  if (role === 'super_admin' || role === 'accountant') return true;
  if (role === 'hr_manager' || role === 'hr_staff') return showSalaryToHr !== false;
  return false;
}

export function getDefaultNavForRole(role: HrRole): 'dashboard' | 'employees' | 'payroll' {
  if (role === 'employee') return 'employees';
  if (role === 'accountant') return 'payroll';
  return 'dashboard';
}

export const ALL_HR_ROLES: HrRole[] = [
  'super_admin',
  'director',
  'hr_manager',
  'hr_staff',
  'dept_head',
  'accountant',
  'employee',
];

export const HR_ROLE_LABELS: Record<HrRole, string> = {
  super_admin: 'Quản trị viên Hệ thống (Super Admin)',
  director: 'Ban Giám đốc Bệnh viện',
  hr_manager: 'Trưởng phòng Nhân sự',
  hr_staff: 'Nhân viên Phòng Nhân sự',
  dept_head: 'Trưởng khoa / Trưởng phòng ban',
  accountant: 'Nhân viên Kế toán / Tiền lương',
  employee: 'Nhân viên Bệnh viện',
};

export const HR_ROLE_SHORT: Record<HrRole, string> = {
  super_admin: 'Super Admin',
  director: 'Ban Giám đốc',
  hr_manager: 'Trưởng phòng NS',
  hr_staff: 'Nhân viên NS',
  dept_head: 'Trưởng khoa/phòng',
  accountant: 'Kế toán Lương',
  employee: 'Nhân viên BV',
};

export const MODULE_LABELS: Record<ModuleCode, string> = {
  dashboard: 'Dashboard Tổng quan',
  employees: 'Hồ sơ nhân viên',
  departments: 'Khoa và phòng ban',
  positions: 'Chức vụ & Vị trí',
  contracts: 'Hợp đồng lao động',
  attendance: 'Chấm công',
  shifts: 'Lịch trực 24/24',
  leaves: 'Nghỉ phép & Chế độ',
  payroll: 'Tiền lương & Phụ cấp',
  recruitment: 'Tuyển dụng Y tế',
  training: 'Đào tạo & CCHN',
  evaluations: 'Đánh giá nhân viên',
  rewards_discipline: 'Khen thưởng & Kỷ luật',
  transfers_resignations: 'Điều chuyển & Nghỉ việc',
  notifications: 'Thông báo & Hỗ trợ',
  reports: 'Báo cáo thống kê',
  accounts: 'Quản lý tài khoản',
  audit_logs: 'Nhật ký hệ thống',
};

export const SCOPE_LABELS: Record<PermissionScope, string> = {
  all: 'Toàn bệnh viện',
  dept: 'Thuộc khoa/phòng',
  self: 'Chỉ cá nhân',
  payroll_scope: 'Phạm vi tiền lương',
  none: 'Không truy cập',
};

export const ACTION_LABELS: Record<PermissionAction, string> = {
  view: 'Xem',
  create: 'Thêm',
  update: 'Sửa',
  delete: 'Xóa',
  approve: 'Duyệt',
  reject: 'Từ chối',
  export: 'Xuất file',
  print: 'In',
};

export const DEPT_CATEGORY_LABELS: Record<DepartmentCategory, string> = {
  clinical: 'Khoa Lâm sàng',
  paraclinical_support: 'Khoa Cận lâm sàng / Hỗ trợ',
  admin_hr: 'Phòng Chức năng / Điều hành',
};

export const CONTRACT_LABELS: Record<ContractType, string> = {
  permanent: 'Không xác định thời hạn',
  fixed_term: 'Hợp đồng có thời hạn',
  probation: 'Thử việc / Tập sự',
  collaborator: 'Chuyên gia / Cộng tác',
};

export const CONTRACT_STATUS_MAP: Record<ContractStatus, { label: string; colorClass: string }> = {
  draft: { label: 'Bản nháp', colorClass: 'text-slate-600' },
  active: { label: 'Đang hiệu lực', colorClass: 'text-emerald-700' },
  expiring_soon: { label: 'Sắp hết hạn', colorClass: 'text-amber-700' },
  expired: { label: 'Đã hết hạn', colorClass: 'text-red-700' },
  terminated: { label: 'Đã thanh lý', colorClass: 'text-slate-500' },
};

export const EMP_STATUS_MAP: Record<EmploymentStatus, { label: string; colorClass: string }> = {
  active: { label: 'Đang công tác', colorClass: 'text-emerald-700' },
  on_leave: { label: 'Đang nghỉ phép', colorClass: 'text-amber-700' },
  maternity: { label: 'Nghỉ thai sản', colorClass: 'text-blue-700' },
  suspended: { label: 'Tạm hoãn HĐ', colorClass: 'text-slate-600' },
  resigned: { label: 'Đã nghỉ việc', colorClass: 'text-red-700' },
};

export const SHIFT_TYPE_MAP: Record<ShiftType, { label: string; time: string; defaultAllowance: number }> = {
  morning: { label: 'Ca Sáng', time: '07:00 – 14:00', defaultAllowance: 0 },
  afternoon: { label: 'Ca Chiều', time: '14:00 – 21:00', defaultAllowance: 100000 },
  night_duty: { label: 'Ca Trực Đêm', time: '21:00 – 07:00', defaultAllowance: 350000 },
  on_call_24h: { label: 'Trực Thường trú 24/24', time: '07:00 – 07:00 (+1)', defaultAllowance: 600000 },
  training: { label: 'Lịch học CME / Tập huấn', time: 'Theo lịch khóa', defaultAllowance: 0 },
};

export const SHIFT_STATUS_MAP: Record<ShiftStatus, { label: string; colorClass: string }> = {
  scheduled: { label: 'Đã phân lịch', colorClass: 'text-blue-700' },
  checked_in: { label: 'Đang trong ca', colorClass: 'text-amber-700' },
  completed: { label: 'Đã hoàn thành', colorClass: 'text-emerald-700' },
  absent: { label: 'Vắng / Đổi ca', colorClass: 'text-red-700' },
};

export const ATTENDANCE_STATUS_MAP: Record<AttendanceStatus, { label: string; colorClass: string }> = {
  present: { label: 'Đủ công chuẩn', colorClass: 'text-emerald-700' },
  late: { label: 'Đi muộn', colorClass: 'text-amber-700' },
  early_leave: { label: 'Về sớm', colorClass: 'text-amber-700' },
  missing_punch: { label: 'Quên chấm công', colorClass: 'text-red-700' },
  leave: { label: 'Nghỉ có phép', colorClass: 'text-blue-700' },
  overtime: { label: 'Làm thêm giờ (OT)', colorClass: 'text-indigo-700' },
};

export const ATTENDANCE_LOCK_MAP: Record<AttendanceLockState, { label: string; colorClass: string }> = {
  open: { label: 'Đang mở', colorClass: 'text-slate-600' },
  dept_confirmed: { label: 'Trưởng khoa xác nhận', colorClass: 'text-blue-700' },
  hr_verified: { label: 'Phòng NS kiểm tra', colorClass: 'text-indigo-700' },
  locked_for_payroll: { label: 'Đã chốt tính lương', colorClass: 'text-emerald-700' },
};

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  annual: 'Nghỉ phép năm',
  sick: 'Nghỉ ốm (Có giấy xác nhận BHXH)',
  personal_paid: 'Nghỉ việc riêng hưởng lương',
  compensatory: 'Nghỉ bù sau ca trực',
  maternity: 'Nghỉ thai sản',
  unpaid: 'Nghỉ không lương',
  other: 'Nghỉ chế độ khác',
};

export const LEAVE_STATUS_MAP: Record<LeaveStatus, { label: string; colorClass: string }> = {
  pending_dept: { label: 'Chờ Trưởng khoa', colorClass: 'text-amber-700' },
  pending_hr: { label: 'Chờ Phòng Nhân sự', colorClass: 'text-blue-700' },
  pending_director: { label: 'Chờ Ban Giám đốc', colorClass: 'text-indigo-700' },
  need_supplement: { label: 'Yêu cầu bổ sung giấy tờ', colorClass: 'text-amber-800' },
  approved: { label: 'Đã phê duyệt', colorClass: 'text-emerald-700' },
  rejected: { label: 'Đã từ chối', colorClass: 'text-red-700' },
};

export const PAYROLL_STATUS_MAP: Record<PayrollStatus, { label: string; colorClass: string }> = {
  draft: { label: 'Bản nháp (Kế toán)', colorClass: 'text-slate-600' },
  pending_hr: { label: 'Chờ HR đối soát', colorClass: 'text-blue-700' },
  pending_director: { label: 'Chờ Giám đốc duyệt', colorClass: 'text-indigo-700' },
  approved: { label: 'Đã phê duyệt', colorClass: 'text-blue-800' },
  locked: { label: 'Đã khóa sổ', colorClass: 'text-emerald-700' },
  paid: { label: 'Đã chi trả', colorClass: 'text-emerald-700' },
};

export const CANDIDATE_STAGE_MAP: Record<CandidateStage, { label: string; colorClass: string }> = {
  applied: { label: 'Mới nộp hồ sơ', colorClass: 'text-slate-700' },
  screening: { label: 'Sơ loại bằng cấp', colorClass: 'text-blue-700' },
  interview: { label: 'Phỏng vấn chuyên môn', colorClass: 'text-amber-700' },
  offered: { label: 'Đã gửi thư mời', colorClass: 'text-indigo-700' },
  hired: { label: 'Đã tiếp nhận', colorClass: 'text-emerald-700' },
  rejected: { label: 'Không đạt', colorClass: 'text-red-700' },
};

export const STAFF_GROUP_LABELS: Record<StaffGroup, string> = {
  doctor: 'Bác sĩ',
  nurse: 'Điều dưỡng',
  technician: 'Kỹ thuật viên',
  pharmacist: 'Dược sĩ',
  midwife: 'Hộ sinh',
  admin_support: 'Hành chính - Hỗ trợ',
};

export const CLINICAL_STAFF_GROUPS: StaffGroup[] = [
  'doctor',
  'nurse',
  'technician',
  'pharmacist',
  'midwife',
];

export const TRAINING_FORMAT_LABELS: Record<TrainingCourseFormat, string> = {
  in_person: 'Trực tiếp',
  online: 'Online',
};

export const TRAINING_COURSE_STATUS_MAP: Record<
  TrainingCourseStatus,
  { label: string; colorClass: string }
> = {
  open: { label: 'Đang mở đăng ký', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  full: { label: 'Hết chỗ', colorClass: 'text-amber-700 bg-amber-50 border-amber-200' },
  closed: { label: 'Đã đóng', colorClass: 'text-slate-700 bg-slate-100 border-slate-200' },
  completed: { label: 'Đã kết thúc', colorClass: 'text-blue-700 bg-blue-50 border-blue-200' },
  cancelled: { label: 'Đã hủy', colorClass: 'text-red-700 bg-red-50 border-red-200' },
};

export const TRAINING_ENROLLMENT_STATUS_MAP: Record<
  TrainingEnrollmentStatus,
  { label: string; colorClass: string }
> = {
  pending_dept: { label: 'Chờ Trưởng khoa duyệt', colorClass: 'text-amber-700 bg-amber-50 border-amber-200' },
  pending_hr: { label: 'Chờ Phòng Nhân sự duyệt', colorClass: 'text-blue-700 bg-blue-50 border-blue-200' },
  approved: { label: 'Đã duyệt', colorClass: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  rejected: { label: 'Bị từ chối', colorClass: 'text-red-700 bg-red-50 border-red-200' },
  cancelled: { label: 'Đã hủy', colorClass: 'text-slate-600 bg-slate-100 border-slate-200' },
  in_progress: { label: 'Đang học', colorClass: 'text-indigo-700 bg-indigo-50 border-indigo-200' },
  completed: { label: 'Hoàn thành', colorClass: 'text-emerald-800 bg-emerald-100 border-emerald-300' },
};

export function isSafeExternalUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeTrainingCertUrl(url?: string): boolean {
  if (!url) return false;
  if (/^https?:\/\/[^\s<>"']+$/i.test(url.trim())) return true;
  return /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/i.test(
    url.trim()
  );
}
