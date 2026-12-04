import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, Edit3, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  formatDateOnly,
  formatVND,
  getPermScope,
  hasPerm,
  HR_ROLE_LABELS,
  SHIFT_STATUS_MAP,
  SHIFT_TYPE_MAP,
} from '../../lib/format';
import { AttendanceView } from './AttendanceView';
import type {
  AttendanceAdjustment,
  AttendanceRecord,
  DutyShift,
  HrAccount,
  HrDepartment,
  HrRosterItem,
  RolePermissionEntry,
  ShiftStatus,
  ShiftType,
} from '../../types/hr';

interface ShiftAttendanceViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  shifts: DutyShift[];
  attendance?: AttendanceRecord[];
  adjustments?: AttendanceAdjustment[];
  onRefresh: () => Promise<void>;
}

export const ShiftAttendanceView: React.FC<ShiftAttendanceViewProps> = ({
  currentUser,
  permissions,
  departments,
  roster,
  shifts,
  attendance = [],
  adjustments = [],
  onRefresh,
}) => {
  const role = currentUser.role;
  const scope = getPermScope(permissions, role, 'shifts');
  const canCreate = hasPerm(permissions, role, 'shifts', 'create');
  const canUpdate = hasPerm(permissions, role, 'shifts', 'update');
  const canDelete = hasPerm(permissions, role, 'shifts', 'delete');
  const isGlobalManager = scope === 'all' && canCreate;
  const showEmbeddedAttendanceTab =
    (role === 'employee' || role === 'accountant') &&
    hasPerm(permissions, role, 'attendance', 'view');

  const [subTab, setSubTab] = useState<'shifts' | 'attendance'>('shifts');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ShiftType>('ALL');
  const [actionError, setActionError] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<DutyShift | null>(null);

  const schedulableRoster = useMemo(() => {
    const active = roster.filter((r) => r.status !== 'resigned');
    if (isGlobalManager) return active;
    const allowed = new Set(currentUser.assignedDepartments || []);
    return active.filter((r) => allowed.has(r.department));
  }, [roster, isGlobalManager, currentUser.assignedDepartments]);

  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [shiftDate, setShiftDate] = useState(new Date().toISOString().slice(0, 10));
  const [shiftType, setShiftType] = useState<ShiftType>('night_duty');
  const [allowanceAmount, setAllowanceAmount] = useState(
    String(SHIFT_TYPE_MAP.night_duty.defaultAllowance)
  );
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return shifts.filter((s) => {
      if (deptFilter !== 'ALL' && s.department !== deptFilter) return false;
      if (typeFilter !== 'ALL' && s.shiftType !== typeFilter) return false;
      return true;
    });
  }, [shifts, deptFilter, typeFilter]);

  const summary = useMemo(() => {
    const totalAllowance = filtered.reduce((sum, s) => sum + (s.allowanceAmount || 0), 0);
    const activeCount = filtered.filter((s) => s.status === 'checked_in').length;
    const scheduledCount = filtered.filter((s) => s.status === 'scheduled').length;
    return { totalAllowance, activeCount, scheduledCount };
  }, [filtered]);

  const deptRoster = useMemo(() => {
    if (deptFilter === 'ALL') return [];
    return roster.filter((r) => r.status !== 'resigned' && r.department === deptFilter);
  }, [roster, deptFilter]);

  const handleShiftTypeChange = (nextType: ShiftType) => {
    setShiftType(nextType);
    setAllowanceAmount(String(SHIFT_TYPE_MAP[nextType].defaultAllowance));
  };

  const openCreateModal = () => {
    setEditingShift(null);
    setSelectedEmpId(schedulableRoster[0]?.id || '');
    setShiftDate(new Date().toISOString().slice(0, 10));
    setShiftType('night_duty');
    setAllowanceAmount(String(SHIFT_TYPE_MAP.night_duty.defaultAllowance));
    setNotes('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (shift: DutyShift) => {
    setEditingShift(shift);
    setSelectedEmpId(shift.employeeId);
    setShiftDate(shift.shiftDate);
    setShiftType(shift.shiftType);
    setAllowanceAmount(String(shift.allowanceAmount));
    setNotes(shift.notes || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (editingShift) {
        await apiFetch(`/api/shifts/${editingShift.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            shiftDate,
            shiftType,
            allowanceAmount: Math.max(0, Number(allowanceAmount) || 0),
            notes: notes.trim(),
          }),
        });
      } else {
        if (!selectedEmpId) {
          setFormError('Vui lòng chọn nhân sự trực.');
          setSaving(false);
          return;
        }
        await apiFetch('/api/shifts', {
          method: 'POST',
          body: JSON.stringify({
            employeeId: selectedEmpId,
            shiftDate,
            shiftType,
            allowanceAmount: Math.max(0, Number(allowanceAmount) || 0),
            notes: notes.trim() || undefined,
          }),
        });
      }
      await onRefresh();
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể lưu lịch trực.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateShiftStatus = async (shift: DutyShift, nextStatus: ShiftStatus) => {
    setActionError(null);
    try {
      await apiFetch(`/api/shifts/${shift.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không có quyền thực hiện thao tác.');
    }
  };

  const handleDeleteShift = async (shift: DutyShift) => {
    setActionError(null);
    try {
      await apiFetch(`/api/shifts/${shift.id}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể xóa ca trực.');
    }
  };

  const canModifyShift = (shift: DutyShift) => {
    if (!canUpdate) return false;
    if (scope === 'all') return true;
    if (scope === 'dept') {
      return (currentUser.assignedDepartments || []).includes(shift.department);
    }
    return false;
  };

  const canCheckInOutShift = (shift: DutyShift) => {
    if (canModifyShift(shift)) return true;
    if (!canUpdate) return false;
    return Boolean(currentUser.employeeId && currentUser.employeeId === shift.employeeId);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {role === 'employee'
              ? 'Lịch trực & Chấm công của tôi'
              : role === 'accountant'
              ? 'Lịch trực & Chấm công Tổng hợp'
              : 'Lịch trực 24/24 & Phụ cấp Trực Y tế'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {scope === 'all'
              ? `Điều phối và theo dõi lịch trực toàn bệnh viện · Vai trò: ${HR_ROLE_LABELS[role]}.`
              : scope === 'dept'
              ? `Phân ca và giám sát trực cho khoa phụ trách: ${(currentUser.assignedDepartments || []).join(', ')}.`
              : role === 'accountant'
              ? 'Theo dõi lịch trực và bảng chấm công đã chốt để đối soát tính lương (chỉ xem).'
              : 'Xem lịch trực cá nhân, thao tác Check-in/Check-out và chấm công vào/ra hàng ngày.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showEmbeddedAttendanceTab && (
            <div className="flex bg-blue-50 p-1 rounded-lg border border-blue-100">
              <button
                type="button"
                onClick={() => setSubTab('shifts')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  subTab === 'shifts' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
                }`}
              >
                Lịch trực ({filtered.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('attendance')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  subTab === 'attendance' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
                }`}
              >
                {role === 'accountant' ? `Bảng chấm công (${attendance.length})` : `Chấm công của tôi (${attendance.length})`}
              </button>
            </div>
          )}
          {canCreate && subTab === 'shifts' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Phân lịch trực mới
            </button>
          )}
        </div>
      </div>

      {showEmbeddedAttendanceTab && subTab === 'attendance' ? (
        <AttendanceView
          embedded
          currentUser={currentUser}
          permissions={permissions}
          departments={departments}
          roster={roster}
          attendance={attendance}
          adjustments={adjustments}
          onRefresh={onRefresh}
        />
      ) : (
        <>

      {actionError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="font-semibold hover:underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Ca trực đã lên lịch</p>
          <p className="font-display text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {summary.scheduledCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Đang trong ca trực (Đã Check-in)</p>
          <p className="font-display text-2xl font-bold text-blue-700 font-mono tabular-nums mt-1">
            {summary.activeCount}
          </p>
        </div>
        <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs">
          <p className="text-xs text-slate-500">Tổng phụ cấp trực trong danh sách</p>
          <p className="font-display text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1">
            {formatVND(summary.totalAllowance)}
          </p>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs grid grid-cols-1 md:grid-cols-2 gap-3">
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
        >
          <option value="ALL">Tất cả Khoa / Phòng được phép xem</option>
          {departments.map((d) => (
            <option key={d.id} value={d.name}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | ShiftType)}
          className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
        >
          <option value="ALL">Tất cả loại ca trực</option>
          <option value="morning">Ca Sáng (07:00 – 14:00)</option>
          <option value="afternoon">Ca Chiều (14:00 – 21:00)</option>
          <option value="night_duty">Ca Trực Đêm (21:00 – 07:00)</option>
          <option value="on_call_24h">Trực Thường trú 24/24</option>
          <option value="training">Lịch học CME / Tập huấn</option>
        </select>
      </div>

      {deptFilter !== 'ALL' && (
        <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-blue-900">
              Danh sách nhân sự thuộc {deptFilter} ({deptRoster.length} người sẵn sàng phân ca)
            </p>
          </div>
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

      <div className="bg-white rounded-xl border border-blue-100 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] uppercase tracking-wider text-blue-900 font-semibold">
                <th className="py-3 px-4">Mã ca / Ngày trực</th>
                <th className="py-3 px-4">Cán bộ trực</th>
                <th className="py-3 px-4">Loại ca &amp; Ghi chú</th>
                <th className="py-3 px-4 text-right">Phụ cấp trực</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Chấm công &amp; Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50 text-sm">
              {filtered.map((s) => {
                const typeInfo = SHIFT_TYPE_MAP[s.shiftType];
                const st = SHIFT_STATUS_MAP[s.status];
                const isOwnShift = Boolean(
                  currentUser.employeeId && currentUser.employeeId === s.employeeId
                );
                const allowCheck = canCheckInOutShift(s);
                const allowEdit = canModifyShift(s);

                return (
                  <tr key={s.id} className="hover:bg-blue-50/40 transition-colors">
                    <td className="py-3.5 px-4 font-mono tabular-nums">
                      <p className="font-semibold text-blue-800">{formatDateOnly(s.shiftDate)}</p>
                      <p className="text-xs text-slate-500">{s.shiftCode}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">
                        {s.employeeName}
                        {isOwnShift && (
                          <span className="ml-2 text-[11px] font-semibold text-blue-700">
                            (Ca của bạn)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {s.department}
                        {s.title ? ` · ${s.title}` : ''}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-slate-800">
                        {typeInfo.label}{' '}
                        <span className="text-xs text-slate-400 font-mono">({typeInfo.time})</span>
                      </p>
                      {s.notes && <p className="text-xs text-slate-500 mt-0.5">{s.notes}</p>}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatVND(s.allowanceAmount)}
                    </td>
                    <td className="py-3.5 px-4 text-xs font-semibold">
                      <span className={st.colorClass}>{st.label}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {allowCheck && s.status === 'scheduled' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateShiftStatus(s, 'checked_in')}
                            className="px-2.5 py-1 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Check-in nhận ca
                          </button>
                        )}
                        {allowCheck && s.status === 'checked_in' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateShiftStatus(s, 'completed')}
                            className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Check-out hoàn thành
                          </button>
                        )}
                        {allowEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(s)}
                              className="p-1.5 rounded-md border border-blue-200 text-blue-700 hover:bg-blue-50 cursor-pointer"
                              title="Chỉnh sửa ca trực & phụ cấp"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteShift(s)}
                                className="p-1.5 rounded-md border border-red-100 text-red-600 hover:bg-red-50 cursor-pointer"
                                title="Xóa ca trực"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                        {!allowCheck && !allowEdit && (
                          <span className="text-[11px] text-slate-400">Chỉ xem</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-slate-500">
                    Chưa có lịch trực nào trong phạm vi hiển thị.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {isModalOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-5 h-5" />
                <h3 className="font-display font-bold text-base">
                  {editingShift ? 'Chỉnh sửa Ca trực & Phụ cấp' : 'Phân công Lịch trực Mới'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveShift} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {!editingShift ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Cán bộ tham gia trực *
                  </label>
                  <select
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    {schedulableRoster.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.empCode} – {r.fullName} ({r.department})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs">
                  <p className="font-semibold text-blue-900">{editingShift.employeeName}</p>
                  <p className="text-slate-600">{editingShift.department}</p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày trực *</label>
                  <input
                    type="date"
                    required
                    value={shiftDate}
                    onChange={(e) => setShiftDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại ca trực *</label>
                  <select
                    value={shiftType}
                    onChange={(e) => handleShiftTypeChange(e.target.value as ShiftType)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="morning">Ca Sáng (07:00 – 14:00)</option>
                    <option value="afternoon">Ca Chiều (14:00 – 21:00)</option>
                    <option value="night_duty">Ca Trực Đêm (21:00 – 07:00)</option>
                    <option value="on_call_24h">Trực Thường trú 24/24</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phụ cấp ca trực (VNĐ)</label>
                <input
                  type="number"
                  min={0}
                  value={allowanceAmount}
                  onChange={(e) => setAllowanceAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú nhiệm vụ trực</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="VD: Trực cọc 1 Cấp cứu & Phòng mổ"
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
                  {saving ? 'Đang lưu...' : editingShift ? 'Cập nhật ca trực' : 'Xác nhận phân ca'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
