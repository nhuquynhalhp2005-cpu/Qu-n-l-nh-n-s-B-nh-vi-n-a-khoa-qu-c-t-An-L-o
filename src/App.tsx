import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Award,
  BarChart3,
  Bell,
  BriefcaseMedical,
  Building2,
  CalendarClock,
  CalendarOff,
  ClipboardCheck,
  Clock,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  UserCircle2,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ChangePasswordModal } from './components/ChangePasswordModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HospitalLogo } from './components/HospitalLogo';
import { LoginPage } from './components/LoginPage';
import {
  AccountsView,
  AuditLogsView,
} from './components/modules/AdminGovernanceViews';
import { AttendanceView } from './components/modules/AttendanceView';
import { ContractsView } from './components/modules/ContractsView';
import { EmployeeDirectoryView } from './components/modules/EmployeeDirectoryView';
import { HrDashboardView } from './components/modules/HrDashboardView';
import { LeaveManagementView } from './components/modules/LeaveManagementView';
import { LicenseCmeView } from './components/modules/LicenseCmeView';
import {
  NotificationsView,
  ReportsView,
} from './components/modules/NotificationsReportsView';
import {
  DepartmentsView,
  PositionsView,
} from './components/modules/OrgStructureViews';
import { OnboardingView } from './components/modules/OnboardingView';
import { PayrollView } from './components/modules/PayrollView';
import {
  EvaluationsView,
  RewardsDisciplineView,
} from './components/modules/PerformanceViews';
import { PersonalSettingsView } from './components/modules/PersonalSettingsView';
import { RecruitmentView } from './components/modules/RecruitmentView';
import { ShiftAttendanceView } from './components/modules/ShiftAttendanceView';
import { TransfersResignationsView } from './components/modules/TransfersResignationsView';
import { apiFetch, onApiUnauthorized } from './lib/api';
import {
  getDefaultNavForRole,
  hasPerm,
  HR_ROLE_LABELS,
  HR_ROLE_SHORT,
} from './lib/format';
import type {
  ApprovalHistoryItem,
  AttendanceAdjustment,
  AttendanceRecord,
  ContractAppendix,
  ContractRecord,
  DisciplinaryRecord,
  DutyShift,
  EmployeeProfileEditLog,
  EmployeeWorkHistoryItem,
  EvaluationRecord,
  HospitalNotification,
  HrAccount,
  HrAuditLog,
  HrDepartment,
  HrEmployee,
  HrNavId,
  HrPosition,
  HrRosterItem,
  LeaveBalance,
  LeaveRequest,
  LoginLog,
  MedicalLicense,
  ModuleCode,
  PayrollAdjustment,
  PayrollFormulaConfig,
  PayrollRecord,
  PositionHistoryItem,
  ProfileChangeRequest,
  RecruitmentCandidate,
  RecruitmentRequest,
  ResignationRequest,
  RewardRecord,
  RolePermissionEntry,
  SupportTicket,
  SystemConfig,
  TrainingCourse,
  TrainingEnrollment,
  TransferRequest,
} from './types/hr';

interface NavConfig {
  id: HrNavId;
  module?: ModuleCode;
  allowedRoles?: HrAccount['role'][];
  path: string;
  label: string;
  group: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavConfig[] = [
  { id: 'dashboard', module: 'dashboard', path: '/', label: 'Tổng quan Nhân sự', group: 'Tổng quan', icon: LayoutDashboard },
  { id: 'employees', module: 'employees', path: '/employees', label: 'Hồ sơ Nhân viên', group: 'Nhân sự & Tổ chức', icon: Users },
  {
    id: 'onboarding',
    module: 'employees',
    allowedRoles: ['super_admin', 'hr_manager', 'hr_staff'],
    path: '/onboarding',
    label: 'Tuyển dụng / Thêm nhân sự',
    group: 'Nhân sự & Tổ chức',
    icon: UserPlus,
  },
  { id: 'departments', module: 'departments', path: '/departments', label: 'Khoa & Phòng ban', group: 'Nhân sự & Tổ chức', icon: Building2 },
  { id: 'positions', module: 'positions', path: '/positions', label: 'Chức vụ & Bổ nhiệm', group: 'Nhân sự & Tổ chức', icon: Award },
  { id: 'contracts', module: 'contracts', path: '/contracts', label: 'Hợp đồng Lao động', group: 'Nhân sự & Tổ chức', icon: FileText },
  { id: 'attendance', module: 'attendance', path: '/attendance', label: 'Chấm công & Giải trình', group: 'Công, Trực & Lương', icon: Clock },
  { id: 'shifts', module: 'shifts', path: '/shifts', label: 'Lịch trực 24/24', group: 'Công, Trực & Lương', icon: CalendarClock },
  { id: 'leaves', module: 'leaves', path: '/leaves', label: 'Nghỉ phép & Chế độ', group: 'Công, Trực & Lương', icon: CalendarOff },
  { id: 'payroll', module: 'payroll', path: '/payroll', label: 'Tiền lương & Phụ cấp', group: 'Công, Trực & Lương', icon: Wallet },
  { id: 'recruitment', module: 'recruitment', path: '/recruitment', label: 'Tuyển dụng Y tế', group: 'Phát triển & Thi đua', icon: BriefcaseMedical },
  { id: 'training', module: 'training', path: '/training', label: 'Đào tạo & CCHN', group: 'Phát triển & Thi đua', icon: ShieldCheck },
  { id: 'evaluations', module: 'evaluations', path: '/evaluations', label: 'Đánh giá KPI', group: 'Phát triển & Thi đua', icon: ClipboardCheck },
  { id: 'rewards_discipline', module: 'rewards_discipline', path: '/rewards-discipline', label: 'Khen thưởng & Kỷ luật', group: 'Phát triển & Thi đua', icon: Award },
  { id: 'transfers_resignations', module: 'transfers_resignations', path: '/transfers-resignations', label: 'Điều chuyển & Nghỉ việc', group: 'Phát triển & Thi đua', icon: ArrowRightLeft },
  { id: 'notifications', module: 'notifications', path: '/notifications', label: 'Thông báo & Hỗ trợ', group: 'Vận hành & Báo cáo', icon: Bell },
  { id: 'reports', module: 'reports', path: '/reports', label: 'Báo cáo Thống kê', group: 'Vận hành & Báo cáo', icon: BarChart3 },
  { id: 'accounts', module: 'accounts', path: '/accounts', label: 'Quản lý Tài khoản', group: 'Quản trị Hệ thống', icon: UserCog },
  { id: 'audit_logs', module: 'audit_logs', path: '/audit-logs', label: 'Nhật ký Hệ thống', group: 'Quản trị Hệ thống', icon: History },
  { id: 'profile', path: '/profile', label: 'Hồ sơ & Cài đặt cá nhân', group: 'Cá nhân', icon: UserCircle2 },
];

function navFromPathname(pathname: string): HrNavId {
  const matched = NAV_ITEMS.find((item) => item.path === pathname);
  return matched ? matched.id : 'dashboard';
}

function getNavLabelForRole(item: NavConfig, role: HrAccount['role']): string {
  if (role === 'employee') {
    if (item.id === 'employees') return 'Hồ sơ của tôi';
    if (item.id === 'contracts') return 'Hợp đồng của tôi';
    if (item.id === 'shifts') return 'Lịch trực & chấm công của tôi';
    if (item.id === 'training') return 'Đào tạo & CCHN của tôi';
    if (item.id === 'leaves') return 'Gửi đơn';
  }
  if (role === 'accountant') {
    if (item.id === 'shifts') return 'Lịch trực & Chấm công';
  }
  return item.label;
}

function isNavItemAllowed(
  item: NavConfig,
  role: HrAccount['role'],
  perms: RolePermissionEntry[]
): boolean {
  if (item.allowedRoles && !item.allowedRoles.includes(role)) return false;
  if (item.id === 'profile') return true;
  if (!item.module) return true;
  return hasPerm(perms, role, item.module, 'view');
}

function isNavShownInSidebar(
  item: NavConfig,
  role: HrAccount['role'],
  perms: RolePermissionEntry[]
): boolean {
  if (!isNavItemAllowed(item, role, perms)) return false;
  // For employee and accountant, attendance is embedded inside Lịch trực & Chấm công / Gửi đơn
  if ((role === 'employee' || role === 'accountant') && item.id === 'attendance') {
    return false;
  }
  // For employee, transfer/resignation requests are embedded inside Gửi đơn
  if (role === 'employee' && item.id === 'transfers_resignations') {
    return false;
  }
  return true;
}

function HospitalHrWorkspace() {
  const [sessionReady, setSessionReady] = useState(false);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [idleTimeoutMs, setIdleTimeoutMs] = useState(15 * 60 * 1000);
  const [currentUser, setCurrentUser] = useState<HrAccount | null>(null);
  const [rolePermissions, setRolePermissions] = useState<RolePermissionEntry[]>([]);
  const [systemConfig, setSystemConfig] = useState<SystemConfig | null>(null);
  const [authDepartments, setAuthDepartments] = useState<string[]>([]);
  const [expiredReason, setExpiredReason] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<HrNavId>(() => navFromPathname(window.location.pathname));
  const [openProfileEmpId, setOpenProfileEmpId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isChangePwdOpen, setIsChangePwdOpen] = useState(false);
  const loggedDeniedKeyRef = useRef<string | null>(null);

  const [departments, setDepartments] = useState<HrDepartment[]>([]);
  const [positions, setPositions] = useState<HrPosition[]>([]);
  const [positionHistory, setPositionHistory] = useState<PositionHistoryItem[]>([]);
  const [roster, setRoster] = useState<HrRosterItem[]>([]);
  const [employees, setEmployees] = useState<HrEmployee[]>([]);
  const [workHistory, setWorkHistory] = useState<EmployeeWorkHistoryItem[]>([]);
  const [profileChangeRequests, setProfileChangeRequests] = useState<ProfileChangeRequest[]>([]);
  const [profileEditLogs, setProfileEditLogs] = useState<EmployeeProfileEditLog[]>([]);
  const [contracts, setContracts] = useState<ContractRecord[]>([]);
  const [contractAppendices, setContractAppendices] = useState<ContractAppendix[]>([]);
  const [licenses, setLicenses] = useState<MedicalLicense[]>([]);
  const [trainingCourses, setTrainingCourses] = useState<TrainingCourse[]>([]);
  const [trainingEnrollments, setTrainingEnrollments] = useState<TrainingEnrollment[]>([]);
  const [shifts, setShifts] = useState<DutyShift[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attendanceAdjustments, setAttendanceAdjustments] = useState<AttendanceAdjustment[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [payrollFormula, setPayrollFormula] = useState<PayrollFormulaConfig | null>(null);
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [payrollAdjustments, setPayrollAdjustments] = useState<PayrollAdjustment[]>([]);
  const [recruitmentRequests, setRecruitmentRequests] = useState<RecruitmentRequest[]>([]);
  const [candidates, setCandidates] = useState<RecruitmentCandidate[]>([]);
  const [evaluations, setEvaluations] = useState<EvaluationRecord[]>([]);
  const [rewards, setRewards] = useState<RewardRecord[]>([]);
  const [disciplinaryRecords, setDisciplinaryRecords] = useState<DisciplinaryRecord[]>([]);
  const [transferRequests, setTransferRequests] = useState<TransferRequest[]>([]);
  const [resignationRequests, setResignationRequests] = useState<ResignationRequest[]>([]);
  const [notifications, setNotifications] = useState<HospitalNotification[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);
  const [accounts, setAccounts] = useState<HrAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<HrAuditLog[]>([]);
  const [loginLogs, setLoginLogs] = useState<LoginLog[]>([]);
  const [approvalHistory, setApprovalHistory] = useState<ApprovalHistoryItem[]>([]);

  const clearDataState = useCallback(() => {
    setRolePermissions([]);
    setSystemConfig(null);
    setDepartments([]);
    setPositions([]);
    setPositionHistory([]);
    setRoster([]);
    setEmployees([]);
    setWorkHistory([]);
    setProfileChangeRequests([]);
    setProfileEditLogs([]);
    setContracts([]);
    setContractAppendices([]);
    setLicenses([]);
    setTrainingCourses([]);
    setTrainingEnrollments([]);
    setShifts([]);
    setAttendance([]);
    setAttendanceAdjustments([]);
    setLeaves([]);
    setLeaveBalances([]);
    setPayrollFormula(null);
    setPayrolls([]);
    setPayrollAdjustments([]);
    setRecruitmentRequests([]);
    setCandidates([]);
    setEvaluations([]);
    setRewards([]);
    setDisciplinaryRecords([]);
    setTransferRequests([]);
    setResignationRequests([]);
    setNotifications([]);
    setSupportTickets([]);
    setAccounts([]);
    setAuditLogs([]);
    setLoginLogs([]);
    setApprovalHistory([]);
  }, []);

  const redirectToLogin = useCallback(
    (reason?: string) => {
      setCurrentUser(null);
      clearDataState();
      setIsChangePwdOpen(false);
      if (reason) setExpiredReason(reason);
      if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
        window.history.replaceState(null, '', '/login');
      }
    },
    [clearDataState]
  );

  // Initial session check
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{
          authenticated: boolean;
          needsBootstrap: boolean;
          idleTimeoutMs: number;
          departmentNames?: string[];
          user?: HrAccount;
          rolePermissions?: RolePermissionEntry[];
        }>('/api/auth/session');

        if (!active) return;
        setNeedsBootstrap(res.needsBootstrap);
        if (res.idleTimeoutMs) setIdleTimeoutMs(res.idleTimeoutMs);
        if (res.departmentNames) setAuthDepartments(res.departmentNames);

        if (res.authenticated && res.user) {
          setCurrentUser(res.user);
          if (res.rolePermissions) setRolePermissions(res.rolePermissions);
          const defaultNav = getDefaultNavForRole(res.user.role);
          const defaultPath = NAV_ITEMS.find((n) => n.id === defaultNav)?.path || '/';
          if (
            window.location.pathname === '/login' ||
            window.location.pathname === '/register' ||
            (window.location.pathname === '/' && defaultNav !== 'dashboard')
          ) {
            window.history.replaceState(null, '', defaultPath);
            setActiveNav(defaultNav);
          }
        } else {
          redirectToLogin();
        }
      } catch {
        if (active) redirectToLogin();
      } finally {
        if (active) setSessionReady(true);
      }
    })();

    return () => {
      active = false;
    };
  }, [redirectToLogin]);

  // Listen to 401 unauthorized events from any API call
  useEffect(() => {
    return onApiUnauthorized((code) => {
      const msg =
        code === 'IDLE_TIMEOUT'
          ? 'Phiên làm việc đã tự động hết hạn do không hoạt động.'
          : 'Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.';
      redirectToLogin(msg);
    });
  }, [redirectToLogin]);

  useEffect(() => {
    const onPopState = () => {
      if (!currentUser) {
        if (window.location.pathname !== '/login' && window.location.pathname !== '/register') {
          window.history.replaceState(null, '', '/login');
        }
        return;
      }
      setActiveNav(navFromPathname(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [currentUser]);

  const handleLogout = useCallback(
    async (reason?: string) => {
      try {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      } catch {
        // ignore network error on logout
      }
      redirectToLogin(reason);
    },
    [redirectToLogin]
  );

  // Client inactivity idle timer matching server config
  const idleTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!currentUser) return;

    const effectiveIdleMs =
      systemConfig?.idleTimeoutMinutes
        ? Math.max(5, systemConfig.idleTimeoutMinutes) * 60 * 1000
        : idleTimeoutMs;

    const resetTimer = () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => {
        void handleLogout('Phiên làm việc đã tự động đăng xuất sau thời gian không hoạt động.');
      }, effectiveIdleMs);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser, idleTimeoutMs, systemConfig?.idleTimeoutMinutes, handleLogout]);

  // Load authorized data strictly aligned with live RBAC permissions
  const loadAuthorizedData = useCallback(async () => {
    if (!currentUser || currentUser.mustChangePassword) return;

    try {
      const permRes = await apiFetch<{
        rolePermissions: RolePermissionEntry[];
        systemConfig: SystemConfig;
      }>('/api/permissions');

      const perms = permRes.rolePermissions;
      setRolePermissions(perms);
      setSystemConfig(permRes.systemConfig);

      const role = currentUser.role;
      const requests: Promise<void>[] = [
        hasPerm(perms, role, 'departments', 'view')
          ? apiFetch<{ departments: HrDepartment[] }>('/api/departments').then((r) =>
              setDepartments(r.departments)
            )
          : apiFetch<{ departments: HrDepartment[] }>('/api/departments/options').then((r) =>
              setDepartments(r.departments)
            ),
        apiFetch<{ roster: HrRosterItem[] }>('/api/roster').then((r) => setRoster(r.roster)),
      ];

      if (hasPerm(perms, role, 'positions', 'view')) {
        requests.push(
          apiFetch<{ positions: HrPosition[]; positionHistory: PositionHistoryItem[] }>('/api/positions').then(
            (r) => {
              setPositions(r.positions);
              setPositionHistory(r.positionHistory);
            }
          )
        );
      } else {
        setPositions([]);
        setPositionHistory([]);
      }

      if (hasPerm(perms, role, 'notifications', 'view')) {
        requests.push(
          apiFetch<{ notifications: HospitalNotification[]; supportTickets: SupportTicket[] }>(
            '/api/notifications'
          ).then((r) => {
            setNotifications(r.notifications);
            setSupportTickets(r.supportTickets);
          })
        );
      } else {
        setNotifications([]);
        setSupportTickets([]);
      }

      if (hasPerm(perms, role, 'employees', 'view')) {
        requests.push(
          apiFetch<{
            employees: HrEmployee[];
            workHistory: EmployeeWorkHistoryItem[];
            profileChangeRequests: ProfileChangeRequest[];
            profileEditLogs?: EmployeeProfileEditLog[];
          }>('/api/employees').then((r) => {
            setEmployees(r.employees);
            setWorkHistory(r.workHistory);
            setProfileChangeRequests(r.profileChangeRequests);
            setProfileEditLogs(r.profileEditLogs || []);
          })
        );
      } else {
        setEmployees([]);
        setWorkHistory([]);
        setProfileChangeRequests([]);
        setProfileEditLogs([]);
      }

      if (hasPerm(perms, role, 'contracts', 'view')) {
        requests.push(
          apiFetch<{ contracts: ContractRecord[]; appendices: ContractAppendix[] }>('/api/contracts').then((r) => {
            setContracts(r.contracts);
            setContractAppendices(r.appendices);
          })
        );
      } else {
        setContracts([]);
        setContractAppendices([]);
      }

      if (hasPerm(perms, role, 'shifts', 'view')) {
        requests.push(
          apiFetch<{ shifts: DutyShift[] }>('/api/shifts').then((r) => setShifts(r.shifts))
        );
      } else {
        setShifts([]);
      }

      if (hasPerm(perms, role, 'attendance', 'view')) {
        requests.push(
          apiFetch<{ attendance: AttendanceRecord[]; adjustments: AttendanceAdjustment[] }>('/api/attendance').then(
            (r) => {
              setAttendance(r.attendance);
              setAttendanceAdjustments(r.adjustments);
            }
          )
        );
      } else {
        setAttendance([]);
        setAttendanceAdjustments([]);
      }

      if (hasPerm(perms, role, 'leaves', 'view')) {
        requests.push(
          apiFetch<{ leaves: LeaveRequest[]; leaveBalances: LeaveBalance[] }>('/api/leaves').then((r) => {
            setLeaves(r.leaves);
            setLeaveBalances(r.leaveBalances);
          })
        );
      } else {
        setLeaves([]);
        setLeaveBalances([]);
      }

      if (hasPerm(perms, role, 'payroll', 'view')) {
        requests.push(
          apiFetch<{
            payrolls: PayrollRecord[];
            payrollFormula: PayrollFormulaConfig;
            payrollAdjustments: PayrollAdjustment[];
          }>('/api/payrolls').then((r) => {
            setPayrolls(r.payrolls);
            setPayrollFormula(r.payrollFormula);
            setPayrollAdjustments(r.payrollAdjustments);
          })
        );
      } else {
        setPayrolls([]);
        setPayrollFormula(null);
        setPayrollAdjustments([]);
      }

      if (hasPerm(perms, role, 'recruitment', 'view')) {
        requests.push(
          apiFetch<{ recruitmentRequests: RecruitmentRequest[]; candidates: RecruitmentCandidate[] }>(
            '/api/candidates'
          ).then((r) => {
            setRecruitmentRequests(r.recruitmentRequests);
            setCandidates(r.candidates);
          })
        );
      } else {
        setRecruitmentRequests([]);
        setCandidates([]);
      }

      if (hasPerm(perms, role, 'training', 'view')) {
        requests.push(
          apiFetch<{
            licenses: MedicalLicense[];
            courses: TrainingCourse[];
            enrollments?: TrainingEnrollment[];
          }>('/api/training').then((r) => {
            setLicenses(r.licenses);
            setTrainingCourses(r.courses);
            setTrainingEnrollments(r.enrollments || []);
          })
        );
      } else {
        setLicenses([]);
        setTrainingCourses([]);
        setTrainingEnrollments([]);
      }

      if (hasPerm(perms, role, 'evaluations', 'view')) {
        requests.push(
          apiFetch<{ evaluations: EvaluationRecord[] }>('/api/evaluations').then((r) =>
            setEvaluations(r.evaluations)
          )
        );
      } else {
        setEvaluations([]);
      }

      if (hasPerm(perms, role, 'rewards_discipline', 'view')) {
        requests.push(
          apiFetch<{ rewards: RewardRecord[]; disciplinaryRecords: DisciplinaryRecord[] }>(
            '/api/rewards-discipline'
          ).then((r) => {
            setRewards(r.rewards);
            setDisciplinaryRecords(r.disciplinaryRecords);
          })
        );
      } else {
        setRewards([]);
        setDisciplinaryRecords([]);
      }

      if (hasPerm(perms, role, 'transfers_resignations', 'view')) {
        requests.push(
          apiFetch<{ transferRequests: TransferRequest[]; resignationRequests: ResignationRequest[] }>(
            '/api/transfers-resignations'
          ).then((r) => {
            setTransferRequests(r.transferRequests);
            setResignationRequests(r.resignationRequests);
          })
        );
      } else {
        setTransferRequests([]);
        setResignationRequests([]);
      }

      if (hasPerm(perms, role, 'accounts', 'view')) {
        requests.push(
          apiFetch<{ accounts: HrAccount[] }>('/api/accounts').then((r) => setAccounts(r.accounts))
        );
      } else {
        setAccounts([]);
      }

      if (hasPerm(perms, role, 'audit_logs', 'view')) {
        requests.push(
          apiFetch<{
            auditLogs: HrAuditLog[];
            loginLogs: LoginLog[];
            approvalHistory: ApprovalHistoryItem[];
          }>('/api/audit-logs').then((r) => {
            setAuditLogs(r.auditLogs);
            setLoginLogs(r.loginLogs);
            setApprovalHistory(r.approvalHistory);
          })
        );
      } else {
        setAuditLogs([]);
        setLoginLogs([]);
        setApprovalHistory([]);
      }

      await Promise.all(requests);
    } catch (err) {
      console.error('Lỗi tải dữ liệu nhân sự:', err);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadAuthorizedData();
  }, [loadAuthorizedData]);

  const visibleNavItems = useMemo(() => {
    if (!currentUser || rolePermissions.length === 0) return [];
    return NAV_ITEMS.filter((item) => isNavShownInSidebar(item, currentUser.role, rolePermissions)).map(
      (item) => ({
        ...item,
        label: getNavLabelForRole(item, currentUser.role),
      })
    );
  }, [currentUser, rolePermissions]);

  const groupedNav = useMemo(() => {
    const groups: Array<{ group: string; items: NavConfig[] }> = [];
    visibleNavItems.forEach((item) => {
      const existing = groups.find((g) => g.group === item.group);
      if (existing) existing.items.push(item);
      else groups.push({ group: item.group, items: [item] });
    });
    return groups;
  }, [visibleNavItems]);

  const activeNavConfig = useMemo(
    () => NAV_ITEMS.find((i) => i.id === activeNav),
    [activeNav]
  );

  const isAccessDenied = useMemo(() => {
    if (!currentUser || currentUser.mustChangePassword || rolePermissions.length === 0) {
      return false;
    }
    if (!activeNavConfig) return true;
    return !isNavItemAllowed(activeNavConfig, currentUser.role, rolePermissions);
  }, [currentUser, rolePermissions, activeNavConfig]);

  useEffect(() => {
    if (!currentUser || !isAccessDenied || !activeNavConfig) {
      return;
    }
    const deniedKey = `${currentUser.id}:${activeNavConfig.path}`;
    if (loggedDeniedKeyRef.current === deniedKey) return;
    loggedDeniedKeyRef.current = deniedKey;
    void apiFetch('/api/audit-logs/access-denied', {
      method: 'POST',
      body: JSON.stringify({
        path: activeNavConfig.path,
        module: activeNavConfig.module || activeNavConfig.id,
        label: activeNavConfig.label,
      }),
    }).catch(() => {
      // ignore audit logging failure
    });
  }, [currentUser, isAccessDenied, activeNavConfig]);

  const handleSelectNav = (id: HrNavId) => {
    loggedDeniedKeyRef.current = null;
    setActiveNav(id);
    setMobileMenuOpen(false);
    const target = NAV_ITEMS.find((i) => i.id === id);
    if (target && window.location.pathname !== target.path) {
      window.history.pushState(null, '', target.path);
    }
  };

  if (!sessionReady) {
    return (
      <div className="min-h-screen bg-[#F4F8FE] flex flex-col items-center justify-center gap-3 p-4">
        <HospitalLogo size={56} className="ring-2 ring-blue-200" />
        <p className="text-sm font-medium text-blue-800 text-center">
          Đang kiểm tra phiên đăng nhập Bệnh viện Đa khoa Quốc tế An Lão...
        </p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <LoginPage
        needsBootstrap={needsBootstrap}
        departmentNames={authDepartments}
        expiredReason={expiredReason}
        initialMode={window.location.pathname === '/register' ? 'register' : 'login'}
        onAuthenticated={({ user, rolePermissions: perms }) => {
          setNeedsBootstrap(false);
          setExpiredReason(null);
          if (perms) setRolePermissions(perms);
          setCurrentUser(user);
          const defaultNav = getDefaultNavForRole(user.role);
          const defaultPath = NAV_ITEMS.find((n) => n.id === defaultNav)?.path || '/';
          setActiveNav(defaultNav);
          window.history.replaceState(null, '', defaultPath);
        }}
      />
    );
  }

  if (currentUser.mustChangePassword) {
    return (
      <ChangePasswordModal
        user={currentUser}
        forced
        onSuccess={(updated, perms) => {
          if (perms) setRolePermissions(perms);
          setCurrentUser(updated);
        }}
        onLogout={() => void handleLogout()}
      />
    );
  }

  const unreadCount = notifications.filter((n) => !n.readByUserIds.includes(currentUser.id)).length;
  const assignedText =
    ['super_admin', 'director', 'hr_manager', 'hr_staff', 'accountant'].includes(currentUser.role)
      ? 'Toàn bệnh viện'
      : (currentUser.assignedDepartments || []).join(', ');

  return (
    <div className="min-h-screen bg-[#F4F8FE] text-slate-900 flex">
      {/* Blue Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col w-72 bg-blue-700 text-white shrink-0 sticky top-0 h-screen">
        <div className="px-5 py-4 border-b border-blue-600/70">
          <div className="flex items-center gap-3">
            <HospitalLogo size={40} className="ring-2 ring-white/40" />
            <div className="min-w-0">
              <h1 className="font-display font-bold text-base leading-tight text-white truncate">
                BV ĐKQT An Lão
              </h1>
              <p className="text-[11px] text-blue-100 truncate">Quản trị Nhân sự Y tế</p>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-3 space-y-4 overflow-y-auto">
          {groupedNav.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-blue-200/80">
                {grp.group}
              </p>
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-white text-blue-800 font-semibold shadow-xs'
                        : 'text-blue-50 hover:bg-blue-600/80'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-blue-700' : 'text-blue-100'}`} />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono text-[10px] font-bold text-amber-300 shrink-0">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-blue-600/70 space-y-2.5">
          <div className="px-1.5">
            <p className="text-xs font-semibold text-white truncate">{currentUser.fullName}</p>
            <p className="text-[11px] text-blue-100 truncate">
              {HR_ROLE_SHORT[currentUser.role]} · {currentUser.username}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-blue-800 hover:bg-blue-900 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Đăng xuất
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[82vw] bg-blue-700 text-white flex flex-col h-full z-10">
            <div className="px-5 py-4 border-b border-blue-600 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <HospitalLogo size={32} className="ring-1 ring-white/40" />
                <span className="font-display font-bold text-base truncate">BV ĐKQT An Lão</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-4 overflow-y-auto">
              {groupedNav.map((grp) => (
                <div key={grp.group} className="space-y-1">
                  <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-blue-200/80">
                    {grp.group}
                  </p>
                  {grp.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectNav(item.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer ${
                          active ? 'bg-white text-blue-800 font-semibold' : 'text-blue-50 hover:bg-blue-600'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="p-4 border-t border-blue-600 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setIsChangePwdOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                Đổi mật khẩu
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-blue-800 text-white text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print bg-white border-b border-blue-100 sticky top-0 z-30">
          <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-blue-100 text-blue-700 hover:bg-blue-50 cursor-pointer"
                aria-label="Mở menu điều hướng"
              >
                <Menu className="w-5 h-5" />
              </button>
              <HospitalLogo size={34} className="lg:hidden ring-1 ring-blue-200" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-blue-700 truncate">
                  Bệnh viện Đa khoa Quốc tế An Lão
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {isAccessDenied
                    ? 'Không có quyền truy cập (403)'
                    : activeNavConfig
                    ? getNavLabelForRole(activeNavConfig, currentUser.role)
                    : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right hidden sm:block max-w-[290px]">
                <p className="text-xs font-bold text-slate-900 truncate">{currentUser.fullName}</p>
                <p className="text-[11px] text-blue-700 font-semibold truncate">
                  {HR_ROLE_LABELS[currentUser.role]}
                  {assignedText ? ` · ${assignedText}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsChangePwdOpen(true)}
                className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Đổi mật khẩu</span>
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Đăng xuất</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {isAccessDenied ? (
            <div className="max-w-xl mx-auto mt-10 bg-white rounded-2xl border border-red-200 shadow-sm p-8 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-full bg-red-50 border border-red-100 flex items-center justify-center text-red-700">
                <ShieldAlert className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-red-700">
                  HTTP 403 · Truy cập bị từ chối
                </p>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  Bạn không có quyền truy cập
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Tài khoản <strong className="font-mono text-slate-900">{currentUser.username}</strong> (
                  {HR_ROLE_LABELS[currentUser.role]}) không được cấp quyền sử dụng chức năng{' '}
                  <strong>{activeNavConfig?.label || window.location.pathname}</strong>. Sự kiện này đã được ghi vào Nhật ký Hệ thống.
                </p>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => handleSelectNav(getDefaultNavForRole(currentUser.role))}
                  className="px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Quay về trang chủ của bạn
                </button>
              </div>
            </div>
          ) : (
            <>
              {activeNav === 'dashboard' && (
                <HrDashboardView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  employees={employees}
                  contracts={contracts}
                  licenses={licenses}
                  shifts={shifts}
                  attendance={attendance}
                  leaves={leaves}
                  payrolls={payrolls}
                  candidates={candidates}
                  notifications={notifications}
                  systemConfig={systemConfig}
                  onNavigate={handleSelectNav}
                />
              )}

              {activeNav === 'employees' && (
                <EmployeeDirectoryView
                  currentUser={currentUser}
                  role={currentUser.role}
                  permissions={rolePermissions}
                  departments={departments}
                  positions={positions}
                  employees={employees}
                  workHistory={workHistory}
                  profileChangeRequests={profileChangeRequests}
                  profileEditLogs={profileEditLogs}
                  contracts={contracts}
                  licenses={licenses}
                  systemConfig={systemConfig}
                  initialOpenEmpId={openProfileEmpId}
                  onConsumeInitialOpen={() => setOpenProfileEmpId(null)}
                  onOpenOnboarding={() => handleSelectNav('onboarding')}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'onboarding' &&
                ['super_admin', 'hr_manager', 'hr_staff'].includes(currentUser.role) && (
                  <OnboardingView
                    currentUser={currentUser}
                    departments={departments}
                    onRefresh={loadAuthorizedData}
                    onViewEmployeeProfile={(employeeId) => {
                      setOpenProfileEmpId(employeeId);
                      handleSelectNav('employees');
                    }}
                  />
                )}

              {activeNav === 'departments' && (
                <DepartmentsView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'positions' && (
                <PositionsView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  positions={positions}
                  positionHistory={positionHistory}
                  roster={roster}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'contracts' && (
                <ContractsView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  employees={employees}
                  contracts={contracts}
                  appendices={contractAppendices}
                  systemConfig={systemConfig}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'attendance' && (
                <AttendanceView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  attendance={attendance}
                  adjustments={attendanceAdjustments}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'shifts' && (
                <ShiftAttendanceView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  shifts={shifts}
                  attendance={attendance}
                  adjustments={attendanceAdjustments}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'leaves' && (
                <LeaveManagementView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  leaves={leaves}
                  leaveBalances={leaveBalances}
                  attendance={attendance}
                  adjustments={attendanceAdjustments}
                  transferRequests={transferRequests}
                  resignationRequests={resignationRequests}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'payroll' && (
                <PayrollView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  employees={employees}
                  shifts={shifts}
                  payrolls={payrolls}
                  payrollFormula={payrollFormula}
                  payrollAdjustments={payrollAdjustments}
                  systemConfig={systemConfig}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'recruitment' && (
                <RecruitmentView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  departments={departments}
                  recruitmentRequests={recruitmentRequests}
                  candidates={candidates}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'training' && (
                <LicenseCmeView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  employees={employees}
                  licenses={licenses}
                  courses={trainingCourses}
                  enrollments={trainingEnrollments}
                  shifts={shifts}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'evaluations' && (
                <EvaluationsView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  roster={roster}
                  evaluations={evaluations}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'rewards_discipline' && (
                <RewardsDisciplineView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  roster={roster}
                  rewards={rewards}
                  disciplinaryRecords={disciplinaryRecords}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'transfers_resignations' && (
                <TransfersResignationsView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  transferRequests={transferRequests}
                  resignationRequests={resignationRequests}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'notifications' && (
                <NotificationsView
                  currentUser={currentUser}
                  permissions={rolePermissions}
                  departments={departments}
                  notifications={notifications}
                  supportTickets={supportTickets}
                  onRefresh={loadAuthorizedData}
                />
              )}

              {activeNav === 'reports' && (
                <ReportsView
                  role={currentUser.role}
                  permissions={rolePermissions}
                  departments={departments}
                  roster={roster}
                  employees={employees}
                  contracts={contracts}
                  attendance={attendance}
                  shifts={shifts}
                  leaves={leaves}
                  payrolls={payrolls}
                  licenses={licenses}
                  systemConfig={systemConfig}
                />
              )}

              {activeNav === 'accounts' &&
                hasPerm(rolePermissions, currentUser.role, 'accounts', 'view') && (
                  <AccountsView
                    accounts={accounts}
                    departments={departments}
                    roster={roster}
                    rolePermissions={rolePermissions}
                    systemConfig={systemConfig}
                    onRefresh={loadAuthorizedData}
                  />
                )}

              {activeNav === 'audit_logs' &&
                hasPerm(rolePermissions, currentUser.role, 'audit_logs', 'view') && (
                  <AuditLogsView
                    auditLogs={auditLogs}
                    loginLogs={loginLogs}
                    approvalHistory={approvalHistory}
                  />
                )}

              {activeNav === 'profile' && (
                <PersonalSettingsView
                  currentUser={currentUser}
                  employees={employees}
                  contracts={contracts}
                  leaveBalances={leaveBalances}
                  evaluations={evaluations}
                  profileChangeRequests={profileChangeRequests}
                  systemConfig={systemConfig}
                  onOpenChangePassword={() => setIsChangePwdOpen(true)}
                  onRefresh={loadAuthorizedData}
                />
              )}
            </>
          )}
        </main>
      </div>

      {isChangePwdOpen && (
        <ChangePasswordModal
          user={currentUser}
          onSuccess={(updated, perms) => {
            if (perms) setRolePermissions(perms);
            setCurrentUser(updated);
            setIsChangePwdOpen(false);
          }}
          onClose={() => setIsChangePwdOpen(false)}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HospitalHrWorkspace />
    </ErrorBoundary>
  );
}
