import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import 'dotenv/config';
import ExcelJS from 'exceljs';
import express, { type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  getStore,
  resetHospitalDemoData,
  sanitizeAccount,
  saveStore,
  seedStarterAccounts,
  type StoredAccount,
} from './server/store';
import type {
  AttendanceAdjustment,
  CandidateStage,
  ContractRecord,
  ContractStatus,
  ContractType,
  DepartmentCategory,
  DisciplinaryRecord,
  DutyShift,
  EmployeeProfileEditChange,
  EmployeeProfileEditLog,
  EmployeeWorkHistoryItem,
  EmploymentStatus,
  EvaluationRecord,
  HospitalNotification,
  HrDepartment,
  HrEmployee,
  HrPosition,
  HrRole,
  LeaveRequest,
  LeaveType,
  LicenseStatus,
  MedicalLicense,
  ModuleCode,
  OnboardingExcelPreviewRow,
  OnboardingLicenseInput,
  OnboardingSubmitPayload,
  PayrollAdjustment,
  PayrollFormulaConfig,
  PayrollRecord,
  PayrollStatus,
  PermissionAction,
  PermissionScope,
  PositionType,
  RecruitmentCandidate,
  RecruitmentRequest,
  ResignationRequest,
  RewardRecord,
  RolePermissionEntry,
  ShiftStatus,
  ShiftType,
  StaffGroup,
  TrainingCourse,
  TrainingCourseFormat,
  TrainingCourseStatus,
  TrainingEnrollment,
  TrainingEnrollmentStatus,
  TransferRequest,
} from './src/types/hr';

const PORT = Number(process.env.PORT || 3000);
const COOKIE_NAME = 'anlao_hr_sid';
const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000;
const STARTER_NON_ADMIN_USERNAMES = [
  'giamdoc',
  'tp_nhansu',
  'nv_nhansu',
  'tk_noi',
  'ketoan',
  'nhanvien',
];

function generateTemporaryPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

const SESSION_SECRET =
  process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
    ? process.env.JWT_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface ActiveSession {
  sid: string;
  userId: string;
  sessionVersion: number;
  lastActivityAt: number;
  createdAt: number;
}

const activeSessions = new Map<string, ActiveSession>();

interface AuthedRequest extends Request {
  user?: StoredAccount;
  sessionId?: string;
}

const VALID_ROLES: HrRole[] = [
  'super_admin',
  'director',
  'hr_manager',
  'hr_staff',
  'dept_head',
  'accountant',
  'employee',
];

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor((24 * 60 * 60 * 1000) / 1000)}`,
  ];

  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const isHttps =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';

  const parts = [`${COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSignedSession(req: Request, res: Response, acc: StoredAccount): void {
  const sid = crypto.randomUUID();
  const now = Date.now();
  activeSessions.set(sid, {
    sid,
    userId: acc.id,
    sessionVersion: acc.sessionVersion,
    lastActivityAt: now,
    createdAt: now,
  });

  const token = jwt.sign(
    { sid, uid: acc.id, sv: acc.sessionVersion },
    SESSION_SECRET,
    { expiresIn: '24h' }
  );
  setSessionCookie(req, res, token);
}

function appendAudit(
  acc: StoredAccount,
  action: string,
  module: string,
  targetId?: string,
  details?: string,
  req?: Request,
  beforeSummary?: string,
  afterSummary?: string
): void {
  const store = getStore();
  store.auditLogs.unshift({
    id: `aud_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    actorUid: acc.id,
    actorName: acc.fullName,
    actorRole: acc.role,
    action: action.slice(0, 120),
    module: module.slice(0, 80),
    targetId,
    beforeSummary: beforeSummary?.slice(0, 300),
    afterSummary: afterSummary?.slice(0, 300),
    details: details?.slice(0, 500),
    ip: req ? getClientIp(req) : undefined,
    createdAt: new Date().toISOString(),
  });
  if (store.auditLogs.length > 800) store.auditLogs.length = 800;
  saveStore(store);
}

function appendApprovalHistory(params: {
  module: string;
  requestCode: string;
  targetSummary: string;
  stepLabel: string;
  decision: 'approved' | 'rejected' | 'need_supplement';
  actor: StoredAccount;
  comment?: string;
}): void {
  const store = getStore();
  store.approvalHistory.unshift({
    id: `aph_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    module: params.module,
    requestCode: params.requestCode,
    targetSummary: params.targetSummary,
    stepLabel: params.stepLabel,
    decision: params.decision,
    actorName: params.actor.fullName,
    actorRole: params.actor.role,
    comment: params.comment,
    actedAt: new Date().toISOString(),
  });
  if (store.approvalHistory.length > 500) store.approvalHistory.length = 500;
  saveStore(store);
}

function pushNotification(params: {
  title: string;
  content: string;
  scope: 'hospital' | 'department' | 'user';
  category: HospitalNotification['category'];
  createdBy: string;
  targetDepartment?: string;
  targetUserId?: string;
}): void {
  const store = getStore();
  store.notifications.unshift({
    id: `noti_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    title: params.title,
    content: params.content,
    scope: params.scope,
    targetDepartment: params.targetDepartment,
    targetUserId: params.targetUserId,
    category: params.category,
    readByUserIds: [],
    createdBy: params.createdBy,
    createdAt: new Date().toISOString(),
  });
  if (store.notifications.length > 300) store.notifications.length = 300;
  saveStore(store);
}

function appendLoginLog(params: {
  req: Request;
  usernameOrEmail: string;
  acc?: StoredAccount;
  success: boolean;
  reason: string;
}): void {
  const store = getStore();
  store.loginLogs.unshift({
    id: `lgn_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    usernameOrEmail: params.usernameOrEmail.slice(0, 120),
    userId: params.acc?.id,
    fullName: params.acc?.fullName,
    role: params.acc?.role,
    success: params.success,
    reason: params.reason.slice(0, 200),
    ip: getClientIp(params.req),
    userAgent: String(params.req.headers['user-agent'] || '').slice(0, 160),
    createdAt: new Date().toISOString(),
  });
  if (store.loginLogs.length > 500) store.loginLogs.length = 500;
  saveStore(store);
}

function csrfCheck(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;

  let originMatchesHost = false;
  if (origin && host) {
    try {
      originMatchesHost = new URL(origin).host === host;
    } catch {
      originMatchesHost = false;
    }
  }

  if (!hasCustomHeader && !originMatchesHost) {
    res.status(403).json({ error: 'Yêu cầu bị từ chối do thiếu xác thực nguồn gốc (CSRF).' });
    return;
  }
  next();
}

function requireAuth(
  options: { allowMustChangePassword?: boolean } = {}
): (req: AuthedRequest, res: Response, next: NextFunction) => void {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token || typeof token !== 'string') {
      res.status(401).json({ error: 'Vui lòng đăng nhập để tiếp tục.', code: 'UNAUTHENTICATED' });
      return;
    }

    let decoded: { sid?: string; uid?: string; sv?: number };
    try {
      decoded = jwt.verify(token, SESSION_SECRET) as { sid?: string; uid?: string; sv?: number };
    } catch {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.', code: 'INVALID_SESSION' });
      return;
    }

    if (!decoded.sid || !decoded.uid) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Phiên đăng nhập không hợp lệ.', code: 'INVALID_SESSION' });
      return;
    }

    const session = activeSessions.get(decoded.sid);
    if (!session) {
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Phiên làm việc đã kết thúc hoặc hết hạn.', code: 'SESSION_EXPIRED' });
      return;
    }

    const store = getStore();
    const idleMs = Math.max(5, store.systemConfig?.idleTimeoutMinutes || 15) * 60 * 1000;
    if (Date.now() - session.lastActivityAt > idleMs) {
      activeSessions.delete(decoded.sid);
      clearSessionCookie(req, res);
      res.status(401).json({
        error: 'Phiên làm việc đã tự động đăng xuất do không hoạt động.',
        code: 'IDLE_TIMEOUT',
      });
      return;
    }

    const acc = store.accounts.find((a) => a.id === decoded.uid);
    if (!acc || !acc.active) {
      activeSessions.delete(decoded.sid);
      clearSessionCookie(req, res);
      res.status(401).json({ error: 'Tài khoản không tồn tại hoặc đã bị khóa.', code: 'ACCOUNT_DISABLED' });
      return;
    }

    if (acc.sessionVersion !== session.sessionVersion || acc.sessionVersion !== decoded.sv) {
      activeSessions.delete(decoded.sid);
      clearSessionCookie(req, res);
      res.status(401).json({
        error: 'Thông tin bảo mật tài khoản đã thay đổi. Vui lòng đăng nhập lại.',
        code: 'SESSION_REVOKED',
      });
      return;
    }

    if (acc.mustChangePassword && !options.allowMustChangePassword) {
      res.status(403).json({
        error: 'Bạn cần đổi mật khẩu tạm trong lần đăng nhập đầu tiên trước khi truy cập dữ liệu.',
        code: 'MUST_CHANGE_PASSWORD',
      });
      return;
    }

    session.lastActivityAt = Date.now();
    req.user = acc;
    req.sessionId = decoded.sid;
    next();
  };
}

function getPermissionEntry(role: HrRole, module: ModuleCode): RolePermissionEntry | undefined {
  const store = getStore();
  return store.rolePermissions.find((p) => p.role === role && p.module === module);
}

function getScopeForUser(acc: StoredAccount, module: ModuleCode): PermissionScope {
  const entry = getPermissionEntry(acc.role, module);
  return entry?.scope || 'none';
}

function hasPermServer(acc: StoredAccount, module: ModuleCode, action: PermissionAction): boolean {
  const entry = getPermissionEntry(acc.role, module);
  if (!entry || entry.scope === 'none') return false;
  return entry.actions.includes(action);
}

function requirePerm(module: ModuleCode, action: PermissionAction) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    if (!hasPermServer(req.user, module, action)) {
      appendAudit(
        req.user,
        'ACCESS_DENIED (403)',
        module,
        req.path,
        `Cố thực hiện [${action}] trên phân hệ [${module}] vượt thẩm quyền (${req.user.role})`,
        req
      );
      res.status(403).json({
        error: `Bạn không có quyền [${action}] đối với phân hệ này (403 Forbidden).`,
      });
      return;
    }
    next();
  };
}

function getDeptSet(acc: StoredAccount): Set<string> {
  return new Set(acc.assignedDepartments || []);
}

function filterByScope<T extends { department?: string; employeeId?: string; id?: string }>(
  items: T[],
  acc: StoredAccount,
  scope: PermissionScope,
  matchEmployeeById = false
): T[] {
  if (scope === 'all' || scope === 'payroll_scope') return items;
  if (scope === 'dept') {
    const depts = getDeptSet(acc);
    return items.filter((item) => item.department && depts.has(item.department));
  }
  if (scope === 'self') {
    if (!acc.employeeId) return [];
    return items.filter((item) =>
      matchEmployeeById ? item.id === acc.employeeId : item.employeeId === acc.employeeId
    );
  }
  return [];
}

function isSelfApproval(acc: StoredAccount, targetEmployeeId?: string, createdBy?: string): boolean {
  if (acc.employeeId && targetEmployeeId && acc.employeeId === targetEmployeeId) return true;
  if (createdBy && createdBy === acc.id && acc.role === 'employee') return true;
  return false;
}

function isAdminOrHrRole(role: HrRole): boolean {
  return role === 'super_admin' || role === 'hr_manager' || role === 'hr_staff';
}

function canViewCccd(role: HrRole): boolean {
  return role === 'super_admin' || role === 'hr_manager' || role === 'hr_staff' || role === 'accountant';
}

function canViewSalary(store: ReturnType<typeof getStore>, role: HrRole): boolean {
  if (role === 'super_admin' || role === 'accountant') return true;
  if (role === 'hr_manager' || role === 'hr_staff') return store.systemConfig?.showSalaryToHr !== false;
  return false;
}

function maskCccd(cccd?: string): string | undefined {
  if (!cccd) return undefined;
  const trimmed = cccd.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= 4) return '****';
  return '*'.repeat(trimmed.length - 4) + trimmed.slice(-4);
}

function sanitizeEmployeeForViewer(
  store: ReturnType<typeof getStore>,
  acc: StoredAccount,
  emp: HrEmployee
): HrEmployee {
  const seeCccd = canViewCccd(acc.role);
  const seeSalary = canViewSalary(store, acc.role);

  if (acc.role === 'accountant') {
    return {
      id: emp.id,
      empCode: emp.empCode,
      fullName: emp.fullName,
      gender: emp.gender,
      dob: emp.dob,
      phone: emp.phone,
      email: emp.email,
      cccd: emp.cccd,
      department: emp.department,
      positionId: emp.positionId,
      positionName: emp.positionName,
      title: emp.title,
      degree: emp.degree,
      specialty: emp.specialty,
      staffGroup: emp.staffGroup,
      contractType: emp.contractType,
      joinDate: emp.joinDate,
      contractEndDate: emp.contractEndDate,
      baseSalary: emp.baseSalary,
      allowance: emp.allowance,
      salaryCoefficient: emp.salaryCoefficient,
      status: emp.status,
      createdBy: emp.createdBy,
      createdAt: emp.createdAt,
      updatedAt: emp.updatedAt,
    };
  }

  return {
    ...emp,
    cccd: seeCccd ? emp.cccd : maskCccd(emp.cccd),
    baseSalary: seeSalary ? emp.baseSalary : 0,
    allowance: seeSalary ? emp.allowance : 0,
    salaryCoefficient: seeSalary ? emp.salaryCoefficient : undefined,
  };
}

function isValidVnPhone(value: string): boolean {
  return /^0\d{9}$/.test(value.trim());
}

function isValidEmail(value: string): boolean {
  const clean = value.trim();
  return clean.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

function isValidCccd(value: string): boolean {
  return /^\d{12}$/.test(value.trim());
}

function isSafeAttachmentDataUrl(value?: string): boolean {
  if (!value) return true;
  if (value.length > 2_400_000) return false;
  if (/^https:\/\/[^\s<>"']+$/i.test(value) && value.length <= 1024) return true;
  if (
    /^data:(application\/pdf|image\/(png|jpeg|jpg|webp)|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,[A-Za-z0-9+/=]+$/i.test(
      value
    )
  ) {
    return true;
  }
  return false;
}

function isSafeHttpUrl(value?: string): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length > 1024) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSafeTrainingCertDataUrl(value?: string): boolean {
  if (!value) return true;
  if (value.length > 2_400_000) return false;
  if (/^https?:\/\/[^\s<>"']+$/i.test(value) && value.length <= 1024) return true;
  return /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,[A-Za-z0-9+/=]+$/i.test(
    value
  );
}

function parseTimeMinutes(hhmm: string, fallback = 480): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return fallback;
  const h = Math.min(23, Math.max(0, Number(m[1])));
  const min = Math.min(59, Math.max(0, Number(m[2])));
  return h * 60 + min;
}

function addDaysToIsoDate(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function enumerateDates(startDate: string, endDate: string, maxDays = 30): string[] {
  const s = new Date(`${startDate}T00:00:00Z`);
  const e = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    return [startDate];
  }
  const out: string[] = [];
  const cur = new Date(s.getTime());
  while (cur <= e && out.length < maxDays) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

const SHIFT_TYPE_LABELS_VN: Record<ShiftType, string> = {
  morning: 'Ca Sáng (07:00 – 14:00)',
  afternoon: 'Ca Chiều (14:00 – 21:00)',
  night_duty: 'Ca Trực Đêm (21:00 – 07:00)',
  on_call_24h: 'Trực Thường trú 24/24 (07:00 – 07:00 +1)',
  training: 'Lịch học CME / Tập huấn',
};

function getShiftWindows(shift: DutyShift): Array<{ date: string; startMin: number; endMin: number }> {
  if (shift.shiftType === 'morning') {
    return [{ date: shift.shiftDate, startMin: 7 * 60, endMin: 14 * 60 }];
  }
  if (shift.shiftType === 'afternoon') {
    return [{ date: shift.shiftDate, startMin: 14 * 60, endMin: 21 * 60 }];
  }
  if (shift.shiftType === 'night_duty') {
    return [
      { date: shift.shiftDate, startMin: 21 * 60, endMin: 24 * 60 },
      { date: addDaysToIsoDate(shift.shiftDate, 1), startMin: 0, endMin: 7 * 60 },
    ];
  }
  if (shift.shiftType === 'on_call_24h') {
    return [
      { date: shift.shiftDate, startMin: 7 * 60, endMin: 24 * 60 },
      { date: addDaysToIsoDate(shift.shiftDate, 1), startMin: 0, endMin: 7 * 60 },
    ];
  }
  const sMin = parseTimeMinutes(shift.trainingStartTime || '08:00', 8 * 60);
  const eMin = parseTimeMinutes(shift.trainingEndTime || '17:00', 17 * 60);
  return [{ date: shift.shiftDate, startMin: sMin, endMin: Math.max(sMin + 30, eMin) }];
}

function findShiftConflictForWindow(
  shifts: DutyShift[],
  employeeId: string,
  startDate: string,
  endDate: string,
  startTime: string,
  endTime: string,
  excludeEnrollmentId?: string
): { shift: DutyShift; overlapDate: string; label: string } | null {
  const cStart = parseTimeMinutes(startTime, 8 * 60);
  const cEnd = Math.max(cStart + 15, parseTimeMinutes(endTime, 17 * 60));
  const targetDates = new Set(enumerateDates(startDate, endDate));

  for (const shift of shifts) {
    if (shift.employeeId !== employeeId) continue;
    if (shift.status === 'absent') continue;
    if (excludeEnrollmentId && shift.trainingEnrollmentId === excludeEnrollmentId) continue;
    const windows = getShiftWindows(shift);
    for (const w of windows) {
      if (!targetDates.has(w.date)) continue;
      if (cStart < w.endMin && w.startMin < cEnd) {
        const label =
          shift.shiftType === 'training' && shift.trainingStartTime && shift.trainingEndTime
            ? `Lịch học CME (${shift.trainingStartTime} – ${shift.trainingEndTime})`
            : SHIFT_TYPE_LABELS_VN[shift.shiftType];
        return { shift, overlapDate: w.date, label };
      }
    }
  }
  return null;
}

function getCourseOccupiedIds(
  store: ReturnType<typeof getStore>,
  course: TrainingCourse
): string[] {
  const activeEnrolledIds = store.trainingEnrollments
    .filter(
      (e) =>
        e.courseId === course.id &&
        (e.status === 'approved' || e.status === 'in_progress' || e.status === 'completed')
    )
    .map((e) => e.employeeId);
  if (activeEnrolledIds.length > 0 || course.status !== 'completed') {
    return Array.from(new Set(activeEnrolledIds));
  }
  return Array.from(new Set(course.participantIds || []));
}

function syncCourseOccupancy(store: ReturnType<typeof getStore>, course: TrainingCourse): void {
  const occupiedIds = getCourseOccupiedIds(store, course);
  course.participantIds = occupiedIds;
  if (course.status === 'open' && occupiedIds.length >= course.maxParticipants) {
    course.status = 'full';
  } else if (course.status === 'full' && occupiedIds.length < course.maxParticipants) {
    course.status = 'open';
  }
  course.updatedAt = new Date().toISOString();
}

function recalcLicenseStatus(store: ReturnType<typeof getStore>, lic: MedicalLicense): void {
  const remainDays = Math.ceil((new Date(lic.expiryDate).getTime() - Date.now()) / 86400000);
  lic.status =
    remainDays <= 0
      ? 'expired'
      : remainDays <= store.systemConfig.licenseExpiryAlertDays || lic.cmeHours < lic.cmeRequired
      ? 'expiring_soon'
      : 'valid';
  lic.updatedAt = new Date().toISOString();
}

function notifyTargetEmployee(
  store: ReturnType<typeof getStore>,
  employeeId: string,
  department: string,
  title: string,
  content: string,
  category: HospitalNotification['category'],
  createdBy: string
): void {
  const targetAcc = store.accounts.find((a) => a.employeeId === employeeId && a.active);
  if (targetAcc) {
    pushNotification({
      title,
      content,
      scope: 'user',
      targetUserId: targetAcc.id,
      category,
      createdBy,
    });
  } else {
    pushNotification({
      title,
      content,
      scope: 'department',
      targetDepartment: department,
      category,
      createdBy,
    });
  }
}

function notifyRoleUsers(
  store: ReturnType<typeof getStore>,
  roles: HrRole[],
  departmentForDeptHead: string | undefined,
  title: string,
  content: string,
  category: HospitalNotification['category'],
  createdBy: string
): void {
  const matched = store.accounts.filter((a) => {
    if (!a.active || !roles.includes(a.role)) return false;
    if (a.role === 'dept_head' && departmentForDeptHead) {
      return (a.assignedDepartments || []).includes(departmentForDeptHead);
    }
    return true;
  });
  matched.forEach((acc) => {
    pushNotification({
      title,
      content,
      scope: 'user',
      targetUserId: acc.id,
      category,
      createdBy,
    });
  });
}

function createTrainingBlockShiftsForEnrollment(
  store: ReturnType<typeof getStore>,
  course: TrainingCourse,
  enrollment: TrainingEnrollment,
  actorId: string
): string[] {
  const dates = enumerateDates(course.startDate, course.endDate, 14);
  const createdIds: string[] = Array.isArray(enrollment.blockedShiftIds)
    ? [...enrollment.blockedShiftIds]
    : [];
  const staff = store.roster.find((r) => r.id === enrollment.employeeId);
  const now = new Date().toISOString();

  for (const date of dates) {
    const alreadyExists = store.shifts.some(
      (s) => s.trainingEnrollmentId === enrollment.id && s.shiftDate === date
    );
    if (alreadyExists) continue;
    const conflict = findShiftConflictForWindow(
      store.shifts,
      enrollment.employeeId,
      date,
      date,
      course.startTime || '08:00',
      course.endTime || '17:00',
      enrollment.id
    );
    if (conflict) continue;

    const shiftId = `shf_trn_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const shift: DutyShift = {
      id: shiftId,
      shiftCode: `CME-${course.courseCode.replace(/[^A-Z0-9]/gi, '').slice(-6)}-${date.slice(8)}`,
      employeeId: enrollment.employeeId,
      employeeName: enrollment.employeeName,
      title: staff?.title,
      department: enrollment.department,
      shiftDate: date,
      shiftType: 'training',
      allowanceAmount: 0,
      status: 'scheduled',
      notes: `Học CME: ${course.courseCode} - ${course.title} (${course.startTime}–${course.endTime})`,
      trainingStartTime: course.startTime || '08:00',
      trainingEndTime: course.endTime || '17:00',
      trainingEnrollmentId: enrollment.id,
      createdBy: actorId,
      createdAt: now,
      updatedAt: now,
    };
    store.shifts.unshift(shift);
    createdIds.push(shiftId);
  }
  enrollment.blockedShiftIds = createdIds;
  return createdIds;
}

function removeTrainingBlockShiftsForEnrollment(
  store: ReturnType<typeof getStore>,
  enrollment: TrainingEnrollment
): void {
  const idSet = new Set(enrollment.blockedShiftIds || []);
  store.shifts = store.shifts.filter(
    (s) => s.trainingEnrollmentId !== enrollment.id && !idSet.has(s.id)
  );
  enrollment.blockedShiftIds = [];
}

function computeContractStatus(endDate: string | undefined, alertDays: number): ContractStatus {
  if (!endDate) return 'active';
  const remainDays = Math.ceil((new Date(endDate).getTime() - Date.now()) / 86400000);
  if (remainDays <= 0) return 'expired';
  if (remainDays <= alertDays) return 'expiring_soon';
  return 'active';
}

function computeLicenseStatus(
  expiryDate: string,
  cmeHours: number,
  cmeRequired: number,
  alertDays: number
): LicenseStatus {
  const remainDays = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / 86400000);
  if (remainDays <= 0) return 'expired';
  if (remainDays <= alertDays || cmeHours < cmeRequired) return 'expiring_soon';
  return 'valid';
}

function syncEmployeeToRoster(store: ReturnType<typeof getStore>, emp: HrEmployee) {
  const idx = store.roster.findIndex((r) => r.id === emp.id);
  const item = {
    id: emp.id,
    empCode: emp.empCode,
    fullName: emp.fullName,
    title: emp.title,
    positionName: emp.positionName,
    degree: emp.degree,
    department: emp.department,
    specialty: emp.specialty,
    staffGroup: emp.staffGroup,
    status: emp.status,
    dob: emp.dob,
  };
  if (idx >= 0) store.roster[idx] = item;
  else store.roster.push(item);
}

function syncEmployeeAcrossStore(store: ReturnType<typeof getStore>, emp: HrEmployee) {
  syncEmployeeToRoster(store, emp);

  store.contracts.forEach((c) => {
    if (c.employeeId === emp.id) {
      c.empCode = emp.empCode;
      c.employeeName = emp.fullName;
      c.department = emp.department;
    }
  });

  store.licenses.forEach((l) => {
    if (l.employeeId === emp.id) {
      l.empCode = emp.empCode;
      l.employeeName = emp.fullName;
      l.department = emp.department;
    }
  });

  store.shifts.forEach((s) => {
    if (s.employeeId === emp.id) {
      s.employeeName = emp.fullName;
      s.title = emp.title;
      if (s.status === 'scheduled' || s.status === 'checked_in') {
        s.department = emp.department;
      }
    }
  });

  store.attendance.forEach((a) => {
    if (a.employeeId === emp.id) {
      a.empCode = emp.empCode;
      a.employeeName = emp.fullName;
      if (a.lockState !== 'locked_for_payroll') {
        a.department = emp.department;
      }
    }
  });

  store.attendanceAdjustments.forEach((adj) => {
    if (adj.employeeId === emp.id) {
      adj.employeeName = emp.fullName;
      if (adj.status === 'pending_dept' || adj.status === 'pending_hr') {
        adj.department = emp.department;
      }
    }
  });

  store.leaves.forEach((lv) => {
    if (lv.employeeId === emp.id) {
      lv.employeeName = emp.fullName;
      if (lv.status !== 'approved' && lv.status !== 'rejected') {
        lv.department = emp.department;
      }
    }
  });

  store.leaveBalances.forEach((lb) => {
    if (lb.employeeId === emp.id) {
      lb.employeeName = emp.fullName;
      lb.department = emp.department;
    }
  });

  store.payrolls.forEach((p) => {
    if (p.employeeId === emp.id) {
      p.empCode = emp.empCode;
      p.employeeName = emp.fullName;
      p.title = emp.title;
      if (p.status === 'draft' || p.status === 'pending_hr') {
        p.department = emp.department;
      }
    }
  });

  store.evaluations.forEach((ev) => {
    if (ev.employeeId === emp.id) {
      ev.employeeName = emp.fullName;
      ev.department = emp.department;
    }
  });

  store.rewards.forEach((rw) => {
    if (rw.employeeId === emp.id) {
      rw.employeeName = emp.fullName;
      rw.department = emp.department;
    }
  });

  store.disciplinaryRecords.forEach((dc) => {
    if (dc.employeeId === emp.id) {
      dc.employeeName = emp.fullName;
      dc.department = emp.department;
    }
  });

  store.profileChangeRequests.forEach((pcr) => {
    if (pcr.employeeId === emp.id) {
      pcr.employeeName = emp.fullName;
      pcr.department = emp.department;
    }
  });

  store.accounts.forEach((a) => {
    if (a.employeeId === emp.id) {
      a.fullName = emp.fullName;
      a.department = emp.department;
      if (a.role === 'employee') {
        a.assignedDepartments = [emp.department];
      } else if (a.role === 'dept_head') {
        if (a.assignedDepartments.length <= 1) {
          a.assignedDepartments = [emp.department];
        } else if (!a.assignedDepartments.includes(emp.department)) {
          a.assignedDepartments.push(emp.department);
        }
      }
      a.updatedAt = new Date().toISOString();
    }
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', csrfCheck);

  getStore();

  // ================= AUTH & SESSION =================

  app.get('/api/auth/session', (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const needsBootstrap = store.accounts.length === 0;
    const idleTimeoutMs = Math.max(5, store.systemConfig?.idleTimeoutMinutes || 15) * 60 * 1000;
    const departmentNames = store.departments.filter((d) => d.active).map((d) => d.name);
    const token = req.cookies?.[COOKIE_NAME];

    if (!token || typeof token !== 'string') {
      res.json({ authenticated: false, needsBootstrap, idleTimeoutMs, departmentNames });
      return;
    }

    try {
      const decoded = jwt.verify(token, SESSION_SECRET) as { sid?: string; uid?: string; sv?: number };
      const session = decoded.sid ? activeSessions.get(decoded.sid) : undefined;
      if (!session || Date.now() - session.lastActivityAt > idleTimeoutMs) {
        if (decoded.sid) activeSessions.delete(decoded.sid);
        clearSessionCookie(req, res);
        res.json({ authenticated: false, needsBootstrap, idleTimeoutMs, departmentNames });
        return;
      }

      const acc = store.accounts.find((a) => a.id === decoded.uid);
      if (!acc || !acc.active || acc.pendingApproval || acc.sessionVersion !== session.sessionVersion) {
        activeSessions.delete(decoded.sid!);
        clearSessionCookie(req, res);
        res.json({ authenticated: false, needsBootstrap, idleTimeoutMs, departmentNames });
        return;
      }

      session.lastActivityAt = Date.now();
      res.json({
        authenticated: true,
        needsBootstrap: false,
        idleTimeoutMs,
        departmentNames,
        user: sanitizeAccount(acc),
        rolePermissions: store.rolePermissions.filter((p) => p.role === acc.role),
      });
    } catch {
      clearSessionCookie(req, res);
      res.json({ authenticated: false, needsBootstrap, idleTimeoutMs, departmentNames });
    }
  });

  app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    const store = getStore();
    if (store.accounts.length > 0) {
      res.status(403).json({ error: 'Hệ thống đã được khởi tạo trước đó.' });
      return;
    }
    const { password } = req.body as { password?: string };
    if (typeof password !== 'string' || password.trim().length < 8) {
      res.status(400).json({ error: 'Mật khẩu tạm phải có tối thiểu 8 ký tự.' });
      return;
    }

    const accounts = seedStarterAccounts(password.trim(), false);
    const adminAcc = accounts.find((a) => a.role === 'super_admin')!;
    createSignedSession(req, res, adminAcc);
    appendLoginLog({
      req,
      usernameOrEmail: adminAcc.username,
      acc: adminAcc,
      success: true,
      reason: 'Khởi tạo hệ thống 7 vai trò & đăng nhập Super Admin',
    });

    res.status(201).json({
      user: sanitizeAccount(adminAcc),
      rolePermissions: store.rolePermissions.filter((p) => p.role === adminAcc.role),
    });
  });

  app.post('/api/auth/login', async (req: Request, res: Response) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    const cleanId = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
    const cleanPwd = typeof password === 'string' ? password : '';

    if (!cleanId || !cleanPwd) {
      res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
      return;
    }

    const store = getStore();
    const maxAttempts = store.systemConfig?.maxFailedLoginAttempts || MAX_FAILED_ATTEMPTS;
    const acc = store.accounts.find(
      (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId
    );

    if (!acc) {
      appendLoginLog({ req, usernameOrEmail: cleanId, success: false, reason: 'Tài khoản không tồn tại' });
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    if (acc.active && !acc.pendingApproval && acc.lockedUntil && new Date(acc.lockedUntil).getTime() > Date.now()) {
      const mins = Math.max(1, Math.ceil((new Date(acc.lockedUntil).getTime() - Date.now()) / 60000));
      appendLoginLog({ req, usernameOrEmail: cleanId, acc, success: false, reason: `Đang tạm khóa (${mins}p)` });
      res.status(423).json({
        error: `Tài khoản bị tạm khóa 5 phút do nhập sai mật khẩu quá ${maxAttempts} lần. Vui lòng thử lại sau ${mins} phút.`,
      });
      return;
    }

    const matched = await bcrypt.compare(cleanPwd, acc.passwordHash);
    if (!matched) {
      if (acc.active && !acc.pendingApproval) {
        acc.failedLoginAttempts = (acc.failedLoginAttempts || 0) + 1;
        if (acc.failedLoginAttempts >= maxAttempts) {
          acc.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString();
          acc.updatedAt = new Date().toISOString();
          saveStore(store);
          appendLoginLog({
            req,
            usernameOrEmail: cleanId,
            acc,
            success: false,
            reason: `Sai MK lần ${acc.failedLoginAttempts} -> Khóa tạm 5 phút`,
          });
          res.status(423).json({
            error: `Bạn đã nhập sai mật khẩu ${maxAttempts} lần liên tiếp. Tài khoản bị tạm khóa 5 phút.`,
          });
          return;
        }
        acc.updatedAt = new Date().toISOString();
        saveStore(store);
      }

      appendLoginLog({
        req,
        usernameOrEmail: cleanId,
        acc,
        success: false,
        reason: `Sai mật khẩu (${acc.failedLoginAttempts || 1}/${maxAttempts})`,
      });
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không đúng.' });
      return;
    }

    if (acc.pendingApproval) {
      appendLoginLog({ req, usernameOrEmail: cleanId, acc, success: false, reason: 'Tài khoản đang chờ Admin duyệt' });
      res.status(403).json({
        error: 'Tài khoản đang ở trạng thái Chờ duyệt. Vui lòng chờ Quản trị viên phê duyệt và phân vai trò.',
      });
      return;
    }

    if (!acc.active) {
      appendLoginLog({ req, usernameOrEmail: cleanId, acc, success: false, reason: 'Tài khoản bị khóa' });
      res.status(403).json({ error: 'Tài khoản đã bị khóa. Vui lòng liên hệ Quản trị viên.' });
      return;
    }

    acc.failedLoginAttempts = 0;
    acc.lockedUntil = null;
    acc.lastLoginAt = new Date().toISOString();
    acc.updatedAt = acc.lastLoginAt;
    saveStore(store);

    createSignedSession(req, res, acc);
    appendLoginLog({ req, usernameOrEmail: cleanId, acc, success: true, reason: 'Đăng nhập thành công' });

    res.json({
      user: sanitizeAccount(acc),
      rolePermissions: store.rolePermissions.filter((p) => p.role === acc.role),
    });
  });

  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const store = getStore();
    if (store.accounts.length === 0) {
      res.status(400).json({
        error: 'Hệ thống chưa khởi tạo quản trị viên lần đầu. Vui lòng hoàn tất bước khởi tạo trước khi đăng ký.',
      });
      return;
    }

    const { username, fullName, email, password, confirmPassword, department, phone } = req.body as {
      username?: string;
      fullName?: string;
      email?: string;
      password?: string;
      confirmPassword?: string;
      department?: string;
      phone?: string;
    };

    const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPwd = typeof password === 'string' ? password : '';
    const cleanConfirm = typeof confirmPassword === 'string' ? confirmPassword : cleanPwd;
    const cleanPhone = typeof phone === 'string' && phone.trim() ? phone.trim().slice(0, 30) : '0900000000';

    if (!cleanName || cleanName.length > 120) {
      res.status(400).json({ error: 'Vui lòng nhập Họ và tên hợp lệ (tối đa 120 ký tự).' });
      return;
    }
    if (!cleanUsername || !/^[a-z0-9._-]{3,40}$/.test(cleanUsername)) {
      res.status(400).json({
        error: 'Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm/gạch dưới/gạch ngang (3–40 ký tự).',
      });
      return;
    }
    if (!cleanEmail || cleanEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Địa chỉ Email không hợp lệ.' });
      return;
    }
    if (cleanPwd.trim().length < 8) {
      res.status(400).json({ error: 'Mật khẩu phải có tối thiểu 8 ký tự.' });
      return;
    }
    if (cleanPwd !== cleanConfirm) {
      res.status(400).json({ error: 'Mật khẩu xác nhận không trùng khớp.' });
      return;
    }

    if (
      store.accounts.some(
        (a) => a.username.toLowerCase() === cleanUsername || a.email.toLowerCase() === cleanEmail
      )
    ) {
      res.status(409).json({ error: 'Tên đăng nhập hoặc Email đã được đăng ký trước đó.' });
      return;
    }

    const activeDepts = store.departments.filter((d) => d.active);
    const matchedDept =
      activeDepts.find((d) => d.name === department)?.name ||
      activeDepts[0]?.name ||
      'Khoa Nội Tổng hợp & Tim mạch';

    const now = new Date().toISOString();
    const accId = `acc_${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
    const newAcc: StoredAccount = {
      id: accId,
      uid: accId,
      username: cleanUsername,
      fullName: cleanName,
      email: cleanEmail,
      role: 'employee',
      department: matchedDept,
      assignedDepartments: [matchedDept],
      mustChangePassword: false,
      active: false,
      pendingApproval: true,
      pendingPhone: cleanPhone,
      passwordHash: await bcrypt.hash(cleanPwd, 10),
      sessionVersion: 1,
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };

    store.accounts.push(newAcc);
    saveStore(store);

    appendLoginLog({
      req,
      usernameOrEmail: cleanUsername,
      acc: newAcc,
      success: true,
      reason: 'Đăng ký mới -> Trạng thái Chờ duyệt',
    });
    appendAudit(
      newAcc,
      'Đăng ký tài khoản mới (Chờ duyệt)',
      'Xác thực & Tài khoản',
      newAcc.id,
      `${cleanUsername} · ${matchedDept}`,
      req
    );
    pushNotification({
      title: `Tài khoản mới chờ phê duyệt: ${cleanName}`,
      content: `Nhân sự ${cleanName} (${cleanUsername} · ${matchedDept}) vừa đăng ký tài khoản. Vui lòng vào Quản lý Tài khoản để phê duyệt và phân vai trò.`,
      scope: 'hospital',
      category: 'approval',
      createdBy: 'Hệ thống Xác thực',
    });

    res.status(201).json({
      pendingApproval: true,
      message:
        'Đăng ký thành công! Tài khoản đang ở trạng thái Chờ duyệt. Vui lòng chờ Quản trị viên phê duyệt và phân vai trò trước khi đăng nhập.',
    });
  });

  app.post('/api/auth/emergency-admin-reset', async (req: Request, res: Response) => {
    const configuredKey = (process.env.ADMIN_RECOVERY_KEY || '').trim();
    if (configuredKey.length < 12) {
      res.status(403).json({
        error:
          'Tính năng khôi phục khẩn cấp chưa được kích hoạt (thiếu biến môi trường ADMIN_RECOVERY_KEY tối thiểu 12 ký tự trên máy chủ).',
      });
      return;
    }

    const { recoveryKey, newPassword } = req.body as {
      recoveryKey?: string;
      newPassword?: string;
    };
    const providedKey = typeof recoveryKey === 'string' ? recoveryKey.trim() : '';
    const cleanNewPwd = typeof newPassword === 'string' ? newPassword.trim() : '';

    if (!providedKey) {
      res.status(400).json({ error: 'Vui lòng nhập Mã khôi phục Admin.' });
      return;
    }
    if (cleanNewPwd.length < 8) {
      res.status(400).json({ error: 'Mật khẩu Admin mới phải có tối thiểu 8 ký tự.' });
      return;
    }

    const digestProvided = crypto.createHash('sha256').update(providedKey).digest();
    const digestExpected = crypto.createHash('sha256').update(configuredKey).digest();
    if (!crypto.timingSafeEqual(digestProvided, digestExpected)) {
      res.status(403).json({ error: 'Mã khôi phục Admin không chính xác.' });
      return;
    }

    const store = getStore();
    const adminAcc = store.accounts.find((a) => a.role === 'super_admin');
    if (!adminAcc) {
      res.status(404).json({ error: 'Chưa có tài khoản Admin trong hệ thống.' });
      return;
    }

    adminAcc.passwordHash = await bcrypt.hash(cleanNewPwd, 10);
    adminAcc.active = true;
    adminAcc.pendingApproval = false;
    adminAcc.mustChangePassword = false;
    adminAcc.failedLoginAttempts = 0;
    adminAcc.lockedUntil = null;
    adminAcc.sessionVersion += 1;
    adminAcc.updatedAt = new Date().toISOString();
    for (const [sid, s] of activeSessions.entries()) {
      if (s.userId === adminAcc.id) activeSessions.delete(sid);
    }
    saveStore(store);

    appendAudit(
      adminAcc,
      'Khôi phục mật khẩu Admin khẩn cấp (bằng ADMIN_RECOVERY_KEY)',
      'Bảo mật Tài khoản',
      adminAcc.id,
      'Không xóa dữ liệu hệ thống',
      req
    );
    appendLoginLog({
      req,
      usernameOrEmail: adminAcc.username,
      acc: adminAcc,
      success: true,
      reason: 'Khôi phục mật khẩu Admin khẩn cấp',
    });

    res.json({
      ok: true,
      message: 'Đã đặt lại mật khẩu tài khoản Admin thành công mà vẫn giữ nguyên toàn bộ dữ liệu bệnh viện.',
    });
  });

  app.post('/api/auth/forgot-password', (req: Request, res: Response) => {
    const { identifier, note } = req.body as { identifier?: string; note?: string };
    const cleanId = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
    if (!cleanId) {
      res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập hoặc email đã đăng ký.' });
      return;
    }
    const store = getStore();
    const acc = store.accounts.find(
      (a) => a.username.toLowerCase() === cleanId || a.email.toLowerCase() === cleanId
    );
    if (acc) {
      appendLoginLog({
        req,
        usernameOrEmail: cleanId,
        acc,
        success: true,
        reason: `Yêu cầu đặt lại mật khẩu gửi Super Admin${note ? `: ${note.slice(0, 80)}` : ''}`,
      });
      pushNotification({
        title: `Yêu cầu cấp lại mật khẩu: ${acc.username}`,
        content: `Tài khoản ${acc.fullName} (${acc.email}) vừa gửi yêu cầu quên mật khẩu. Ghi chú: ${note || 'Không có'}.`,
        scope: 'hospital',
        category: 'approval',
        createdBy: 'Hệ thống Bảo mật',
      });
    }
    // Generic message to prevent account enumeration
    res.json({
      ok: true,
      message:
        'Nếu tài khoản tồn tại trong hệ thống, yêu cầu cấp lại mật khẩu tạm đã được chuyển đến Quản trị viên hệ thống (Super Admin).',
    });
  });

  app.post('/api/auth/logout', (req: AuthedRequest, res: Response) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (typeof token === 'string') {
      try {
        const decoded = jwt.verify(token, SESSION_SECRET) as { sid?: string };
        if (decoded.sid) activeSessions.delete(decoded.sid);
      } catch {
        // ignore
      }
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/change-password',
    requireAuth({ allowMustChangePassword: true }),
    async (req: AuthedRequest, res: Response) => {
      const acc = req.user!;
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.' });
        return;
      }
      if (newPassword.trim().length < 8) {
        res.status(400).json({ error: 'Mật khẩu mới phải có tối thiểu 8 ký tự.' });
        return;
      }

      const ok = await bcrypt.compare(currentPassword, acc.passwordHash);
      if (!ok) {
        res.status(401).json({ error: 'Mật khẩu hiện tại không chính xác.' });
        return;
      }
      if (currentPassword === newPassword) {
        res.status(400).json({ error: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
        return;
      }

      const store = getStore();
      const target = store.accounts.find((a) => a.id === acc.id)!;
      target.passwordHash = await bcrypt.hash(newPassword.trim(), 10);
      target.mustChangePassword = false;
      target.sessionVersion += 1;
      target.updatedAt = new Date().toISOString();
      saveStore(store);

      if (req.sessionId) activeSessions.delete(req.sessionId);
      createSignedSession(req, res, target);
      appendAudit(target, 'Đổi mật khẩu tài khoản', 'Bảo mật Tài khoản', target.id, undefined, req);

      res.json({
        user: sanitizeAccount(target),
        rolePermissions: store.rolePermissions.filter((p) => p.role === target.role),
      });
    }
  );

  // ================= ACCOUNTS, RBAC PERMISSIONS, AUDIT LOGS =================

  app.get('/api/permissions', requireAuth(), (_req: AuthedRequest, res: Response) => {
    const store = getStore();
    res.json({
      rolePermissions: store.rolePermissions,
      systemConfig: store.systemConfig,
    });
  });

  app.put(
    '/api/permissions',
    requireAuth(),
    requirePerm('accounts', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const { rolePermissions } = req.body as { rolePermissions?: RolePermissionEntry[] };
      if (!Array.isArray(rolePermissions) || rolePermissions.length === 0) {
        res.status(400).json({ error: 'Danh sách phân quyền không hợp lệ.' });
        return;
      }

      const validScopes: PermissionScope[] = ['all', 'dept', 'self', 'payroll_scope', 'none'];
      const validActions: PermissionAction[] = ['view', 'create', 'update', 'delete', 'approve', 'reject', 'export', 'print'];
      const map = new Map<string, RolePermissionEntry>();

      for (const existing of store.rolePermissions) {
        map.set(`${existing.role}:${existing.module}`, existing);
      }

      for (const item of rolePermissions) {
        if (!item || !VALID_ROLES.includes(item.role) || typeof item.module !== 'string') continue;
        const cleanScope: PermissionScope = validScopes.includes(item.scope) ? item.scope : 'none';
        let cleanActions: PermissionAction[] = Array.isArray(item.actions)
          ? Array.from(new Set(item.actions.filter((a): a is PermissionAction => validActions.includes(a))))
          : [];
        if (cleanScope === 'none') cleanActions = [];

        if (item.role === 'super_admin' && (item.module === 'accounts' || item.module === 'audit_logs')) {
          const required: PermissionAction[] =
            item.module === 'accounts'
              ? ['view', 'create', 'update', 'delete', 'approve', 'reject', 'export', 'print']
              : ['view', 'export'];
          map.set(`${item.role}:${item.module}`, {
            id: `${item.role}:${item.module}`,
            role: item.role,
            module: item.module,
            scope: 'all',
            actions: Array.from(new Set([...cleanActions, ...required])),
          });
        } else {
          map.set(`${item.role}:${item.module}`, {
            id: `${item.role}:${item.module}`,
            role: item.role,
            module: item.module,
            scope: cleanScope,
            actions: cleanActions,
          });
        }
      }

      store.rolePermissions = Array.from(map.values());
      saveStore(store);
      appendAudit(
        req.user!,
        'Cập nhật Ma trận Phân quyền Theo Vai trò',
        'Quản lý Tài khoản',
        undefined,
        `Cập nhật ${rolePermissions.length} cấu hình quyền`,
        req
      );
      res.json({ rolePermissions: store.rolePermissions });
    }
  );

  app.patch(
    '/api/system-config',
    requireAuth(),
    requirePerm('accounts', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const body = req.body as Partial<typeof store.systemConfig>;
      if (typeof body.showSalaryToHr === 'boolean') {
        store.systemConfig.showSalaryToHr = body.showSalaryToHr;
      }
      if (typeof body.allowEmployeeSelfEditPhoneAddress === 'boolean') {
        store.systemConfig.allowEmployeeSelfEditPhoneAddress = body.allowEmployeeSelfEditPhoneAddress;
      }
      if (typeof body.autoCompensatoryDayPerNightShift === 'boolean') {
        store.systemConfig.autoCompensatoryDayPerNightShift = body.autoCompensatoryDayPerNightShift;
      }
      if (typeof body.contractExpiryAlertDays === 'number' && body.contractExpiryAlertDays > 0) {
        store.systemConfig.contractExpiryAlertDays = Math.min(365, Math.round(body.contractExpiryAlertDays));
      }
      if (typeof body.licenseExpiryAlertDays === 'number' && body.licenseExpiryAlertDays > 0) {
        store.systemConfig.licenseExpiryAlertDays = Math.min(365, Math.round(body.licenseExpiryAlertDays));
      }
      if (typeof body.idleTimeoutMinutes === 'number' && body.idleTimeoutMinutes >= 5) {
        store.systemConfig.idleTimeoutMinutes = Math.min(180, Math.round(body.idleTimeoutMinutes));
      }
      saveStore(store);
      appendAudit(
        req.user!,
        'Cập nhật Cấu hình Phân quyền & Hệ thống',
        'Quản lý Tài khoản',
        undefined,
        `showSalaryToHr=${store.systemConfig.showSalaryToHr}`,
        req
      );
      res.json({ systemConfig: store.systemConfig });
    }
  );

  app.post('/api/audit-logs/access-denied', requireAuth(), (req: AuthedRequest, res: Response) => {
    const { path: deniedPath, module, label } = req.body as {
      path?: string;
      module?: string;
      label?: string;
    };
    appendAudit(
      req.user!,
      'ACCESS_DENIED (403 - URL)',
      (module || 'Phân quyền Truy cập').slice(0, 80),
      (deniedPath || '/').slice(0, 120),
      `Truy cập trực tiếp đường dẫn bị hạn chế (${label || deniedPath || ''}) với vai trò ${req.user!.role}`,
      req
    );
    res.json({ ok: true });
  });

  app.get('/api/accounts', requireAuth(), requirePerm('accounts', 'view'), (_req, res) => {
    const store = getStore();
    res.json({ accounts: store.accounts.map(sanitizeAccount) });
  });

  app.post(
    '/api/accounts',
    requireAuth(),
    requirePerm('accounts', 'create'),
    async (req: AuthedRequest, res: Response) => {
      const {
        username,
        fullName,
        email,
        password,
        role,
        department,
        assignedDepartments,
        employeeId,
      } = req.body as {
        username?: string;
        fullName?: string;
        email?: string;
        password?: string;
        role?: HrRole;
        department?: string;
        assignedDepartments?: string[];
        employeeId?: string;
      };

      const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
      const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
      const rawEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanEmail = rawEmail || `${cleanUsername}@anlaohospital.vn`;
      const cleanPwd = typeof password === 'string' ? password.trim() : '';

      if (!cleanUsername || !/^[a-z0-9._-]{3,40}$/.test(cleanUsername)) {
        res.status(400).json({ error: 'Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm/gạch dưới (3-40 ký tự).' });
        return;
      }
      if (!cleanName) {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ Họ và tên.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        res.status(400).json({ error: 'Địa chỉ Email không hợp lệ.' });
        return;
      }
      if (cleanPwd.length < 8) {
        res.status(400).json({ error: 'Mật khẩu tạm phải có tối thiểu 8 ký tự.' });
        return;
      }
      if (!role || !VALID_ROLES.includes(role)) {
        res.status(400).json({ error: 'Vai trò không hợp lệ.' });
        return;
      }
      if (role === 'super_admin') {
        res.status(403).json({ error: 'Chỉ duy nhất một tài khoản Super Admin được khởi tạo sẵn.' });
        return;
      }

      const store = getStore();
      if (
        store.accounts.some(
          (a) => a.username.toLowerCase() === cleanUsername || a.email.toLowerCase() === cleanEmail
        )
      ) {
        res.status(409).json({ error: 'Tên đăng nhập hoặc Email đã tồn tại trong hệ thống.' });
        return;
      }

      const rawDepts = Array.isArray(assignedDepartments) && assignedDepartments.length > 0
        ? assignedDepartments
        : department
        ? [department]
        : [];
      const validDepts = rawDepts.filter((d) => store.departments.some((dept) => dept.name === d));

      if (role === 'dept_head' && validDepts.length === 0) {
        res.status(400).json({ error: 'Trưởng khoa/phòng bắt buộc phải gán ít nhất 1 đơn vị phụ trách.' });
        return;
      }

      const now = new Date().toISOString();
      const id = `acc_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const newAcc: StoredAccount = {
        id,
        uid: id,
        username: cleanUsername,
        fullName: cleanName,
        email: cleanEmail,
        role,
        department: validDepts[0] || '',
        assignedDepartments: validDepts,
        employeeId: typeof employeeId === 'string' && employeeId.trim() ? employeeId.trim() : undefined,
        mustChangePassword: true,
        active: true,
        pendingApproval: false,
        passwordHash: await bcrypt.hash(cleanPwd, 10),
        sessionVersion: 1,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
      };

      store.accounts.push(newAcc);
      saveStore(store);
      appendAudit(
        req.user!,
        'Tạo tài khoản mới',
        'Quản lý Tài khoản',
        newAcc.id,
        `${newAcc.username} (${newAcc.role})`,
        req
      );
      res.status(201).json({ account: sanitizeAccount(newAcc) });
    }
  );

  app.post(
    '/api/accounts/reset-starter-passwords',
    requireAuth(),
    requirePerm('accounts', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const { mode, sharedPassword, usernames } = req.body as {
        mode?: 'shared' | 'random';
        sharedPassword?: string;
        usernames?: string[];
      };

      const useMode = mode === 'random' ? 'random' : 'shared';
      const cleanShared = typeof sharedPassword === 'string' ? sharedPassword.trim() : '';
      if (useMode === 'shared' && cleanShared.length < 8) {
        res.status(400).json({ error: 'Mật khẩu tạm dùng chung phải có tối thiểu 8 ký tự.' });
        return;
      }

      const store = getStore();
      const targetUsernames =
        Array.isArray(usernames) && usernames.length > 0
          ? usernames.map((u) => u.trim().toLowerCase()).filter((u) => u !== 'admin')
          : STARTER_NON_ADMIN_USERNAMES;

      const targets = store.accounts.filter(
        (a) => a.role !== 'super_admin' && targetUsernames.includes(a.username.toLowerCase())
      );

      if (targets.length === 0) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản mẫu nào phù hợp để đặt lại mật khẩu.' });
        return;
      }

      const now = new Date().toISOString();
      const results: Array<{
        id: string;
        username: string;
        fullName: string;
        role: HrRole;
        temporaryPassword: string;
      }> = [];

      for (const target of targets) {
        const tempPwd = useMode === 'shared' ? cleanShared : generateTemporaryPassword(10);
        target.passwordHash = await bcrypt.hash(tempPwd, 10);
        target.mustChangePassword = true;
        target.active = true;
        target.pendingApproval = false;
        target.failedLoginAttempts = 0;
        target.lockedUntil = null;
        target.sessionVersion += 1;
        target.updatedAt = now;
        for (const [sid, s] of activeSessions.entries()) {
          if (s.userId === target.id) activeSessions.delete(sid);
        }
        results.push({
          id: target.id,
          username: target.username,
          fullName: target.fullName,
          role: target.role,
          temporaryPassword: tempPwd,
        });
      }

      saveStore(store);
      appendAudit(
        req.user!,
        'Đặt lại mật khẩu hàng loạt cho các tài khoản mẫu',
        'Quản lý Tài khoản',
        undefined,
        `Đã cấp lại mật khẩu tạm cho ${results.map((r) => r.username).join(', ')}`,
        req
      );

      res.json({ resetAccounts: results });
    }
  );

  app.patch(
    '/api/accounts/:id',
    requireAuth(),
    requirePerm('accounts', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const target = store.accounts.find((a) => a.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }
      const { role, active, assignedDepartments, employeeId, unlock, approve } = req.body as {
        role?: HrRole;
        active?: boolean;
        assignedDepartments?: string[];
        employeeId?: string;
        unlock?: boolean;
        approve?: boolean;
      };

      if (target.role === 'super_admin') {
        if ((role && role !== 'super_admin') || active === false) {
          res.status(400).json({ error: 'Không thể hạ quyền hoặc khóa tài khoản Super Admin.' });
          return;
        }
      } else if (role) {
        if (!VALID_ROLES.includes(role) || role === 'super_admin') {
          res.status(400).json({ error: 'Vai trò không hợp lệ.' });
          return;
        }
        target.role = role;
      }

      if (Array.isArray(assignedDepartments)) {
        target.assignedDepartments = assignedDepartments.filter((d) =>
          store.departments.some((dept) => dept.name === d)
        );
        target.department = target.assignedDepartments[0] || target.department;
      }

      if (target.role === 'dept_head' && (!target.assignedDepartments || target.assignedDepartments.length === 0)) {
        res.status(400).json({ error: 'Trưởng khoa/phòng bắt buộc phải gán ít nhất 1 đơn vị phụ trách.' });
        return;
      }

      if (typeof employeeId === 'string') {
        target.employeeId = employeeId.trim() || undefined;
      }

      if (approve === true && target.pendingApproval) {
        target.pendingApproval = false;
        target.active = true;
        target.failedLoginAttempts = 0;
        target.lockedUntil = null;
        if (!target.employeeId && target.role !== 'super_admin') {
          const existingByEmail = store.employees.find(
            (e) => e.email && e.email.toLowerCase() === target.email.toLowerCase()
          );
          if (existingByEmail) {
            target.employeeId = existingByEmail.id;
          } else {
            const nowEmp = new Date().toISOString();
            const empId = `emp_${Date.now()}_${Math.floor(10 + Math.random() * 89)}`;
            const empCode = `AL-NV-${Math.floor(1000 + Math.random() * 8999)}`;
            const deptName =
              target.assignedDepartments[0] ||
              target.department ||
              store.departments[0]?.name ||
              'Khoa Nội Tổng hợp & Tim mạch';
            const newEmp: HrEmployee = {
              id: empId,
              empCode,
              fullName: target.fullName,
              gender: 'Khác',
              phone: target.pendingPhone || '0900000000',
              email: target.email,
              department: deptName,
              title: 'Nhân viên Bệnh viện',
              contractType: 'probation',
              joinDate: nowEmp.slice(0, 10),
              baseSalary: 12000000,
              allowance: 1500000,
              status: 'active',
              createdBy: req.user!.username,
              createdAt: nowEmp,
              updatedAt: nowEmp,
            };
            store.employees.push(newEmp);
            syncEmployeeToRoster(store, newEmp);
            store.leaveBalances.push({
              id: `lb_${empId}_2026`,
              employeeId: empId,
              employeeName: target.fullName,
              department: deptName,
              year: 2026,
              entitledDays: 12,
              usedDays: 0,
              compensatoryDays: 0,
            });
            target.employeeId = empId;
          }
        }
      }

      if (typeof active === 'boolean' && target.role !== 'super_admin') {
        target.active = active;
        if (active) target.pendingApproval = false;
        target.sessionVersion += 1;
      }
      if (unlock) {
        target.failedLoginAttempts = 0;
        target.lockedUntil = null;
      }

      target.updatedAt = new Date().toISOString();
      saveStore(store);
      appendAudit(
        req.user!,
        approve ? 'Phê duyệt & phân vai trò tài khoản' : 'Cập nhật tài khoản & phân quyền',
        'Quản lý Tài khoản',
        target.id,
        `${target.username} -> ${target.role} (${target.pendingApproval ? 'Chờ duyệt' : target.active ? 'Hoạt động' : 'Đã khóa'})`,
        req
      );
      res.json({ account: sanitizeAccount(target) });
    }
  );

  app.post(
    '/api/accounts/:id/reset-password',
    requireAuth(),
    requirePerm('accounts', 'update'),
    async (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const target = store.accounts.find((a) => a.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }
      const { temporaryPassword } = req.body as { temporaryPassword?: string };
      if (typeof temporaryPassword !== 'string' || temporaryPassword.trim().length < 8) {
        res.status(400).json({ error: 'Mật khẩu tạm phải có tối thiểu 8 ký tự.' });
        return;
      }

      target.passwordHash = await bcrypt.hash(temporaryPassword.trim(), 10);
      target.mustChangePassword = true;
      target.failedLoginAttempts = 0;
      target.lockedUntil = null;
      target.sessionVersion += 1;
      target.updatedAt = new Date().toISOString();
      for (const [sid, s] of activeSessions.entries()) {
        if (s.userId === target.id) activeSessions.delete(sid);
      }
      saveStore(store);

      appendAudit(
        req.user!,
        'Đặt lại mật khẩu tài khoản',
        'Quản lý Tài khoản',
        target.id,
        `Cấp lại mật khẩu tạm cho ${target.username}`,
        req
      );
      res.json({ account: sanitizeAccount(target) });
    }
  );

  app.delete(
    '/api/accounts/:id',
    requireAuth(),
    requirePerm('accounts', 'delete'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const idx = store.accounts.findIndex((a) => a.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy tài khoản.' });
        return;
      }
      const target = store.accounts[idx];
      if (target.role === 'super_admin' || target.id === req.user!.id) {
        res.status(403).json({ error: 'Không thể xóa tài khoản Quản trị viên (Super Admin) hoặc tài khoản đang đăng nhập.' });
        return;
      }

      for (const [sid, s] of activeSessions.entries()) {
        if (s.userId === target.id) activeSessions.delete(sid);
      }
      store.accounts.splice(idx, 1);
      saveStore(store);

      appendAudit(
        req.user!,
        'Xóa tài khoản người dùng',
        'Quản lý Tài khoản',
        target.id,
        `${target.username} (${target.fullName})`,
        req
      );
      res.json({ ok: true });
    }
  );

  app.get('/api/audit-logs', requireAuth(), requirePerm('audit_logs', 'view'), (_req, res) => {
    const store = getStore();
    res.json({
      auditLogs: store.auditLogs,
      loginLogs: store.loginLogs,
      approvalHistory: store.approvalHistory,
    });
  });

  app.get('/api/admin/backup', requireAuth(), requirePerm('accounts', 'export'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    appendAudit(req.user!, 'Xuất bản sao lưu dữ liệu hệ thống', 'Sao lưu & Phục hồi', undefined, undefined, req);
    const { accounts, ...rest } = store;
    res.json({
      exportedAt: new Date().toISOString(),
      exportedBy: req.user!.username,
      accounts: accounts.map(sanitizeAccount),
      ...rest,
    });
  });

  app.post('/api/admin/seed-demo', requireAuth(), requirePerm('accounts', 'update'), (req: AuthedRequest, res: Response) => {
    resetHospitalDemoData(req.user!.id, req.user!.fullName, req.user!.role);
    res.json({ ok: true });
  });

  // ================= DEPARTMENTS, POSITIONS & ROSTER =================

  app.get('/api/departments/options', requireAuth(), (_req: AuthedRequest, res: Response) => {
    const store = getStore();
    res.json({
      departments: store.departments.map((d) => ({
        id: d.id,
        code: d.code,
        name: d.name,
        category: d.category,
        targetHeadcount: 0,
        active: d.active,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      })),
    });
  });

  app.get('/api/departments', requireAuth(), requirePerm('departments', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'departments');
    if (scope === 'dept') {
      const depts = getDeptSet(acc);
      res.json({ departments: store.departments.filter((d) => depts.has(d.name)) });
      return;
    }
    res.json({ departments: store.departments });
  });

  app.post(
    '/api/departments',
    requireAuth(),
    requirePerm('departments', 'create'),
    (req: AuthedRequest, res: Response) => {
      const { code, name, category, headName, location, description, targetHeadcount } = req.body as {
        code?: string;
        name?: string;
        category?: DepartmentCategory;
        headName?: string;
        location?: string;
        description?: string;
        targetHeadcount?: number;
      };
      if (!code?.trim() || !name?.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập Mã khoa và Tên khoa/phòng.' });
        return;
      }
      const store = getStore();
      if (store.departments.some((d) => d.code.toLowerCase() === code.trim().toLowerCase() || d.name.toLowerCase() === name.trim().toLowerCase())) {
        res.status(409).json({ error: 'Mã khoa hoặc Tên khoa/phòng đã tồn tại.' });
        return;
      }
      const now = new Date().toISOString();
      const dept: HrDepartment = {
        id: `dept_${Date.now()}`,
        code: code.trim(),
        name: name.trim(),
        category:
          category && ['clinical', 'paraclinical_support', 'admin_hr'].includes(category)
            ? category
            : 'clinical',
        headName: headName?.trim() || undefined,
        location: location?.trim() || undefined,
        description: description?.trim() || undefined,
        targetHeadcount: Math.max(1, Number(targetHeadcount) || 10),
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      store.departments.push(dept);
      saveStore(store);
      appendAudit(req.user!, 'Thêm Khoa / Phòng mới', 'Khoa phòng', dept.id, `${dept.code} - ${dept.name}`, req);
      res.status(201).json({ department: dept });
    }
  );

  app.patch(
    '/api/departments/:id',
    requireAuth(),
    requirePerm('departments', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const dept = store.departments.find((d) => d.id === req.params.id);
      if (!dept) {
        res.status(404).json({ error: 'Không tìm thấy khoa phòng.' });
        return;
      }
      const { targetHeadcount, headName, location, description, active } = req.body as Partial<HrDepartment>;
      if (typeof targetHeadcount === 'number') dept.targetHeadcount = Math.max(1, targetHeadcount);
      if (headName !== undefined) dept.headName = headName.trim() || undefined;
      if (location !== undefined) dept.location = location.trim() || undefined;
      if (description !== undefined) dept.description = description.trim() || undefined;
      if (typeof active === 'boolean') {
        if (!active && store.employees.some((e) => e.department === dept.name && e.status !== 'resigned')) {
          res.status(409).json({
            error: 'Không thể ngừng hoạt động khoa/phòng khi vẫn còn nhân viên đang công tác trực thuộc. Vui lòng điều chuyển nhân sự trước.',
          });
          return;
        }
        dept.active = active;
      }
      dept.updatedAt = new Date().toISOString();
      saveStore(store);
      appendAudit(req.user!, 'Cập nhật Khoa / Phòng', 'Khoa phòng', dept.id, dept.name, req);
      res.json({ department: dept });
    }
  );

  app.delete(
    '/api/departments/:id',
    requireAuth(),
    requirePerm('departments', 'delete'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const idx = store.departments.findIndex((d) => d.id === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Không tìm thấy khoa phòng.' });
        return;
      }
      const dept = store.departments[idx];
      const hasEmployees = store.employees.some((e) => e.department === dept.name);
      const hasContracts = store.contracts.some((c) => c.department === dept.name);
      const hasShifts = store.shifts.some((s) => s.department === dept.name);
      if (hasEmployees || hasContracts || hasShifts) {
        res.status(409).json({
          error: 'Không thể xóa khoa/phòng đang có nhân viên, hợp đồng hoặc lịch trực liên quan. Hãy sử dụng chức năng "Ngừng hoạt động".',
        });
        return;
      }
      store.departments.splice(idx, 1);
      saveStore(store);
      appendAudit(req.user!, 'Xóa Khoa / Phòng', 'Khoa phòng', dept.id, dept.name, req);
      res.json({ ok: true });
    }
  );

  app.get('/api/positions', requireAuth(), requirePerm('positions', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'positions');
    res.json({
      positions: store.positions,
      positionHistory: filterByScope(store.positionHistory, acc, scope),
    });
  });

  app.post(
    '/api/positions',
    requireAuth(),
    requirePerm('positions', 'create'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const { code, name, type, defaultAllowance, description } = req.body as {
        code?: string;
        name?: string;
        type?: PositionType;
        defaultAllowance?: number;
        description?: string;
      };
      if (!code?.trim() || !name?.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập Mã và Tên chức vụ/chức danh.' });
        return;
      }
      if (store.positions.some((p) => p.code.toLowerCase() === code.trim().toLowerCase())) {
        res.status(409).json({ error: 'Mã chức vụ đã tồn tại.' });
        return;
      }
      const now = new Date().toISOString();
      const pos: HrPosition = {
        id: `pos_${Date.now()}`,
        code: code.trim(),
        name: name.trim(),
        type: type === 'management' ? 'management' : 'professional',
        defaultAllowance: Math.max(0, Number(defaultAllowance) || 0),
        description: description?.trim() || undefined,
        active: true,
        createdAt: now,
        updatedAt: now,
      };
      store.positions.push(pos);
      saveStore(store);
      appendAudit(req.user!, 'Thêm Chức vụ / Chức danh', 'Chức vụ', pos.id, `${pos.code} - ${pos.name}`, req);
      res.status(201).json({ position: pos });
    }
  );

  app.post(
    '/api/positions/appoint',
    requireAuth(),
    requirePerm('positions', 'approve'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const { employeeId, positionId, action, effectiveDate, decisionNo, note } = req.body as {
        employeeId?: string;
        positionId?: string;
        action?: 'appointed' | 'dismissed';
        effectiveDate?: string;
        decisionNo?: string;
        note?: string;
      };
      const emp = store.employees.find((e) => e.id === employeeId);
      const pos = store.positions.find((p) => p.id === positionId);
      if (!emp || !pos) {
        res.status(400).json({ error: 'Nhân sự hoặc chức vụ không hợp lệ.' });
        return;
      }
      if (isSelfApproval(req.user!, emp.id)) {
        res.status(403).json({ error: 'Không thể tự phê duyệt bổ nhiệm/miễn nhiệm cho chính mình.' });
        return;
      }
      const now = new Date().toISOString();
      const act = action === 'dismissed' ? 'dismissed' : 'appointed';
      store.positionHistory.unshift({
        id: `ph_${Date.now()}`,
        employeeId: emp.id,
        employeeName: emp.fullName,
        positionId: pos.id,
        positionName: pos.name,
        department: emp.department,
        action: act,
        effectiveDate: effectiveDate || now.slice(0, 10),
        decisionNo: decisionNo?.trim() || `QĐ-${now.slice(2, 7).replace('-', '')}`,
        note: note?.trim() || undefined,
        createdBy: req.user!.fullName,
        createdAt: now,
      });

      if (act === 'appointed') {
        emp.positionId = pos.id;
        emp.positionName = pos.name;
        emp.title = pos.name;
        emp.allowance = pos.defaultAllowance;
      } else {
        emp.positionId = undefined;
        emp.positionName = 'Nhân viên chuyên môn';
      }
      emp.updatedAt = now;
      syncEmployeeToRoster(store, emp);
      saveStore(store);

      appendApprovalHistory({
        module: 'Chức vụ & Bổ nhiệm',
        requestCode: decisionNo?.trim() || `BN-${Date.now().toString().slice(-4)}`,
        targetSummary: `${emp.fullName} · ${act === 'appointed' ? 'Bổ nhiệm' : 'Miễn nhiệm'} ${pos.name}`,
        stepLabel: 'Phê duyệt quyết định',
        decision: 'approved',
        actor: req.user!,
        comment: note,
      });
      appendAudit(req.user!, act === 'appointed' ? 'Bổ nhiệm chức vụ' : 'Miễn nhiệm chức vụ', 'Chức vụ', emp.id, `${emp.fullName} -> ${pos.name}`, req);
      res.json({ employee: emp, positionHistory: store.positionHistory });
    }
  );

  app.get('/api/roster', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    if (acc.role === 'dept_head') {
      const allowed = getDeptSet(acc);
      res.json({ roster: store.roster.filter((r) => allowed.has(r.department)) });
      return;
    }
    if (acc.role === 'employee') {
      res.json({ roster: store.roster.filter((r) => r.id === acc.employeeId) });
      return;
    }
    if (acc.role === 'accountant') {
      res.json({
        roster: store.roster.map((r) => ({
          id: r.id,
          empCode: r.empCode,
          fullName: r.fullName,
          title: r.title,
          department: r.department,
          status: r.status,
        })),
      });
      return;
    }
    res.json({ roster: store.roster });
  });

  // ================= EMPLOYEES & PROFILE CHANGES =================

  app.get(
    '/api/employees',
    requireAuth(),
    requirePerm('employees', 'view'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const scope = getScopeForUser(acc, 'employees');
      const scoped = filterByScope(store.employees, acc, scope, true);
      const scopedIds = new Set(scoped.map((e) => e.id));
      const canSeeLogs = isAdminOrHrRole(acc.role);

      const safeEmployees = scoped.map((e) => sanitizeEmployeeForViewer(store, acc, e));

      res.json({
        employees: safeEmployees,
        workHistory:
          acc.role === 'accountant'
            ? []
            : store.workHistory.filter((w) => scopedIds.has(w.employeeId)),
        profileChangeRequests:
          acc.role === 'accountant'
            ? []
            : store.profileChangeRequests.filter((p) =>
                scope === 'all' ? true : scopedIds.has(p.employeeId)
              ),
        profileEditLogs: canSeeLogs
          ? store.profileEditLogs.filter((l) => scopedIds.has(l.employeeId))
          : [],
      });
    }
  );

  app.post(
    '/api/employees',
    requireAuth(),
    requirePerm('employees', 'create'),
    (req: AuthedRequest, res: Response) => {
      const body = req.body as Partial<HrEmployee>;
      if (!body.empCode?.trim() || !body.fullName?.trim() || !body.phone?.trim() || !body.department?.trim() || !body.title?.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập đầy đủ Mã NV, Họ tên, SĐT, Khoa và Chức danh.' });
        return;
      }
      const store = getStore();
      if (store.employees.some((e) => e.empCode.toLowerCase() === body.empCode!.trim().toLowerCase())) {
        res.status(409).json({ error: `Mã nhân viên "${body.empCode.trim()}" đã tồn tại.` });
        return;
      }
      if (body.cccd?.trim() && store.employees.some((e) => e.cccd === body.cccd!.trim())) {
        res.status(409).json({ error: `Số CCCD "${body.cccd.trim()}" đã tồn tại trên hồ sơ nhân sự khác.` });
        return;
      }
      if (body.email?.trim() && store.employees.some((e) => e.email?.toLowerCase() === body.email!.trim().toLowerCase())) {
        res.status(409).json({ error: `Email "${body.email.trim()}" đã được sử dụng cho nhân sự khác.` });
        return;
      }

      const now = new Date().toISOString();
      const emp: HrEmployee = {
        id: `emp_${Date.now()}_${Math.floor(Math.random() * 100)}`,
        empCode: body.empCode.trim(),
        fullName: body.fullName.trim(),
        gender: body.gender === 'Nữ' || body.gender === 'Khác' ? body.gender : 'Nam',
        dob: body.dob || undefined,
        phone: body.phone.trim(),
        email: body.email?.trim() || undefined,
        address: body.address?.trim() || undefined,
        cccd: body.cccd?.trim() || undefined,
        cccdIssueDate: body.cccdIssueDate || undefined,
        cccdIssuePlace: body.cccdIssuePlace?.trim() || undefined,
        emergencyContactName: body.emergencyContactName?.trim() || undefined,
        emergencyContactPhone: body.emergencyContactPhone?.trim() || undefined,
        educationLevel: body.educationLevel?.trim() || body.degree || undefined,
        department: body.department,
        positionId: body.positionId || undefined,
        positionName: body.positionName || body.title.trim(),
        title: body.title.trim(),
        degree: body.degree?.trim() || undefined,
        specialty: body.specialty?.trim() || undefined,
        contractType: body.contractType || 'fixed_term',
        joinDate: body.joinDate || now.slice(0, 10),
        contractEndDate: body.contractEndDate || undefined,
        baseSalary: Math.max(0, Number(body.baseSalary) || 0),
        allowance: Math.max(0, Number(body.allowance) || 0),
        salaryCoefficient: body.salaryCoefficient ? Number(body.salaryCoefficient) : undefined,
        status: body.status || 'active',
        createdBy: req.user!.id,
        createdAt: now,
        updatedAt: now,
      };
      store.employees.push(emp);
      syncEmployeeToRoster(store, emp);
      store.leaveBalances.push({
        id: `lb_${emp.id}_2026`,
        employeeId: emp.id,
        employeeName: emp.fullName,
        department: emp.department,
        year: 2026,
        entitledDays: 12,
        usedDays: 0,
        compensatoryDays: 0,
      });
      saveStore(store);
      appendAudit(req.user!, 'Thêm mới hồ sơ nhân sự', 'Hồ sơ Nhân sự', emp.id, `${emp.empCode} - ${emp.fullName}`, req);
      res.status(201).json({ employee: emp });
    }
  );

  app.post(
    '/api/employees/import',
    requireAuth(),
    requirePerm('employees', 'create'),
    (req: AuthedRequest, res: Response) => {
      const { rows } = req.body as { rows?: Array<Partial<HrEmployee>> };
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Không có dòng dữ liệu hợp lệ để import.' });
        return;
      }
      const store = getStore();
      const imported: HrEmployee[] = [];
      const errors: string[] = [];
      const now = new Date().toISOString();

      rows.forEach((row, index) => {
        const line = index + 1;
        if (!row.empCode?.trim() || !row.fullName?.trim() || !row.phone?.trim()) {
          errors.push(`Dòng ${line}: Thiếu Mã NV, Họ tên hoặc SĐT.`);
          return;
        }
        if (store.employees.some((e) => e.empCode.toLowerCase() === row.empCode!.trim().toLowerCase())) {
          errors.push(`Dòng ${line}: Trùng Mã NV ${row.empCode}.`);
          return;
        }
        if (row.cccd?.trim() && store.employees.some((e) => e.cccd === row.cccd!.trim())) {
          errors.push(`Dòng ${line}: Trùng số CCCD ${row.cccd}.`);
          return;
        }
        if (row.email?.trim() && store.employees.some((e) => e.email?.toLowerCase() === row.email!.trim().toLowerCase())) {
          errors.push(`Dòng ${line}: Trùng Email ${row.email}.`);
          return;
        }
        const emp: HrEmployee = {
          id: `emp_${Date.now()}_${line}`,
          empCode: row.empCode.trim(),
          fullName: row.fullName.trim(),
          gender: row.gender === 'Nữ' ? 'Nữ' : 'Nam',
          dob: row.dob || undefined,
          phone: row.phone.trim(),
          email: row.email?.trim() || undefined,
          cccd: row.cccd?.trim() || undefined,
          department: row.department || store.departments[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch',
          title: row.title?.trim() || 'Nhân viên Y tế',
          degree: row.degree?.trim() || undefined,
          contractType: (row.contractType as ContractType) || 'fixed_term',
          joinDate: row.joinDate || now.slice(0, 10),
          baseSalary: Math.max(0, Number(row.baseSalary) || 12000000),
          allowance: Math.max(0, Number(row.allowance) || 1500000),
          status: 'active',
          createdBy: req.user!.id,
          createdAt: now,
          updatedAt: now,
        };
        store.employees.push(emp);
        syncEmployeeToRoster(store, emp);
        imported.push(emp);
      });

      saveStore(store);
      appendAudit(req.user!, 'Import danh sách nhân sự', 'Hồ sơ Nhân sự', undefined, `Thành công: ${imported.length}, Lỗi: ${errors.length}`, req);
      res.json({ importedCount: imported.length, errors });
    }
  );

  app.patch(
    '/api/employees/:id',
    requireAuth(),
    requirePerm('employees', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const emp = store.employees.find((e) => e.id === req.params.id);
      if (!emp) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ nhân sự.' });
        return;
      }

      const scope = getScopeForUser(acc, 'employees');
      const body = req.body as Partial<HrEmployee>;
      const now = new Date().toISOString();

      // EMPLOYEE can ONLY update their own phone / address / emergency contact
      if (scope === 'self' || acc.role === 'employee') {
        if (acc.employeeId !== emp.id) {
          res.status(403).json({ error: 'Bạn chỉ được cập nhật thông tin liên hệ cá nhân của mình (403).' });
          return;
        }
        if (!store.systemConfig.allowEmployeeSelfEditPhoneAddress) {
          res.status(403).json({ error: 'Chức năng tự cập nhật thông tin đang tạm tắt. Vui lòng gửi yêu cầu tới Phòng Nhân sự.' });
          return;
        }
        const allowedKeys = new Set(['phone', 'address', 'emergencyContactName', 'emergencyContactPhone']);
        for (const key of Object.keys(body)) {
          if (!allowedKeys.has(key) && (body as Record<string, unknown>)[key] !== undefined) {
            res.status(403).json({ error: 'Nhân viên chỉ được sửa Số điện thoại, Địa chỉ và Liên hệ khẩn cấp (403).' });
            return;
          }
        }
        if (body.phone !== undefined && !isValidVnPhone(body.phone)) {
          res.status(400).json({ error: 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
          return;
        }
        if (body.emergencyContactPhone !== undefined && body.emergencyContactPhone.trim() && !isValidVnPhone(body.emergencyContactPhone)) {
          res.status(400).json({ error: 'SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
          return;
        }

        const changes: EmployeeProfileEditChange[] = [];
        const nextPhone = body.phone !== undefined ? body.phone.trim() : emp.phone;
        const nextAddr = body.address !== undefined ? body.address.trim() || undefined : emp.address;
        const nextEcName = body.emergencyContactName !== undefined ? body.emergencyContactName.trim() || undefined : emp.emergencyContactName;
        const nextEcPhone = body.emergencyContactPhone !== undefined ? body.emergencyContactPhone.trim() || undefined : emp.emergencyContactPhone;

        if (nextPhone !== emp.phone) changes.push({ field: 'phone', label: 'Số điện thoại', oldValue: emp.phone || '—', newValue: nextPhone || '—' });
        if ((nextAddr || '') !== (emp.address || '')) changes.push({ field: 'address', label: 'Địa chỉ', oldValue: emp.address || '—', newValue: nextAddr || '—' });
        if ((nextEcName || '') !== (emp.emergencyContactName || '')) changes.push({ field: 'emergencyContactName', label: 'Người liên hệ khẩn cấp', oldValue: emp.emergencyContactName || '—', newValue: nextEcName || '—' });
        if ((nextEcPhone || '') !== (emp.emergencyContactPhone || '')) changes.push({ field: 'emergencyContactPhone', label: 'SĐT liên hệ khẩn cấp', oldValue: emp.emergencyContactPhone || '—', newValue: nextEcPhone || '—' });

        const before = `SĐT: ${emp.phone}, ĐC: ${emp.address || ''}`;
        emp.phone = nextPhone;
        emp.address = nextAddr;
        emp.emergencyContactName = nextEcName;
        emp.emergencyContactPhone = nextEcPhone;
        emp.updatedAt = now;

        if (changes.length > 0) {
          store.profileEditLogs.unshift({
            id: `pel_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            employeeId: emp.id,
            empCode: emp.empCode,
            employeeName: emp.fullName,
            editorId: acc.id,
            editorName: acc.fullName,
            editorRole: acc.role,
            editedAt: now,
            changes,
          });
          if (store.profileEditLogs.length > 800) store.profileEditLogs.length = 800;
        }
        saveStore(store);
        appendAudit(acc, 'Nhân viên tự cập nhật liên hệ cá nhân', 'Hồ sơ Nhân sự', emp.id, emp.fullName, req, before, `SĐT: ${emp.phone}, ĐC: ${emp.address || ''}`);
        res.json({ employee: { ...emp, cccd: maskCccd(emp.cccd) } });
        return;
      }

      if (!isAdminOrHrRole(acc.role)) {
        res.status(403).json({ error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền chỉnh sửa hồ sơ nhân sự (403).' });
        return;
      }

      if (body.empCode !== undefined && body.empCode.trim() !== emp.empCode) {
        res.status(400).json({ error: 'Mã nhân viên chỉ xem, không được phép chỉnh sửa.' });
        return;
      }
      if (body.fullName !== undefined && !body.fullName.trim()) {
        res.status(400).json({ error: 'Họ và tên không được để trống.' });
        return;
      }
      if (body.phone !== undefined && !isValidVnPhone(body.phone)) {
        res.status(400).json({ error: 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
        return;
      }
      if (body.emergencyContactPhone !== undefined && body.emergencyContactPhone.trim() && !isValidVnPhone(body.emergencyContactPhone)) {
        res.status(400).json({ error: 'SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
        return;
      }
      if (body.email !== undefined && body.email.trim()) {
        if (!isValidEmail(body.email)) {
          res.status(400).json({ error: 'Email công vụ không đúng định dạng.' });
          return;
        }
        if (store.employees.some((e) => e.id !== emp.id && e.email?.toLowerCase() === body.email!.trim().toLowerCase())) {
          res.status(409).json({ error: `Email "${body.email.trim()}" đã bị trùng với nhân sự khác.` });
          return;
        }
      }
      if (body.cccd !== undefined && body.cccd.trim()) {
        if (!isValidCccd(body.cccd)) {
          res.status(400).json({ error: 'Số CCCD phải gồm đúng 12 chữ số.' });
          return;
        }
        if (store.employees.some((e) => e.id !== emp.id && e.cccd === body.cccd!.trim())) {
          res.status(409).json({ error: `Số CCCD "${body.cccd.trim()}" đã bị trùng với nhân sự khác.` });
          return;
        }
      }

      const prevDept = emp.department;
      const before = `${emp.department} | ${emp.title} | ${emp.baseSalary}`;
      Object.assign(emp, {
        fullName: body.fullName?.trim() || emp.fullName,
        gender: body.gender ?? emp.gender,
        dob: body.dob !== undefined ? body.dob || undefined : emp.dob,
        phone: body.phone?.trim() || emp.phone,
        email: body.email !== undefined ? body.email.trim() || undefined : emp.email,
        address: body.address !== undefined ? body.address.trim() || undefined : emp.address,
        cccd: body.cccd !== undefined ? body.cccd.trim() || undefined : emp.cccd,
        cccdIssueDate: body.cccdIssueDate !== undefined ? body.cccdIssueDate : emp.cccdIssueDate,
        cccdIssuePlace: body.cccdIssuePlace !== undefined ? body.cccdIssuePlace : emp.cccdIssuePlace,
        emergencyContactName: body.emergencyContactName !== undefined ? body.emergencyContactName.trim() || undefined : emp.emergencyContactName,
        emergencyContactPhone: body.emergencyContactPhone !== undefined ? body.emergencyContactPhone.trim() || undefined : emp.emergencyContactPhone,
        educationLevel: body.educationLevel !== undefined ? body.educationLevel : emp.educationLevel,
        department: body.department ?? emp.department,
        title: body.title?.trim() || emp.title,
        degree: body.degree !== undefined ? body.degree.trim() || undefined : emp.degree,
        specialty: body.specialty !== undefined ? body.specialty : emp.specialty,
        contractType: body.contractType ?? emp.contractType,
        joinDate: body.joinDate ?? emp.joinDate,
        contractEndDate: body.contractEndDate !== undefined ? body.contractEndDate : emp.contractEndDate,
        baseSalary: body.baseSalary !== undefined ? Math.max(0, Number(body.baseSalary) || 0) : emp.baseSalary,
        allowance: body.allowance !== undefined ? Math.max(0, Number(body.allowance) || 0) : emp.allowance,
        status: (body.status as EmploymentStatus) ?? emp.status,
        updatedAt: now,
      });

      if (prevDept !== emp.department) {
        store.workHistory.unshift({
          id: `wh_${Date.now()}_${Math.floor(Math.random() * 100)}`,
          employeeId: emp.id,
          fromDepartment: prevDept,
          toDepartment: emp.department,
          toTitle: emp.title,
          effectiveDate: now.slice(0, 10),
          note: 'Điều chuyển đơn vị công tác',
          createdAt: now,
        });
      }

      syncEmployeeAcrossStore(store, emp);
      saveStore(store);
      appendAudit(
        acc,
        'Cập nhật hồ sơ nhân sự',
        'Hồ sơ Nhân sự',
        emp.id,
        `${emp.empCode} - ${emp.fullName}`,
        req,
        before,
        `${emp.department} | ${emp.title} | ${emp.baseSalary}`
      );
      res.json({ employee: emp });
    }
  );

  app.put(
    '/api/employees/:id/profile-360',
    requireAuth(),
    requirePerm('employees', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const emp = store.employees.find((e) => e.id === req.params.id);
      if (!emp) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ nhân sự.' });
        return;
      }

      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const body = req.body as {
        empCode?: string;
        fullName?: string;
        gender?: 'Nam' | 'Nữ' | 'Khác';
        dob?: string;
        phone?: string;
        email?: string;
        cccd?: string;
        title?: string;
        degree?: string;
        address?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
        department?: string;
        workHistory?: Array<Partial<EmployeeWorkHistoryItem>>;
        contracts?: Array<Partial<ContractRecord>>;
        licenses?: Array<Partial<MedicalLicense>>;
      };

      // Self-edit restriction for employee role
      if (acc.role === 'employee') {
        if (acc.employeeId !== emp.id) {
          res.status(403).json({ error: 'Bạn chỉ được chỉnh sửa hồ sơ cá nhân của chính mình (403).' });
          return;
        }
        if (!store.systemConfig.allowEmployeeSelfEditPhoneAddress) {
          res.status(403).json({ error: 'Chức năng tự cập nhật thông tin đang tạm tắt (403).' });
          return;
        }

        const forbiddenScalar =
          (body.empCode !== undefined && body.empCode.trim() !== emp.empCode) ||
          (body.fullName !== undefined && body.fullName.trim() !== emp.fullName) ||
          (body.gender !== undefined && body.gender !== emp.gender) ||
          (body.dob !== undefined && (body.dob || '') !== (emp.dob || '')) ||
          (body.email !== undefined && (body.email.trim() || '') !== (emp.email || '')) ||
          (body.cccd !== undefined && (body.cccd.trim() || '') !== (emp.cccd || '') && body.cccd.trim() !== (maskCccd(emp.cccd) || '')) ||
          (body.title !== undefined && body.title.trim() !== emp.title) ||
          (body.degree !== undefined && (body.degree.trim() || '') !== (emp.degree || '')) ||
          (body.department !== undefined && body.department !== emp.department) ||
          body.workHistory !== undefined ||
          body.contracts !== undefined ||
          body.licenses !== undefined;

        if (forbiddenScalar) {
          res.status(403).json({
            error: 'Nhân viên chỉ được sửa Số điện thoại, Địa chỉ và Liên hệ khẩn cấp (403).',
          });
          return;
        }

        const cleanPhone = (body.phone ?? emp.phone).trim();
        const cleanEcPhone = (body.emergencyContactPhone ?? emp.emergencyContactPhone ?? '').trim();
        if (!isValidVnPhone(cleanPhone)) {
          res.status(400).json({ error: 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
          return;
        }
        if (cleanEcPhone && !isValidVnPhone(cleanEcPhone)) {
          res.status(400).json({ error: 'SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
          return;
        }

        const cleanAddr = body.address !== undefined ? body.address.trim() || undefined : emp.address;
        const cleanEcName =
          body.emergencyContactName !== undefined
            ? body.emergencyContactName.trim() || undefined
            : emp.emergencyContactName;
        const finalEcPhone = cleanEcPhone || undefined;

        const changes: EmployeeProfileEditChange[] = [];
        if (cleanPhone !== emp.phone) {
          changes.push({ field: 'phone', label: 'Số điện thoại', oldValue: emp.phone || '—', newValue: cleanPhone || '—' });
        }
        if ((cleanAddr || '') !== (emp.address || '')) {
          changes.push({ field: 'address', label: 'Địa chỉ', oldValue: emp.address || '—', newValue: cleanAddr || '—' });
        }
        if ((cleanEcName || '') !== (emp.emergencyContactName || '')) {
          changes.push({
            field: 'emergencyContactName',
            label: 'Người liên hệ khẩn cấp',
            oldValue: emp.emergencyContactName || '—',
            newValue: cleanEcName || '—',
          });
        }
        if ((finalEcPhone || '') !== (emp.emergencyContactPhone || '')) {
          changes.push({
            field: 'emergencyContactPhone',
            label: 'SĐT liên hệ khẩn cấp',
            oldValue: emp.emergencyContactPhone || '—',
            newValue: finalEcPhone || '—',
          });
        }

        emp.phone = cleanPhone;
        emp.address = cleanAddr;
        emp.emergencyContactName = cleanEcName;
        emp.emergencyContactPhone = finalEcPhone;
        emp.updatedAt = now;

        if (changes.length > 0) {
          store.profileEditLogs.unshift({
            id: `pel_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            employeeId: emp.id,
            empCode: emp.empCode,
            employeeName: emp.fullName,
            editorId: acc.id,
            editorName: acc.fullName,
            editorRole: acc.role,
            editedAt: now,
            changes,
          });
          if (store.profileEditLogs.length > 800) store.profileEditLogs.length = 800;
          appendAudit(
            acc,
            'Cập nhật liên hệ Hồ sơ 360°',
            'Hồ sơ Nhân sự',
            emp.id,
            changes.map((c) => `${c.label}: ${c.oldValue} → ${c.newValue}`).join(' | '),
            req
          );
        }
        saveStore(store);

        res.json({
          employee: { ...emp, cccd: maskCccd(emp.cccd) },
          workHistory: store.workHistory.filter((w) => w.employeeId === emp.id),
          contracts: store.contracts.filter((c) => c.employeeId === emp.id),
          licenses: store.licenses.filter((l) => l.employeeId === emp.id),
          profileEditLogs: [],
        });
        return;
      }

      if (!isAdminOrHrRole(acc.role)) {
        res.status(403).json({
          error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền chỉnh sửa toàn bộ Hồ sơ 360° (403).',
        });
        return;
      }

      // Admin / HR validation
      if (body.empCode !== undefined && body.empCode.trim() !== emp.empCode) {
        res.status(400).json({ error: 'Mã nhân viên chỉ xem, không được phép chỉnh sửa.' });
        return;
      }

      const cleanFullName = (body.fullName ?? emp.fullName).trim();
      if (!cleanFullName || cleanFullName.length > 120) {
        res.status(400).json({ error: 'Họ và tên là bắt buộc (tối đa 120 ký tự).' });
        return;
      }

      const cleanGender: 'Nam' | 'Nữ' | 'Khác' =
        body.gender === 'Nam' || body.gender === 'Nữ' || body.gender === 'Khác' ? body.gender : emp.gender;
      const cleanDob = body.dob !== undefined ? body.dob.trim() || undefined : emp.dob;
      if (cleanDob && Number.isNaN(new Date(cleanDob).getTime())) {
        res.status(400).json({ error: 'Ngày sinh không hợp lệ.' });
        return;
      }

      const cleanPhone = (body.phone ?? emp.phone).trim();
      if (!isValidVnPhone(cleanPhone)) {
        res.status(400).json({ error: 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
        return;
      }

      const cleanEmail = body.email !== undefined ? body.email.trim() || undefined : emp.email;
      if (cleanEmail) {
        if (!isValidEmail(cleanEmail)) {
          res.status(400).json({ error: 'Email công vụ không đúng định dạng.' });
          return;
        }
        if (store.employees.some((e) => e.id !== emp.id && e.email?.toLowerCase() === cleanEmail.toLowerCase())) {
          res.status(409).json({ error: `Email "${cleanEmail}" đã được sử dụng cho nhân viên khác.` });
          return;
        }
      }

      const cleanCccd = body.cccd !== undefined ? body.cccd.trim() || undefined : emp.cccd;
      if (cleanCccd) {
        if (!isValidCccd(cleanCccd)) {
          res.status(400).json({ error: 'Số CCCD phải gồm đúng 12 chữ số.' });
          return;
        }
        if (store.employees.some((e) => e.id !== emp.id && e.cccd === cleanCccd)) {
          res.status(409).json({ error: `Số CCCD "${cleanCccd}" đã tồn tại trên hồ sơ nhân viên khác.` });
          return;
        }
      }

      const cleanTitle = (body.title ?? emp.title).trim();
      if (!cleanTitle) {
        res.status(400).json({ error: 'Chức danh không được để trống.' });
        return;
      }

      const cleanDegree = body.degree !== undefined ? body.degree.trim() || undefined : emp.degree;
      const cleanAddress = body.address !== undefined ? body.address.trim() || undefined : emp.address;
      const cleanEcName =
        body.emergencyContactName !== undefined
          ? body.emergencyContactName.trim() || undefined
          : emp.emergencyContactName;
      const cleanEcPhone =
        body.emergencyContactPhone !== undefined
          ? body.emergencyContactPhone.trim() || undefined
          : emp.emergencyContactPhone;
      if (cleanEcPhone && !isValidVnPhone(cleanEcPhone)) {
        res.status(400).json({ error: 'SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).' });
        return;
      }

      const cleanDept = (body.department ?? emp.department).trim();
      const deptExists = store.departments.some((d) => d.name === cleanDept && d.active);
      if (!deptExists) {
        res.status(400).json({ error: 'Khoa/Phòng đang công tác không hợp lệ.' });
        return;
      }

      const prevWorkHistory = store.workHistory.filter((w) => w.employeeId === emp.id);
      const prevContracts = store.contracts.filter((c) => c.employeeId === emp.id);
      const prevLicenses = store.licenses.filter((l) => l.employeeId === emp.id);

      let nextWorkHistory: EmployeeWorkHistoryItem[] = prevWorkHistory;
      if (Array.isArray(body.workHistory)) {
        nextWorkHistory = [];
        for (let i = 0; i < body.workHistory.length; i++) {
          const w = body.workHistory[i];
          const toDepartment = (w.toDepartment || '').trim();
          const effectiveDate = (w.effectiveDate || '').trim();
          if (!toDepartment || !effectiveDate) {
            res.status(400).json({ error: `Quá trình công tác dòng ${i + 1}: thiếu Khoa/Phòng hoặc Từ ngày.` });
            return;
          }
          nextWorkHistory.push({
            id: w.id && !w.id.startsWith('tmp_') ? w.id : `wh_${Date.now()}_${i}_${Math.floor(Math.random() * 100)}`,
            employeeId: emp.id,
            fromDepartment: w.fromDepartment?.trim() || undefined,
            toDepartment,
            fromTitle: w.fromTitle?.trim() || undefined,
            toTitle: (w.toTitle || cleanTitle).trim(),
            effectiveDate,
            endDate: w.endDate?.trim() || undefined,
            decisionNo: w.decisionNo?.trim() || undefined,
            note: w.note?.trim() || undefined,
            createdAt: w.createdAt || now,
          });
        }
      }

      // Automatically record transfer if department changed and not already captured in submitted rows
      if (cleanDept !== emp.department) {
        const hasTransferRow = nextWorkHistory.some(
          (w) =>
            w.toDepartment === cleanDept &&
            (w.fromDepartment === emp.department || w.effectiveDate === today) &&
            !prevWorkHistory.some((pw) => pw.id === w.id)
        );
        if (!hasTransferRow) {
          nextWorkHistory.unshift({
            id: `wh_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            employeeId: emp.id,
            fromDepartment: emp.department,
            toDepartment: cleanDept,
            fromTitle: emp.title,
            toTitle: cleanTitle,
            effectiveDate: today,
            note: 'Điều chuyển khoa/phòng công tác',
            createdAt: now,
          });
        }
      }

      let nextContracts: ContractRecord[] = prevContracts;
      if (Array.isArray(body.contracts)) {
        nextContracts = [];
        const seenNumbers = new Set<string>();
        for (let i = 0; i < body.contracts.length; i++) {
          const c = body.contracts[i];
          const contractNo = (c.contractNo || '').trim();
          const startDate = (c.startDate || '').trim();
          const endDate = c.endDate?.trim() || undefined;
          const contractType: ContractType =
            c.contractType && ['permanent', 'fixed_term', 'probation', 'collaborator'].includes(c.contractType)
              ? c.contractType
              : 'fixed_term';
          if (!contractNo || !startDate) {
            res.status(400).json({ error: `Hợp đồng dòng ${i + 1}: thiếu Số hợp đồng hoặc Ngày bắt đầu.` });
            return;
          }
          const lowerNo = contractNo.toLowerCase();
          if (seenNumbers.has(lowerNo)) {
            res.status(409).json({ error: `Số hợp đồng "${contractNo}" bị trùng lặp.` });
            return;
          }
          seenNumbers.add(lowerNo);
          if (
            store.contracts.some(
              (existing) => existing.employeeId !== emp.id && existing.contractNo.toLowerCase() === lowerNo
            )
          ) {
            res.status(409).json({ error: `Số hợp đồng "${contractNo}" đã thuộc về nhân viên khác.` });
            return;
          }
          if (!isSafeAttachmentDataUrl(c.attachmentDataUrl)) {
            res.status(400).json({ error: `File đính kèm hợp đồng "${contractNo}" không hợp lệ hoặc vượt quá 1.5MB.` });
            return;
          }

          const existing = prevContracts.find((pc) => pc.id === c.id);
          const computedStatus = computeContractStatus(
            contractType === 'permanent' ? undefined : endDate,
            store.systemConfig.contractExpiryAlertDays
          );
          nextContracts.push({
            id: existing ? existing.id : `ctr_${Date.now()}_${i}_${Math.floor(Math.random() * 100)}`,
            contractNo,
            employeeId: emp.id,
            empCode: emp.empCode,
            employeeName: cleanFullName,
            department: cleanDept,
            contractType,
            startDate,
            endDate: contractType === 'permanent' ? undefined : endDate,
            agreedSalary: existing ? existing.agreedSalary : emp.baseSalary,
            positionAllowance: existing ? existing.positionAllowance : emp.allowance,
            status: existing?.status === 'terminated' ? 'terminated' : computedStatus,
            notes: c.notes?.trim() || existing?.notes,
            attachmentName: c.attachmentName?.trim() || undefined,
            attachmentDataUrl: c.attachmentDataUrl || undefined,
            createdBy: existing?.createdBy || acc.id,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
          });
        }
      }

      let nextLicenses: MedicalLicense[] = prevLicenses;
      if (Array.isArray(body.licenses)) {
        nextLicenses = [];
        for (let i = 0; i < body.licenses.length; i++) {
          const l = body.licenses[i];
          const licenseNumber = (l.licenseNumber || '').trim();
          const issueDate = (l.issueDate || '').trim();
          const issuedBy = (l.issuedBy || '').trim();
          const scopeOfPractice = (l.scopeOfPractice || '').trim();
          const expiryDate = (l.expiryDate || '').trim();
          if (!licenseNumber || !issueDate || !issuedBy || !scopeOfPractice || !expiryDate) {
            res.status(400).json({
              error: `Chứng chỉ hành nghề dòng ${i + 1}: vui lòng nhập đầy đủ Số chứng chỉ, Ngày cấp, Nơi cấp, Phạm vi chuyên môn và Ngày hết hạn.`,
            });
            return;
          }
          const existing = prevLicenses.find((pl) => pl.id === l.id);
          const cmeHours = existing ? existing.cmeHours : Math.max(0, Number(l.cmeHours) || 0);
          const cmeRequired = existing ? existing.cmeRequired : Math.max(1, Number(l.cmeRequired) || 120);
          nextLicenses.push({
            id: existing ? existing.id : `lic_${Date.now()}_${i}_${Math.floor(Math.random() * 100)}`,
            employeeId: emp.id,
            empCode: emp.empCode,
            employeeName: cleanFullName,
            department: cleanDept,
            licenseNumber,
            scopeOfPractice,
            issuedBy,
            issueDate,
            expiryDate,
            cmeHours,
            cmeRequired,
            status: computeLicenseStatus(
              expiryDate,
              cmeHours,
              cmeRequired,
              store.systemConfig.licenseExpiryAlertDays
            ),
            createdBy: existing?.createdBy || acc.id,
            createdAt: existing?.createdAt || now,
            updatedAt: now,
          });
        }
      }

      // Compute detailed field-level diffs
      const changes: EmployeeProfileEditChange[] = [];
      const diffScalar = (field: string, label: string, oldVal: string | undefined, newVal: string | undefined) => {
        const o = (oldVal || '').trim();
        const n = (newVal || '').trim();
        if (o !== n) {
          changes.push({ field, label, oldValue: o || '—', newValue: n || '—' });
        }
      };

      diffScalar('fullName', 'Họ và tên', emp.fullName, cleanFullName);
      diffScalar('gender', 'Giới tính', emp.gender, cleanGender);
      diffScalar('dob', 'Ngày sinh', emp.dob, cleanDob);
      diffScalar('phone', 'Số điện thoại', emp.phone, cleanPhone);
      diffScalar('email', 'Email công vụ', emp.email, cleanEmail);
      diffScalar('cccd', 'Số CCCD', emp.cccd, cleanCccd);
      diffScalar('title', 'Chức danh', emp.title, cleanTitle);
      diffScalar('degree', 'Học vị', emp.degree, cleanDegree);
      diffScalar('address', 'Địa chỉ', emp.address, cleanAddress);
      diffScalar('emergencyContactName', 'Người liên hệ khẩn cấp', emp.emergencyContactName, cleanEcName);
      diffScalar('emergencyContactPhone', 'SĐT liên hệ khẩn cấp', emp.emergencyContactPhone, cleanEcPhone);
      diffScalar('department', 'Khoa/Phòng đang công tác', emp.department, cleanDept);

      const summarizeWork = (list: EmployeeWorkHistoryItem[]) =>
        list.length === 0
          ? 'Trống'
          : list
              .map(
                (w) =>
                  `${w.fromDepartment ? `${w.fromDepartment}→` : ''}${w.toDepartment} (${w.effectiveDate}${w.endDate ? `..${w.endDate}` : ''})`
              )
              .join('; ');
      if (summarizeWork(prevWorkHistory) !== summarizeWork(nextWorkHistory)) {
        changes.push({
          field: 'workHistory',
          label: 'Quá trình công tác & điều chuyển',
          oldValue: `${prevWorkHistory.length} dòng`,
          newValue: `${nextWorkHistory.length} dòng (${summarizeWork(nextWorkHistory).slice(0, 140)})`,
        });
      }

      const summarizeContracts = (list: ContractRecord[]) =>
        list.map((c) => `${c.contractNo}|${c.contractType}|${c.startDate}|${c.endDate || ''}|${c.attachmentName || ''}`).join('; ');
      if (summarizeContracts(prevContracts) !== summarizeContracts(nextContracts)) {
        changes.push({
          field: 'contracts',
          label: 'Hợp đồng lao động',
          oldValue: `${prevContracts.length} hợp đồng`,
          newValue: `${nextContracts.length} hợp đồng (${nextContracts.map((c) => c.contractNo).join(', ') || 'Trống'})`,
        });
      }

      const summarizeLicenses = (list: MedicalLicense[]) =>
        list.map((l) => `${l.licenseNumber}|${l.issueDate}|${l.issuedBy}|${l.scopeOfPractice}|${l.expiryDate}`).join('; ');
      if (summarizeLicenses(prevLicenses) !== summarizeLicenses(nextLicenses)) {
        changes.push({
          field: 'licenses',
          label: 'Chứng chỉ hành nghề (CCHN)',
          oldValue: `${prevLicenses.length} chứng chỉ`,
          newValue: `${nextLicenses.length} chứng chỉ (${nextLicenses.map((l) => l.licenseNumber).join(', ') || 'Trống'})`,
        });
      }

      // Commit updates atomically
      emp.fullName = cleanFullName;
      emp.gender = cleanGender;
      emp.dob = cleanDob;
      emp.phone = cleanPhone;
      emp.email = cleanEmail;
      emp.cccd = cleanCccd;
      emp.title = cleanTitle;
      emp.degree = cleanDegree;
      emp.address = cleanAddress;
      emp.emergencyContactName = cleanEcName;
      emp.emergencyContactPhone = cleanEcPhone;
      emp.department = cleanDept;
      emp.updatedAt = now;

      if (nextContracts.length > 0) {
        const latestActive = nextContracts.find((c) => c.status !== 'terminated') || nextContracts[0];
        emp.contractType = latestActive.contractType;
        emp.contractEndDate = latestActive.endDate;
      }

      store.workHistory = [...nextWorkHistory, ...store.workHistory.filter((w) => w.employeeId !== emp.id)];
      store.contracts = [...nextContracts, ...store.contracts.filter((c) => c.employeeId !== emp.id)];
      store.licenses = [...nextLicenses, ...store.licenses.filter((l) => l.employeeId !== emp.id)];

      syncEmployeeAcrossStore(store, emp);

      if (changes.length > 0) {
        store.profileEditLogs.unshift({
          id: `pel_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          employeeId: emp.id,
          empCode: emp.empCode,
          employeeName: emp.fullName,
          editorId: acc.id,
          editorName: acc.fullName,
          editorRole: acc.role,
          editedAt: now,
          changes,
        });
        if (store.profileEditLogs.length > 800) store.profileEditLogs.length = 800;
        appendAudit(
          acc,
          'Chỉnh sửa Hồ sơ 360°',
          'Hồ sơ Nhân sự',
          emp.id,
          `${emp.empCode} (${changes.map((c) => c.label).join(', ')})`,
          req
        );
      }

      saveStore(store);

      const seeSalary = canViewSalary(store, acc.role);
      res.json({
        employee: sanitizeEmployeeForViewer(store, acc, emp),
        workHistory: nextWorkHistory,
        contracts: seeSalary
          ? nextContracts
          : nextContracts.map((c) => ({ ...c, agreedSalary: 0, positionAllowance: 0 })),
        licenses: nextLicenses,
        profileEditLogs: store.profileEditLogs.filter((l) => l.employeeId === emp.id),
      });
    }
  );

  // ================= ONBOARDING (TUYỂN DỤNG & TIẾP NHẬN NHÂN SỰ MỚI) =================

  const CLINICAL_STAFF_GROUP_SET = new Set<StaffGroup>([
    'doctor',
    'nurse',
    'technician',
    'pharmacist',
    'midwife',
  ]);

  const STAFF_GROUP_VI: Record<StaffGroup, string> = {
    doctor: 'Bác sĩ',
    nurse: 'Điều dưỡng',
    technician: 'Kỹ thuật viên',
    pharmacist: 'Dược sĩ',
    midwife: 'Hộ sinh',
    admin_support: 'Hành chính - Hỗ trợ',
  };

  function parseStaffGroupInput(raw?: string): StaffGroup | null {
    const clean = (raw || '').trim().toLowerCase();
    if (!clean) return null;
    if (clean === 'doctor' || clean.includes('bác sĩ') || clean === 'bs') return 'doctor';
    if (clean === 'nurse' || clean.includes('điều dưỡng') || clean === 'đd') return 'nurse';
    if (clean === 'technician' || clean.includes('kỹ thuật viên') || clean === 'ktv') return 'technician';
    if (clean === 'pharmacist' || clean.includes('dược sĩ') || clean === 'ds') return 'pharmacist';
    if (clean === 'midwife' || clean.includes('hộ sinh')) return 'midwife';
    if (
      clean === 'admin_support' ||
      clean.includes('hành chính') ||
      clean.includes('hỗ trợ') ||
      clean.includes('kế toán')
    ) {
      return 'admin_support';
    }
    return null;
  }

  function parseContractTypeInput(raw?: string): ContractType | null {
    const clean = (raw || '').trim().toLowerCase();
    if (!clean) return null;
    if (clean === 'probation' || clean.includes('thử việc')) return 'probation';
    if (clean === 'permanent' || clean.includes('không xác định')) return 'permanent';
    if (clean === 'fixed_term' || clean.includes('xác định thời hạn') || clean.includes('có thời hạn')) {
      return 'fixed_term';
    }
    if (clean === 'collaborator' || clean.includes('cộng tác')) return 'collaborator';
    return null;
  }

  function parseDateInput(raw?: unknown): string {
    if (!raw) return '';
    if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
      const y = raw.getFullYear();
      const m = String(raw.getMonth() + 1).padStart(2, '0');
      const d = String(raw.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 1000 && raw < 100000) {
      const epoch = new Date(Date.UTC(1899, 11, 30) + raw * 86400000);
      if (!Number.isNaN(epoch.getTime())) return epoch.toISOString().slice(0, 10);
    }
    const str = String(raw).trim();
    if (!str) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const dt = new Date(`${str}T00:00:00Z`);
      return Number.isNaN(dt.getTime()) ? '' : str;
    }
    const vnMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
    if (vnMatch) {
      const dd = vnMatch[1].padStart(2, '0');
      const mm = vnMatch[2].padStart(2, '0');
      const yyyy = vnMatch[3];
      const iso = `${yyyy}-${mm}-${dd}`;
      const dt = new Date(`${iso}T00:00:00Z`);
      return Number.isNaN(dt.getTime()) ? '' : iso;
    }
    return '';
  }

  function excelCellToString(value: unknown): string {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return parseDateInput(value);
    if (typeof value === 'object') {
      const obj = value as { text?: unknown; result?: unknown; richText?: Array<{ text?: string }> };
      if (Array.isArray(obj.richText)) {
        return obj.richText.map((r) => r.text || '').join('').trim();
      }
      if (obj.text !== undefined) return String(obj.text).trim();
      if (obj.result !== undefined) return excelCellToString(obj.result);
    }
    return String(value).trim();
  }

  function generateNextEmpCode(store: ReturnType<typeof getStore>, reserved = new Set<string>()): string {
    let maxNum = 0;
    const used = new Set<string>(reserved);
    for (const emp of store.employees) {
      used.add(emp.empCode.toLowerCase());
      const m = /^AL-NV-(\d+)$/i.exec(emp.empCode.trim());
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    for (const r of store.roster) {
      used.add(r.empCode.toLowerCase());
      const m = /^AL-NV-(\d+)$/i.exec(r.empCode.trim());
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    let nextNum = maxNum + 1;
    let code = `AL-NV-${String(nextNum).padStart(4, '0')}`;
    while (used.has(code.toLowerCase())) {
      nextNum += 1;
      code = `AL-NV-${String(nextNum).padStart(4, '0')}`;
    }
    reserved.add(code.toLowerCase());
    return code;
  }

  interface OnboardingDuplicateResult {
    hasDuplicate: boolean;
    cccd?: string;
    phone?: string;
    email?: string;
    contractNo?: string;
    username?: string;
    licenses: Record<number, string>;
  }

  function checkOnboardingDuplicates(
    store: ReturnType<typeof getStore>,
    input: {
      cccd?: string;
      phone?: string;
      email?: string;
      contractNo?: string;
      username?: string;
      licenseNumbers?: string[];
    }
  ): OnboardingDuplicateResult {
    const res: OnboardingDuplicateResult = { hasDuplicate: false, licenses: {} };
    const cleanCccd = (input.cccd || '').trim();
    if (cleanCccd) {
      const hit = store.employees.find((e) => e.cccd === cleanCccd);
      if (hit) {
        res.cccd = `Số CCCD "${cleanCccd}" đã tồn tại trên hồ sơ ${hit.empCode} (${hit.fullName}).`;
        res.hasDuplicate = true;
      }
    }

    const cleanPhone = (input.phone || '').trim();
    if (cleanPhone) {
      const hit = store.employees.find((e) => e.phone === cleanPhone);
      if (hit) {
        res.phone = `Số điện thoại "${cleanPhone}" đã được đăng ký cho ${hit.empCode} (${hit.fullName}).`;
        res.hasDuplicate = true;
      }
    }

    const cleanEmail = (input.email || '').trim().toLowerCase();
    if (cleanEmail) {
      const hitEmp = store.employees.find((e) => e.email?.toLowerCase() === cleanEmail);
      const hitAcc = store.accounts.find((a) => a.email.toLowerCase() === cleanEmail);
      if (hitEmp) {
        res.email = `Email "${cleanEmail}" đã thuộc về nhân sự ${hitEmp.empCode} (${hitEmp.fullName}).`;
        res.hasDuplicate = true;
      } else if (hitAcc) {
        res.email = `Email "${cleanEmail}" đã được sử dụng trên tài khoản "${hitAcc.username}".`;
        res.hasDuplicate = true;
      }
    }

    const cleanContractNo = (input.contractNo || '').trim().toLowerCase();
    if (cleanContractNo) {
      const hitCtr = store.contracts.find((c) => c.contractNo.toLowerCase() === cleanContractNo);
      if (hitCtr) {
        res.contractNo = `Số hợp đồng "${input.contractNo?.trim()}" đã tồn tại (${hitCtr.empCode} - ${hitCtr.employeeName}).`;
        res.hasDuplicate = true;
      }
    }

    const cleanUsername = (input.username || '').trim().toLowerCase();
    if (cleanUsername) {
      const hitAcc = store.accounts.find((a) => a.username.toLowerCase() === cleanUsername);
      if (hitAcc) {
        res.username = `Tên đăng nhập "${cleanUsername}" đã tồn tại trong hệ thống.`;
        res.hasDuplicate = true;
      }
    }

    if (Array.isArray(input.licenseNumbers)) {
      const seen = new Set<string>();
      input.licenseNumbers.forEach((licRaw, idx) => {
        const cleanLic = (licRaw || '').trim().toLowerCase();
        if (!cleanLic) return;
        if (seen.has(cleanLic)) {
          res.licenses[idx] = `Số CCHN "${licRaw.trim()}" bị trùng ngay trong biểu mẫu.`;
          res.hasDuplicate = true;
          return;
        }
        seen.add(cleanLic);
        const hitLic = store.licenses.find((l) => l.licenseNumber.toLowerCase() === cleanLic);
        if (hitLic) {
          res.licenses[idx] = `Số CCHN "${licRaw.trim()}" đã cấp cho ${hitLic.empCode} (${hitLic.employeeName}).`;
          res.hasDuplicate = true;
        }
      });
    }

    return res;
  }

  function validateOnboardingPayload(
    store: ReturnType<typeof getStore>,
    payload: OnboardingSubmitPayload,
    requireCccd = true
  ): { errors: string[]; duplicateErrors: string[]; normalized: OnboardingSubmitPayload } {
    const errors: string[] = [];
    const duplicateErrors: string[] = [];

    const fullName = (payload.fullName || '').trim();
    if (!fullName || fullName.length > 120) {
      errors.push('Họ và tên là bắt buộc (tối đa 120 ký tự).');
    }

    const gender: 'Nam' | 'Nữ' | 'Khác' =
      payload.gender === 'Nữ' || payload.gender === 'Khác' ? payload.gender : 'Nam';

    const dob = (payload.dob || '').trim();
    if (dob && Number.isNaN(new Date(dob).getTime())) {
      errors.push('Ngày sinh không đúng định dạng YYYY-MM-DD.');
    }

    const cccd = (payload.cccd || '').trim();
    if (requireCccd && !cccd) {
      errors.push('Số CCCD là bắt buộc (12 chữ số).');
    } else if (cccd && !isValidCccd(cccd)) {
      errors.push('Số CCCD phải gồm đúng 12 chữ số.');
    }

    const phone = (payload.phone || '').trim();
    if (!isValidVnPhone(phone)) {
      errors.push('Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).');
    }

    const email = (payload.email || '').trim();
    if (email && !isValidEmail(email)) {
      errors.push('Email không đúng định dạng.');
    }

    const address = (payload.address || '').trim();
    const emergencyContactName = (payload.emergencyContactName || '').trim();
    const emergencyContactPhone = (payload.emergencyContactPhone || '').trim();
    if (emergencyContactPhone && !isValidVnPhone(emergencyContactPhone)) {
      errors.push('SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).');
    }

    const staffGroup = parseStaffGroupInput(payload.staffGroup) || 'doctor';
    if (!STAFF_GROUP_VI[payload.staffGroup]) {
      errors.push('Nhóm nhân sự không hợp lệ.');
    }

    const title = (payload.title || '').trim();
    if (!title || title.length > 100) {
      errors.push('Chức danh công tác là bắt buộc.');
    }

    const degree = (payload.degree || '').trim();
    const specialty = (payload.specialty || '').trim();
    const department = (payload.department || '').trim();
    const matchedDept = store.departments.find(
      (d) => d.active && d.name.toLowerCase() === department.toLowerCase()
    );
    if (!matchedDept) {
      errors.push(`Khoa/Phòng "${department || '(trống)'}" không tồn tại hoặc đã ngừng hoạt động.`);
    }

    const joinDate = (payload.joinDate || '').trim();
    if (!joinDate || Number.isNaN(new Date(joinDate).getTime())) {
      errors.push('Ngày bắt đầu làm việc không hợp lệ.');
    }

    const rawLicenses = Array.isArray(payload.licenses) ? payload.licenses : [];
    const licenses: OnboardingLicenseInput[] = [];
    for (let i = 0; i < rawLicenses.length; i++) {
      const l = rawLicenses[i];
      const licenseNumber = (l.licenseNumber || '').trim();
      const issueDate = (l.issueDate || '').trim();
      const issuedBy = (l.issuedBy || '').trim();
      const scopeOfPractice = (l.scopeOfPractice || '').trim();
      const expiryDate = (l.expiryDate || '').trim();
      const hasAny = licenseNumber || issueDate || issuedBy || scopeOfPractice || expiryDate;
      if (!hasAny) continue;
      if (!licenseNumber || !issueDate || !issuedBy || !scopeOfPractice || !expiryDate) {
        errors.push(
          `Chứng chỉ hành nghề #${i + 1}: cần nhập đầy đủ Số CCHN, Ngày cấp, Nơi cấp, Phạm vi hành nghề và Ngày hết hạn.`
        );
      } else if (new Date(expiryDate).getTime() < new Date(issueDate).getTime()) {
        errors.push(`Chứng chỉ hành nghề "${licenseNumber}": Ngày hết hạn phải sau hoặc bằng Ngày cấp.`);
      }
      licenses.push({ licenseNumber, issueDate, issuedBy, scopeOfPractice, expiryDate });
    }

    if (CLINICAL_STAFF_GROUP_SET.has(staffGroup) && licenses.length === 0) {
      errors.push(
        `Nhóm nhân sự "${STAFF_GROUP_VI[staffGroup]}" bắt buộc phải có ít nhất 1 Chứng chỉ hành nghề (CCHN).`
      );
    }

    const ctr = payload.contract || ({} as OnboardingSubmitPayload['contract']);
    const contractType = parseContractTypeInput(ctr.contractType);
    if (!contractType) {
      errors.push('Loại hợp đồng lao động không hợp lệ.');
    }
    const contractNo = (ctr.contractNo || '').trim();
    if (!contractNo) {
      errors.push('Số hợp đồng lao động là bắt buộc.');
    }
    const startDate = (ctr.startDate || '').trim();
    if (!startDate || Number.isNaN(new Date(startDate).getTime())) {
      errors.push('Ngày bắt đầu hợp đồng không hợp lệ.');
    }
    let endDate = (ctr.endDate || '').trim() || undefined;
    if (contractType && contractType !== 'permanent') {
      if (!endDate || Number.isNaN(new Date(endDate).getTime())) {
        errors.push('Hợp đồng thử việc / xác định thời hạn bắt buộc có Ngày kết thúc.');
      } else if (startDate && new Date(endDate).getTime() <= new Date(startDate).getTime()) {
        errors.push('Ngày kết thúc hợp đồng phải lớn hơn Ngày bắt đầu.');
      }
    } else {
      endDate = undefined;
    }

    const baseSalary = Math.round(Number(ctr.baseSalary) || 0);
    if (!Number.isFinite(baseSalary) || baseSalary <= 0) {
      errors.push('Mức lương cơ bản phải lớn hơn 0 VNĐ.');
    }
    const allowance = Math.max(0, Math.round(Number(ctr.allowance) || 0));
    if (!isSafeAttachmentDataUrl(ctr.attachmentDataUrl)) {
      errors.push('File đính kèm hợp đồng không đúng định dạng cho phép hoặc vượt quá 1.5MB.');
    }

    let createAccount: OnboardingSubmitPayload['createAccount'] = undefined;
    if (payload.createAccount?.enabled) {
      const username = (payload.createAccount.username || '').trim().toLowerCase();
      if (!/^[a-z0-9_.]{3,40}$/.test(username)) {
        errors.push('Tên đăng nhập phải dài 3–40 ký tự, chỉ gồm chữ thường không dấu, số, "." hoặc "_".');
      }
      const targetRole = payload.createAccount.role || 'employee';
      if (!VALID_ROLES.includes(targetRole) || targetRole === 'super_admin') {
        errors.push('Vai trò tài khoản không hợp lệ (không được gán Quản trị viên hệ thống khi tiếp nhận).');
      }
      createAccount = {
        enabled: true,
        username,
        role: targetRole,
      };
    }

    const dup = checkOnboardingDuplicates(store, {
      cccd,
      phone,
      email,
      contractNo,
      username: createAccount?.username,
      licenseNumbers: licenses.map((l) => l.licenseNumber),
    });

    if (dup.cccd) duplicateErrors.push(dup.cccd);
    if (dup.phone) duplicateErrors.push(dup.phone);
    if (dup.email) duplicateErrors.push(dup.email);
    if (dup.contractNo) duplicateErrors.push(dup.contractNo);
    if (dup.username) duplicateErrors.push(dup.username);
    Object.values(dup.licenses).forEach((msg) => duplicateErrors.push(msg));

    return {
      errors,
      duplicateErrors,
      normalized: {
        fullName,
        gender,
        dob: dob || undefined,
        cccd: cccd || undefined,
        phone,
        email: email || undefined,
        address: address || undefined,
        emergencyContactName: emergencyContactName || undefined,
        emergencyContactPhone: emergencyContactPhone || undefined,
        staffGroup,
        title,
        degree: degree || undefined,
        specialty: specialty || undefined,
        department: matchedDept ? matchedDept.name : department,
        joinDate,
        licenses,
        contract: {
          contractType: contractType || 'fixed_term',
          contractNo,
          startDate,
          endDate,
          baseSalary,
          allowance,
          notes: ctr.notes?.trim() || undefined,
          attachmentName: ctr.attachmentName?.trim() || undefined,
          attachmentDataUrl: ctr.attachmentDataUrl || undefined,
        },
        createAccount,
      },
    };
  }

  async function commitOnboardingRecord(params: {
    store: ReturnType<typeof getStore>;
    actor: StoredAccount;
    normalized: OnboardingSubmitPayload;
    empCode: string;
    source: 'wizard' | 'excel';
  }) {
    const { store, actor, normalized, empCode, source } = params;
    const now = new Date().toISOString();
    const uidSuffix = `${Date.now()}_${Math.floor(100 + Math.random() * 899)}`;
    const empId = `emp_${uidSuffix}`;

    const emp: HrEmployee = {
      id: empId,
      empCode,
      fullName: normalized.fullName,
      gender: normalized.gender,
      dob: normalized.dob,
      phone: normalized.phone,
      email: normalized.email,
      address: normalized.address,
      cccd: normalized.cccd,
      emergencyContactName: normalized.emergencyContactName,
      emergencyContactPhone: normalized.emergencyContactPhone,
      educationLevel: normalized.degree || undefined,
      staffGroup: normalized.staffGroup,
      department: normalized.department,
      positionName: normalized.title,
      title: normalized.title,
      degree: normalized.degree,
      specialty: normalized.specialty,
      contractType: normalized.contract.contractType,
      joinDate: normalized.joinDate,
      contractEndDate: normalized.contract.endDate,
      baseSalary: normalized.contract.baseSalary,
      allowance: normalized.contract.allowance || 0,
      status: 'active',
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    };

    store.employees.unshift(emp);
    syncEmployeeToRoster(store, emp);

    const workHistoryItem: EmployeeWorkHistoryItem = {
      id: `wh_${uidSuffix}`,
      employeeId: emp.id,
      toDepartment: emp.department,
      toTitle: emp.title,
      effectiveDate: emp.joinDate,
      note:
        source === 'excel'
          ? 'Tiếp nhận nhân sự mới (nhập danh sách Excel)'
          : 'Tiếp nhận nhân sự mới vào bệnh viện',
      createdAt: now,
    };
    store.workHistory.unshift(workHistoryItem);

    const contract: ContractRecord = {
      id: `ctr_${uidSuffix}`,
      contractNo: normalized.contract.contractNo,
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      department: emp.department,
      contractType: normalized.contract.contractType,
      startDate: normalized.contract.startDate,
      endDate: normalized.contract.endDate,
      agreedSalary: normalized.contract.baseSalary,
      positionAllowance: normalized.contract.allowance || 0,
      status: computeContractStatus(
        normalized.contract.endDate,
        store.systemConfig.contractExpiryAlertDays
      ),
      notes: normalized.contract.notes,
      attachmentName: normalized.contract.attachmentName,
      attachmentDataUrl: normalized.contract.attachmentDataUrl,
      createdBy: actor.id,
      createdAt: now,
      updatedAt: now,
    };
    store.contracts.unshift(contract);

    const createdLicenses: MedicalLicense[] = normalized.licenses.map((l, idx) => {
      const lic: MedicalLicense = {
        id: `lic_${uidSuffix}_${idx}`,
        employeeId: emp.id,
        empCode: emp.empCode,
        employeeName: emp.fullName,
        department: emp.department,
        licenseNumber: l.licenseNumber,
        scopeOfPractice: l.scopeOfPractice,
        issuedBy: l.issuedBy,
        issueDate: l.issueDate,
        expiryDate: l.expiryDate,
        cmeHours: 0,
        cmeRequired: 120,
        status: computeLicenseStatus(
          l.expiryDate,
          0,
          120,
          store.systemConfig.licenseExpiryAlertDays
        ),
        createdBy: actor.id,
        createdAt: now,
        updatedAt: now,
      };
      store.licenses.unshift(lic);
      return lic;
    });

    const currentYear = new Date().getFullYear();
    store.leaveBalances.push({
      id: `lb_${emp.id}_${currentYear}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      department: emp.department,
      year: currentYear,
      entitledDays: 12,
      usedDays: 0,
      compensatoryDays: 0,
    });

    let accountCredentials:
      | { username: string; role: HrRole; temporaryPassword: string; status: 'pending' }
      | undefined;

    if (normalized.createAccount?.enabled && normalized.createAccount.username) {
      const tempPwd = generateTemporaryPassword(10);
      const passwordHash = await bcrypt.hash(tempPwd, 10);
      const targetRole = normalized.createAccount.role || 'employee';
      const accountEmail =
        emp.email || `${normalized.createAccount.username}@anlaohospital.vn`;
      const assignedDepts =
        targetRole === 'dept_head' || targetRole === 'employee' ? [emp.department] : [];

      const newAcc: StoredAccount = {
        id: `acc_${uidSuffix}`,
        uid: `uid_${uidSuffix}`,
        username: normalized.createAccount.username,
        fullName: emp.fullName,
        email: accountEmail,
        role: targetRole,
        department: emp.department,
        assignedDepartments: assignedDepts,
        employeeId: emp.id,
        mustChangePassword: true,
        active: false,
        pendingApproval: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        sessionVersion: 1,
        passwordHash,
        createdAt: now,
        updatedAt: now,
      };
      store.accounts.push(newAcc);
      accountCredentials = {
        username: newAcc.username,
        role: newAcc.role,
        temporaryPassword: tempPwd,
        status: 'pending',
      };
    }

    store.profileEditLogs.unshift({
      id: `pel_${uidSuffix}`,
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      editorId: actor.id,
      editorName: actor.fullName,
      editorRole: actor.role,
      editedAt: now,
      changes: [
        {
          field: 'onboarding',
          label:
            source === 'excel'
              ? 'Tiếp nhận nhân sự mới (Excel)'
              : 'Tiếp nhận nhân sự mới',
          oldValue: 'Chưa có hồ sơ',
          newValue: `${STAFF_GROUP_VI[normalized.staffGroup]} · ${emp.title} · ${emp.department} · HĐ ${contract.contractNo}${
            createdLicenses.length > 0 ? ` · ${createdLicenses.length} CCHN` : ''
          }${accountCredentials ? ` · TK ${accountCredentials.username} (Chờ duyệt)` : ''}`,
        },
      ],
    });
    if (store.profileEditLogs.length > 800) store.profileEditLogs.length = 800;

    return {
      employee: emp,
      workHistoryItem,
      contract,
      licenses: createdLicenses,
      accountCredentials,
    };
  }

  app.post('/api/onboarding/check-duplicates', requireAuth(), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      appendAudit(
        req.user!,
        'ACCESS_DENIED (403)',
        'Tuyển dụng & Tiếp nhận',
        req.path,
        `Vai trò ${req.user!.role} cố kiểm tra trùng dữ liệu tiếp nhận nhân sự`,
        req
      );
      res.status(403).json({
        error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền sử dụng chức năng tiếp nhận nhân sự (403).',
      });
      return;
    }

    const store = getStore();
    const body = req.body as {
      cccd?: string;
      phone?: string;
      email?: string;
      contractNo?: string;
      username?: string;
      licenseNumbers?: string[];
    };
    const result = checkOnboardingDuplicates(store, body || {});
    res.json(result);
  });

  app.post('/api/onboarding/submit', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const acc = req.user!;
    if (!isAdminOrHrRole(acc.role)) {
      appendAudit(
        acc,
        'ACCESS_DENIED (403)',
        'Tuyển dụng & Tiếp nhận',
        req.path,
        `Vai trò ${acc.role} cố tiếp nhận nhân sự mới trái thẩm quyền`,
        req
      );
      res.status(403).json({
        error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền tiếp nhận nhân sự mới (403).',
      });
      return;
    }

    const store = getStore();
    const payload = req.body as OnboardingSubmitPayload;
    const { errors, duplicateErrors, normalized } = validateOnboardingPayload(store, payload, true);

    if (errors.length > 0) {
      res.status(400).json({ error: errors[0], errors });
      return;
    }
    if (duplicateErrors.length > 0) {
      res.status(409).json({ error: duplicateErrors[0], errors: duplicateErrors });
      return;
    }

    const empCode = generateNextEmpCode(store);
    const result = await commitOnboardingRecord({
      store,
      actor: acc,
      normalized,
      empCode,
      source: 'wizard',
    });

    if (result.accountCredentials) {
      store.notifications.unshift({
        id: `noti_${Date.now()}_onb`,
        title: `Tài khoản nhân sự mới chờ duyệt (${result.accountCredentials.username})`,
        content: `${acc.fullName} vừa tiếp nhận ${result.employee.empCode} (${result.employee.fullName} - ${result.employee.department}) và tạo tài khoản đăng nhập "${result.accountCredentials.username}" ở trạng thái Chờ duyệt.`,
        scope: 'hospital',
        category: 'general',
        readByUserIds: [acc.id],
        createdBy: acc.fullName,
        createdAt: new Date().toISOString(),
      });
    }

    saveStore(store);
    appendAudit(
      acc,
      'Tiếp nhận nhân sự mới',
      'Tuyển dụng & Tiếp nhận',
      result.employee.id,
      `${result.employee.empCode} - ${result.employee.fullName} (${STAFF_GROUP_VI[normalized.staffGroup]}, ${result.employee.department}, HĐ ${result.contract.contractNo})`,
      req
    );

    res.status(201).json(result);
  });

  app.get('/api/onboarding/excel-template', requireAuth(), async (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({
        error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền tải file mẫu tiếp nhận nhân sự (403).',
      });
      return;
    }

    const store = getStore();
    const activeDepts = store.departments.filter((d) => d.active);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Bệnh viện Đa khoa Quốc tế An Lão';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('TiepNhanNhanSu');
    const headers = [
      'Họ và tên (*)',
      'Giới tính (Nam/Nữ/Khác)',
      'Ngày sinh (YYYY-MM-DD)',
      'Số CCCD (12 số)',
      'Số điện thoại (10 số) (*)',
      'Email',
      'Địa chỉ',
      'Người liên hệ khẩn cấp',
      'SĐT liên hệ khẩn cấp',
      'Nhóm nhân sự (*)',
      'Chức danh (*)',
      'Học vị',
      'Chuyên khoa',
      'Khoa / Phòng (*)',
      'Ngày bắt đầu làm việc (YYYY-MM-DD) (*)',
      'Số CCHN',
      'Ngày cấp CCHN (YYYY-MM-DD)',
      'Nơi cấp CCHN',
      'Phạm vi hành nghề',
      'Ngày hết hạn CCHN (YYYY-MM-DD)',
      'Loại hợp đồng (*)',
      'Số hợp đồng (*)',
      'Ngày bắt đầu HĐ (YYYY-MM-DD) (*)',
      'Ngày kết thúc HĐ (YYYY-MM-DD)',
      'Mức lương cơ bản (VNĐ) (*)',
      'Phụ cấp (VNĐ)',
    ];

    const headerRow = sheet.addRow(headers);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1D4ED8' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.height = 32;

    const dept1 = activeDepts[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch';
    const dept2 = activeDepts[1]?.name || dept1;

    sheet.addRow([
      'BS. Nguyễn Văn An',
      'Nam',
      '1990-05-14',
      '031090001122',
      '0912345601',
      'an.nv@anlaohospital.vn',
      'Thị trấn An Lão, Hải Phòng',
      'Nguyễn Thị Bình (Vợ)',
      '0912345602',
      'Bác sĩ',
      'Bác sĩ Điều trị',
      'Thạc sĩ Y khoa',
      'Nội tổng quát',
      dept1,
      '2026-12-05',
      '009812/BYT-CCHN',
      '2022-06-01',
      'Sở Y tế Hải Phòng',
      'Khám bệnh, chữa bệnh chuyên khoa Nội',
      '2028-06-01',
      'Xác định thời hạn',
      'HĐLĐ-2026-0901',
      '2026-12-05',
      '2028-12-05',
      22000000,
      4500000,
    ]);

    sheet.addRow([
      'ĐD. Trần Thị Mai Linh',
      'Nữ',
      '1996-09-20',
      '031196003344',
      '0987654301',
      'linh.ttm@anlaohospital.vn',
      'Kiến An, Hải Phòng',
      'Trần Văn Minh (Bố)',
      '0987654302',
      'Điều dưỡng',
      'Điều dưỡng viên',
      'Cử nhân Điều dưỡng',
      'Chăm sóc cấp cứu',
      dept2,
      '2026-12-05',
      '009845/HP-CCHN',
      '2023-03-15',
      'Sở Y tế Hải Phòng',
      'Thực hiện kỹ thuật chăm sóc điều dưỡng',
      '2028-03-15',
      'Thử việc',
      'HĐTV-2026-0902',
      '2026-12-05',
      '2027-02-05',
      11500000,
      2000000,
    ]);

    sheet.columns.forEach((col, i) => {
      col.width = i === 0 || i === 13 || i === 18 ? 30 : 20;
    });

    const guide = workbook.addWorksheet('HuongDan_DanhMuc');
    guide.addRow(['HƯỚNG DẪN NHẬP FILE TIẾP NHẬN NHÂN SỰ MỚI - BỆNH VIỆN ĐA KHOA QUỐC TẾ AN LÃO']).font = {
      bold: true,
      color: { argb: 'FF1D4ED8' },
      size: 12,
    };
    guide.addRow(['1. Không đổi thứ tự các cột ở sheet TiepNhanNhanSu. Định dạng ngày: YYYY-MM-DD (ví dụ 2026-12-05).']);
    guide.addRow(['2. Nhóm nhân sự hợp lệ: Bác sĩ | Điều dưỡng | Kỹ thuật viên | Dược sĩ | Hộ sinh | Hành chính - Hỗ trợ.']);
    guide.addRow(['3. Các nhóm Bác sĩ, Điều dưỡng, Kỹ thuật viên, Dược sĩ, Hộ sinh BẮT BUỘC điền đầy đủ cột CCHN (cột 16–20).']);
    guide.addRow(['4. Loại hợp đồng hợp lệ: Thử việc | Xác định thời hạn | Không xác định thời hạn.']);
    guide.addRow([]);
    const deptTitleRow = guide.addRow(['DANH SÁCH KHOA / PHÒNG HỢP LỆ TRONG BỆNH VIỆN']);
    deptTitleRow.font = { bold: true };
    activeDepts.forEach((d) => {
      guide.addRow([d.name, d.code]);
    });
    guide.getColumn(1).width = 58;
    guide.getColumn(2).width = 20;

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="mau-tiep-nhan-nhan-su-an-lao.xlsx"'
    );
    res.send(Buffer.from(buffer));
  });

  app.post('/api/onboarding/parse-excel', requireAuth(), async (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({
        error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền nhập file Excel tiếp nhận nhân sự (403).',
      });
      return;
    }

    const { fileBase64 } = req.body as { fileBase64?: string };
    if (!fileBase64 || typeof fileBase64 !== 'string') {
      res.status(400).json({ error: 'Vui lòng chọn file Excel (.xlsx) hợp lệ.' });
      return;
    }

    const cleanB64 = fileBase64.includes(',') ? fileBase64.split(',').pop() || '' : fileBase64;
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'File Excel rỗng hoặc vượt quá dung lượng tối đa 2MB.' });
      return;
    }

    try {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      const sheet = workbook.worksheets[0];
      if (!sheet) {
        res.status(400).json({ error: 'File Excel không có trang dữ liệu (worksheet).' });
        return;
      }

      const store = getStore();
      const rows: OnboardingExcelPreviewRow[] = [];
      const seenCccd = new Set<string>();
      const seenPhone = new Set<string>();
      const seenEmail = new Set<string>();
      const seenContractNo = new Set<string>();
      const seenLicenseNo = new Set<string>();

      const rowCount = Math.min(sheet.rowCount, 301);
      for (let r = 2; r <= rowCount; r++) {
        const row = sheet.getRow(r);
        const vals: string[] = [];
        for (let c = 1; c <= 26; c++) {
          const cellVal = row.getCell(c).value;
          if ([3, 15, 17, 20, 23, 24].includes(c)) {
            vals.push(parseDateInput(cellVal) || excelCellToString(cellVal));
          } else {
            vals.push(excelCellToString(cellVal));
          }
        }

        if (vals.every((v) => !v)) continue;

        const parsedGroup = parseStaffGroupInput(vals[9]);
        const parsedContractType = parseContractTypeInput(vals[20]);
        const genderRaw = vals[1];
        const gender: 'Nam' | 'Nữ' | 'Khác' =
          genderRaw === 'Nữ' ? 'Nữ' : genderRaw === 'Khác' ? 'Khác' : 'Nam';

        const licenseNumber = vals[15];
        const issueDate = vals[16];
        const issuedBy = vals[17];
        const scopeOfPractice = vals[18];
        const expiryDate = vals[19];
        const hasAnyLicense = Boolean(
          licenseNumber || issueDate || issuedBy || scopeOfPractice || expiryDate
        );

        const candidatePayload: OnboardingSubmitPayload = {
          fullName: vals[0],
          gender,
          dob: vals[2] || undefined,
          cccd: vals[3] || undefined,
          phone: vals[4],
          email: vals[5] || undefined,
          address: vals[6] || undefined,
          emergencyContactName: vals[7] || undefined,
          emergencyContactPhone: vals[8] || undefined,
          staffGroup: parsedGroup || 'doctor',
          title: vals[10],
          degree: vals[11] || undefined,
          specialty: vals[12] || undefined,
          department: vals[13],
          joinDate: vals[14],
          licenses: hasAnyLicense
            ? [
                {
                  licenseNumber,
                  issueDate,
                  issuedBy,
                  scopeOfPractice,
                  expiryDate,
                },
              ]
            : [],
          contract: {
            contractType: parsedContractType || 'fixed_term',
            contractNo: vals[21],
            startDate: vals[22],
            endDate: vals[23] || undefined,
            baseSalary: Number(vals[24].replace(/[^\d.-]/g, '')) || 0,
            allowance: Number(vals[25].replace(/[^\d.-]/g, '')) || 0,
          },
        };

        const { errors, duplicateErrors, normalized } = validateOnboardingPayload(
          store,
          candidatePayload,
          true
        );

        const rowErrors = [...errors];
        if (!parsedGroup) {
          rowErrors.unshift(`Nhóm nhân sự "${vals[9] || '(trống)'}" không hợp lệ.`);
        }
        if (!parsedContractType) {
          rowErrors.unshift(`Loại hợp đồng "${vals[20] || '(trống)'}" không hợp lệ.`);
        }

        const rowWarnings = [...duplicateErrors];

        if (normalized.cccd) {
          if (seenCccd.has(normalized.cccd)) {
            rowWarnings.push(`Số CCCD "${normalized.cccd}" bị trùng với dòng trước trong file.`);
          } else seenCccd.add(normalized.cccd);
        }
        if (normalized.phone) {
          if (seenPhone.has(normalized.phone)) {
            rowWarnings.push(`Số điện thoại "${normalized.phone}" bị trùng với dòng trước trong file.`);
          } else seenPhone.add(normalized.phone);
        }
        if (normalized.email) {
          const em = normalized.email.toLowerCase();
          if (seenEmail.has(em)) {
            rowWarnings.push(`Email "${normalized.email}" bị trùng với dòng trước trong file.`);
          } else seenEmail.add(em);
        }
        if (normalized.contract.contractNo) {
          const cn = normalized.contract.contractNo.toLowerCase();
          if (seenContractNo.has(cn)) {
            rowWarnings.push(`Số hợp đồng "${normalized.contract.contractNo}" bị trùng với dòng trước trong file.`);
          } else seenContractNo.add(cn);
        }
        normalized.licenses.forEach((l) => {
          const ln = l.licenseNumber.toLowerCase();
          if (ln) {
            if (seenLicenseNo.has(ln)) {
              rowWarnings.push(`Số CCHN "${l.licenseNumber}" bị trùng với dòng trước trong file.`);
            } else seenLicenseNo.add(ln);
          }
        });

        const uniqueErrors = Array.from(new Set(rowErrors));
        const uniqueWarnings = Array.from(new Set(rowWarnings));

        rows.push({
          rowNumber: r,
          valid: uniqueErrors.length === 0 && uniqueWarnings.length === 0,
          errors: uniqueErrors,
          warnings: uniqueWarnings,
          data: normalized,
        });
      }

      if (rows.length === 0) {
        res.status(400).json({ error: 'File Excel chưa có dòng dữ liệu nhân sự nào.' });
        return;
      }

      res.json({ rows });
    } catch {
      res.status(400).json({
        error: 'Không thể đọc file Excel. Vui lòng sử dụng đúng định dạng .xlsx từ file mẫu.',
      });
    }
  });

  app.post('/api/onboarding/bulk-import', requireAuth(), async (req: AuthedRequest, res: Response) => {
    const acc = req.user!;
    if (!isAdminOrHrRole(acc.role)) {
      appendAudit(
        acc,
        'ACCESS_DENIED (403)',
        'Tuyển dụng & Tiếp nhận',
        req.path,
        `Vai trò ${acc.role} cố nhập hàng loạt nhân sự trái thẩm quyền`,
        req
      );
      res.status(403).json({
        error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới có quyền nhập hàng loạt nhân sự mới (403).',
      });
      return;
    }

    const { rows } = req.body as { rows?: OnboardingSubmitPayload[] };
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > 300) {
      res.status(400).json({ error: 'Danh sách nhân sự nhập hàng loạt không hợp lệ (1–300 dòng).' });
      return;
    }

    const store = getStore();
    const reservedCodes = new Set<string>();
    const imported: Array<{
      employee: HrEmployee;
      contract: ContractRecord;
      licenses: MedicalLicense[];
    }> = [];
    const failedRows: Array<{ index: number; fullName: string; message: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const payload = rows[i];
      const { errors, duplicateErrors, normalized } = validateOnboardingPayload(store, payload, true);
      if (errors.length > 0 || duplicateErrors.length > 0) {
        failedRows.push({
          index: i + 1,
          fullName: payload?.fullName || `Dòng ${i + 1}`,
          message: [...errors, ...duplicateErrors].join(' | '),
        });
        continue;
      }

      const empCode = generateNextEmpCode(store, reservedCodes);
      const committed = await commitOnboardingRecord({
        store,
        actor: acc,
        normalized,
        empCode,
        source: 'excel',
      });
      imported.push({
        employee: committed.employee,
        contract: committed.contract,
        licenses: committed.licenses,
      });
    }

    if (imported.length === 0) {
      res.status(400).json({
        error: failedRows[0]?.message || 'Không có dòng nhân sự nào hợp lệ để nhập.',
        failedRows,
      });
      return;
    }

    saveStore(store);
    appendAudit(
      acc,
      'Nhập hàng loạt nhân sự mới (Excel)',
      'Tuyển dụng & Tiếp nhận',
      undefined,
      `Đã tiếp nhận ${imported.length} nhân sự (${imported.map((x) => x.employee.empCode).join(', ')})${
        failedRows.length ? ` · Bỏ qua ${failedRows.length} dòng lỗi` : ''
      }`,
      req
    );

    res.status(201).json({
      importedCount: imported.length,
      imported,
      failedRows,
    });
  });

  app.post('/api/profile-change-requests', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const { fieldLabel, newValue, reason } = req.body as {
      fieldLabel?: string;
      newValue?: string;
      reason?: string;
    };
    const emp = store.employees.find((e) => e.id === acc.employeeId);
    if (!emp) {
      res.status(400).json({ error: 'Tài khoản chưa liên kết hồ sơ nhân viên.' });
      return;
    }
    if (!fieldLabel?.trim() || !newValue?.trim() || !reason?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ trường thông tin, giá trị mới và lý do.' });
      return;
    }
    const item = {
      id: `pcr_${Date.now()}`,
      requestCode: `YC-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      department: emp.department,
      fieldLabel: fieldLabel.trim(),
      newValue: newValue.trim(),
      reason: reason.trim(),
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };
    store.profileChangeRequests.unshift(item);
    saveStore(store);
    pushNotification({
      title: `Yêu cầu đổi thông tin hồ sơ: ${emp.fullName}`,
      content: `${fieldLabel}: ${newValue} (Lý do: ${reason})`,
      scope: 'department',
      targetDepartment: 'Phòng Tổ chức Nhân sự & Hành chính',
      category: 'approval',
      createdBy: acc.fullName,
    });
    res.status(201).json({ request: item });
  });

  app.patch(
    '/api/profile-change-requests/:id',
    requireAuth(),
    requirePerm('employees', 'update'),
    (req: AuthedRequest, res: Response) => {
      if (!isAdminOrHrRole(req.user!.role)) {
        res.status(403).json({ error: 'Chỉ Quản trị viên hoặc Phòng Nhân sự mới được duyệt yêu cầu thay đổi thông tin hồ sơ.' });
        return;
      }
      const store = getStore();
      const item = store.profileChangeRequests.find((p) => p.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Không tìm thấy yêu cầu.' });
        return;
      }
      const { status } = req.body as { status?: 'approved' | 'rejected' };
      if (status !== 'approved' && status !== 'rejected') {
        res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
        return;
      }
      item.status = status;
      item.reviewedBy = req.user!.fullName;
      saveStore(store);
      appendAudit(req.user!, 'Xử lý yêu cầu đổi thông tin hồ sơ', 'Hồ sơ Nhân sự', item.id, `${item.employeeName}: ${item.fieldLabel} -> ${status}`, req);
      res.json({ request: item });
    }
  );

  // ================= CONTRACTS & APPENDICES =================

  app.get('/api/contracts', requireAuth(), requirePerm('contracts', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'contracts');
    const scoped = filterByScope(store.contracts, acc, scope);
    const ids = new Set(scoped.map((c) => c.id));
    const seeSalary = canViewSalary(store, acc.role);
    const safeContracts = seeSalary
      ? scoped
      : scoped.map((c) => ({ ...c, agreedSalary: 0, positionAllowance: 0 }));
    const safeAppendices = store.contractAppendices
      .filter((a) => ids.has(a.contractId))
      .map((a) => (seeSalary ? a : { ...a, salaryDelta: 0 }));

    res.json({
      contracts: safeContracts,
      appendices: safeAppendices,
    });
  });

  app.post('/api/contracts', requireAuth(), requirePerm('contracts', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const body = req.body as {
      employeeId?: string;
      contractNo?: string;
      contractType?: ContractType;
      startDate?: string;
      endDate?: string;
      agreedSalary?: number;
      positionAllowance?: number;
      notes?: string;
    };
    const emp = store.employees.find((e) => e.id === body.employeeId);
    if (!emp || !body.contractNo?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự và nhập Số hợp đồng.' });
      return;
    }
    if (store.contracts.some((c) => c.contractNo.toLowerCase() === body.contractNo!.trim().toLowerCase())) {
      res.status(409).json({ error: 'Số hợp đồng đã tồn tại trong hệ thống.' });
      return;
    }
    // Terminate any previous active main contract when activating a new one
    store.contracts.forEach((c) => {
      if (c.employeeId === emp.id && (c.status === 'active' || c.status === 'expiring_soon')) {
        c.status = 'terminated';
        c.updatedAt = new Date().toISOString();
      }
    });

    const now = new Date().toISOString();
    const remainDays = body.endDate ? Math.ceil((new Date(body.endDate).getTime() - Date.now()) / 86400000) : 9999;
    const status: ContractStatus =
      remainDays <= 0 ? 'expired' : remainDays <= store.systemConfig.contractExpiryAlertDays ? 'expiring_soon' : 'active';

    const ctr: ContractRecord = {
      id: `ctr_${Date.now()}`,
      contractNo: body.contractNo.trim(),
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      department: emp.department,
      contractType: body.contractType || 'fixed_term',
      startDate: body.startDate || now.slice(0, 10),
      endDate: body.endDate || undefined,
      agreedSalary: Math.max(0, Number(body.agreedSalary) || emp.baseSalary),
      positionAllowance: Math.max(0, Number(body.positionAllowance) || emp.allowance),
      status,
      notes: body.notes?.trim() || undefined,
      createdBy: req.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    store.contracts.unshift(ctr);
    emp.contractType = ctr.contractType;
    emp.contractEndDate = ctr.endDate;
    emp.baseSalary = ctr.agreedSalary;
    emp.allowance = ctr.positionAllowance;
    emp.updatedAt = now;
    saveStore(store);

    appendAudit(req.user!, 'Tạo / Gia hạn Hợp đồng lao động', 'Hợp đồng lao động', ctr.id, `${ctr.contractNo} - ${emp.fullName}`, req);
    res.status(201).json({ contract: ctr });
  });

  app.post(
    '/api/contracts/:id/appendices',
    requireAuth(),
    requirePerm('contracts', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const ctr = store.contracts.find((c) => c.id === req.params.id);
      if (!ctr) {
        res.status(404).json({ error: 'Không tìm thấy hợp đồng gốc.' });
        return;
      }
      const { appendixNo, effectiveDate, salaryDelta, summary } = req.body as {
        appendixNo?: string;
        effectiveDate?: string;
        salaryDelta?: number;
        summary?: string;
      };
      if (!appendixNo?.trim() || !summary?.trim()) {
        res.status(400).json({ error: 'Vui lòng nhập Số phụ lục và Nội dung điều chỉnh.' });
        return;
      }
      const now = new Date().toISOString();
      const appItem = {
        id: `app_${Date.now()}`,
        contractId: ctr.id,
        appendixNo: appendixNo.trim(),
        effectiveDate: effectiveDate || now.slice(0, 10),
        salaryDelta: Number(salaryDelta) || 0,
        summary: summary.trim(),
        createdBy: req.user!.id,
        createdAt: now,
      };
      store.contractAppendices.unshift(appItem);
      if (appItem.salaryDelta !== 0) {
        ctr.agreedSalary = Math.max(0, ctr.agreedSalary + appItem.salaryDelta);
        ctr.updatedAt = now;
        const emp = store.employees.find((e) => e.id === ctr.employeeId);
        if (emp) {
          emp.baseSalary = ctr.agreedSalary;
          emp.updatedAt = now;
        }
      }
      saveStore(store);
      appendAudit(req.user!, 'Thêm Phụ lục Hợp đồng', 'Hợp đồng lao động', ctr.id, `${appItem.appendixNo} (${ctr.contractNo})`, req);
      res.status(201).json({ appendix: appItem, contract: ctr });
    }
  );

  app.patch(
    '/api/contracts/:id',
    requireAuth(),
    requirePerm('contracts', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const ctr = store.contracts.find((c) => c.id === req.params.id);
      if (!ctr) {
        res.status(404).json({ error: 'Không tìm thấy hợp đồng.' });
        return;
      }
      const { status, endDate } = req.body as { status?: ContractStatus; endDate?: string };
      if (status) ctr.status = status;
      if (endDate !== undefined) ctr.endDate = endDate || undefined;
      ctr.updatedAt = new Date().toISOString();
      saveStore(store);
      appendAudit(req.user!, 'Cập nhật trạng thái Hợp đồng', 'Hợp đồng lao động', ctr.id, `${ctr.contractNo} -> ${ctr.status}`, req);
      res.json({ contract: ctr });
    }
  );

  // ================= SHIFTS & ATTENDANCE =================

  app.get('/api/shifts', requireAuth(), requirePerm('shifts', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const scope = getScopeForUser(req.user!, 'shifts');
    res.json({ shifts: filterByScope(store.shifts, req.user!, scope) });
  });

  app.post('/api/shifts', requireAuth(), requirePerm('shifts', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const body = req.body as {
      employeeId?: string;
      shiftDate?: string;
      shiftType?: ShiftType;
      allowanceAmount?: number;
      notes?: string;
    };
    const staff = store.roster.find((r) => r.id === body.employeeId);
    if (!staff) {
      res.status(400).json({ error: 'Không tìm thấy cán bộ trong danh bạ.' });
      return;
    }
    const scope = getScopeForUser(acc, 'shifts');
    if (scope === 'dept' && !getDeptSet(acc).has(staff.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được phân ca trực cho nhân sự thuộc khoa mình (403).' });
      return;
    }

    const now = new Date().toISOString();
    const shiftType: ShiftType =
      body.shiftType && ['morning', 'afternoon', 'night_duty', 'on_call_24h', 'training'].includes(body.shiftType)
        ? body.shiftType
        : 'night_duty';
    const targetShiftDate = body.shiftDate || now.slice(0, 10);

    const newWindows = getShiftWindows({
      id: 'tmp',
      shiftCode: 'TMP',
      employeeId: staff.id,
      employeeName: staff.fullName,
      department: staff.department,
      shiftDate: targetShiftDate,
      shiftType,
      allowanceAmount: 0,
      status: 'scheduled',
      createdBy: acc.id,
    });

    for (const w of newWindows) {
      const sTime = `${String(Math.floor(w.startMin / 60)).padStart(2, '0')}:${String(w.startMin % 60).padStart(2, '0')}`;
      const eTime = `${String(Math.floor(Math.min(1439, w.endMin) / 60)).padStart(2, '0')}:${String(Math.min(1439, w.endMin) % 60).padStart(2, '0')}`;
      const trainingConflict = findShiftConflictForWindow(
        store.shifts.filter((s) => s.shiftType === 'training'),
        staff.id,
        w.date,
        w.date,
        sTime,
        eTime
      );
      if (trainingConflict) {
        res.status(409).json({
          error: `Nhân sự ${staff.fullName} đang có lịch học CME (${trainingConflict.shift.notes || trainingConflict.shift.shiftCode}) trùng khung giờ ngày ${trainingConflict.overlapDate}.`,
        });
        return;
      }
    }

    const shift: DutyShift = {
      id: `shf_${Date.now()}`,
      shiftCode: `TR-${now.slice(2, 10).replace(/-/g, '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: staff.id,
      employeeName: staff.fullName,
      title: staff.title,
      department: staff.department,
      shiftDate: targetShiftDate,
      shiftType,
      allowanceAmount: Math.max(0, Number(body.allowanceAmount) || 0),
      status: 'scheduled',
      notes: body.notes?.trim() || undefined,
      createdBy: acc.id,
      createdAt: now,
      updatedAt: now,
    };
    store.shifts.unshift(shift);
    saveStore(store);
    appendAudit(acc, 'Phân lịch trực 24/24', 'Lịch trực & Chấm công', shift.id, `${staff.fullName} · ${shift.shiftDate}`, req);
    res.status(201).json({ shift });
  });

  app.patch('/api/shifts/:id', requireAuth(), requirePerm('shifts', 'update'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const shift = store.shifts.find((s) => s.id === req.params.id);
    if (!shift) {
      res.status(404).json({ error: 'Không tìm thấy ca trực.' });
      return;
    }
    const scope = getScopeForUser(acc, 'shifts');
    const body = req.body as {
      status?: ShiftStatus;
      allowanceAmount?: number;
      shiftType?: ShiftType;
      shiftDate?: string;
      notes?: string;
    };

    if (scope === 'dept' && !getDeptSet(acc).has(shift.department)) {
      res.status(403).json({ error: 'Không có quyền sửa ca trực khoa khác (403).' });
      return;
    }
    if (scope === 'self') {
      if (!acc.employeeId || shift.employeeId !== acc.employeeId) {
        res.status(403).json({ error: 'Chỉ được phép Check-in / Check-out ca trực của chính mình (403).' });
        return;
      }
      const isValidCheckIn = shift.status === 'scheduled' && body.status === 'checked_in';
      const isValidCheckOut = shift.status === 'checked_in' && body.status === 'completed';
      if (!isValidCheckIn && !isValidCheckOut) {
        res.status(403).json({ error: 'Nhân viên chỉ được thao tác Check-in nhận ca hoặc Check-out hoàn thành ca.' });
        return;
      }
      shift.status = body.status!;
      if (isValidCheckIn) shift.checkedInAt = new Date().toISOString();
      if (isValidCheckOut) shift.checkedOutAt = new Date().toISOString();
    } else {
      if (body.status) shift.status = body.status;
      if (body.allowanceAmount !== undefined) shift.allowanceAmount = Math.max(0, Number(body.allowanceAmount) || 0);
      if (body.shiftType) shift.shiftType = body.shiftType;
      if (body.shiftDate) shift.shiftDate = body.shiftDate;
      if (body.notes !== undefined) shift.notes = body.notes;
      if (body.status === 'checked_in' && !shift.checkedInAt) shift.checkedInAt = new Date().toISOString();
      if (body.status === 'completed' && !shift.checkedOutAt) shift.checkedOutAt = new Date().toISOString();
    }
    shift.updatedAt = new Date().toISOString();
    saveStore(store);
    appendAudit(acc, 'Cập nhật lịch trực / Check-in-out', 'Lịch trực & Chấm công', shift.id, `${shift.shiftCode} -> ${shift.status}`, req);
    res.json({ shift });
  });

  app.delete('/api/shifts/:id', requireAuth(), requirePerm('shifts', 'delete'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const idx = store.shifts.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Không tìm thấy ca trực.' });
      return;
    }
    const target = store.shifts[idx];
    if (getScopeForUser(req.user!, 'shifts') === 'dept' && !getDeptSet(req.user!).has(target.department)) {
      res.status(403).json({ error: 'Không thể xóa ca trực khoa khác (403).' });
      return;
    }
    store.shifts.splice(idx, 1);
    saveStore(store);
    appendAudit(req.user!, 'Xóa lịch trực', 'Lịch trực & Chấm công', target.id, target.shiftCode, req);
    res.json({ ok: true });
  });

  app.get('/api/attendance', requireAuth(), requirePerm('attendance', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'attendance');
    res.json({
      attendance: filterByScope(store.attendance, acc, scope),
      adjustments: filterByScope(store.attendanceAdjustments, acc, scope),
    });
  });

  app.post(
    '/api/attendance/punch',
    requireAuth(),
    requirePerm('attendance', 'create'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const empId = req.body.employeeId && getScopeForUser(acc, 'attendance') === 'all' ? req.body.employeeId : acc.employeeId;
      const staff = store.roster.find((r) => r.id === empId);
      if (!staff) {
        res.status(400).json({ error: 'Tài khoản chưa liên kết mã nhân viên để chấm công.' });
        return;
      }
      const now = new Date();
      const workDate = now.toISOString().slice(0, 10);
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      let rec = store.attendance.find((a) => a.employeeId === staff.id && a.workDate === workDate);
      if (!rec) {
        rec = {
          id: `att_${Date.now()}`,
          employeeId: staff.id,
          empCode: staff.empCode,
          employeeName: staff.fullName,
          department: staff.department,
          workDate,
          month: workDate.slice(0, 7),
          shiftLabel: 'Hành chính (07:30 - 16:30)',
          checkInTime: timeStr,
          workUnits: 0.5,
          lateMinutes: 0,
          earlyMinutes: 0,
          otHours: 0,
          status: 'present',
          lockState: 'open',
        };
        store.attendance.unshift(rec);
      } else {
        if (rec.lockState === 'locked_for_payroll') {
          res.status(409).json({ error: 'Bảng công ngày này đã khóa sổ tính lương.' });
          return;
        }
        rec.checkOutTime = timeStr;
        rec.workUnits = 1.0;
        rec.status = 'present';
      }
      saveStore(store);
      appendAudit(acc, 'Chấm công vào/ra', 'Chấm công', rec.id, `${staff.fullName} · ${workDate} ${timeStr}`, req);
      res.json({ record: rec });
    }
  );

  app.post(
    '/api/attendance/adjustments',
    requireAuth(),
    requirePerm('attendance', 'create'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const { attendanceId, employeeId, workDate, requestType, requestedCheckIn, requestedCheckOut, requestedOtHours, reason } =
        req.body as Partial<AttendanceAdjustment>;
      const scope = getScopeForUser(acc, 'attendance');
      const targetEmpId = scope === 'self' ? acc.employeeId : employeeId || acc.employeeId;
      const staff = store.roster.find((r) => r.id === targetEmpId);
      if (!staff || !reason?.trim()) {
        res.status(400).json({ error: 'Vui lòng chọn nhân sự và nhập lý do giải trình công.' });
        return;
      }
      if (scope === 'dept' && !getDeptSet(acc).has(staff.department)) {
        res.status(403).json({ error: 'Trưởng khoa chỉ được lập giải trình cho nhân sự thuộc khoa mình (403).' });
        return;
      }
      const now = new Date().toISOString();
      const adj: AttendanceAdjustment = {
        id: `adj_${Date.now()}`,
        adjustmentCode: `DC-${now.slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
        attendanceId,
        employeeId: staff.id,
        employeeName: staff.fullName,
        department: staff.department,
        workDate: workDate || now.slice(0, 10),
        requestType: requestType || 'forgot_punch',
        requestedCheckIn,
        requestedCheckOut,
        requestedOtHours: Number(requestedOtHours) || 0,
        reason: reason.trim(),
        status: 'pending_dept',
        createdBy: acc.id,
        createdAt: now,
        updatedAt: now,
      };
      store.attendanceAdjustments.unshift(adj);
      saveStore(store);
      appendAudit(acc, 'Gửi yêu cầu điều chỉnh / giải trình công', 'Chấm công', adj.id, `${staff.fullName} (${adj.workDate})`, req);
      res.status(201).json({ adjustment: adj });
    }
  );

  app.patch(
    '/api/attendance/adjustments/:id',
    requireAuth(),
    requirePerm('attendance', 'approve'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const adj = store.attendanceAdjustments.find((a) => a.id === req.params.id);
      if (!adj) {
        res.status(404).json({ error: 'Không tìm thấy đơn giải trình công.' });
        return;
      }
      if (adj.status === 'approved' || adj.status === 'rejected') {
        res.status(409).json({ error: 'Đơn giải trình công này đã được xử lý trước đó.' });
        return;
      }
      if (isSelfApproval(acc, adj.employeeId, adj.createdBy)) {
        res.status(403).json({ error: 'Không được phép tự duyệt yêu cầu điều chỉnh công của chính mình (403).' });
        return;
      }
      if (getScopeForUser(acc, 'attendance') === 'dept' && !getDeptSet(acc).has(adj.department)) {
        res.status(403).json({ error: 'Trưởng khoa chỉ được xác nhận công thuộc khoa mình (403).' });
        return;
      }

      const { decision, reviewNote } = req.body as { decision?: 'approved' | 'rejected'; reviewNote?: string };
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Quyết định không hợp lệ.' });
        return;
      }

      if (acc.role === 'dept_head') {
        if (adj.status !== 'pending_dept') {
          res.status(403).json({ error: 'Đơn đang chờ Phòng Nhân sự xử lý, Trưởng khoa không thể duyệt bước này (403).' });
          return;
        }
        adj.status = decision === 'rejected' ? 'rejected' : 'pending_hr';
        adj.deptReviewer = acc.fullName;
        adj.reviewNote = reviewNote?.trim();
      } else if (['hr_manager', 'director'].includes(acc.role)) {
        if (decision === 'rejected') {
          adj.status = 'rejected';
        } else {
          adj.status = 'approved';
          const att = store.attendance.find((x) => x.id === adj.attendanceId);
          if (att) {
            if (adj.requestedCheckIn) att.checkInTime = adj.requestedCheckIn;
            if (adj.requestedCheckOut) att.checkOutTime = adj.requestedCheckOut;
            if (adj.requestedOtHours) att.otHours = adj.requestedOtHours;
            att.workUnits = 1.0;
            att.status = adj.requestType === 'overtime' ? 'overtime' : 'present';
            att.lateMinutes = 0;
          }
        }
        adj.hrReviewer = acc.fullName;
        adj.reviewNote = reviewNote?.trim();
      } else {
        res.status(403).json({ error: 'Bạn không có thẩm quyền phê duyệt giải trình công (403).' });
        return;
      }
      adj.updatedAt = new Date().toISOString();
      saveStore(store);

      appendApprovalHistory({
        module: 'Chấm công',
        requestCode: adj.adjustmentCode,
        targetSummary: `${adj.employeeName} · Ngày ${adj.workDate}`,
        stepLabel: acc.role === 'dept_head' ? 'Trưởng khoa xác nhận' : 'Phòng Nhân sự duyệt',
        decision,
        actor: acc,
        comment: reviewNote,
      });
      res.json({ adjustment: adj });
    }
  );

  app.post(
    '/api/attendance/lock',
    requireAuth(),
    requirePerm('attendance', 'approve'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const { month, department, targetState } = req.body as {
        month?: string;
        department?: string;
        targetState?: 'dept_confirmed' | 'locked_for_payroll';
      };
      if (!month) {
        res.status(400).json({ error: 'Thiếu kỳ tháng chốt công.' });
        return;
      }
      if (targetState === 'locked_for_payroll' && !['hr_manager', 'director'].includes(acc.role)) {
        res.status(403).json({ error: 'Chỉ Trưởng phòng Nhân sự hoặc Ban Giám đốc được khóa sổ bảng công chuyển Kế toán.' });
        return;
      }
      let updated = 0;
      store.attendance.forEach((a) => {
        if (a.month !== month) return;
        if (department && department !== 'ALL' && a.department !== department) return;
        if (acc.role === 'dept_head' && !getDeptSet(acc).has(a.department)) return;
        if (targetState === 'dept_confirmed') {
          a.lockState = 'dept_confirmed';
          a.confirmedByDept = acc.fullName;
          updated += 1;
        } else if (targetState === 'locked_for_payroll') {
          a.lockState = 'locked_for_payroll';
          a.verifiedByHr = acc.fullName;
          updated += 1;
        }
      });
      saveStore(store);
      appendAudit(acc, 'Xác nhận / Khóa bảng công tháng', 'Chấm công', month, `Cập nhật ${updated} dòng công -> ${targetState}`, req);
      res.json({ updatedCount: updated });
    }
  );

  // ================= LEAVES & LEAVE BALANCES =================

  app.get('/api/leaves', requireAuth(), requirePerm('leaves', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'leaves');
    res.json({
      leaves: filterByScope(store.leaves, acc, scope),
      leaveBalances: filterByScope(store.leaveBalances, acc, scope),
    });
  });

  app.post('/api/leaves', requireAuth(), requirePerm('leaves', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const body = req.body as {
      employeeId?: string;
      leaveType?: LeaveType;
      startDate?: string;
      endDate?: string;
      days?: number;
      reason?: string;
      coverPerson?: string;
      attachmentNote?: string;
    };
    const scope = getScopeForUser(acc, 'leaves');
    const targetEmpId = scope === 'self' ? acc.employeeId : body.employeeId;
    const staff = store.roster.find((r) => r.id === targetEmpId);
    if (!staff) {
      res.status(400).json({ error: 'Vui lòng chọn cán bộ hợp lệ.' });
      return;
    }
    if (scope === 'dept' && !getDeptSet(acc).has(staff.department)) {
      res.status(403).json({ error: 'Không thể tạo đơn nghỉ phép ngoài khoa phụ trách (403).' });
      return;
    }
    if (!body.reason?.trim() || !body.startDate || !body.endDate) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ thời gian nghỉ và lý do.' });
      return;
    }
    const days = Math.max(0.5, Number(body.days) || 1);
    const leaveType = body.leaveType || 'annual';

    // Check overlapping leave request
    const overlapLeave = store.leaves.find(
      (l) =>
        l.employeeId === staff.id &&
        l.status !== 'rejected' &&
        !(body.endDate! < l.startDate || body.startDate! > l.endDate)
    );
    if (overlapLeave) {
      res.status(409).json({
        error: `Đã tồn tại đơn nghỉ (${overlapLeave.requestCode}) trùng khoảng thời gian từ ${overlapLeave.startDate} đến ${overlapLeave.endDate}.`,
      });
      return;
    }

    // Check remaining annual/compensatory balance
    const bal = store.leaveBalances.find((b) => b.employeeId === staff.id);
    if (leaveType === 'annual' && bal && bal.entitledDays - bal.usedDays < days) {
      res.status(400).json({
        error: `Số ngày phép năm còn lại (${bal.entitledDays - bal.usedDays} ngày) không đủ cho đơn ${days} ngày.`,
      });
      return;
    }
    if (leaveType === 'compensatory' && bal && bal.compensatoryDays < days) {
      res.status(400).json({
        error: `Số ngày nghỉ bù còn lại (${bal.compensatoryDays} ngày) không đủ cho đơn ${days} ngày.`,
      });
      return;
    }

    // Check shift conflict!
    const conflictingShift = store.shifts.find(
      (s) =>
        s.employeeId === staff.id &&
        s.status !== 'absent' &&
        s.shiftDate >= body.startDate! &&
        s.shiftDate <= body.endDate!
    );
    if (conflictingShift && !body.coverPerson?.trim()) {
      res.status(409).json({
        error: `Cảnh báo trùng lịch trực (${conflictingShift.shiftCode} ngày ${conflictingShift.shiftDate}). Bắt buộc phải chỉ định "Người trực / đảm nhiệm thay" trước khi gửi đơn.`,
      });
      return;
    }
    if ((leaveType === 'sick' || leaveType === 'maternity') && !body.attachmentNote?.trim()) {
      res.status(400).json({
        error: 'Nghỉ ốm / Thai sản bắt buộc phải kê khai thông tin Giấy chứng nhận / Hồ sơ BHXH đính kèm.',
      });
      return;
    }

    const now = new Date().toISOString();
    const leave: LeaveRequest = {
      id: `lv_${Date.now()}`,
      requestCode: `NP-${now.slice(2, 10).replace(/-/g, '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: staff.id,
      employeeName: staff.fullName,
      department: staff.department,
      leaveType,
      startDate: body.startDate,
      endDate: body.endDate,
      days,
      reason: body.reason.trim(),
      coverPerson: body.coverPerson?.trim() || undefined,
      attachmentNote: body.attachmentNote?.trim() || undefined,
      hasShiftConflict: Boolean(conflictingShift),
      conflictShiftCode: conflictingShift?.shiftCode,
      status: 'pending_dept',
      currentStepLabel: 'Chờ Trưởng khoa/phòng xác nhận bước 1',
      createdBy: acc.id,
      createdAt: now,
      updatedAt: now,
    };
    store.leaves.unshift(leave);
    saveStore(store);

    appendAudit(acc, 'Tạo đơn xin nghỉ phép', 'Nghỉ phép & Chế độ', leave.id, `${staff.fullName} (${days} ngày)`, req);
    res.status(201).json({ leave });
  });

  app.patch(
    '/api/leaves/:id',
    requireAuth(),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const leave = store.leaves.find((l) => l.id === req.params.id);
      if (!leave) {
        res.status(404).json({ error: 'Không tìm thấy đơn nghỉ phép.' });
        return;
      }

      const { decision, reviewNote, attachmentNote } = req.body as {
        decision?: 'approved' | 'rejected' | 'need_supplement' | 'resubmit';
        reviewNote?: string;
        attachmentNote?: string;
      };

      // Employee can resubmit when need_supplement
      if (decision === 'resubmit') {
        if (!acc.employeeId || acc.employeeId !== leave.employeeId) {
          res.status(403).json({ error: 'Chỉ người tạo đơn mới được bổ sung giấy tờ.' });
          return;
        }
        leave.attachmentNote = attachmentNote?.trim() || leave.attachmentNote;
        leave.status = 'pending_hr';
        leave.currentStepLabel = 'Đã bổ sung giấy tờ -> Chờ Phòng Nhân sự';
        leave.updatedAt = new Date().toISOString();
        saveStore(store);
        res.json({ leave });
        return;
      }

      if (!hasPermServer(acc, 'leaves', 'approve')) {
        res.status(403).json({ error: 'Bạn không có quyền phê duyệt đơn nghỉ phép (403).' });
        return;
      }
      if (isSelfApproval(acc, leave.employeeId, leave.createdBy)) {
        res.status(403).json({ error: 'Không cho phép nhân viên tự phê duyệt đơn của chính mình (403).' });
        return;
      }
      if (getScopeForUser(acc, 'leaves') === 'dept' && !getDeptSet(acc).has(leave.department)) {
        res.status(403).json({ error: 'Trưởng khoa chỉ được duyệt đơn thuộc khoa mình (403).' });
        return;
      }

      if (leave.status === 'approved' || leave.status === 'rejected') {
        res.status(409).json({ error: 'Đơn nghỉ phép này đã hoàn tất xử lý trước đó.' });
        return;
      }

      if (!decision || !['approved', 'rejected', 'need_supplement'].includes(decision)) {
        res.status(400).json({ error: 'Quyết định xử lý không hợp lệ.' });
        return;
      }

      if (acc.role === 'dept_head' && leave.status !== 'pending_dept') {
        res.status(403).json({ error: 'Đơn đang ở bước thẩm quyền cấp trên, Trưởng khoa không thể thao tác (403).' });
        return;
      }
      if (acc.role === 'hr_manager' && !['pending_dept', 'pending_hr', 'need_supplement'].includes(leave.status)) {
        res.status(403).json({ error: 'Đơn đang chờ Ban Giám đốc phê duyệt cuối (403).' });
        return;
      }
      if (!['dept_head', 'hr_manager', 'director'].includes(acc.role)) {
        res.status(403).json({ error: 'Bạn không có quyền phê duyệt đơn nghỉ phép (403).' });
        return;
      }

      const wf = store.workflowDefinitions.find((w) => w.code === 'leave_annual');
      const directorThreshold = wf?.autoDirectorThresholdDays ?? 5;
      let stepLabel = 'Phê duyệt';

      if (decision === 'rejected') {
        leave.status = 'rejected';
        leave.currentStepLabel = `Đã từ chối bởi ${acc.fullName}`;
        stepLabel = 'Từ chối đơn';
      } else if (decision === 'need_supplement') {
        leave.status = 'need_supplement';
        leave.currentStepLabel = 'Yêu cầu nhân viên bổ sung giấy tờ';
        stepLabel = 'Yêu cầu bổ sung';
      } else {
        // Multi-step approval flow
        if (leave.status === 'pending_dept' && acc.role === 'dept_head') {
          leave.status = 'pending_hr';
          leave.currentStepLabel = 'Trưởng khoa đã xác nhận -> Chờ Phòng Nhân sự';
          stepLabel = 'Trưởng khoa xác nhận bước 1';
        } else if (
          (leave.status === 'pending_dept' || leave.status === 'pending_hr') &&
          acc.role === 'hr_manager' &&
          leave.days >= directorThreshold
        ) {
          leave.status = 'pending_director';
          leave.currentStepLabel = `Nghỉ >= ${directorThreshold} ngày -> Chờ Ban Giám đốc duyệt cuối`;
          stepLabel = 'Phòng Nhân sự kiểm tra -> Trình Giám đốc';
        } else if (
          (leave.status === 'pending_dept' || leave.status === 'pending_hr' || leave.status === 'pending_director') &&
          (acc.role === 'hr_manager' || acc.role === 'director')
        ) {
          leave.status = 'approved';
          leave.currentStepLabel = 'Hoàn tất phê duyệt';
          stepLabel = acc.role === 'director' ? 'Ban Giám đốc phê duyệt cuối' : 'Trưởng phòng Nhân sự phê duyệt';

          // Deduct leave balance
          const bal = store.leaveBalances.find((b) => b.employeeId === leave.employeeId);
          if (bal) {
            if (leave.leaveType === 'annual') bal.usedDays += leave.days;
            if (leave.leaveType === 'compensatory') bal.compensatoryDays = Math.max(0, bal.compensatoryDays - leave.days);
          }
          if (leave.leaveType === 'maternity') {
            const emp = store.employees.find((e) => e.id === leave.employeeId);
            if (emp) {
              emp.status = 'maternity';
              syncEmployeeToRoster(store, emp);
            }
          }
        } else {
          res.status(403).json({ error: 'Đơn đang ở bước duyệt thuộc thẩm quyền cấp khác (403).' });
          return;
        }
      }

      leave.reviewerName = acc.fullName;
      leave.reviewNote = reviewNote?.trim() || undefined;
      leave.updatedAt = new Date().toISOString();
      saveStore(store);

      appendApprovalHistory({
        module: 'Nghỉ phép & Chế độ',
        requestCode: leave.requestCode,
        targetSummary: `${leave.employeeName} · ${leave.days} ngày`,
        stepLabel,
        decision,
        actor: acc,
        comment: reviewNote,
      });
      pushNotification({
        title: `Cập nhật đơn nghỉ ${leave.requestCode}`,
        content: `Đơn của ${leave.employeeName}: ${leave.currentStepLabel}${reviewNote ? ` (${reviewNote})` : ''}`,
        scope: 'department',
        targetDepartment: leave.department,
        category: 'leave',
        createdBy: acc.fullName,
      });
      res.json({ leave });
    }
  );

  // ================= PAYROLL & FORMULA CONFIG =================

  app.get('/api/payrolls', requireAuth(), requirePerm('payroll', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'payroll');
    const seeSalary = canViewSalary(store, acc.role);
    const scopedPayrolls = filterByScope(store.payrolls, acc, scope).map((p) =>
      seeSalary
        ? p
        : {
            ...p,
            baseSalary: 0,
            positionAllowance: 0,
            responsibilityAllowance: 0,
            dutyAllowance: 0,
            otAmount: 0,
            bonus: 0,
            insuranceDeduction: 0,
            otherDeductions: 0,
            deductions: 0,
            netSalary: 0,
          }
    );
    const scopedAdj = filterByScope(store.payrollAdjustments, acc, scope).map((a) =>
      seeSalary ? a : { ...a, deltaAmount: 0 }
    );
    res.json({
      payrolls: scopedPayrolls,
      payrollFormula: store.payrollFormula,
      payrollAdjustments: scopedAdj,
    });
  });

  app.patch(
    '/api/payroll-formula',
    requireAuth(),
    requirePerm('payroll', 'update'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const patch = req.body as Partial<PayrollFormulaConfig>;
      store.payrollFormula = {
        ...store.payrollFormula,
        ...patch,
        updatedBy: req.user!.fullName,
        updatedAt: new Date().toISOString(),
      };
      saveStore(store);
      appendAudit(req.user!, 'Cập nhật Công thức tính lương động', 'Tiền lương & Phụ cấp', undefined, undefined, req);
      res.json({ payrollFormula: store.payrollFormula });
    }
  );

  app.post('/api/payrolls', requireAuth(), requirePerm('payroll', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const { month, employeeId, bonus, otherDeductions, responsibilityAllowance } = req.body as {
      month?: string;
      employeeId?: string;
      bonus?: number;
      otherDeductions?: number;
      responsibilityAllowance?: number;
    };
    const emp = store.employees.find((e) => e.id === employeeId);
    if (!emp || !month?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn kỳ lương và cán bộ hợp lệ.' });
      return;
    }

    const formula = store.payrollFormula;
    const lockedAtt = store.attendance.filter(
      (a) => a.employeeId === emp.id && a.month === month && a.lockState === 'locked_for_payroll'
    );
    const actualWorkDays =
      lockedAtt.length > 0
        ? lockedAtt.reduce((s, a) => s + a.workUnits, 0)
        : formula.standardWorkDays;
    const otHours = lockedAtt.reduce((s, a) => s + (a.otHours || 0), 0);

    const empShifts = store.shifts.filter(
      (s) => s.employeeId === emp.id && s.shiftDate.startsWith(month) && s.status !== 'absent'
    );
    const dutyShiftCount = empShifts.length;
    const dutyAllowance = empShifts.reduce((sum, s) => sum + (s.allowanceAmount || 0), 0);

    const dayRate = emp.baseSalary / Math.max(1, formula.standardWorkDays);
    const proratedBase = Math.round(dayRate * actualWorkDays);
    const hourlyRate = dayRate / 8;
    const otAmount = Math.round(hourlyRate * (formula.overtimeWeekdayRate / 100) * otHours);

    const respAllow = Math.max(0, Number(responsibilityAllowance) || 0);
    const bonusNum = Math.max(0, Number(bonus) || 0);
    const insRate =
      (formula.socialInsuranceRate + formula.healthInsuranceRate + formula.unemploymentInsuranceRate) / 100;
    const insuranceDeduction = Math.round(emp.baseSalary * insRate);
    const otherDedNum = Math.max(0, Number(otherDeductions) || 0);
    const totalDeductions = insuranceDeduction + otherDedNum;

    const netSalary = Math.max(
      0,
      proratedBase + emp.allowance + respAllow + dutyAllowance + otAmount + bonusNum - totalDeductions
    );

    const now = new Date().toISOString();
    const rec: PayrollRecord = {
      id: `pay_${Date.now()}`,
      payrollCode: `BL-${month.replace('-', '').slice(2)}-${Math.floor(100 + Math.random() * 899)}`,
      month,
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      department: emp.department,
      title: emp.title,
      standardDays: formula.standardWorkDays,
      actualWorkDays,
      baseSalary: proratedBase,
      positionAllowance: emp.allowance,
      responsibilityAllowance: respAllow,
      dutyShiftCount,
      dutyAllowance,
      otHours,
      otAmount,
      bonus: bonusNum,
      insuranceDeduction,
      otherDeductions: otherDedNum,
      deductions: totalDeductions,
      netSalary,
      status: 'draft',
      createdBy: req.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    store.payrolls.unshift(rec);
    saveStore(store);
    appendAudit(req.user!, 'Tính & Lập phiếu lương tháng', 'Tiền lương & Phụ cấp', rec.id, `${emp.fullName} · ${month}`, req);
    res.status(201).json({ payroll: rec });
  });

  app.patch('/api/payrolls/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    if (getScopeForUser(acc, 'payroll') === 'none' || acc.role === 'employee') {
      res.status(403).json({ error: 'Bạn không có quyền xử lý bảng lương (403).' });
      return;
    }
    const rec = store.payrolls.find((p) => p.id === req.params.id);
    if (!rec) {
      res.status(404).json({ error: 'Không tìm thấy phiếu lương.' });
      return;
    }

    const { status } = req.body as { status?: PayrollStatus };
    if (!status || !['draft', 'pending_hr', 'pending_director', 'approved', 'locked', 'paid'].includes(status)) {
      res.status(400).json({ error: 'Trạng thái bảng lương không hợp lệ.' });
      return;
    }

    if (rec.status === 'paid') {
      res.status(409).json({ error: 'Bảng lương đã chi trả hoàn tất. Không thể thay đổi trạng thái.' });
      return;
    }
    if (rec.status === 'locked' && !(status === 'paid' && acc.role === 'accountant')) {
      res.status(409).json({
        error: 'Bảng lương đã khóa sổ. Chỉ Kế toán được xác nhận chi trả hoặc tạo Phiếu điều chỉnh lương.',
      });
      return;
    }

    if (status === 'pending_hr') {
      if (acc.role !== 'accountant' || rec.status !== 'draft') {
        res.status(403).json({ error: 'Chỉ Kế toán được trình bảng lương nháp sang HR đối soát (403).' });
        return;
      }
    } else if (status === 'pending_director') {
      if (acc.role !== 'hr_manager' || rec.status !== 'pending_hr') {
        res.status(403).json({ error: 'Chỉ Trưởng phòng Nhân sự được chuyển bảng lương lên Ban Giám đốc duyệt (403).' });
        return;
      }
    } else if (status === 'approved') {
      if (acc.role !== 'director' || !['pending_hr', 'pending_director'].includes(rec.status)) {
        res.status(403).json({ error: 'Chỉ Ban Giám đốc được phê duyệt bảng lương (403).' });
        return;
      }
      if (isSelfApproval(acc, rec.employeeId)) {
        res.status(403).json({ error: 'Không thể tự duyệt phiếu lương của chính mình.' });
        return;
      }
    } else if (status === 'locked') {
      if (!['director', 'hr_manager'].includes(acc.role) || rec.status !== 'approved') {
        res.status(403).json({ error: 'Chỉ Ban Giám đốc hoặc Trưởng phòng Nhân sự được khóa sổ bảng lương đã duyệt (403).' });
        return;
      }
    } else if (status === 'paid') {
      if (acc.role !== 'accountant' || !['approved', 'locked'].includes(rec.status)) {
        res.status(403).json({ error: 'Chỉ Kế toán được xác nhận chi trả cho bảng lương đã duyệt hoặc khóa sổ (403).' });
        return;
      }
    } else if (status === 'draft') {
      if (!['hr_manager', 'director'].includes(acc.role) || !['pending_hr', 'pending_director'].includes(rec.status)) {
        res.status(403).json({ error: 'Không có quyền trả lại bảng lương về nháp (403).' });
        return;
      }
    }

    rec.status = status;
    if (status === 'approved' || status === 'locked') {
      rec.approvedBy = acc.fullName;
    }
    rec.updatedAt = new Date().toISOString();
    saveStore(store);

    appendAudit(acc, 'Cập nhật trạng thái bảng lương', 'Tiền lương & Phụ cấp', rec.id, `${rec.payrollCode} -> ${status}`, req);
    res.json({ payroll: rec });
  });

  app.post(
    '/api/payroll-adjustments',
    requireAuth(),
    requirePerm('payroll', 'create'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const { payrollId, deltaAmount, reason } = req.body as {
        payrollId?: string;
        deltaAmount?: number;
        reason?: string;
      };
      const rec = store.payrolls.find((p) => p.id === payrollId);
      if (!rec || !reason?.trim() || !deltaAmount) {
        res.status(400).json({ error: 'Vui lòng chọn bảng lương, số tiền chênh lệch và lý do điều chỉnh.' });
        return;
      }
      const adj: PayrollAdjustment = {
        id: `padj_${Date.now()}`,
        adjustmentCode: `ĐCL-${rec.month.replace('-', '').slice(2)}-${Math.floor(10 + Math.random() * 89)}`,
        payrollId: rec.id,
        payrollCode: rec.payrollCode,
        month: rec.month,
        employeeId: rec.employeeId,
        employeeName: rec.employeeName,
        deltaAmount: Number(deltaAmount),
        reason: reason.trim(),
        status: 'pending_director',
        requestedBy: req.user!.fullName,
        createdAt: new Date().toISOString(),
      };
      store.payrollAdjustments.unshift(adj);
      saveStore(store);
      appendAudit(req.user!, 'Lập phiếu điều chỉnh bảng lương đã khóa', 'Tiền lương & Phụ cấp', adj.id, `${rec.payrollCode}: ${adj.deltaAmount}`, req);
      res.status(201).json({ adjustment: adj });
    }
  );

  app.patch(
    '/api/payroll-adjustments/:id',
    requireAuth(),
    requirePerm('payroll', 'approve'),
    (req: AuthedRequest, res: Response) => {
      if (!['director', 'hr_manager'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Chỉ Ban Giám đốc hoặc Trưởng phòng NS được duyệt điều chỉnh sau khóa sổ.' });
        return;
      }
      const store = getStore();
      const adj = store.payrollAdjustments.find((a) => a.id === req.params.id);
      if (!adj) {
        res.status(404).json({ error: 'Không tìm thấy phiếu điều chỉnh.' });
        return;
      }
      const { status } = req.body as { status?: 'approved' | 'rejected' };
      if (status !== 'approved' && status !== 'rejected') {
        res.status(400).json({ error: 'Trạng thái không hợp lệ.' });
        return;
      }
      adj.status = status;
      adj.approvedBy = req.user!.fullName;
      if (status === 'approved') {
        const pay = store.payrolls.find((p) => p.id === adj.payrollId);
        if (pay) {
          pay.netSalary = Math.max(0, pay.netSalary + adj.deltaAmount);
          pay.updatedAt = new Date().toISOString();
        }
      }
      saveStore(store);
      appendApprovalHistory({
        module: 'Tiền lương & Phụ cấp',
        requestCode: adj.adjustmentCode,
        targetSummary: `${adj.employeeName} (${adj.payrollCode}) · ${adj.deltaAmount}đ`,
        stepLabel: 'Duyệt điều chỉnh sau khóa sổ',
        decision: status,
        actor: req.user!,
      });
      res.json({ adjustment: adj });
    }
  );

  // ================= RECRUITMENT =================

  app.get('/api/candidates', requireAuth(), requirePerm('recruitment', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const scope = getScopeForUser(req.user!, 'recruitment');
    res.json({
      recruitmentRequests: filterByScope(store.recruitmentRequests, req.user!, scope),
      candidates: filterByScope(store.candidates, req.user!, scope),
    });
  });

  app.post('/api/recruitment-requests', requireAuth(), requirePerm('recruitment', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const { department, positionTitle, quantity, urgency, justification } = req.body as Partial<RecruitmentRequest>;
    if (!department || !positionTitle?.trim() || !justification?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập Khoa, Vị trí và Lý do đề xuất tuyển dụng.' });
      return;
    }
    if (getScopeForUser(acc, 'recruitment') === 'dept' && !getDeptSet(acc).has(department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được đề xuất tuyển dụng cho khoa mình phụ trách (403).' });
      return;
    }
    const reqItem: RecruitmentRequest = {
      id: `req_rec_${Date.now()}`,
      requestCode: `ĐXTD-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      department,
      positionTitle: positionTitle.trim(),
      quantity: Math.max(1, Number(quantity) || 1),
      urgency: urgency || 'normal',
      justification: justification.trim(),
      status: acc.role === 'hr_manager' ? 'pending_director' : 'pending_hr',
      requestedBy: acc.fullName,
      createdAt: new Date().toISOString(),
    };
    store.recruitmentRequests.unshift(reqItem);
    saveStore(store);
    appendAudit(acc, 'Tạo đề xuất tuyển dụng', 'Tuyển dụng Y tế', reqItem.id, `${department}: ${positionTitle}`, req);
    res.status(201).json({ request: reqItem });
  });

  app.patch(
    '/api/recruitment-requests/:id',
    requireAuth(),
    requirePerm('recruitment', 'approve'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const acc = req.user!;
      const item = store.recruitmentRequests.find((r) => r.id === req.params.id);
      if (!item) {
        res.status(404).json({ error: 'Không tìm thấy đề xuất.' });
        return;
      }
      if (item.status === 'approved' || item.status === 'rejected') {
        res.status(409).json({ error: 'Đề xuất tuyển dụng này đã được xử lý trước đó.' });
        return;
      }
      const { decision } = req.body as { decision?: 'approved' | 'rejected' };
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Quyết định không hợp lệ.' });
        return;
      }
      if (decision === 'rejected') {
        if (
          (item.status === 'pending_hr' && acc.role === 'hr_manager') ||
          acc.role === 'director'
        ) {
          item.status = 'rejected';
        } else {
          res.status(403).json({ error: 'Đề xuất đang chờ cấp thẩm quyền khác xử lý (403).' });
          return;
        }
      } else if (item.status === 'pending_hr' && acc.role === 'hr_manager') {
        item.status = 'pending_director';
      } else if ((item.status === 'pending_hr' || item.status === 'pending_director') && acc.role === 'director') {
        item.status = 'approved';
        item.approvedBy = acc.fullName;
      } else {
        res.status(403).json({ error: 'Chỉ Ban Giám đốc được phê duyệt cuối đề xuất tuyển dụng (403).' });
        return;
      }
      saveStore(store);
      appendApprovalHistory({
        module: 'Tuyển dụng Y tế',
        requestCode: item.requestCode,
        targetSummary: `${item.department} · ${item.positionTitle} (SL: ${item.quantity})`,
        stepLabel: acc.role === 'director' ? 'Ban Giám đốc duyệt' : 'Phòng Nhân sự thẩm định',
        decision,
        actor: acc,
      });
      res.json({ request: item });
    }
  );

  app.post('/api/candidates', requireAuth(), requirePerm('recruitment', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    if (getScopeForUser(req.user!, 'recruitment') === 'dept') {
      res.status(403).json({ error: 'Trưởng khoa chỉ gửi Đề xuất tuyển dụng; Phòng Nhân sự quản lý hồ sơ ứng viên (403).' });
      return;
    }
    const body = req.body as Partial<RecruitmentCandidate>;
    if (!body.fullName?.trim() || !body.phone?.trim() || !body.appliedPosition?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập Họ tên, SĐT và Vị trí ứng tuyển.' });
      return;
    }
    const now = new Date().toISOString();
    const cand = {
      id: `cand_${Date.now()}`,
      candidateCode: `UV-${now.slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      fullName: body.fullName.trim(),
      phone: body.phone.trim(),
      email: body.email?.trim() || undefined,
      appliedPosition: body.appliedPosition.trim(),
      department: body.department || store.departments[0]?.name || '',
      degree: body.degree?.trim() || undefined,
      experienceYears: Math.max(0, Number(body.experienceYears) || 0),
      hasLicense: Boolean(body.hasLicense),
      stage: 'applied' as CandidateStage,
      interviewDate: body.interviewDate || undefined,
      notes: body.notes?.trim() || undefined,
      createdBy: req.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    store.candidates.unshift(cand);
    saveStore(store);
    appendAudit(req.user!, 'Tiếp nhận ứng viên mới', 'Tuyển dụng Y tế', cand.id, cand.fullName, req);
    res.status(201).json({ candidate: cand });
  });

  app.patch('/api/candidates/:id', requireAuth(), requirePerm('recruitment', 'update'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const cand = store.candidates.find((c) => c.id === req.params.id);
    if (!cand) {
      res.status(404).json({ error: 'Không tìm thấy ứng viên.' });
      return;
    }
    if (getScopeForUser(req.user!, 'recruitment') === 'dept' && !getDeptSet(req.user!).has(cand.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được đánh giá ứng viên thuộc khoa mình (403).' });
      return;
    }
    const { stage, interviewScore, notes } = req.body as {
      stage?: CandidateStage;
      interviewScore?: number;
      notes?: string;
    };
    if (stage) cand.stage = stage;
    if (interviewScore !== undefined) cand.interviewScore = Number(interviewScore);
    if (notes !== undefined) cand.notes = notes;
    cand.updatedAt = new Date().toISOString();
    saveStore(store);
    appendAudit(req.user!, 'Cập nhật vòng tuyển dụng', 'Tuyển dụng Y tế', cand.id, `${cand.fullName} -> ${cand.stage}`, req);
    res.json({ candidate: cand });
  });

  app.post(
    '/api/candidates/:id/onboard',
    requireAuth(),
    requirePerm('recruitment', 'approve'),
    (req: AuthedRequest, res: Response) => {
      const store = getStore();
      const cand = store.candidates.find((c) => c.id === req.params.id);
      if (!cand) {
        res.status(404).json({ error: 'Không tìm thấy ứng viên.' });
        return;
      }
      if (cand.email && store.employees.some((e) => e.email?.toLowerCase() === cand.email!.toLowerCase())) {
        res.status(409).json({ error: 'Email của ứng viên đã tồn tại trên hồ sơ nhân viên.' });
        return;
      }
      const now = new Date().toISOString();
      const empId = `emp_${Date.now()}`;
      const empCode = `AL-NV-${Math.floor(100 + Math.random() * 899)}`;
      const emp: HrEmployee = {
        id: empId,
        empCode,
        fullName: cand.fullName,
        gender: 'Khác',
        phone: cand.phone,
        email: cand.email,
        department: cand.department,
        title: cand.appliedPosition,
        degree: cand.degree,
        contractType: 'probation',
        joinDate: now.slice(0, 10),
        baseSalary: 14000000,
        allowance: 2500000,
        status: 'active',
        createdBy: req.user!.id,
        createdAt: now,
        updatedAt: now,
      };
      store.employees.push(emp);
      syncEmployeeToRoster(store, emp);
      store.leaveBalances.push({
        id: `lb_${emp.id}_2026`,
        employeeId: emp.id,
        employeeName: emp.fullName,
        department: emp.department,
        year: 2026,
        entitledDays: 12,
        usedDays: 0,
        compensatoryDays: 0,
      });
      cand.stage = 'hired';
      cand.updatedAt = now;
      saveStore(store);

      appendAudit(req.user!, 'Tiếp nhận ứng viên vào Hồ sơ NV', 'Tuyển dụng Y tế', emp.id, `${cand.fullName} (${empCode})`, req);
      pushNotification({
        title: `Nhân sự mới nhận việc: ${emp.fullName}`,
        content: `Đã chuyển hồ sơ ứng viên ${cand.fullName} sang Hồ sơ Nhân viên (${empCode}). Đề nghị Super Admin cấp tài khoản đăng nhập.`,
        scope: 'hospital',
        category: 'general',
        createdBy: req.user!.fullName,
      });
      res.json({ employee: emp, candidate: cand });
    }
  );

  // ================= TRAINING, LICENSES (CCHN/CME) & EVALUATIONS =================

  app.get('/api/training', requireAuth(), requirePerm('training', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'training');
    const deptSet = getDeptSet(acc);

    const courses = store.trainingCourses.map((c) => {
      const occupied = getCourseOccupiedIds(store, c);
      return {
        ...c,
        participantIds: occupied,
      };
    });

    let enrollments: TrainingEnrollment[] = [];
    if (scope === 'all') {
      enrollments = store.trainingEnrollments;
    } else if (scope === 'dept') {
      enrollments = store.trainingEnrollments.filter((e) => deptSet.has(e.department));
    } else if (scope === 'self') {
      enrollments = acc.employeeId
        ? store.trainingEnrollments.filter((e) => e.employeeId === acc.employeeId)
        : [];
    }

    res.json({
      licenses: filterByScope(store.licenses, acc, scope),
      courses,
      enrollments,
    });
  });

  app.post('/api/licenses', requireAuth(), requirePerm('training', 'create'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được đăng ký CCHN mới.' });
      return;
    }
    const store = getStore();
    const body = req.body as {
      employeeId?: string;
      licenseNumber?: string;
      scopeOfPractice?: string;
      issuedBy?: string;
      issueDate?: string;
      expiryDate?: string;
      cmeHours?: number;
      cmeRequired?: number;
    };
    const emp = store.employees.find((e) => e.id === body.employeeId);
    if (!emp || !body.licenseNumber?.trim() || !body.scopeOfPractice?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự, nhập Số CCHN và Phạm vi chuyên môn.' });
      return;
    }
    const now = new Date().toISOString();
    const hours = Math.max(0, Number(body.cmeHours) || 0);
    const reqHours = Math.max(1, Number(body.cmeRequired) || 120);
    const expiryDate = body.expiryDate || '2030-12-31';
    const remainDays = Math.ceil((new Date(expiryDate).getTime() - Date.now()) / 86400000);
    const status: LicenseStatus =
      remainDays <= 0 ? 'expired' : remainDays <= store.systemConfig.licenseExpiryAlertDays || hours < reqHours ? 'expiring_soon' : 'valid';

    const lic = {
      id: `lic_${Date.now()}`,
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      department: emp.department,
      licenseNumber: body.licenseNumber.trim(),
      scopeOfPractice: body.scopeOfPractice.trim(),
      issuedBy: body.issuedBy?.trim() || 'Bộ Y tế',
      issueDate: body.issueDate || now.slice(0, 10),
      expiryDate,
      cmeHours: hours,
      cmeRequired: reqHours,
      status,
      createdBy: req.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    store.licenses.push(lic);
    saveStore(store);
    appendAudit(req.user!, 'Đăng ký CCHN mới', 'Đào tạo & CCHN', lic.id, `${emp.fullName} · ${lic.licenseNumber}`, req);
    res.status(201).json({ license: lic });
  });

  app.patch('/api/licenses/:id', requireAuth(), requirePerm('training', 'update'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được điều chỉnh trực tiếp giờ CME.' });
      return;
    }
    const store = getStore();
    const lic = store.licenses.find((l) => l.id === req.params.id);
    if (!lic) {
      res.status(404).json({ error: 'Không tìm thấy chứng chỉ.' });
      return;
    }
    const { addHours } = req.body as { addHours?: number };
    const delta = Math.max(1, Number(addHours) || 0);
    lic.cmeHours += delta;
    recalcLicenseStatus(store, lic);
    saveStore(store);
    appendAudit(req.user!, 'Cập nhật giờ CME', 'Đào tạo & CCHN', lic.id, `${lic.employeeName}: +${delta} giờ`, req);
    res.json({ license: lic });
  });

  app.post('/api/training-courses', requireAuth(), requirePerm('training', 'create'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được tạo khóa đào tạo.' });
      return;
    }
    const store = getStore();
    const body = req.body as Partial<TrainingCourse>;
    if (!body.title?.trim() || !body.provider?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập Tên khóa học và Đơn vị tổ chức.' });
      return;
    }
    const format: TrainingCourseFormat = body.format === 'online' ? 'online' : 'in_person';
    const startDate = body.startDate || new Date().toISOString().slice(0, 10);
    const endDate = body.endDate || startDate;
    if (endDate < startDate) {
      res.status(400).json({ error: 'Ngày kết thúc khóa học phải lớn hơn hoặc bằng ngày bắt đầu.' });
      return;
    }
    const startTime = (body.startTime || '08:00').trim();
    const endTime = (body.endTime || '17:00').trim();
    if (parseTimeMinutes(endTime) <= parseTimeMinutes(startTime)) {
      res.status(400).json({ error: 'Giờ kết thúc phải sau giờ bắt đầu.' });
      return;
    }
    const locationOrUrl = (body.locationOrUrl || '').trim();
    if (!locationOrUrl) {
      res.status(400).json({ error: format === 'online' ? 'Vui lòng nhập đường dẫn học trực tuyến (https://...).' : 'Vui lòng nhập địa điểm tổ chức.' });
      return;
    }
    if (format === 'online' && !isSafeHttpUrl(locationOrUrl)) {
      res.status(400).json({ error: 'Đường dẫn khóa học Online phải bắt đầu bằng http:// hoặc https:// hợp lệ.' });
      return;
    }
    const maxParticipants = Math.max(1, Math.min(500, Number(body.maxParticipants) || 30));
    const cmeCredits = Math.max(1, Math.min(200, Number(body.cmeCredits) || 8));
    const registrationDeadline = body.registrationDeadline || startDate;
    const now = new Date().toISOString();

    const course: TrainingCourse = {
      id: `trn_${Date.now()}_${Math.floor(Math.random() * 100)}`,
      courseCode:
        body.courseCode?.trim() ||
        `CME-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      title: body.title.trim(),
      format,
      provider: body.provider.trim(),
      cmeCredits,
      startDate,
      endDate,
      startTime,
      endTime,
      locationOrUrl,
      maxParticipants,
      registrationDeadline,
      targetDepartment: body.targetDepartment?.trim() || undefined,
      isMandatory: Boolean(body.isMandatory),
      completionDueDate: body.completionDueDate?.trim() || undefined,
      description: body.description?.trim() || undefined,
      status: 'open',
      participantIds: [],
      createdBy: req.user!.id,
      createdAt: now,
      updatedAt: now,
    };
    store.trainingCourses.unshift(course);
    saveStore(store);
    appendAudit(req.user!, 'Tạo khóa đào tạo CME', 'Đào tạo & CCHN', course.id, `${course.courseCode} · ${course.title}`, req);
    res.status(201).json({ course });
  });

  app.patch('/api/training-courses/:id', requireAuth(), requirePerm('training', 'update'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được chỉnh sửa, đóng hoặc hủy khóa đào tạo.' });
      return;
    }
    const store = getStore();
    const course = store.trainingCourses.find((c) => c.id === req.params.id);
    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa đào tạo.' });
      return;
    }
    const body = req.body as Partial<TrainingCourse> & { cancelReason?: string };
    const nextFormat: TrainingCourseFormat =
      body.format === 'online' ? 'online' : body.format === 'in_person' ? 'in_person' : course.format;

    if (body.locationOrUrl !== undefined) {
      const cleanLoc = body.locationOrUrl.trim();
      if (!cleanLoc) {
        res.status(400).json({ error: 'Địa điểm hoặc đường dẫn học không được để trống.' });
        return;
      }
      if (nextFormat === 'online' && !isSafeHttpUrl(cleanLoc)) {
        res.status(400).json({ error: 'Đường dẫn khóa học Online phải bắt đầu bằng http:// hoặc https:// hợp lệ.' });
        return;
      }
      course.locationOrUrl = cleanLoc;
    } else if (body.format === 'online' && !isSafeHttpUrl(course.locationOrUrl)) {
      res.status(400).json({ error: 'Khóa học Online yêu cầu đường dẫn http:// hoặc https:// hợp lệ.' });
      return;
    }

    if (body.title !== undefined && body.title.trim()) course.title = body.title.trim();
    if (body.provider !== undefined && body.provider.trim()) course.provider = body.provider.trim();
    course.format = nextFormat;
    if (body.cmeCredits !== undefined) course.cmeCredits = Math.max(1, Math.min(200, Number(body.cmeCredits) || course.cmeCredits));
    if (body.startDate) course.startDate = body.startDate;
    if (body.endDate) course.endDate = body.endDate;
    if (course.endDate < course.startDate) {
      res.status(400).json({ error: 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.' });
      return;
    }
    if (body.startTime) course.startTime = body.startTime.trim();
    if (body.endTime) course.endTime = body.endTime.trim();
    if (parseTimeMinutes(course.endTime) <= parseTimeMinutes(course.startTime)) {
      res.status(400).json({ error: 'Giờ kết thúc phải sau giờ bắt đầu.' });
      return;
    }
    if (body.maxParticipants !== undefined) {
      const occupied = getCourseOccupiedIds(store, course).length;
      const requestedMax = Math.max(1, Math.min(500, Number(body.maxParticipants) || course.maxParticipants));
      if (requestedMax < occupied) {
        res.status(400).json({ error: `Số chỗ tối đa không thể nhỏ hơn số học viên đã duyệt (${occupied}).` });
        return;
      }
      course.maxParticipants = requestedMax;
    }
    if (body.registrationDeadline) course.registrationDeadline = body.registrationDeadline;
    if (body.targetDepartment !== undefined) course.targetDepartment = body.targetDepartment.trim() || undefined;
    if (body.isMandatory !== undefined) course.isMandatory = Boolean(body.isMandatory);
    if (body.completionDueDate !== undefined) course.completionDueDate = body.completionDueDate.trim() || undefined;
    if (body.description !== undefined) course.description = body.description.trim() || undefined;

    const now = new Date().toISOString();
    const prevStatus = course.status;

    if (body.status && ['open', 'full', 'closed', 'completed', 'cancelled'].includes(body.status)) {
      course.status = body.status as TrainingCourseStatus;
    }

    // Sync course info to non-terminal enrollments
    store.trainingEnrollments.forEach((enr) => {
      if (enr.courseId !== course.id) return;
      enr.courseTitle = course.title;
      enr.courseFormat = course.format;
      enr.cmeCredits = course.cmeCredits;
      enr.startDate = course.startDate;
      enr.endDate = course.endDate;
      enr.startTime = course.startTime;
      enr.endTime = course.endTime;
      enr.locationOrUrl = course.locationOrUrl;
      enr.updatedAt = now;
    });

    if (course.status === 'cancelled' && prevStatus !== 'cancelled') {
      const reason = body.cancelReason?.trim() || 'Ban Tổ chức thông báo hủy khóa đào tạo.';
      const affected = store.trainingEnrollments.filter(
        (e) =>
          e.courseId === course.id &&
          ['pending_dept', 'pending_hr', 'approved', 'in_progress'].includes(e.status)
      );
      affected.forEach((enr) => {
        enr.status = 'cancelled';
        enr.cancelledAt = now;
        enr.rejectionReason = `Khóa học đã bị hủy: ${reason}`;
        enr.updatedAt = now;
        removeTrainingBlockShiftsForEnrollment(store, enr);
        notifyTargetEmployee(
          store,
          enr.employeeId,
          enr.department,
          `Thông báo hủy khóa đào tạo: ${course.title}`,
          `Khóa học ${course.courseCode} (${course.title}) đã bị hủy. Lý do: ${reason}. Các lịch học đã xếp được tự động giải phóng.`,
          'license',
          req.user!.fullName
        );
      });
      course.participantIds = [];
      appendAudit(
        req.user!,
        'Hủy khóa đào tạo CME',
        'Đào tạo & CCHN',
        course.id,
        `${course.courseCode} · Đã thông báo ${affected.length} học viên (${reason})`,
        req
      );
    } else {
      syncCourseOccupancy(store, course);
      const actionLabel =
        prevStatus !== course.status && course.status === 'closed'
          ? 'Đóng đăng ký khóa đào tạo CME'
          : 'Cập nhật khóa đào tạo CME';
      appendAudit(req.user!, actionLabel, 'Đào tạo & CCHN', course.id, `${course.courseCode} · ${course.status}`, req);
    }

    course.updatedAt = now;
    saveStore(store);
    res.json({ course });
  });

  app.post('/api/training-courses/:id/assign', requireAuth(), requirePerm('training', 'create'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được giao khóa đào tạo bắt buộc.' });
      return;
    }
    const store = getStore();
    const course = store.trainingCourses.find((c) => c.id === req.params.id);
    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa đào tạo.' });
      return;
    }
    if (course.status === 'cancelled' || course.status === 'completed') {
      res.status(400).json({ error: 'Không thể giao khóa đào tạo đã hủy hoặc đã kết thúc.' });
      return;
    }

    const body = req.body as {
      targetType?: 'employees' | 'department' | 'hospital';
      employeeIds?: string[];
      department?: string;
      completionDueDate?: string;
    };
    const dueDate = body.completionDueDate?.trim() || course.endDate;
    if (!dueDate) {
      res.status(400).json({ error: 'Vui lòng chọn hạn hoàn thành khóa bắt buộc.' });
      return;
    }

    let targets = store.employees.filter((e) => e.status !== 'resigned');
    if (body.targetType === 'department') {
      if (!body.department?.trim()) {
        res.status(400).json({ error: 'Vui lòng chọn Khoa/Phòng cần giao khóa bắt buộc.' });
        return;
      }
      targets = targets.filter((e) => e.department === body.department!.trim());
    } else if (body.targetType === 'employees') {
      const idSet = new Set(Array.isArray(body.employeeIds) ? body.employeeIds : []);
      targets = targets.filter((e) => idSet.has(e.id));
    } else if (body.targetType !== 'hospital') {
      res.status(400).json({ error: 'Phạm vi giao khóa không hợp lệ.' });
      return;
    }

    if (targets.length === 0) {
      res.status(400).json({ error: 'Không có nhân sự phù hợp để giao khóa đào tạo.' });
      return;
    }

    const now = new Date().toISOString();
    course.isMandatory = true;
    course.completionDueDate = dueDate;
    let assignedCount = 0;
    const createdOrUpdated: TrainingEnrollment[] = [];

    for (const emp of targets) {
      const existing = store.trainingEnrollments.find(
        (e) =>
          e.courseId === course.id &&
          e.employeeId === emp.id &&
          ['pending_dept', 'pending_hr', 'approved', 'in_progress', 'completed'].includes(e.status)
      );
      if (existing) {
        existing.isMandatory = true;
        existing.dueDate = dueDate;
        if (existing.status === 'pending_dept' || existing.status === 'pending_hr') {
          existing.status = 'approved';
          existing.hrReviewerName = req.user!.fullName;
          existing.hrReviewedAt = now;
          createTrainingBlockShiftsForEnrollment(store, course, existing, req.user!.id);
        }
        existing.updatedAt = now;
        createdOrUpdated.push(existing);
        assignedCount++;
      } else {
        const enr: TrainingEnrollment = {
          id: `enr_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          enrollmentCode: `BB-${now.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
          courseId: course.id,
          courseCode: course.courseCode,
          courseTitle: course.title,
          courseFormat: course.format,
          cmeCredits: course.cmeCredits,
          startDate: course.startDate,
          endDate: course.endDate,
          startTime: course.startTime,
          endTime: course.endTime,
          locationOrUrl: course.locationOrUrl,
          employeeId: emp.id,
          empCode: emp.empCode,
          employeeName: emp.fullName,
          department: emp.department,
          isMandatory: true,
          dueDate,
          status: 'approved',
          hrReviewerName: req.user!.fullName,
          hrReviewedAt: now,
          createdBy: req.user!.id,
          createdAt: now,
          updatedAt: now,
        };
        createTrainingBlockShiftsForEnrollment(store, course, enr, req.user!.id);
        store.trainingEnrollments.unshift(enr);
        createdOrUpdated.push(enr);
        assignedCount++;
      }

      notifyTargetEmployee(
        store,
        emp.id,
        emp.department,
        `Giao khóa đào tạo bắt buộc: ${course.title}`,
        `Phòng Nhân sự đã giao khóa học bắt buộc ${course.courseCode} (${course.title}, +${course.cmeCredits} giờ CME). Thời gian học: ${course.startDate} (${course.startTime}–${course.endTime}). Hạn hoàn thành: ${dueDate}.`,
        'license',
        req.user!.fullName
      );
    }

    const occupied = getCourseOccupiedIds(store, course).length;
    if (occupied > course.maxParticipants) {
      course.maxParticipants = occupied;
    }
    syncCourseOccupancy(store, course);
    saveStore(store);

    appendAudit(
      req.user!,
      'Giao khóa đào tạo bắt buộc',
      'Đào tạo & CCHN',
      course.id,
      `${course.courseCode} · Giao ${assignedCount} nhân sự (Hạn ${dueDate})`,
      req
    );
    res.json({ course, enrollments: createdOrUpdated, assignedCount });
  });

  app.post('/api/training-courses/:id/enroll', requireAuth(), requirePerm('training', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    if (!acc.employeeId) {
      res.status(403).json({ error: 'Tài khoản này chưa liên kết hồ sơ nhân viên nên không thể tự đăng ký khóa học.' });
      return;
    }
    const emp = store.employees.find((e) => e.id === acc.employeeId);
    if (!emp) {
      res.status(404).json({ error: 'Không tìm thấy hồ sơ nhân viên liên kết.' });
      return;
    }
    const course = store.trainingCourses.find((c) => c.id === req.params.id);
    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa đào tạo.' });
      return;
    }

    const duplicate = store.trainingEnrollments.find(
      (e) =>
        e.courseId === course.id &&
        e.employeeId === emp.id &&
        ['pending_dept', 'pending_hr', 'approved', 'in_progress', 'completed'].includes(e.status)
    );
    if (duplicate) {
      res.status(409).json({ error: 'Bạn đã đăng ký khóa đào tạo này rồi (không thể đăng ký trùng).' });
      return;
    }

    if (course.status === 'cancelled') {
      res.status(400).json({ error: 'Khóa đào tạo này đã bị hủy.' });
      return;
    }
    if (course.status === 'closed') {
      res.status(400).json({ error: 'Khóa đào tạo đã đóng đăng ký.' });
      return;
    }
    if (course.status === 'completed') {
      res.status(400).json({ error: 'Khóa đào tạo đã kết thúc.' });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    if (course.registrationDeadline && today > course.registrationDeadline) {
      res.status(400).json({ error: `Đã quá hạn đăng ký (${course.registrationDeadline}).` });
      return;
    }

    const occupied = getCourseOccupiedIds(store, course).length;
    if (course.status === 'full' || occupied >= course.maxParticipants) {
      res.status(400).json({ error: 'Khóa đào tạo đã hết chỗ.' });
      return;
    }

    const shiftConflict = findShiftConflictForWindow(
      store.shifts,
      emp.id,
      course.startDate,
      course.endDate,
      course.startTime || '08:00',
      course.endTime || '17:00'
    );
    if (shiftConflict) {
      res.status(409).json({
        error: `Không thể đăng ký do trùng lịch trực: Ca ${shiftConflict.shift.shiftCode} (${shiftConflict.label}) ngày ${shiftConflict.overlapDate}. Vui lòng đổi ca trước khi đăng ký.`,
      });
      return;
    }

    const now = new Date().toISOString();
    const enr: TrainingEnrollment = {
      id: `enr_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      enrollmentCode: `DKDT-${now.slice(2, 10).replace(/-/g, '')}-${Math.floor(100 + Math.random() * 899)}`,
      courseId: course.id,
      courseCode: course.courseCode,
      courseTitle: course.title,
      courseFormat: course.format,
      cmeCredits: course.cmeCredits,
      startDate: course.startDate,
      endDate: course.endDate,
      startTime: course.startTime,
      endTime: course.endTime,
      locationOrUrl: course.locationOrUrl,
      employeeId: emp.id,
      empCode: emp.empCode,
      employeeName: emp.fullName,
      department: emp.department,
      isMandatory: Boolean(course.isMandatory),
      dueDate: course.completionDueDate,
      status: 'pending_dept',
      createdBy: acc.id,
      createdAt: now,
      updatedAt: now,
    };

    store.trainingEnrollments.unshift(enr);
    saveStore(store);

    notifyRoleUsers(
      store,
      ['dept_head'],
      emp.department,
      `Yêu cầu duyệt đăng ký đào tạo mới: ${emp.fullName}`,
      `${emp.fullName} (${emp.department}) vừa đăng ký khóa ${course.courseCode} - ${course.title} (${course.startDate} ${course.startTime}–${course.endTime}). Vui lòng kiểm tra lịch trực khoa và duyệt cấp 1.`,
      'approval',
      emp.fullName
    );
    appendAudit(
      acc,
      'Đăng ký khóa đào tạo CME',
      'Đào tạo & CCHN',
      enr.id,
      `${emp.fullName} đăng ký ${course.courseCode} (${course.title})`,
      req
    );

    res.status(201).json({ enrollment: enr });
  });

  app.patch('/api/training-enrollments/:id', requireAuth(), requirePerm('training', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const enr = store.trainingEnrollments.find((e) => e.id === req.params.id);
    if (!enr) {
      res.status(404).json({ error: 'Không tìm thấy yêu cầu đăng ký đào tạo.' });
      return;
    }
    const course = store.trainingCourses.find((c) => c.id === enr.courseId);
    if (!course) {
      res.status(404).json({ error: 'Không tìm thấy khóa đào tạo liên kết.' });
      return;
    }

    const body = req.body as {
      action?:
        | 'cancel'
        | 'approve_dept'
        | 'reject_dept'
        | 'approve_hr'
        | 'reject_hr'
        | 'start_learning'
        | 'check_in'
        | 'employee_mark_complete'
        | 'hr_check_in'
        | 'confirm_complete';
      rejectionReason?: string;
      certificateName?: string;
      certificateDataUrl?: string;
    };

    const action = body.action;
    const now = new Date().toISOString();

    if (action === 'cancel') {
      const isOwner = Boolean(acc.employeeId && acc.employeeId === enr.employeeId);
      if (!isOwner && !isAdminOrHrRole(acc.role)) {
        res.status(403).json({ error: 'Bạn không có quyền hủy đăng ký của nhân viên khác (403).' });
        return;
      }
      if (!['pending_dept', 'pending_hr', 'approved'].includes(enr.status)) {
        res.status(400).json({ error: 'Không thể hủy đăng ký khi đã bắt đầu học hoặc đã hoàn thành/hủy.' });
        return;
      }
      enr.status = 'cancelled';
      enr.cancelledAt = now;
      enr.updatedAt = now;
      removeTrainingBlockShiftsForEnrollment(store, enr);
      syncCourseOccupancy(store, course);
      saveStore(store);
      appendAudit(acc, 'Hủy đăng ký khóa đào tạo', 'Đào tạo & CCHN', enr.id, `${enr.employeeName} · ${course.courseCode}`, req);
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'approve_dept' || action === 'reject_dept') {
      const needPerm = action === 'approve_dept' ? 'approve' : 'reject';
      if (!hasPermServer(acc, 'training', needPerm)) {
        res.status(403).json({ error: 'Bạn không có quyền duyệt/từ chối cấp 1 (403).' });
        return;
      }
      if (acc.role !== 'dept_head' && acc.role !== 'super_admin') {
        res.status(403).json({ error: 'Chỉ Trưởng khoa hoặc Admin được duyệt cấp 1.' });
        return;
      }
      if (acc.role === 'dept_head' && !getDeptSet(acc).has(enr.department)) {
        res.status(403).json({ error: 'Trưởng khoa chỉ được duyệt yêu cầu của nhân viên thuộc khoa mình (403).' });
        return;
      }
      if (acc.role !== 'super_admin' && isSelfApproval(acc, enr.employeeId, enr.createdBy)) {
        res.status(403).json({ error: 'Không thể tự duyệt yêu cầu đăng ký của chính mình (403).' });
        return;
      }
      if (enr.status !== 'pending_dept') {
        res.status(409).json({ error: 'Yêu cầu này không ở trạng thái Chờ Trưởng khoa duyệt.' });
        return;
      }

      if (action === 'reject_dept') {
        const reason = body.rejectionReason?.trim();
        if (!reason) {
          res.status(400).json({ error: 'Vui lòng nhập lý do từ chối.' });
          return;
        }
        enr.status = 'rejected';
        enr.rejectionReason = reason;
        enr.rejectedBy = acc.fullName;
        enr.deptReviewerName = acc.fullName;
        enr.deptReviewedAt = now;
        enr.updatedAt = now;
        saveStore(store);

        notifyTargetEmployee(
          store,
          enr.employeeId,
          enr.department,
          `Trưởng khoa từ chối đăng ký khóa học: ${course.title}`,
          `Yêu cầu ${enr.enrollmentCode} đã bị ${acc.fullName} từ chối. Lý do: ${reason}.`,
          'approval',
          acc.fullName
        );
        appendApprovalHistory({
          module: 'Đào tạo & CCHN',
          requestCode: enr.enrollmentCode,
          targetSummary: `${enr.employeeName} · ${course.title}`,
          stepLabel: 'Cấp 1 - Trưởng khoa xét duyệt',
          decision: 'rejected',
          actor: acc,
          comment: reason,
        });
        appendAudit(acc, 'Từ chối đăng ký đào tạo (Cấp 1)', 'Đào tạo & CCHN', enr.id, `${enr.employeeName}: ${reason}`, req);
        res.json({ enrollment: enr, course });
        return;
      }

      enr.status = 'pending_hr';
      enr.deptReviewerName = acc.fullName;
      enr.deptReviewedAt = now;
      enr.updatedAt = now;
      saveStore(store);

      notifyTargetEmployee(
        store,
        enr.employeeId,
        enr.department,
        `Trưởng khoa đã duyệt đăng ký khóa học: ${course.title}`,
        `Yêu cầu ${enr.enrollmentCode} đã được ${acc.fullName} duyệt cấp 1 và chuyển Phòng Nhân sự duyệt cấp 2.`,
        'approval',
        acc.fullName
      );
      notifyRoleUsers(
        store,
        ['hr_manager', 'hr_staff'],
        undefined,
        `Chờ duyệt cấp 2 đăng ký đào tạo: ${enr.employeeName}`,
        `${enr.employeeName} (${enr.department}) đã được Trưởng khoa duyệt tham gia ${course.courseCode} - ${course.title}. Vui lòng kiểm tra chỉ tiêu chỗ và duyệt cấp 2.`,
        'approval',
        acc.fullName
      );
      appendApprovalHistory({
        module: 'Đào tạo & CCHN',
        requestCode: enr.enrollmentCode,
        targetSummary: `${enr.employeeName} · ${course.title}`,
        stepLabel: 'Cấp 1 - Trưởng khoa duyệt',
        decision: 'approved',
        actor: acc,
      });
      appendAudit(acc, 'Duyệt đăng ký đào tạo (Cấp 1)', 'Đào tạo & CCHN', enr.id, `${enr.employeeName} · ${course.courseCode}`, req);
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'approve_hr' || action === 'reject_hr') {
      const needPerm = action === 'approve_hr' ? 'approve' : 'reject';
      if (!hasPermServer(acc, 'training', needPerm) || !isAdminOrHrRole(acc.role)) {
        res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được duyệt/từ chối cấp 2 (403).' });
        return;
      }
      if (enr.status !== 'pending_hr') {
        res.status(409).json({ error: 'Yêu cầu này chưa qua bước Trưởng khoa hoặc đã được xử lý trước đó.' });
        return;
      }

      if (action === 'reject_hr') {
        const reason = body.rejectionReason?.trim();
        if (!reason) {
          res.status(400).json({ error: 'Vui lòng nhập lý do từ chối.' });
          return;
        }
        enr.status = 'rejected';
        enr.rejectionReason = reason;
        enr.rejectedBy = acc.fullName;
        enr.hrReviewerName = acc.fullName;
        enr.hrReviewedAt = now;
        enr.updatedAt = now;
        saveStore(store);

        notifyTargetEmployee(
          store,
          enr.employeeId,
          enr.department,
          `Phòng Nhân sự từ chối đăng ký khóa học: ${course.title}`,
          `Yêu cầu ${enr.enrollmentCode} đã bị ${acc.fullName} từ chối. Lý do: ${reason}.`,
          'approval',
          acc.fullName
        );
        appendApprovalHistory({
          module: 'Đào tạo & CCHN',
          requestCode: enr.enrollmentCode,
          targetSummary: `${enr.employeeName} · ${course.title}`,
          stepLabel: 'Cấp 2 - Phòng Nhân sự xét duyệt',
          decision: 'rejected',
          actor: acc,
          comment: reason,
        });
        appendAudit(acc, 'Từ chối đăng ký đào tạo (Cấp 2)', 'Đào tạo & CCHN', enr.id, `${enr.employeeName}: ${reason}`, req);
        res.json({ enrollment: enr, course });
        return;
      }

      const occupied = getCourseOccupiedIds(store, course).length;
      if (occupied >= course.maxParticipants) {
        res.status(409).json({ error: 'Khóa học đã hết chỗ, không thể duyệt thêm học viên.' });
        return;
      }
      const conflict = findShiftConflictForWindow(
        store.shifts,
        enr.employeeId,
        course.startDate,
        course.endDate,
        course.startTime || '08:00',
        course.endTime || '17:00',
        enr.id
      );
      if (conflict) {
        res.status(409).json({
          error: `Phát hiện trùng lịch trực phát sinh: Ca ${conflict.shift.shiftCode} (${conflict.label}) ngày ${conflict.overlapDate}.`,
        });
        return;
      }

      enr.status = 'approved';
      enr.hrReviewerName = acc.fullName;
      enr.hrReviewedAt = now;
      enr.updatedAt = now;
      createTrainingBlockShiftsForEnrollment(store, course, enr, acc.id);
      syncCourseOccupancy(store, course);
      saveStore(store);

      notifyTargetEmployee(
        store,
        enr.employeeId,
        enr.department,
        `Đã duyệt tham gia khóa đào tạo: ${course.title}`,
        `Phòng Nhân sự (${acc.fullName}) đã phê duyệt cấp 2 yêu cầu ${enr.enrollmentCode}. Lịch học (${course.startDate} · ${course.startTime}–${course.endTime}) đã được ghi nhận trên lịch trực để tránh xếp trùng ca.`,
        'approval',
        acc.fullName
      );
      appendApprovalHistory({
        module: 'Đào tạo & CCHN',
        requestCode: enr.enrollmentCode,
        targetSummary: `${enr.employeeName} · ${course.title}`,
        stepLabel: 'Cấp 2 - Phòng Nhân sự phê duyệt',
        decision: 'approved',
        actor: acc,
      });
      appendAudit(acc, 'Duyệt đăng ký đào tạo (Cấp 2)', 'Đào tạo & CCHN', enr.id, `${enr.employeeName} · ${course.courseCode}`, req);
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'start_learning' || action === 'check_in') {
      if (!acc.employeeId || acc.employeeId !== enr.employeeId) {
        res.status(403).json({ error: 'Chỉ học viên đăng ký mới được thao tác vào học / điểm danh cá nhân.' });
        return;
      }
      if (enr.status !== 'approved') {
        res.status(400).json({ error: 'Chỉ có thể vào học hoặc điểm danh khi đăng ký đã được duyệt.' });
        return;
      }
      enr.status = 'in_progress';
      if (action === 'start_learning') enr.startedAt = now;
      else enr.checkedInAt = now;
      enr.updatedAt = now;
      saveStore(store);
      appendAudit(
        acc,
        action === 'start_learning' ? 'Bắt đầu học khóa Online CME' : 'Điểm danh tham gia khóa học',
        'Đào tạo & CCHN',
        enr.id,
        `${enr.employeeName} · ${course.courseCode}`,
        req
      );
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'employee_mark_complete') {
      if (!acc.employeeId || acc.employeeId !== enr.employeeId) {
        res.status(403).json({ error: 'Chỉ học viên mới được đánh dấu hoàn thành khóa học của mình.' });
        return;
      }
      if (enr.status !== 'in_progress') {
        res.status(400).json({ error: 'Vui lòng bấm "Vào học" trước khi đánh dấu hoàn thành.' });
        return;
      }
      enr.employeeMarkedCompleteAt = now;
      enr.updatedAt = now;
      saveStore(store);

      notifyRoleUsers(
        store,
        ['hr_manager', 'hr_staff'],
        undefined,
        `Học viên báo hoàn thành khóa học: ${enr.employeeName}`,
        `${enr.employeeName} đã đánh dấu hoàn thành khóa ${course.courseCode} (${course.title}). Vui lòng kiểm tra và xác nhận cộng ${course.cmeCredits} giờ CME.`,
        'license',
        enr.employeeName
      );
      appendAudit(acc, 'Đánh dấu hoàn thành học tập (chờ HR xác nhận)', 'Đào tạo & CCHN', enr.id, `${enr.employeeName} · ${course.courseCode}`, req);
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'hr_check_in') {
      if (!isAdminOrHrRole(acc.role) || !hasPermServer(acc, 'training', 'update')) {
        res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được điểm danh học viên tại lớp.' });
        return;
      }
      if (enr.status !== 'approved') {
        res.status(400).json({ error: 'Chỉ điểm danh học viên ở trạng thái Đã duyệt.' });
        return;
      }
      enr.status = 'in_progress';
      enr.checkedInAt = now;
      enr.updatedAt = now;
      saveStore(store);
      appendAudit(acc, 'Điểm danh học viên lớp trực tiếp', 'Đào tạo & CCHN', enr.id, `${enr.employeeName} · ${course.courseCode}`, req);
      res.json({ enrollment: enr, course });
      return;
    }

    if (action === 'confirm_complete') {
      if (!isAdminOrHrRole(acc.role) || !hasPermServer(acc, 'training', 'approve')) {
        res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được xác nhận hoàn thành và cộng giờ CME (403).' });
        return;
      }
      if (enr.status !== 'approved' && enr.status !== 'in_progress') {
        res.status(400).json({ error: 'Chỉ xác nhận hoàn thành cho học viên Đã duyệt hoặc Đang học.' });
        return;
      }
      if (body.certificateDataUrl && !isSafeTrainingCertDataUrl(body.certificateDataUrl)) {
        res.status(400).json({ error: 'File chứng nhận chỉ chấp nhận định dạng PDF, PNG, JPG, WEBP (tối đa ~1.8MB).' });
        return;
      }

      enr.status = 'completed';
      if (!enr.checkedInAt && course.format === 'in_person') enr.checkedInAt = now;
      if (!enr.startedAt && course.format === 'online') enr.startedAt = now;
      enr.completedAt = now;
      enr.hrReviewerName = acc.fullName;
      if (body.certificateName?.trim()) enr.certificateName = body.certificateName.trim().slice(0, 180);
      if (body.certificateDataUrl) enr.certificateDataUrl = body.certificateDataUrl;

      let updatedLicenses: MedicalLicense[] = [];
      if (!enr.cmeCredited) {
        const empLicenses = store.licenses.filter((l) => l.employeeId === enr.employeeId);
        empLicenses.forEach((lic) => {
          lic.cmeHours += course.cmeCredits;
          recalcLicenseStatus(store, lic);
        });
        updatedLicenses = empLicenses;
        enr.cmeCredited = true;
      }

      enr.updatedAt = now;
      syncCourseOccupancy(store, course);
      saveStore(store);

      notifyTargetEmployee(
        store,
        enr.employeeId,
        enr.department,
        `Hoàn thành khóa đào tạo & Cộng +${course.cmeCredits} giờ CME`,
        `Phòng Nhân sự đã xác nhận bạn hoàn thành khóa ${course.courseCode} (${course.title}). Hệ thống đã tự động cộng ${course.cmeCredits} giờ CME vào hồ sơ CCHN của bạn.`,
        'license',
        acc.fullName
      );
      appendApprovalHistory({
        module: 'Đào tạo & CCHN',
        requestCode: enr.enrollmentCode,
        targetSummary: `${enr.employeeName} · ${course.title}`,
        stepLabel: `Xác nhận hoàn thành (+${course.cmeCredits}h CME)`,
        decision: 'approved',
        actor: acc,
        comment: enr.certificateName ? `Đính kèm chứng nhận: ${enr.certificateName}` : undefined,
      });
      appendAudit(
        acc,
        'Xác nhận hoàn thành & Cộng giờ CME',
        'Đào tạo & CCHN',
        enr.id,
        `${enr.employeeName} · +${course.cmeCredits} giờ CME (${course.courseCode})`,
        req
      );
      res.json({ enrollment: enr, course, updatedLicenses });
      return;
    }

    res.status(400).json({ error: 'Thao tác không hợp lệ.' });
  });

  app.post('/api/training/remind-cme', requireAuth(), requirePerm('training', 'update'), (req: AuthedRequest, res: Response) => {
    if (!isAdminOrHrRole(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Admin hoặc Phòng Nhân sự được gửi nhắc nhở CME (403).' });
      return;
    }
    const store = getStore();
    const body = req.body as { employeeId?: string; licenseId?: string; licenseIds?: string[] };
    const idList = Array.isArray(body.licenseIds)
      ? body.licenseIds
      : body.licenseId
      ? [body.licenseId]
      : [];

    const targets =
      idList.length > 0
        ? store.licenses.filter((l) => idList.includes(l.id))
        : body.employeeId
        ? store.licenses.filter((l) => l.employeeId === body.employeeId)
        : [];

    if (targets.length === 0) {
      res.status(400).json({ error: 'Không tìm thấy hồ sơ CCHN cần nhắc nhở.' });
      return;
    }

    targets.forEach((lic) => {
      const missing = Math.max(0, lic.cmeRequired - lic.cmeHours);
      const msg =
        missing > 0
          ? `Chứng chỉ hành nghề số ${lic.licenseNumber} hiện có ${lic.cmeHours}/${lic.cmeRequired} giờ CME (còn thiếu ${missing} giờ, hết hạn ${lic.expiryDate}). Vui lòng đăng ký các khóa đào tạo CME đang mở để bổ sung kịp thời.`
          : `Chứng chỉ hành nghề số ${lic.licenseNumber} sắp đến hạn (${lic.expiryDate}). Vui lòng phối hợp Phòng Nhân sự làm thủ tục gia hạn theo quy định.`;

      notifyTargetEmployee(
        store,
        lic.employeeId,
        lic.department,
        `Nhắc nhở hoàn thiện CME / Gia hạn CCHN (${lic.licenseNumber})`,
        msg,
        'license',
        req.user!.fullName
      );
    });

    saveStore(store);
    appendAudit(
      req.user!,
      'Gửi nhắc nhở hoàn thiện CME/CCHN',
      'Đào tạo & CCHN',
      targets.map((t) => t.id).join(','),
      `Đã gửi nhắc nhở tới ${targets.length} nhân sự`,
      req
    );
    res.json({ ok: true, count: targets.length });
  });

  app.get('/api/evaluations', requireAuth(), requirePerm('evaluations', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'evaluations');
    let list = filterByScope(store.evaluations, acc, scope);
    if (scope === 'self') {
      list = list.filter((e) => e.publishedToEmployee);
    }
    res.json({ evaluations: list });
  });

  app.post('/api/evaluations', requireAuth(), requirePerm('evaluations', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const body = req.body as Partial<EvaluationRecord>;
    const staff = store.roster.find((r) => r.id === body.employeeId);
    if (!staff || !body.strengths?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự và nhập nhận xét đánh giá.' });
      return;
    }
    if (getScopeForUser(acc, 'evaluations') === 'dept' && !getDeptSet(acc).has(staff.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được đánh giá nhân viên thuộc khoa mình (403).' });
      return;
    }
    if (isSelfApproval(acc, staff.id)) {
      res.status(403).json({ error: 'Không được tự chấm điểm đánh giá cho chính mình.' });
      return;
    }
    const score = Math.min(100, Math.max(0, Number(body.score) || 85));
    const grade: EvaluationRecord['grade'] = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D';
    const ev: EvaluationRecord = {
      id: `evl_${Date.now()}`,
      evalCode: `DG-${(body.period || '2026-Q4').replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: staff.id,
      employeeName: staff.fullName,
      department: staff.department,
      period: body.period || '2026-Q4',
      score,
      grade,
      strengths: body.strengths.trim(),
      improvements: body.improvements?.trim() || undefined,
      evaluatorName: acc.fullName,
      publishedToEmployee: Boolean(body.publishedToEmployee ?? true),
      createdAt: new Date().toISOString(),
    };
    store.evaluations.unshift(ev);
    saveStore(store);
    appendAudit(acc, 'Đánh giá KPI nhân viên', 'Đánh giá Nhân viên', ev.id, `${staff.fullName} · ${score}đ (${grade})`, req);
    res.status(201).json({ evaluation: ev });
  });

  // ================= REWARDS & DISCIPLINE =================

  app.get('/api/rewards-discipline', requireAuth(), requirePerm('rewards_discipline', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const scope = getScopeForUser(req.user!, 'rewards_discipline');
    res.json({
      rewards: filterByScope(store.rewards, req.user!, scope),
      disciplinaryRecords: filterByScope(store.disciplinaryRecords, req.user!, scope),
    });
  });

  app.post('/api/rewards', requireAuth(), requirePerm('rewards_discipline', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const body = req.body as Partial<RewardRecord>;
    const staff = store.roster.find((r) => r.id === body.employeeId);
    if (!staff || !body.title?.trim() || !body.reason?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập đầy đủ nhân sự, danh hiệu khen thưởng và lý do.' });
      return;
    }
    if (getScopeForUser(acc, 'rewards_discipline') === 'dept' && !getDeptSet(acc).has(staff.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được đề xuất khen thưởng cho nhân sự thuộc khoa mình (403).' });
      return;
    }
    const item: RewardRecord = {
      id: `rwd_${Date.now()}`,
      decisionNo: `ĐXKT-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: staff.id,
      employeeName: staff.fullName,
      department: staff.department,
      title: body.title.trim(),
      amount: Math.max(0, Number(body.amount) || 0),
      reason: body.reason.trim(),
      attachmentNote: body.attachmentNote?.trim() || undefined,
      status: acc.role === 'hr_manager' ? 'pending_director' : 'pending_hr',
      proposedBy: acc.fullName,
      decisionDate: new Date().toISOString().slice(0, 10),
    };
    store.rewards.unshift(item);
    saveStore(store);
    appendAudit(acc, 'Đề xuất khen thưởng', 'Khen thưởng & Kỷ luật', item.id, `${staff.fullName} · ${item.title}`, req);
    res.status(201).json({ reward: item });
  });

  app.patch('/api/rewards/:id', requireAuth(), requirePerm('rewards_discipline', 'approve'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const item = store.rewards.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Không tìm thấy quyết định khen thưởng.' });
      return;
    }
    if (item.status === 'approved' || item.status === 'rejected') {
      res.status(409).json({ error: 'Đề xuất khen thưởng này đã được xử lý trước đó.' });
      return;
    }
    if (isSelfApproval(acc, item.employeeId)) {
      res.status(403).json({ error: 'Không thể tự duyệt khen thưởng cho chính mình.' });
      return;
    }
    const { decision } = req.body as { decision?: 'approved' | 'rejected' };
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Quyết định không hợp lệ.' });
      return;
    }
    if (decision === 'rejected') {
      if ((item.status === 'pending_hr' && acc.role === 'hr_manager') || acc.role === 'director') {
        item.status = 'rejected';
      } else {
        res.status(403).json({ error: 'Đề xuất đang chờ cấp thẩm quyền khác xử lý (403).' });
        return;
      }
    } else if (item.status === 'pending_hr' && acc.role === 'hr_manager') {
      item.status = 'pending_director';
    } else if ((item.status === 'pending_hr' || item.status === 'pending_director') && acc.role === 'director') {
      item.status = 'approved';
      item.approvedBy = acc.fullName;
    } else {
      res.status(403).json({ error: 'Chỉ Ban Giám đốc được phê duyệt cuối quyết định khen thưởng (403).' });
      return;
    }
    saveStore(store);
    appendApprovalHistory({
      module: 'Khen thưởng & Kỷ luật',
      requestCode: item.decisionNo,
      targetSummary: `${item.employeeName} · ${item.title}`,
      stepLabel: acc.role === 'director' ? 'Ban Giám đốc duyệt' : 'Phòng Nhân sự duyệt',
      decision,
      actor: acc,
    });
    res.json({ reward: item });
  });

  app.post('/api/disciplinary', requireAuth(), requirePerm('rewards_discipline', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const body = req.body as Partial<DisciplinaryRecord>;
    const staff = store.roster.find((r) => r.id === body.employeeId);
    if (!staff || !body.reason?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự và nhập lý do kỷ luật.' });
      return;
    }
    if (getScopeForUser(acc, 'rewards_discipline') === 'dept' && !getDeptSet(acc).has(staff.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được lập đề xuất kỷ luật cho nhân sự thuộc khoa mình (403).' });
      return;
    }
    const item: DisciplinaryRecord = {
      id: `dsc_${Date.now()}`,
      decisionNo: `ĐXKL-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: staff.id,
      employeeName: staff.fullName,
      department: staff.department,
      form: body.form || 'reprimand',
      deductionAmount: Math.max(0, Number(body.deductionAmount) || 0),
      reason: body.reason.trim(),
      attachmentNote: body.attachmentNote?.trim() || undefined,
      status: acc.role === 'hr_manager' ? 'pending_director' : 'pending_hr',
      proposedBy: acc.fullName,
      decisionDate: new Date().toISOString().slice(0, 10),
    };
    store.disciplinaryRecords.unshift(item);
    saveStore(store);
    appendAudit(acc, 'Lập biên bản / đề xuất kỷ luật', 'Khen thưởng & Kỷ luật', item.id, staff.fullName, req);
    res.status(201).json({ record: item });
  });

  app.patch('/api/disciplinary/:id', requireAuth(), requirePerm('rewards_discipline', 'approve'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const item = store.disciplinaryRecords.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Không tìm thấy hồ sơ kỷ luật.' });
      return;
    }
    if (item.status === 'approved' || item.status === 'rejected') {
      res.status(409).json({ error: 'Hồ sơ kỷ luật này đã được xử lý trước đó.' });
      return;
    }
    if (isSelfApproval(acc, item.employeeId)) {
      res.status(403).json({ error: 'Không thể tự duyệt quyết định kỷ luật cho chính mình.' });
      return;
    }
    const { decision } = req.body as { decision?: 'approved' | 'rejected' };
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Quyết định không hợp lệ.' });
      return;
    }
    if (decision === 'rejected') {
      if ((item.status === 'pending_hr' && acc.role === 'hr_manager') || acc.role === 'director') {
        item.status = 'rejected';
      } else {
        res.status(403).json({ error: 'Hồ sơ đang chờ cấp thẩm quyền khác xử lý (403).' });
        return;
      }
    } else if (item.status === 'pending_hr' && acc.role === 'hr_manager') {
      item.status = 'pending_director';
    } else if ((item.status === 'pending_hr' || item.status === 'pending_director') && acc.role === 'director') {
      item.status = 'approved';
      item.approvedBy = acc.fullName;
    } else {
      res.status(403).json({ error: 'Chỉ Ban Giám đốc được phê duyệt cuối quyết định kỷ luật (403).' });
      return;
    }
    saveStore(store);
    appendApprovalHistory({
      module: 'Khen thưởng & Kỷ luật',
      requestCode: item.decisionNo,
      targetSummary: `${item.employeeName} · ${item.form}`,
      stepLabel: acc.role === 'director' ? 'Ban Giám đốc duyệt' : 'Phòng Nhân sự duyệt',
      decision,
      actor: acc,
    });
    res.json({ record: item });
  });

  // ================= TRANSFERS & RESIGNATIONS =================

  app.get('/api/transfers-resignations', requireAuth(), requirePerm('transfers_resignations', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'transfers_resignations');
    const transfers =
      scope === 'all' || scope === 'payroll_scope'
        ? store.transferRequests
        : scope === 'dept'
        ? store.transferRequests.filter(
            (t) => getDeptSet(acc).has(t.fromDepartment) || getDeptSet(acc).has(t.toDepartment)
          )
        : store.transferRequests.filter((t) => t.employeeId === acc.employeeId);
    const resignations = filterByScope(store.resignationRequests, acc, scope);
    res.json({ transferRequests: transfers, resignationRequests: resignations });
  });

  app.post('/api/transfers', requireAuth(), requirePerm('transfers_resignations', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'transfers_resignations');
    const { employeeId, toDepartment, toTitle, effectiveDate, reason } = req.body as Partial<TransferRequest>;
    const targetEmpId = scope === 'self' ? acc.employeeId : employeeId || acc.employeeId;
    const emp = store.employees.find((e) => e.id === targetEmpId);
    if (!emp || !toDepartment || !reason?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự, khoa chuyển đến và lý do điều chuyển.' });
      return;
    }
    if (scope === 'dept' && !getDeptSet(acc).has(emp.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được đề xuất điều chuyển nhân sự thuộc khoa mình phụ trách (403).' });
      return;
    }
    const item: TransferRequest = {
      id: `trf_${Date.now()}`,
      requestCode: `ĐC-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      fromDepartment: emp.department,
      toDepartment,
      fromTitle: emp.title,
      toTitle: toTitle?.trim() || emp.title,
      effectiveDate: effectiveDate || new Date().toISOString().slice(0, 10),
      reason: reason.trim(),
      status: acc.role === 'hr_manager' ? 'pending_director' : 'pending_hr',
      requestedBy: acc.fullName,
      createdAt: new Date().toISOString(),
    };
    store.transferRequests.unshift(item);
    saveStore(store);
    appendAudit(acc, 'Đề xuất điều chuyển nhân sự', 'Điều chuyển & Nghỉ việc', item.id, `${emp.fullName}: ${emp.department} -> ${toDepartment}`, req);
    res.status(201).json({ transfer: item });
  });

  app.patch('/api/transfers/:id', requireAuth(), requirePerm('transfers_resignations', 'approve'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    if (acc.role === 'dept_head') {
      res.status(403).json({ error: 'Trưởng khoa không có quyền phê duyệt điều chuyển liên khoa (403).' });
      return;
    }
    const item = store.transferRequests.find((t) => t.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Không tìm thấy đề xuất điều chuyển.' });
      return;
    }
    if (item.status === 'approved' || item.status === 'rejected') {
      res.status(409).json({ error: 'Đề xuất điều chuyển này đã được xử lý trước đó.' });
      return;
    }
    if (isSelfApproval(acc, item.employeeId)) {
      res.status(403).json({ error: 'Không thể tự duyệt điều chuyển của chính mình.' });
      return;
    }
    const { decision } = req.body as { decision?: 'approved' | 'rejected' };
    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Quyết định không hợp lệ.' });
      return;
    }
    if (decision === 'rejected') {
      if ((item.status === 'pending_hr' && acc.role === 'hr_manager') || acc.role === 'director') {
        item.status = 'rejected';
      } else {
        res.status(403).json({ error: 'Đề xuất đang chờ Ban Giám đốc phê duyệt cuối (403).' });
        return;
      }
    } else if (item.status === 'pending_hr' && acc.role === 'hr_manager') {
      item.status = 'pending_director';
    } else if ((item.status === 'pending_hr' || item.status === 'pending_director') && acc.role === 'director') {
      item.status = 'approved';
      item.approvedBy = acc.fullName;
      const emp = store.employees.find((e) => e.id === item.employeeId);
      if (emp) {
        emp.department = item.toDepartment;
        emp.title = item.toTitle;
        emp.updatedAt = new Date().toISOString();
        syncEmployeeToRoster(store, emp);
        store.workHistory.unshift({
          id: `wh_${Date.now()}`,
          employeeId: emp.id,
          fromDepartment: item.fromDepartment,
          toDepartment: item.toDepartment,
          fromTitle: item.fromTitle,
          toTitle: item.toTitle,
          effectiveDate: item.effectiveDate,
          decisionNo: item.requestCode,
          note: item.reason,
          createdAt: new Date().toISOString(),
        });
      }
      const linkedAcc = store.accounts.find((a) => a.employeeId === item.employeeId);
      if (linkedAcc) {
        linkedAcc.department = item.toDepartment;
        linkedAcc.assignedDepartments = [item.toDepartment];
        linkedAcc.sessionVersion += 1;
      }
    } else {
      res.status(403).json({ error: 'Chỉ Ban Giám đốc được phê duyệt cuối lệnh điều chuyển (403).' });
      return;
    }
    saveStore(store);
    appendApprovalHistory({
      module: 'Điều chuyển & Bổ nhiệm',
      requestCode: item.requestCode,
      targetSummary: `${item.employeeName}: ${item.fromDepartment} -> ${item.toDepartment}`,
      stepLabel: acc.role === 'director' ? 'Ban Giám đốc duyệt' : 'Phòng Nhân sự xử lý',
      decision,
      actor: acc,
    });
    res.json({ transfer: item });
  });

  app.post('/api/resignations', requireAuth(), requirePerm('transfers_resignations', 'create'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const scope = getScopeForUser(acc, 'transfers_resignations');
    const empId = scope === 'self' ? acc.employeeId : req.body.employeeId || acc.employeeId;
    const emp = store.employees.find((e) => e.id === empId);
    if (!emp || !req.body.reason?.trim()) {
      res.status(400).json({ error: 'Vui lòng chọn nhân sự và nhập lý do nghỉ việc.' });
      return;
    }
    if (scope === 'dept' && !getDeptSet(acc).has(emp.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được lập đơn nghỉ việc cho nhân sự thuộc khoa mình (403).' });
      return;
    }
    const item: ResignationRequest = {
      id: `rsg_${Date.now()}`,
      requestCode: `NV-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: emp.id,
      employeeName: emp.fullName,
      department: emp.department,
      lastWorkingDate: req.body.lastWorkingDate || new Date().toISOString().slice(0, 10),
      reason: req.body.reason.trim(),
      handoverCompleted: false,
      contractSettled: false,
      accountRevoked: false,
      status: 'pending_dept',
      createdAt: new Date().toISOString(),
    };
    store.resignationRequests.unshift(item);
    saveStore(store);
    appendAudit(acc, 'Gửi đơn xin nghỉ việc', 'Điều chuyển & Nghỉ việc', item.id, emp.fullName, req);
    res.status(201).json({ resignation: item });
  });

  app.patch('/api/resignations/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const item = store.resignationRequests.find((r) => r.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Không tìm thấy đơn nghỉ việc.' });
      return;
    }
    const scope = getScopeForUser(acc, 'transfers_resignations');
    if (scope === 'dept' && !getDeptSet(acc).has(item.department)) {
      res.status(403).json({ error: 'Trưởng khoa chỉ được xử lý đơn nghỉ việc thuộc khoa mình (403).' });
      return;
    }

    const { handoverCompleted, contractSettled, decision } = req.body as {
      handoverCompleted?: boolean;
      contractSettled?: boolean;
      decision?: 'approved' | 'rejected';
    };

    if (typeof handoverCompleted === 'boolean') {
      if (!hasPermServer(acc, 'transfers_resignations', 'update')) {
        res.status(403).json({ error: 'Không có quyền cập nhật trạng thái bàn giao (403).' });
        return;
      }
      item.handoverCompleted = handoverCompleted;
    }
    if (typeof contractSettled === 'boolean') {
      if (!['hr_manager', 'hr_staff', 'super_admin'].includes(acc.role)) {
        res.status(403).json({ error: 'Không có quyền cập nhật trạng thái thanh lý hợp đồng (403).' });
        return;
      }
      item.contractSettled = contractSettled;
    }

    if (decision) {
      if (!hasPermServer(acc, 'transfers_resignations', 'approve')) {
        res.status(403).json({ error: 'Không có quyền duyệt đơn nghỉ việc (403).' });
        return;
      }
      if (item.status === 'approved' || item.status === 'rejected') {
        res.status(409).json({ error: 'Đơn nghỉ việc này đã được xử lý trước đó.' });
        return;
      }
      if (isSelfApproval(acc, item.employeeId)) {
        res.status(403).json({ error: 'Không thể tự phê duyệt đơn nghỉ việc của chính mình.' });
        return;
      }
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'Quyết định không hợp lệ.' });
        return;
      }

      let stepLabel = 'Phê duyệt';
      if (decision === 'rejected') {
        if (
          (acc.role === 'dept_head' && item.status === 'pending_dept') ||
          (acc.role === 'hr_manager' && ['pending_dept', 'pending_hr'].includes(item.status)) ||
          acc.role === 'director'
        ) {
          item.status = 'rejected';
          stepLabel = 'Từ chối đơn nghỉ việc';
        } else {
          res.status(403).json({ error: 'Đơn đang ở bước thẩm quyền cấp trên (403).' });
          return;
        }
      } else if (item.status === 'pending_dept' && acc.role === 'dept_head') {
        item.handoverCompleted = true;
        item.status = 'pending_hr';
        stepLabel = 'Trưởng khoa xác nhận bàn giao';
      } else if ((item.status === 'pending_dept' || item.status === 'pending_hr') && acc.role === 'hr_manager') {
        item.status = 'pending_director';
        stepLabel = 'Phòng Nhân sự kiểm tra -> Trình Giám đốc';
      } else if (acc.role === 'director') {
        if (!item.handoverCompleted) {
          res.status(400).json({ error: 'Chưa xác nhận hoàn thành bàn giao công việc, chưa thể hoàn tất thanh lý nghỉ việc.' });
          return;
        }
        item.status = 'approved';
        item.contractSettled = true;
        item.accountRevoked = true;
        item.reviewedBy = acc.fullName;
        stepLabel = 'Ban Giám đốc duyệt nghỉ việc & thu hồi quyền';

        // Archive employee, terminate active contracts, and lock user account
        const emp = store.employees.find((e) => e.id === item.employeeId);
        if (emp) {
          emp.status = 'resigned';
          emp.updatedAt = new Date().toISOString();
          syncEmployeeToRoster(store, emp);
        }
        store.contracts.forEach((c) => {
          if (c.employeeId === item.employeeId && c.status !== 'terminated') {
            c.status = 'terminated';
            c.updatedAt = new Date().toISOString();
          }
        });
        store.accounts.forEach((u) => {
          if (u.employeeId === item.employeeId && u.role !== 'super_admin') {
            u.active = false;
            u.sessionVersion += 1;
            u.updatedAt = new Date().toISOString();
          }
        });
      } else {
        res.status(403).json({ error: 'Đơn đang ở bước duyệt thuộc thẩm quyền cấp khác (403).' });
        return;
      }

      appendApprovalHistory({
        module: 'Điều chuyển & Nghỉ việc',
        requestCode: item.requestCode,
        targetSummary: `${item.employeeName} · ${item.department}`,
        stepLabel,
        decision,
        actor: acc,
      });
    }
    saveStore(store);
    res.json({ resignation: item });
  });

  // ================= NOTIFICATIONS & SUPPORT TICKETS =================

  app.get('/api/notifications', requireAuth(), requirePerm('notifications', 'view'), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const depts = getDeptSet(acc);
    const list = store.notifications.filter((n) => {
      if (n.scope === 'hospital') return true;
      if (n.scope === 'department') {
        return ['super_admin', 'director', 'hr_manager', 'hr_staff'].includes(acc.role) || (n.targetDepartment && depts.has(n.targetDepartment));
      }
      return n.targetUserId === acc.id;
    });
    const tickets =
      acc.role === 'employee' || acc.role === 'accountant'
        ? store.supportTickets.filter((t) => t.employeeId === acc.employeeId || t.employeeId === acc.id)
        : acc.role === 'dept_head'
        ? store.supportTickets.filter(
            (t) => depts.has(t.department) || t.employeeId === acc.employeeId || t.employeeId === acc.id
          )
        : store.supportTickets;
    res.json({ notifications: list, supportTickets: tickets });
  });

  app.post('/api/notifications', requireAuth(), requirePerm('notifications', 'create'), (req: AuthedRequest, res: Response) => {
    const acc = req.user!;
    const { title, content, scope, targetDepartment, category } = req.body as Partial<HospitalNotification>;
    if (!title?.trim() || !content?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập Tiêu đề và Nội dung thông báo.' });
      return;
    }

    let finalScope: HospitalNotification['scope'] = scope || 'hospital';
    let finalDepartment = targetDepartment;
    if (acc.role === 'dept_head') {
      const depts = getDeptSet(acc);
      if (finalScope === 'hospital') {
        res.status(403).json({ error: 'Trưởng khoa chỉ được gửi thông báo trong phạm vi khoa phụ trách (403).' });
        return;
      }
      finalScope = 'department';
      if (finalDepartment && !depts.has(finalDepartment)) {
        res.status(403).json({ error: 'Không thể gửi thông báo tới khoa không thuộc quyền phụ trách (403).' });
        return;
      }
      finalDepartment = finalDepartment || acc.assignedDepartments[0];
    }

    pushNotification({
      title: title.trim(),
      content: content.trim(),
      scope: finalScope,
      targetDepartment: finalDepartment,
      category: category || 'general',
      createdBy: acc.fullName,
    });
    res.status(201).json({ ok: true });
  });

  app.patch('/api/notifications/:id/read', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const noti = store.notifications.find((n) => n.id === req.params.id);
    if (noti && !noti.readByUserIds.includes(req.user!.id)) {
      noti.readByUserIds.push(req.user!.id);
      saveStore(store);
    }
    res.json({ ok: true });
  });

  app.post('/api/support-tickets', requireAuth(), (req: AuthedRequest, res: Response) => {
    const store = getStore();
    const acc = req.user!;
    const { subject, message } = req.body as { subject?: string; message?: string };
    if (!subject?.trim() || !message?.trim()) {
      res.status(400).json({ error: 'Vui lòng nhập Tiêu đề và Nội dung cần hỗ trợ.' });
      return;
    }
    const emp = store.employees.find((e) => e.id === acc.employeeId);
    const ticket = {
      id: `tkt_${Date.now()}`,
      ticketCode: `HT-${new Date().toISOString().slice(2, 7).replace('-', '')}-${Math.floor(10 + Math.random() * 89)}`,
      employeeId: emp?.id || acc.id,
      employeeName: acc.fullName,
      department: emp?.department || acc.department || 'Bệnh viện ĐKQT An Lão',
      subject: subject.trim(),
      message: message.trim(),
      status: 'open' as const,
      createdAt: new Date().toISOString(),
    };
    store.supportTickets.unshift(ticket);
    saveStore(store);
    res.status(201).json({ ticket });
  });

  app.patch('/api/support-tickets/:id', requireAuth(), (req: AuthedRequest, res: Response) => {
    if (!['hr_manager', 'hr_staff', 'super_admin'].includes(req.user!.role)) {
      res.status(403).json({ error: 'Chỉ Phòng Nhân sự hoặc Quản trị viên được phản hồi yêu cầu hỗ trợ.' });
      return;
    }
    const store = getStore();
    const tkt = store.supportTickets.find((t) => t.id === req.params.id);
    if (!tkt) {
      res.status(404).json({ error: 'Không tìm thấy phiếu hỗ trợ.' });
      return;
    }
    const { status, reply } = req.body as { status?: 'open' | 'in_progress' | 'resolved'; reply?: string };
    if (status) tkt.status = status;
    if (reply !== undefined) tkt.reply = reply.trim();
    tkt.handledBy = req.user!.fullName;
    saveStore(store);
    res.json({ ticket: tkt });
  });

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Không tìm thấy đường dẫn API.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`An Lao Hospital HR Server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
