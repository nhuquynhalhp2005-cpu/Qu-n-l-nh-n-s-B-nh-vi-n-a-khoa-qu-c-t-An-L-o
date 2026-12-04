import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Fingerprint,
  Lock,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  ATTENDANCE_LOCK_MAP,
  ATTENDANCE_STATUS_MAP,
  exportCsvUtf8,
  formatDateOnly,
  getPermScope,
  hasPerm,
} from '../../lib/format';
import type {
  AttendanceAdjustment,
  AttendanceRecord,
  HrAccount,
  HrDepartment,
  HrRosterItem,
  RolePermissionEntry,
} from '../../types/hr';

interface AttendanceViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  attendance: AttendanceRecord[];
  adjustments: AttendanceAdjustment[];
  onRefresh: () => Promise<void>;
  embedded?: boolean;
  initialTab?: 'timesheet' | 'adjustments';
}

const REQUEST_TYPE_LABELS: Record<AttendanceAdjustment['requestType'], string> = {
  forgot_punch: 'Quên chấm công vào/ra',
  late_explain: 'Giải trình đi muộn / kẹt ca cấp cứu',
  overtime: 'Đăng ký làm thêm giờ (OT)',
  dispute: 'Khiếu nại bảng công',
};

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  currentUser,
  permissions,
  departments,
  roster,
  attendance,
  adjustments,
  onRefresh,
  embedded = false,
  initialTab = 'timesheet',
}) => {
  const role = currentUser.role;
  const scope = getPermScope(permissions, role, 'attendance');
  const canCreate = hasPerm(permissions, role, 'attendance', 'create');
  const canApprove = hasPerm(permissions, role, 'attendance', 'approve');
  const canExport = hasPerm(permissions, role, 'attendance', 'export');

  const [tab, setTab] = useState<'timesheet' | 'adjustments'>(initialTab);
  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [monthFilter, setMonthFilter] = useState('2026-12');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [isAdjOpen, setIsAdjOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [adjForm, setAdjForm] = useState({
    employeeId: currentUser.employeeId || roster[0]?.id || '',
    attendanceId: '',
    workDate: new Date().toISOString().slice(0, 10),
    requestType: 'forgot_punch' as AttendanceAdjustment['requestType'],
    requestedCheckIn: '07:30',
    requestedCheckOut: '17:00',
    requestedOtHours: '0',
    reason: '',
  });

  const filteredAtt = useMemo(() => {
    return attendance.filter((a) => {
      const mOk = !monthFilter || a.month === monthFilter;
      const dOk = deptFilter === 'ALL' || a.department === deptFilter;
      return mOk && dOk;
    });
  }, [attendance, monthFilter, deptFilter]);

  const summary = useMemo(() => {
    const totalUnits = filteredAtt.reduce((s, a) => s + a.workUnits, 0);
    const totalOt = filteredAtt.reduce((s, a) => s + a.otHours, 0);
    const lateCount = filteredAtt.filter((a) => a.lateMinutes > 0 || a.status === 'late').length;
    const lockedCount = filteredAtt.filter((a) => a.lockState === 'locked_for_payroll').length;
    return { totalUnits, totalOt, lateCount, lockedCount };
  }, [filteredAtt]);

  const deptRoster = useMemo(() => {
    if (deptFilter === 'ALL') return [];
    return roster.filter((r) => r.status !== 'resigned' && r.department === deptFilter);
  }, [roster, deptFilter]);

  const handlePunch = async () => {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ record: AttendanceRecord }>('/api/attendance/punch', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setSuccessMsg(
        `Chấm công thành công ngày ${res.record.workDate} · Vào: ${res.record.checkInTime || '—'} · Ra: ${res.record.checkOutTime || '—'}`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể chấm công.');
    } finally {
      setSaving(false);
    }
  };

  const handleLock = async (targetState: 'dept_confirmed' | 'locked_for_payroll') => {
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ updatedCount: number }>('/api/attendance/lock', {
        method: 'POST',
        body: JSON.stringify({ month: monthFilter, department: deptFilter, targetState }),
      });
      setSuccessMsg(
        targetState === 'locked_for_payroll'
          ? `Đã chốt ${res.updatedCount} dòng công tháng ${monthFilter} chuyển sang Kế toán tính lương.`
          : `Trưởng khoa đã xác nhận ${res.updatedCount} dòng công tháng ${monthFilter}.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xác nhận/chốt công.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/attendance/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: adjForm.employeeId,
          attendanceId: adjForm.attendanceId || undefined,
          workDate: adjForm.workDate,
          requestType: adjForm.requestType,
          requestedCheckIn: adjForm.requestedCheckIn || undefined,
          requestedCheckOut: adjForm.requestedCheckOut || undefined,
          requestedOtHours: Number(adjForm.requestedOtHours) || 0,
          reason: adjForm.reason.trim(),
        }),
      });
      setIsAdjOpen(false);
      setAdjForm((f) => ({ ...f, reason: '' }));
      setSuccessMsg('Đã gửi yêu cầu giải trình / điều chỉnh công.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi yêu cầu.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewAdj = async (id: string, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/attendance/adjustments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setSuccessMsg(decision === 'approved' ? 'Đã phê duyệt điều chỉnh công.' : 'Đã từ chối đơn điều chỉnh.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể duyệt điều chỉnh công.');
    }
  };

  const handleExport = () => {
    exportCsvUtf8(
      `cham-cong-${monthFilter}.csv`,
      ['Mã NV', 'Họ tên', 'Khoa/Phòng', 'Ngày', 'Giờ vào', 'Giờ ra', 'Công', 'OT (h)', 'Trạng thái', 'Khóa sổ'],
      filteredAtt.map((a) => [
        a.empCode,
        a.employeeName,
        a.department,
        a.workDate,
        a.checkInTime || '',
        a.checkOutTime || '',
        a.workUnits,
        a.otHours,
        ATTENDANCE_STATUS_MAP[a.status].label,
        ATTENDANCE_LOCK_MAP[a.lockState].label,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {!embedded ? (
        <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900">
              {scope === 'self'
                ? 'Bảng chấm công & Giải trình của tôi'
                : 'Quản lý Chấm công & Chốt công Tháng'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {scope === 'self'
                ? 'Chấm công vào/ra hàng ngày, xem bảng công cá nhân và gửi giải trình công / đăng ký OT'
                : 'Chấm công vào/ra hàng ngày, giải trình công, xác nhận cấp Khoa và khóa sổ gửi Kế toán tiền lương'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreate && currentUser.employeeId && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handlePunch()}
                className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Fingerprint className="w-4 h-4" />
                Chấm công Vào / Ra ngay
              </button>
            )}
            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setAdjForm((f) => ({
                    ...f,
                    employeeId: currentUser.employeeId || f.employeeId || roster[0]?.id || '',
                  }));
                  setIsAdjOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Giải trình / OT
              </button>
            )}
            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                Xuất CSV
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canCreate && currentUser.employeeId && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePunch()}
              className="px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Fingerprint className="w-4 h-4" />
              Chấm công Vào / Ra ngay
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setAdjForm((f) => ({
                  ...f,
                  employeeId: currentUser.employeeId || f.employeeId || roster[0]?.id || '',
                }));
                setIsAdjOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Giải trình / OT
            </button>
          )}
          {canExport && (
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Xuất CSV
            </button>
          )}
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
          {successMsg}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-blue-100 p-4">
          <p className="text-xs text-slate-500">Tổng công ghi nhận</p>
          <p className="text-2xl font-display font-bold tabular-nums text-blue-800 mt-1">
            {summary.totalUnits.toFixed(1)}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-100 p-4">
          <p className="text-xs text-slate-500">Tổng giờ làm thêm (OT)</p>
          <p className="text-2xl font-display font-bold tabular-nums text-indigo-700 mt-1">
            {summary.totalOt} giờ
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-100 p-4">
          <p className="text-xs text-slate-500">Lượt đi muộn / thiếu công</p>
          <p className="text-2xl font-display font-bold tabular-nums text-amber-700 mt-1">
            {summary.lateCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-100 p-4">
          <p className="text-xs text-slate-500">Đã khóa tính lương</p>
          <p className="text-2xl font-display font-bold tabular-nums text-emerald-700 mt-1">
            {summary.lockedCount} / {filteredAtt.length}
          </p>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="bg-white rounded-xl border border-blue-100 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-blue-50 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('timesheet')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'timesheet' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Bảng chấm công ({filteredAtt.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('adjustments')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'adjustments' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Giải trình & OT ({adjustments.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-1.5 border border-blue-200 rounded-lg text-xs font-mono bg-white"
          />
          {scope !== 'self' && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-1.5 border border-blue-200 rounded-lg text-xs bg-white"
            >
              <option value="ALL">Tất cả khoa/phòng</option>
              {departments.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          {canApprove && role === 'dept_head' && (
            <button
              type="button"
              onClick={() => void handleLock('dept_confirmed')}
              className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Trưởng khoa xác nhận tháng
            </button>
          )}
          {canApprove && ['hr_manager', 'director'].includes(role) && (
            <button
              type="button"
              onClick={() => void handleLock('locked_for_payroll')}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Chốt công tính lương
            </button>
          )}
        </div>
      </div>

      {scope !== 'self' && deptFilter !== 'ALL' && (
        <div className="bg-white rounded-xl border border-blue-100 p-4 space-y-2">
          <p className="text-xs font-bold text-blue-900">
            Nhân sự thuộc {deptFilter} ({deptRoster.length} người đang công tác)
          </p>
          {deptRoster.length === 0 ? (
            <p className="text-xs text-slate-500">Chưa có nhân sự đang công tác tại khoa/phòng này.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {deptRoster.map((r) => (
                <div
                  key={r.id}
                  className="px-3 py-1.5 rounded-lg bg-blue-50/70 border border-blue-100 text-xs text-slate-800"
                >
                  <span className="font-mono font-semibold text-blue-800">{r.empCode}</span> ·{' '}
                  <strong className="text-slate-900">{r.fullName}</strong>{' '}
                  <span className="text-slate-500">({r.title})</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'timesheet' ? (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Ngày làm việc</th>
                  <th className="py-3 px-4">Nhân viên & Khoa</th>
                  <th className="py-3 px-4">Vào / Ra</th>
                  <th className="py-3 px-4 text-right">Công / OT</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Khóa sổ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {filteredAtt.map((a) => {
                  const st = ATTENDANCE_STATUS_MAP[a.status];
                  const lk = ATTENDANCE_LOCK_MAP[a.lockState];
                  return (
                    <tr key={a.id} className="hover:bg-blue-50/30">
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-800">
                        <p className="font-semibold">{formatDateOnly(a.workDate)}</p>
                        <p className="text-[11px] text-slate-500">{a.shiftLabel}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{a.employeeName}</p>
                        <p className="text-[11px] text-slate-500">
                          <span className="font-mono">{a.empCode}</span> · {a.department}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        {a.checkInTime || '—'} → {a.checkOutTime || '—'}
                        {a.lateMinutes > 0 && (
                          <p className="text-[11px] text-amber-700">Muộn {a.lateMinutes} phút</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <p className="font-bold text-slate-900">{a.workUnits.toFixed(1)} công</p>
                        {a.otHours > 0 && <p className="text-[11px] text-indigo-700">+{a.otHours}h OT</p>}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-semibold ${st.colorClass}`}>{st.label}</span>
                      </td>
                      <td className="py-3 px-4">
                        <span className={`font-semibold ${lk.colorClass}`}>{lk.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Mã đơn</th>
                  <th className="py-3 px-4">Nhân viên & Ngày</th>
                  <th className="py-3 px-4">Loại & Lý do</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Xử lý</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {adjustments.map((adj) => {
                  const isOwn = currentUser.employeeId === adj.employeeId;
                  const canAct =
                    canApprove &&
                    !isOwn &&
                    ((adj.status === 'pending_dept' && ['dept_head', 'hr_manager', 'director'].includes(role)) ||
                      (adj.status === 'pending_hr' && ['hr_manager', 'director'].includes(role)));
                  return (
                    <tr key={adj.id} className="hover:bg-blue-50/30">
                      <td className="py-3 px-4 font-mono font-bold text-blue-800">{adj.adjustmentCode}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{adj.employeeName}</p>
                        <p className="text-[11px] text-slate-500">
                          {adj.department} · {formatDateOnly(adj.workDate)}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-md">
                        <p className="font-semibold text-slate-800">{REQUEST_TYPE_LABELS[adj.requestType]}</p>
                        <p className="text-slate-600 mt-0.5">{adj.reason}</p>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            adj.status === 'approved'
                              ? 'text-emerald-700'
                              : adj.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }
                        >
                          {adj.status === 'pending_dept'
                            ? 'Chờ Trưởng khoa'
                            : adj.status === 'pending_hr'
                            ? 'Chờ Phòng NS'
                            : adj.status === 'approved'
                            ? 'Đã duyệt'
                            : 'Từ chối'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canAct ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleReviewAdj(adj.id, 'approved')}
                              className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold cursor-pointer"
                            >
                              Duyệt
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewAdj(adj.id, 'rejected')}
                              className="px-2.5 py-1 rounded border border-red-200 text-red-700 font-semibold cursor-pointer"
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdjOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4" />
                <h3 className="font-display font-bold text-base">Giải trình công / Đăng ký OT</h3>
              </div>
              <button type="button" onClick={() => setIsAdjOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateAdj} className="p-6 space-y-4">
              {scope !== 'self' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự</label>
                  <select
                    value={adjForm.employeeId}
                    onChange={(e) => setAdjForm({ ...adjForm, employeeId: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    {roster.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.empCode} · {r.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày công *</label>
                  <input
                    type="date"
                    required
                    value={adjForm.workDate}
                    onChange={(e) => setAdjForm({ ...adjForm, workDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại yêu cầu</label>
                  <select
                    value={adjForm.requestType}
                    onChange={(e) =>
                      setAdjForm({ ...adjForm, requestType: e.target.value as AttendanceAdjustment['requestType'] })
                    }
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="forgot_punch">Quên chấm công</option>
                    <option value="late_explain">Giải trình đi muộn</option>
                    <option value="overtime">Đăng ký OT</option>
                    <option value="dispute">Khiếu nại công</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ vào đề xuất</label>
                  <input
                    type="time"
                    value={adjForm.requestedCheckIn}
                    onChange={(e) => setAdjForm({ ...adjForm, requestedCheckIn: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ ra đề xuất</label>
                  <input
                    type="time"
                    value={adjForm.requestedCheckOut}
                    onChange={(e) => setAdjForm({ ...adjForm, requestedCheckOut: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Số giờ OT đề nghị (nếu có)</label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={adjForm.requestedOtHours}
                  onChange={(e) => setAdjForm({ ...adjForm, requestedOtHours: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do chi tiết *</label>
                <textarea
                  required
                  rows={2}
                  value={adjForm.reason}
                  onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsAdjOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang gửi...' : 'Gửi giải trình'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
