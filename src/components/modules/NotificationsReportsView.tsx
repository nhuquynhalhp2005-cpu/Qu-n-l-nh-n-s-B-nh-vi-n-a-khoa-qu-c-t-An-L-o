import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCheck,
  Download,
  LifeBuoy,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  canRoleViewSalary,
  exportCsvUtf8,
  formatTimestamp,
  formatVND,
  getPermScope,
  hasPerm,
} from '../../lib/format';
import type {
  AttendanceRecord,
  ContractRecord,
  DutyShift,
  HospitalNotification,
  HrAccount,
  HrDepartment,
  HrEmployee,
  HrRole,
  HrRosterItem,
  LeaveRequest,
  MedicalLicense,
  PayrollRecord,
  RolePermissionEntry,
  SupportTicket,
  SystemConfig,
} from '../../types/hr';

interface NotificationsViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  notifications: HospitalNotification[];
  supportTickets: SupportTicket[];
  onRefresh: () => Promise<void>;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  currentUser,
  permissions,
  departments,
  notifications,
  supportTickets,
  onRefresh,
}) => {
  const role = currentUser.role;
  const canCreateNoti = hasPerm(permissions, role, 'notifications', 'create');
  const canReplyTicket = ['hr_manager', 'hr_staff', 'super_admin'].includes(role);

  const [tab, setTab] = useState<'announcements' | 'tickets'>('announcements');
  const [modalMode, setModalMode] = useState<'noti' | 'ticket' | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [notiForm, setNotiForm] = useState({
    title: '',
    content: '',
    scope: (role === 'dept_head' ? 'department' : 'hospital') as HospitalNotification['scope'],
    targetDepartment: currentUser.assignedDepartments?.[0] || departments[0]?.name || '',
    category: 'general' as HospitalNotification['category'],
  });

  const [ticketForm, setTicketForm] = useState({
    subject: '',
    message: '',
  });

  const handleMarkRead = async (id: string) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
      await onRefresh();
    } catch {
      // ignore
    }
  };

  const handlePublishNoti = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({
          ...notiForm,
          targetDepartment: notiForm.scope === 'department' ? notiForm.targetDepartment : undefined,
        }),
      });
      setModalMode(null);
      setNotiForm((f) => ({ ...f, title: '', content: '' }));
      setSuccessMsg('Đã phát hành thông báo nội bộ.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể phát hành thông báo.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/support-tickets', {
        method: 'POST',
        body: JSON.stringify(ticketForm),
      });
      setModalMode(null);
      setTicketForm({ subject: '', message: '' });
      setSuccessMsg('Đã gửi yêu cầu hỗ trợ đến Phòng Tổ chức Nhân sự.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi phiếu hỗ trợ.');
    } finally {
      setSaving(false);
    }
  };

  const handleResolveTicket = async (id: string) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/support-tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'resolved',
          reply: replyDrafts[id]?.trim() || 'Phòng Nhân sự đã tiếp nhận và xử lý hoàn tất.',
        }),
      });
      setSuccessMsg('Đã phản hồi phiếu hỗ trợ.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể phản hồi phiếu.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Thông báo Nội bộ & Trung tâm Hỗ trợ Nhân sự
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Thông báo điều hành toàn viện, cảnh báo nghiệp vụ tự động và kênh tiếp nhận phản hồi nhân viên
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-blue-50 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('announcements')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'announcements' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Thông báo ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('tickets')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'tickets' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Phiếu hỗ trợ ({supportTickets.length})
            </button>
          </div>
          {canCreateNoti && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setNotiForm((f) => ({
                  ...f,
                  scope: role === 'dept_head' ? 'department' : 'hospital',
                  targetDepartment: currentUser.assignedDepartments?.[0] || departments[0]?.name || '',
                }));
                setModalMode('noti');
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              Phát thông báo
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalMode('ticket')}
            className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            Gửi yêu cầu hỗ trợ
          </button>
        </div>
      </div>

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

      {tab === 'announcements' ? (
        <div className="space-y-3">
          {notifications.map((n) => {
            const isRead = n.readByUserIds.includes(currentUser.id);
            return (
              <div
                key={n.id}
                className={`bg-white rounded-xl border p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 ${
                  isRead ? 'border-blue-100' : 'border-blue-400 bg-blue-50/20'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className={isRead ? 'text-slate-500' : 'text-blue-700'}>
                      {isRead ? 'Đã xem' : 'Chưa đọc'}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="text-blue-800">
                      {n.scope === 'hospital'
                        ? 'Toàn bệnh viện'
                        : n.targetDepartment || 'Theo khoa'}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500">{formatTimestamp(n.createdAt)}</span>
                  </div>
                  <h3 className="font-display font-bold text-sm text-slate-900">{n.title}</h3>
                  <p className="text-xs text-slate-700 leading-relaxed">{n.content}</p>
                  <p className="text-[11px] text-slate-500">Người gửi: {n.createdBy}</p>
                </div>
                {!isRead && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(n.id)}
                    className="px-3 py-1.5 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Đánh dấu đã đọc
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-3">
          {supportTickets.length === 0 ? (
            <div className="bg-white rounded-xl border border-blue-100 p-8 text-center text-xs text-slate-500">
              Chưa có yêu cầu hỗ trợ nào.
            </div>
          ) : (
            supportTickets.map((t) => (
              <div key={t.id} className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-mono font-bold text-blue-700">
                      {t.ticketCode} · {t.employeeName} ({t.department})
                    </p>
                    <h3 className="font-display font-bold text-sm text-slate-900 mt-0.5">{t.subject}</h3>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      t.status === 'resolved'
                        ? 'text-emerald-700'
                        : t.status === 'in_progress'
                        ? 'text-blue-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {t.status === 'resolved'
                      ? 'Đã giải quyết'
                      : t.status === 'in_progress'
                      ? 'Đang xử lý'
                      : 'Mới tiếp nhận'}
                  </span>
                </div>
                <p className="text-xs text-slate-700 bg-slate-50 p-3 rounded-lg">{t.message}</p>
                {t.reply ? (
                  <div className="text-xs text-blue-900 bg-blue-50/70 p-3 rounded-lg">
                    <strong>Phản hồi ({t.handledBy || 'Nhân sự'}):</strong> {t.reply}
                  </div>
                ) : (
                  canReplyTicket && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        value={replyDrafts[t.id] || ''}
                        onChange={(e) => setReplyDrafts({ ...replyDrafts, [t.id]: e.target.value })}
                        placeholder="Nhập nội dung phản hồi cho nhân viên..."
                        className="flex-1 px-3 py-2 border border-blue-200 rounded-lg text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleResolveTicket(t.id)}
                        className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Phản hồi & Đóng
                      </button>
                    </div>
                  )
                )}
              </div>
            ))
          )}
        </div>
      )}

      {modalMode === 'noti' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Phát hành Thông báo Nội bộ</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handlePublishNoti} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tiêu đề thông báo *</label>
                <input
                  required
                  value={notiForm.title}
                  onChange={(e) => setNotiForm({ ...notiForm, title: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phạm vi</label>
                  <select
                    value={role === 'dept_head' ? 'department' : notiForm.scope}
                    onChange={(e) =>
                      setNotiForm({ ...notiForm, scope: e.target.value as HospitalNotification['scope'] })
                    }
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    {role !== 'dept_head' && <option value="hospital">Toàn bệnh viện</option>}
                    <option value="department">Theo khoa/phòng</option>
                  </select>
                </div>
                {notiForm.scope === 'department' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn khoa</label>
                    <select
                      value={notiForm.targetDepartment}
                      onChange={(e) => setNotiForm({ ...notiForm, targetDepartment: e.target.value })}
                      className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                    >
                      {departments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung *</label>
                <textarea
                  required
                  rows={3}
                  value={notiForm.content}
                  onChange={(e) => setNotiForm({ ...notiForm, content: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalMode(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Phát hành
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalMode === 'ticket' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Gửi Yêu cầu Hỗ trợ / Khiếu nại</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTicket} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tiêu đề *</label>
                <input
                  required
                  value={ticketForm.subject}
                  onChange={(e) => setTicketForm({ ...ticketForm, subject: e.target.value })}
                  placeholder="VD: Kiểm tra phụ cấp ca trực hoặc xác nhận công tác"
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung chi tiết *</label>
                <textarea
                  required
                  rows={3}
                  value={ticketForm.message}
                  onChange={(e) => setTicketForm({ ...ticketForm, message: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalMode(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Gửi yêu cầu
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface ReportsViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  employees: HrEmployee[];
  contracts: ContractRecord[];
  attendance: AttendanceRecord[];
  shifts: DutyShift[];
  leaves: LeaveRequest[];
  payrolls: PayrollRecord[];
  licenses: MedicalLicense[];
  systemConfig?: SystemConfig | null;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  role,
  permissions,
  departments,
  roster,
  employees,
  contracts,
  attendance,
  shifts,
  leaves,
  payrolls,
  licenses,
  systemConfig,
}) => {
  const canExport = hasPerm(permissions, role, 'reports', 'export');
  const canPrint = hasPerm(permissions, role, 'reports', 'print');
  const reportScope = getPermScope(permissions, role, 'reports');
  const canSeePayroll =
    hasPerm(permissions, role, 'payroll', 'view') &&
    canRoleViewSalary(role, systemConfig?.showSalaryToHr !== false);
  const canSeeContracts = hasPerm(permissions, role, 'contracts', 'view');
  const canSeeTraining = hasPerm(permissions, role, 'training', 'view');
  const canSeeAttendance = hasPerm(permissions, role, 'attendance', 'view');
  const canSeeLeaves = hasPerm(permissions, role, 'leaves', 'view');

  const [deptFilter, setDeptFilter] = useState('ALL');
  const [monthFilter, setMonthFilter] = useState('2026-12');

  const metrics = useMemo(() => {
    const rList = deptFilter === 'ALL' ? roster : roster.filter((r) => r.department === deptFilter);
    const eList = deptFilter === 'ALL' ? employees : employees.filter((e) => e.department === deptFilter);
    const cList = deptFilter === 'ALL' ? contracts : contracts.filter((c) => c.department === deptFilter);
    const aList = attendance.filter(
      (a) => (!monthFilter || a.month === monthFilter) && (deptFilter === 'ALL' || a.department === deptFilter)
    );
    const pList = payrolls.filter(
      (p) => (!monthFilter || p.month === monthFilter) && (deptFilter === 'ALL' || p.department === deptFilter)
    );
    const sList = shifts.filter(
      (s) => (!monthFilter || s.shiftDate.startsWith(monthFilter)) && (deptFilter === 'ALL' || s.department === deptFilter)
    );
    const lList = leaves.filter((l) => deptFilter === 'ALL' || l.department === deptFilter);

    const genderMap = { Nam: 0, Nữ: 0, Khác: 0 };
    eList.forEach((e) => {
      genderMap[e.gender] = (genderMap[e.gender] || 0) + 1;
    });

    const payrollSum = pList.reduce((sum, p) => sum + p.netSalary, 0);
    const shiftAllowanceSum = sList.reduce((sum, s) => sum + s.allowanceAmount, 0);
    const totalOtHours = aList.reduce((sum, a) => sum + a.otHours, 0);
    const totalLeaveDays = lList.filter((l) => l.status === 'approved').reduce((sum, l) => sum + l.days, 0);

    const deptBreakdown = departments
      .filter((d) => deptFilter === 'ALL' || d.name === deptFilter)
      .map((d) => {
        const count = roster.filter((r) => r.department === d.name && r.status !== 'resigned').length;
        const deptPayroll = payrolls
          .filter((p) => p.department === d.name && (!monthFilter || p.month === monthFilter))
          .reduce((sum, p) => sum + p.netSalary, 0);
        const deptShifts = shifts.filter(
          (s) => s.department === d.name && (!monthFilter || s.shiftDate.startsWith(monthFilter))
        ).length;
        return {
          code: d.code,
          name: d.name,
          target: d.targetHeadcount,
          current: count,
          deptShifts,
          deptPayroll,
        };
      });

    return {
      rosterCount: rList.length,
      contractCount: cList.length,
      expiringContracts: cList.filter((c) => c.status === 'expiring_soon' || c.status === 'expired').length,
      licenseIssues: licenses.filter((l) => l.status !== 'valid').length,
      genderMap,
      payrollSum,
      shiftAllowanceSum,
      totalOtHours,
      totalLeaveDays,
      deptBreakdown,
    };
  }, [departments, roster, employees, contracts, attendance, shifts, leaves, payrolls, licenses, deptFilter, monthFilter]);

  const handleExportSummary = () => {
    exportCsvUtf8(
      `bao-cao-nhan-su-${monthFilter}.csv`,
      [
        'Mã Khoa',
        'Tên Khoa/Phòng',
        'Định biên',
        'Thực tế',
        'Số ca trực tháng',
        ...(canSeePayroll ? ['Quỹ lương thực nhận (VNĐ)'] : []),
      ],
      metrics.deptBreakdown.map((d) => [
        d.code,
        d.name,
        d.target,
        d.current,
        d.deptShifts,
        ...(canSeePayroll ? [d.deptPayroll] : []),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Báo cáo & Thống kê Nhân sự Tổng hợp
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Phân tích cơ cấu nhân lực, định biên, quỹ lương, ca trực 24/24 và tình hình nghỉ phép theo khoa
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-1.5 border border-blue-200 rounded-lg text-xs font-mono bg-white"
          />
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-1.5 border border-blue-200 rounded-lg text-xs bg-white"
          >
            <option value="ALL">
              {reportScope === 'dept' ? 'Tất cả khoa phụ trách' : 'Toàn bệnh viện'}
            </option>
            {departments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
          {canExport && (
            <button
              type="button"
              onClick={handleExportSummary}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất CSV
            </button>
          )}
          {canPrint && (
            <button
              type="button"
              onClick={() => window.print()}
              className="no-print px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              In báo cáo
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-blue-100 p-4">
          <p className="text-xs text-slate-500">Tổng nhân sự thuộc phạm vi</p>
          <p className="text-2xl font-display font-bold tabular-nums text-blue-800 mt-1">
            {metrics.rosterCount}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Nam: {metrics.genderMap.Nam} · Nữ: {metrics.genderMap.Nữ}
          </p>
        </div>
        {canSeePayroll ? (
          <div className="bg-white rounded-xl border border-blue-100 p-4">
            <p className="text-xs text-slate-500">Tổng quỹ lương kỳ {monthFilter}</p>
            <p className="text-2xl font-display font-bold tabular-nums text-emerald-700 mt-1">
              {formatVND(metrics.payrollSum)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              Phụ cấp trực: {formatVND(metrics.shiftAllowanceSum)}
            </p>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-blue-100 p-4">
            <p className="text-xs text-slate-500">Tổng phụ cấp trực kỳ {monthFilter}</p>
            <p className="text-2xl font-display font-bold tabular-nums text-emerald-700 mt-1">
              {formatVND(metrics.shiftAllowanceSum)}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Theo lịch trực 24/24</p>
          </div>
        )}
        {(canSeeAttendance || canSeeLeaves) && (
          <div className="bg-white rounded-xl border border-blue-100 p-4">
            <p className="text-xs text-slate-500">OT & Ngày nghỉ đã duyệt</p>
            <p className="text-2xl font-display font-bold tabular-nums text-indigo-700 mt-1">
              {metrics.totalOtHours}h / {metrics.totalLeaveDays}n
            </p>
          </div>
        )}
        {(canSeeContracts || canSeeTraining) && (
          <div className="bg-white rounded-xl border border-blue-100 p-4">
            <p className="text-xs text-slate-500">HĐ & GPHN cần gia hạn</p>
            <p className="text-2xl font-display font-bold tabular-nums text-amber-700 mt-1">
              {canSeeContracts ? `${metrics.expiringContracts} HĐ` : '—'} ·{' '}
              {canSeeTraining ? `${metrics.licenseIssues} CCHN` : '—'}
            </p>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-100 flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-blue-700" />
          <h3 className="font-display font-bold text-sm text-slate-900">
            Bảng tổng hợp theo Khoa / Phòng ({monthFilter})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                <th className="py-3 px-4">Mã Khoa</th>
                <th className="py-3 px-4">Tên Khoa / Phòng</th>
                <th className="py-3 px-4 text-right">Định biên</th>
                <th className="py-3 px-4 text-right">Thực tế</th>
                <th className="py-3 px-4 text-right">Ca trực tháng</th>
                {canSeePayroll && <th className="py-3 px-4 text-right">Quỹ lương kỳ</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50 text-xs">
              {metrics.deptBreakdown.map((d) => (
                <tr key={d.code} className="hover:bg-blue-50/30">
                  <td className="py-3 px-4 font-mono font-bold text-blue-800">{d.code}</td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{d.name}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{d.target}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-blue-800">{d.current}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{d.deptShifts}</td>
                  {canSeePayroll && (
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatVND(d.deptPayroll)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
