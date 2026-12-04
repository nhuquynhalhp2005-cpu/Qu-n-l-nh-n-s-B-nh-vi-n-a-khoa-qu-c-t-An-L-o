import React, { useMemo } from 'react';
import {
  Award,
  Bell,
  Building2,
  Cake,
  CalendarClock,
  CalendarOff,
  ChevronRight,
  Clock3,
  FileCheck2,
  FileWarning,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AttendanceRecord,
  ContractRecord,
  DutyShift,
  HospitalNotification,
  HrDepartment,
  HrEmployee,
  HrNavId,
  HrRole,
  HrRosterItem,
  LeaveRequest,
  MedicalLicense,
  PayrollRecord,
  RecruitmentCandidate,
  RolePermissionEntry,
  SystemConfig,
} from '../../types/hr';
import { canRoleViewSalary, daysUntil, formatDateOnly, formatVND, hasPerm } from '../../lib/format';

interface HrDashboardViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  systemConfig?: SystemConfig | null;
  departments: HrDepartment[];
  roster: HrRosterItem[];
  employees: HrEmployee[];
  contracts: ContractRecord[];
  licenses: MedicalLicense[];
  shifts: DutyShift[];
  attendance: AttendanceRecord[];
  leaves: LeaveRequest[];
  payrolls: PayrollRecord[];
  candidates: RecruitmentCandidate[];
  notifications: HospitalNotification[];
  onNavigate: (tab: HrNavId) => void;
}

export const HrDashboardView: React.FC<HrDashboardViewProps> = ({
  role,
  permissions,
  systemConfig,
  departments,
  roster,
  employees,
  contracts,
  licenses,
  shifts,
  attendance,
  leaves,
  payrolls,
  candidates,
  notifications,
  onNavigate,
}) => {
  const canViewEmployees = hasPerm(permissions, role, 'employees', 'view');
  const canViewPayroll =
    hasPerm(permissions, role, 'payroll', 'view') &&
    canRoleViewSalary(role, systemConfig?.showSalaryToHr ?? true);
  const canViewTraining = hasPerm(permissions, role, 'training', 'view');
  const canViewLeaves = hasPerm(permissions, role, 'leaves', 'view');
  const canViewShifts = hasPerm(permissions, role, 'shifts', 'view');
  const canViewContracts = hasPerm(permissions, role, 'contracts', 'view');

  const stats = useMemo(() => {
    const activeStaff = roster.filter((r) => r.status === 'active').length;
    const onLeaveStaff = roster.filter((r) => r.status === 'on_leave' || r.status === 'maternity').length;
    const targetTotal = departments
      .filter((d) => d.active)
      .reduce((sum, d) => sum + (d.targetHeadcount || 0), 0);

    const licenseAlerts = licenses.filter(
      (l) => l.status !== 'valid' || l.cmeHours < l.cmeRequired || daysUntil(l.expiryDate) <= 90
    );

    const pendingLeaves = leaves.filter((l) =>
      ['pending_dept', 'pending_hr', 'pending_director'].includes(l.status)
    );
    const activeShifts = shifts.filter(
      (s) => s.status === 'scheduled' || s.status === 'checked_in'
    );

    const latestMonth = payrolls[0]?.month || '2026-12';
    const monthPayrollTotal = payrolls
      .filter((p) => p.month === latestMonth)
      .reduce((sum, p) => sum + (p.netSalary || 0), 0);

    const expiringContracts = contracts.filter(
      (c) =>
        (c.status === 'active' || c.status === 'expiring_soon') &&
        c.endDate &&
        daysUntil(c.endDate) <= 60
    );

    const activeCandidates = candidates.filter(
      (c) => c.stage !== 'hired' && c.stage !== 'rejected'
    ).length;

    const currentMonth = new Date().getMonth() + 1;
    const birthdayStaff = roster.filter((r) => {
      if (!r.dob || r.status === 'resigned') return false;
      const m = Number(r.dob.split('-')[1]);
      return m === currentMonth;
    });

    const lockedAttendanceCount = attendance.filter(
      (a) => a.lockState === 'locked_for_payroll'
    ).length;

    return {
      totalStaff: roster.length,
      activeStaff,
      onLeaveStaff,
      targetTotal,
      licenseAlerts,
      pendingLeaves,
      activeShifts,
      latestMonth,
      monthPayrollTotal,
      expiringContracts,
      activeCandidates,
      birthdayStaff,
      lockedAttendanceCount,
    };
  }, [roster, departments, licenses, leaves, shifts, payrolls, contracts, candidates, attendance]);

  const deptBreakdown = useMemo(() => {
    return departments
      .filter((d) => d.active)
      .map((dept) => {
        const current = roster.filter(
          (r) => r.department === dept.name && r.status !== 'resigned'
        ).length;
        const pct =
          dept.targetHeadcount > 0
            ? Math.min(100, Math.round((current / dept.targetHeadcount) * 100))
            : 0;
        return {
          ...dept,
          current,
          pct,
        };
      });
  }, [departments, roster]);

  const groupDistribution = useMemo(() => {
    const groups = [
      { label: 'Bác sĩ / Chuyên gia', count: 0, barClass: 'bg-blue-700' },
      { label: 'Điều dưỡng / Hộ sinh', count: 0, barClass: 'bg-blue-500' },
      { label: 'Dược sĩ / Cận lâm sàng', count: 0, barClass: 'bg-sky-500' },
      { label: 'KTV & Khối Hành chính', count: 0, barClass: 'bg-slate-400' },
    ];
    roster
      .filter((r) => r.status !== 'resigned')
      .forEach((r) => {
        const text = `${r.title} ${r.degree || ''}`.toLowerCase();
        if (
          text.includes('bác sĩ') ||
          text.includes('bs') ||
          text.includes('phó giáo sư') ||
          text.includes('tiến sĩ')
        ) {
          groups[0].count += 1;
        } else if (
          text.includes('điều dưỡng') ||
          text.includes('hộ sinh') ||
          text.includes('đd')
        ) {
          groups[1].count += 1;
        } else if (text.includes('dược') || text.includes('ds')) {
          groups[2].count += 1;
        } else {
          groups[3].count += 1;
        }
      });
    const total = Math.max(1, roster.filter((r) => r.status !== 'resigned').length);
    return groups.map((g) => ({
      ...g,
      pct: Math.round((g.count / total) * 100),
    }));
  }, [roster]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">
            Bệnh viện Đa khoa Quốc tế An Lão
          </p>
          <h2 className="font-display text-2xl font-bold text-slate-900 mt-1">
            Tổng quan Nhân sự &amp; Điều hành Y tế
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Theo dõi định biên khoa phòng, hợp đồng, chấm công, lịch trực 24/24 và các đầu việc cần phê duyệt theo đúng phân quyền.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canViewShifts && (
            <button
              type="button"
              onClick={() => onNavigate('shifts')}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white text-blue-800 hover:bg-blue-50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <CalendarClock className="w-4 h-4" />
              Lịch trực 24/24
            </button>
          )}
          {canViewEmployees && (
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Users className="w-4 h-4" />
              Hồ sơ nhân sự
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Nhân sự trong phạm vi</span>
            <Users className="w-4 h-4 text-blue-700" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums font-mono">
              {stats.totalStaff}
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              / {stats.targetTotal} định biên
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-2">
            {stats.activeStaff} đang công tác · {stats.onLeaveStaff} nghỉ phép/thai sản
          </p>
        </div>

        <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>{canViewTraining ? 'Cảnh báo CCHN & CME' : 'Bảng công & Chốt kỳ'}</span>
            <Award className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums font-mono">
              {canViewTraining ? stats.licenseAlerts.length : stats.lockedAttendanceCount}
            </span>
            <span className="text-xs text-slate-500">
              {canViewTraining ? 'hồ sơ cần bổ sung' : 'bản công đã chốt lương'}
            </span>
          </div>
          {canViewTraining ? (
            <button
              type="button"
              onClick={() => onNavigate('training')}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 mt-2 inline-flex items-center gap-1 cursor-pointer"
            >
              Kiểm tra CCHN &amp; CME <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <p className="text-xs text-slate-500 mt-2">Dữ liệu đồng bộ từ các khoa</p>
          )}
        </div>

        <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
            <span>Ca trực mở &amp; Đơn chờ duyệt</span>
            <Clock3 className="w-4 h-4 text-blue-700" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold text-slate-900 tabular-nums font-mono">
              {stats.activeShifts.length}
            </span>
            <span className="text-xs text-slate-500">ca trực đang mở</span>
          </div>
          <p className="text-xs text-slate-600 mt-2">
            {canViewLeaves
              ? `${stats.pendingLeaves.length} đơn nghỉ phép chờ xử lý`
              : `${departments.filter((d) => d.active).length} khoa phòng hoạt động`}
          </p>
        </div>

        {canViewPayroll ? (
          <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Quỹ lương kỳ {stats.latestMonth}</span>
              <Wallet className="w-4 h-4 text-blue-700" />
            </div>
            <div className="mt-2.5">
              <span className="font-display text-2xl font-bold text-slate-900 tabular-nums font-mono">
                {formatVND(stats.monthPayrollTotal)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('payroll')}
              className="text-xs font-semibold text-blue-700 hover:text-blue-800 mt-2 inline-flex items-center gap-1 cursor-pointer"
            >
              Xem bảng lương &amp; phiếu lương <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
              <span>Khoa / Phòng trong phạm vi</span>
              <Building2 className="w-4 h-4 text-blue-700" />
            </div>
            <div className="mt-2.5 flex items-baseline gap-2">
              <span className="font-display text-3xl font-bold text-slate-900 tabular-nums font-mono">
                {departments.filter((d) => d.active).length}
              </span>
              <span className="text-xs text-slate-500">đơn vị đang hoạt động</span>
            </div>
            <p className="text-xs text-slate-600 mt-2">
              {stats.activeCandidates > 0
                ? `${stats.activeCandidates} ứng viên đang phỏng vấn`
                : `${notifications.length} thông báo nội bộ`}
            </p>
          </div>
        )}
      </div>

      {/* Main Analytics + Action Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                Định biên Nhân sự theo Khoa / Phòng
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                So sánh số lượng nhân sự thực tế so với chỉ tiêu định biên được phê duyệt
              </p>
            </div>
            <span className="text-xs font-mono text-blue-700 font-semibold tabular-nums">
              {deptBreakdown.length} khoa/phòng
            </span>
          </div>

          <div className="space-y-3.5">
            {deptBreakdown.map((dept) => (
              <div key={dept.id} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 truncate pr-2">
                    {dept.name}
                    {dept.headName ? (
                      <span className="text-slate-400 font-normal"> · {dept.headName}</span>
                    ) : null}
                  </span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                    {dept.current} / {dept.targetHeadcount}{' '}
                    <span className="text-slate-400 font-normal">({dept.pct}%)</span>
                  </span>
                </div>
                <div className="w-full h-2.5 bg-blue-50 rounded-md overflow-hidden">
                  <div
                    className={`h-full rounded-md transition-all ${
                      dept.pct >= 80
                        ? 'bg-blue-700'
                        : dept.pct >= 50
                        ? 'bg-blue-500'
                        : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.max(dept.current > 0 ? 4 : 0, dept.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
            <h3 className="font-display text-base font-bold text-slate-900 mb-3">
              Cơ cấu Chức danh Chuyên môn
            </h3>
            <div className="space-y-3">
              {groupDistribution.map((g) => (
                <div key={g.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${g.barClass}`} />
                      <span className="text-slate-700 truncate">{g.label}</span>
                    </div>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums shrink-0">
                      {g.count} ({g.pct}%)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Priority Queue */}
          <div className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs">
            <h3 className="font-display text-base font-bold text-slate-900 mb-3">
              Cảnh báo &amp; Phê duyệt Ưu tiên
            </h3>
            <div className="divide-y divide-blue-50 text-xs">
              {canViewLeaves &&
                stats.pendingLeaves.slice(0, 3).map((lv) => (
                  <div key={lv.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <CalendarOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{lv.employeeName}</span>
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        Nghỉ {lv.days} ngày · {formatDateOnly(lv.startDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('leaves')}
                      className="text-blue-700 font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      Xử lý
                    </button>
                  </div>
                ))}

              {canViewTraining &&
                stats.licenseAlerts.slice(0, 3).map((lic) => (
                  <div key={lic.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <FileWarning className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        <span className="truncate">{lic.employeeName}</span>
                      </p>
                      <p className="text-slate-500 mt-0.5 font-mono tabular-nums">
                        CME: {lic.cmeHours}/{lic.cmeRequired}g · Hạn {formatDateOnly(lic.expiryDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('training')}
                      className="text-blue-700 font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      Chi tiết
                    </button>
                  </div>
                ))}

              {canViewContracts &&
                stats.expiringContracts.slice(0, 3).map((ctr) => (
                  <div key={ctr.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                        <FileCheck2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{ctr.employeeName}</span>
                      </p>
                      <p className="text-amber-700 mt-0.5 font-mono">
                        HĐ {ctr.contractNo} hết hạn {formatDateOnly(ctr.endDate)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('contracts')}
                      className="text-blue-700 font-semibold hover:underline shrink-0 cursor-pointer"
                    >
                      Gia hạn
                    </button>
                  </div>
                ))}

              {stats.birthdayStaff.length > 0 && (
                <div className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Cake className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      <span>Sinh nhật trong tháng ({stats.birthdayStaff.length})</span>
                    </p>
                    <p className="text-slate-500 mt-0.5 truncate">
                      {stats.birthdayStaff.map((b) => b.fullName).join(', ')}
                    </p>
                  </div>
                </div>
              )}

              {notifications.slice(0, 2).map((n) => (
                <div key={n.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Bell className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                      <span className="truncate">{n.title}</span>
                    </p>
                    <p className="text-slate-500 mt-0.5 truncate">{n.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('notifications')}
                    className="text-blue-700 font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    Xem
                  </button>
                </div>
              ))}

              {employees.length === 0 &&
                stats.pendingLeaves.length === 0 &&
                stats.licenseAlerts.length === 0 &&
                stats.expiringContracts.length === 0 &&
                notifications.length === 0 && (
                  <p className="py-3 text-slate-500">
                    Các thông số nhân sự trong phạm vi đều đang ổn định.
                  </p>
                )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
