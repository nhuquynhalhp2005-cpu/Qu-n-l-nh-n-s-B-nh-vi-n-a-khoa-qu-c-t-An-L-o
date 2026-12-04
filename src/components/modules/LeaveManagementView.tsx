import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarOff, Check, FileUp, Plus, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  formatDateOnly,
  getPermScope,
  hasPerm,
  LEAVE_STATUS_MAP,
  LEAVE_TYPE_LABELS,
} from '../../lib/format';
import { AttendanceView } from './AttendanceView';
import { TransfersResignationsView } from './TransfersResignationsView';
import type {
  AttendanceAdjustment,
  AttendanceRecord,
  HrAccount,
  HrDepartment,
  HrRosterItem,
  LeaveBalance,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  ResignationRequest,
  RolePermissionEntry,
  TransferRequest,
} from '../../types/hr';

interface LeaveManagementViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments?: HrDepartment[];
  roster: HrRosterItem[];
  leaves: LeaveRequest[];
  leaveBalances: LeaveBalance[];
  attendance?: AttendanceRecord[];
  adjustments?: AttendanceAdjustment[];
  transferRequests?: TransferRequest[];
  resignationRequests?: ResignationRequest[];
  onRefresh: () => Promise<void>;
}

export const LeaveManagementView: React.FC<LeaveManagementViewProps> = ({
  currentUser,
  permissions,
  departments = [],
  roster,
  leaves,
  leaveBalances,
  attendance = [],
  adjustments = [],
  transferRequests = [],
  resignationRequests = [],
  onRefresh,
}) => {
  const role = currentUser.role;
  const scope = getPermScope(permissions, role, 'leaves');
  const canCreate = hasPerm(permissions, role, 'leaves', 'create');
  const canApprove = hasPerm(permissions, role, 'leaves', 'approve');
  const isUnifiedEmployeeMode = role === 'employee';

  const [requestTab, setRequestTab] = useState<'leaves' | 'adjustments' | 'transfers'>('leaves');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LeaveStatus>('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const [selectedEmpId, setSelectedEmpId] = useState(currentUser.employeeId || roster[0]?.id || '');
  const [leaveType, setLeaveType] = useState<LeaveType>('annual');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [days, setDays] = useState('1');
  const [coverPerson, setCoverPerson] = useState('');
  const [attachmentNote, setAttachmentNote] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [resubmitNotes, setResubmitNotes] = useState<Record<string, string>>({});

  const filtered = useMemo(() => {
    return leaves.filter((l) => (statusFilter === 'ALL' ? true : l.status === statusFilter));
  }, [leaves, statusFilter]);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const empId = scope === 'self' ? currentUser.employeeId : selectedEmpId;
    if (!empId || !reason.trim()) {
      setFormError('Vui lòng chọn cán bộ và nhập lý do nghỉ phép.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: empId,
          leaveType,
          startDate,
          endDate,
          days: Math.max(0.5, Number(days) || 1),
          reason: reason.trim(),
          coverPerson: coverPerson.trim() || undefined,
          attachmentNote: attachmentNote.trim() || undefined,
        }),
      });
      await onRefresh();
      setIsModalOpen(false);
      setReason('');
      setCoverPerson('');
      setAttachmentNote('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể gửi đơn xin nghỉ phép.');
    } finally {
      setSaving(false);
    }
  };

  const handleReview = async (
    leave: LeaveRequest,
    decision: 'approved' | 'rejected' | 'need_supplement'
  ) => {
    setActionError(null);
    try {
      await apiFetch(`/api/leaves/${leave.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewNote: (reviewNotes[leave.id] || '').trim() || undefined,
        }),
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể xử lý đơn.');
    }
  };

  const handleResubmit = async (leave: LeaveRequest) => {
    setActionError(null);
    try {
      await apiFetch(`/api/leaves/${leave.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision: 'resubmit',
          attachmentNote: (resubmitNotes[leave.id] || '').trim() || undefined,
        }),
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể bổ sung hồ sơ.');
    }
  };

  const canActOnStep = (lv: LeaveRequest) => {
    if (!canApprove) return false;
    if (currentUser.employeeId && currentUser.employeeId === lv.employeeId) return false; // anti self-approval
    if (lv.status === 'pending_dept') {
      return role === 'dept_head' || role === 'hr_manager' || role === 'director';
    }
    if (lv.status === 'pending_hr') {
      return role === 'hr_manager' || role === 'director';
    }
    if (lv.status === 'pending_director') {
      return role === 'director';
    }
    return false;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {isUnifiedEmployeeMode
              ? 'Gửi đơn & Yêu cầu Cá nhân'
              : 'Nghỉ phép, Quỹ phép & Chế độ BHXH'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {isUnifiedEmployeeMode
              ? 'Gửi đơn xin nghỉ phép, giải trình chấm công / đăng ký OT hoặc đề nghị điều chuyển / nghỉ việc.'
              : 'Theo dõi quỹ phép năm, nghỉ bù ca trực, kiểm tra trùng lịch trực tự động và quy trình duyệt nhiều cấp.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isUnifiedEmployeeMode && (
            <div className="flex bg-blue-50 p-1 rounded-lg border border-blue-100">
              <button
                type="button"
                onClick={() => setRequestTab('leaves')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  requestTab === 'leaves' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
                }`}
              >
                Nghỉ phép ({leaves.length})
              </button>
              <button
                type="button"
                onClick={() => setRequestTab('adjustments')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  requestTab === 'adjustments' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
                }`}
              >
                Giải trình / OT ({adjustments.length})
              </button>
              <button
                type="button"
                onClick={() => setRequestTab('transfers')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  requestTab === 'transfers' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
                }`}
              >
                Điều chuyển / Nghỉ việc
              </button>
            </div>
          )}
          {canCreate && (!isUnifiedEmployeeMode || requestTab === 'leaves') && (
            <button
              type="button"
              onClick={() => {
                setSelectedEmpId(currentUser.employeeId || roster[0]?.id || '');
                setFormError(null);
                setIsModalOpen(true);
              }}
              className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo đơn xin nghỉ phép
            </button>
          )}
        </div>
      </div>

      {isUnifiedEmployeeMode && requestTab === 'adjustments' ? (
        <AttendanceView
          embedded
          initialTab="adjustments"
          currentUser={currentUser}
          permissions={permissions}
          departments={departments}
          roster={roster}
          attendance={attendance}
          adjustments={adjustments}
          onRefresh={onRefresh}
        />
      ) : isUnifiedEmployeeMode && requestTab === 'transfers' ? (
        <TransfersResignationsView
          embedded
          currentUser={currentUser}
          permissions={permissions}
          departments={departments}
          roster={roster}
          transferRequests={transferRequests}
          resignationRequests={resignationRequests}
          onRefresh={onRefresh}
        />
      ) : (
        <>

      {/* Leave balances */}
      {leaveBalances.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {leaveBalances.slice(0, 4).map((b) => {
            const remain = Math.max(0, b.entitledDays - b.usedDays);
            return (
              <div key={b.id} className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs">
                <p className="text-xs font-semibold text-slate-900 truncate">{b.employeeName}</p>
                <p className="text-[11px] text-slate-500 truncate">{b.department}</p>
                <div className="mt-2.5 flex items-baseline justify-between font-mono text-xs tabular-nums">
                  <span className="text-slate-600">
                    Phép năm còn: <strong className="text-blue-800 text-sm">{remain}</strong>/{b.entitledDays}d
                  </span>
                  <span className="text-emerald-700 font-semibold">Bù trực: {b.compensatoryDays}d</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {actionError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'ALL', label: `Tất cả đơn (${leaves.length})` },
            {
              id: 'pending_dept',
              label: `Chờ Trưởng khoa (${leaves.filter((l) => l.status === 'pending_dept').length})`,
            },
            {
              id: 'pending_hr',
              label: `Chờ Phòng NS (${leaves.filter((l) => l.status === 'pending_hr').length})`,
            },
            {
              id: 'pending_director',
              label: `Chờ Giám đốc (${leaves.filter((l) => l.status === 'pending_director').length})`,
            },
            { id: 'need_supplement', label: 'Cần bổ sung' },
            { id: 'approved', label: 'Đã phê duyệt' },
            { id: 'rejected', label: 'Đã từ chối' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              statusFilter === tab.id
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((lv) => {
          const st = LEAVE_STATUS_MAP[lv.status];
          const isOwner = Boolean(currentUser.employeeId && currentUser.employeeId === lv.employeeId);
          return (
            <div
              key={lv.id}
              className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CalendarOff className="w-4 h-4 text-blue-700 shrink-0" />
                  <span className="font-display font-bold text-slate-900">{lv.employeeName}</span>
                  <span className="text-xs text-slate-400">·</span>
                  <span className="text-xs font-mono text-slate-500">{lv.requestCode}</span>
                  <span className="text-xs text-slate-400">·</span>
                  <span className={`text-xs font-semibold ${st.colorClass}`}>{st.label}</span>
                </div>
                <p className="text-xs text-slate-600">
                  {lv.department} ·{' '}
                  <span className="font-semibold text-slate-800">{LEAVE_TYPE_LABELS[lv.leaveType]}</span> ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatDateOnly(lv.startDate)} – {formatDateOnly(lv.endDate)} ({lv.days} ngày)
                  </span>
                </p>
                <p className="text-sm text-slate-700">{lv.reason}</p>
                {lv.hasShiftConflict && (
                  <p className="text-xs text-amber-800 font-medium flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Trùng ca trực {lv.conflictShiftCode} · Người trực thay: {lv.coverPerson || 'Chưa rõ'}
                  </p>
                )}
                {!lv.hasShiftConflict && lv.coverPerson && (
                  <p className="text-xs text-blue-800 font-medium">
                    Người nhận bàn giao / trực thay: {lv.coverPerson}
                  </p>
                )}
                {lv.attachmentNote && (
                  <p className="text-xs text-slate-600">Hồ sơ / BHXH đính kèm: {lv.attachmentNote}</p>
                )}
                {lv.reviewerName && (
                  <p className="text-xs text-slate-500">
                    Xử lý gần nhất: {lv.reviewerName}
                    {lv.reviewNote ? ` — "${lv.reviewNote}"` : ''}
                  </p>
                )}
              </div>

              {canActOnStep(lv) && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={reviewNotes[lv.id] || ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [lv.id]: e.target.value }))
                    }
                    placeholder="Ghi chú duyệt / yêu cầu bổ sung..."
                    className="px-3 py-1.5 rounded-lg border border-blue-100 text-xs w-full sm:w-48 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleReview(lv, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Duyệt bước
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReview(lv, 'need_supplement')}
                      className="px-2.5 py-1.5 rounded-lg border border-amber-200 text-amber-800 hover:bg-amber-50 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Bổ sung
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReview(lv, 'rejected')}
                      className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </div>
                </div>
              )}

              {lv.status === 'need_supplement' && isOwner && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={resubmitNotes[lv.id] || ''}
                    onChange={(e) =>
                      setResubmitNotes((prev) => ({ ...prev, [lv.id]: e.target.value }))
                    }
                    placeholder="Nhập mã giấy xác nhận / bổ sung..."
                    className="px-3 py-1.5 rounded-lg border border-blue-200 text-xs w-full sm:w-52"
                  />
                  <button
                    type="button"
                    onClick={() => void handleResubmit(lv)}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    Nộp bổ sung
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="bg-white rounded-xl border border-blue-100 p-10 text-center text-sm text-slate-500">
            Không có đơn xin nghỉ phép nào trong trạng thái này.
          </div>
        )}
      </div>
        </>
      )}

      {isModalOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đăng ký Đơn xin Nghỉ phép</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitLeave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}
              {scope !== 'self' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cán bộ xin nghỉ *</label>
                  <select
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    {roster
                      .filter((r) => r.status !== 'resigned')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.empCode} – {r.fullName} ({r.department})
                        </option>
                      ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại hình nghỉ *</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="annual">Nghỉ phép năm</option>
                    <option value="compensatory">Nghỉ bù sau ca trực</option>
                    <option value="sick">Nghỉ ốm (BHXH)</option>
                    <option value="maternity">Nghỉ thai sản</option>
                    <option value="personal_paid">Nghỉ việc riêng hưởng lương</option>
                    <option value="unpaid">Nghỉ không lương</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số ngày nghỉ *</label>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    required
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Từ ngày *</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đến ngày *</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Người nhận bàn giao / trực thay (Bắt buộc nếu trùng ca trực)
                </label>
                <input
                  type="text"
                  value={coverPerson}
                  onChange={(e) => setCoverPerson(e.target.value)}
                  placeholder="VD: BS. Nguyễn Văn B"
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Giấy chứng nhận / Hồ sơ BHXH đính kèm {(leaveType === 'sick' || leaveType === 'maternity') ? '*' : '(nếu có)'}
                </label>
                <input
                  type="text"
                  required={leaveType === 'sick' || leaveType === 'maternity'}
                  value={attachmentNote}
                  onChange={(e) => setAttachmentNote(e.target.value)}
                  placeholder="VD: Giấy nghỉ hưởng BHXH số 2026/BV-881"
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do nghỉ *</label>
                <textarea
                  rows={2}
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-blue-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang gửi...' : 'Gửi đơn phê duyệt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
