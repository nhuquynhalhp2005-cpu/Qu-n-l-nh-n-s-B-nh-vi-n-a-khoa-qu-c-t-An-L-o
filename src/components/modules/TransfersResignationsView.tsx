import React, { useState } from 'react';
import { ArrowRightLeft, Check, LogOut, Plus, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateOnly, getPermScope, hasPerm } from '../../lib/format';
import type {
  HrAccount,
  HrDepartment,
  HrRosterItem,
  ResignationRequest,
  RolePermissionEntry,
  TransferRequest,
} from '../../types/hr';

interface TransfersResignationsViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  transferRequests: TransferRequest[];
  resignationRequests: ResignationRequest[];
  onRefresh: () => Promise<void>;
  embedded?: boolean;
}

export const TransfersResignationsView: React.FC<TransfersResignationsViewProps> = ({
  currentUser,
  permissions,
  departments,
  roster,
  transferRequests,
  resignationRequests,
  onRefresh,
  embedded = false,
}) => {
  const role = currentUser.role;
  const scope = getPermScope(permissions, role, 'transfers_resignations');
  const canCreate = hasPerm(permissions, role, 'transfers_resignations', 'create');
  const canUpdate = hasPerm(permissions, role, 'transfers_resignations', 'update');
  const canApprove = hasPerm(permissions, role, 'transfers_resignations', 'approve');

  const [tab, setTab] = useState<'transfers' | 'resignations'>('transfers');
  const [modalMode, setModalMode] = useState<'transfer' | 'resignation' | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [trfForm, setTrfForm] = useState({
    employeeId: roster[0]?.id || '',
    toDepartment: departments[0]?.name || '',
    toTitle: '',
    effectiveDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const [rsgForm, setRsgForm] = useState({
    employeeId: currentUser.employeeId || roster[0]?.id || '',
    lastWorkingDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/transfers', {
        method: 'POST',
        body: JSON.stringify(trfForm),
      });
      setModalMode(null);
      setSuccessMsg('Đã gửi đề xuất điều chuyển nhân sự giữa các khoa/phòng.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo đề xuất điều chuyển.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewTransfer = async (id: string, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/transfers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setSuccessMsg(decision === 'approved' ? 'Đã xử lý phê duyệt điều chuyển.' : 'Đã từ chối điều chuyển.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể duyệt điều chuyển.');
    }
  };

  const handleCreateResignation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/resignations', {
        method: 'POST',
        body: JSON.stringify(rsgForm),
      });
      setModalMode(null);
      setSuccessMsg('Đã gửi đơn xin nghỉ việc.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi đơn nghỉ việc.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateResignation = async (
    id: string,
    payload: { handoverCompleted?: boolean; contractSettled?: boolean; decision?: 'approved' | 'rejected' }
  ) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/resignations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (payload.decision === 'approved') {
        setSuccessMsg('Đã phê duyệt nghỉ việc, thanh lý hợp đồng và thu hồi tài khoản nếu là bước cuối.');
      }
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật hồ sơ nghỉ việc.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        {!embedded ? (
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900">
              {scope === 'self'
                ? 'Đề nghị Điều chuyển & Đơn xin Nghỉ việc'
                : 'Điều chuyển Khoa & Thủ tục Nghỉ việc'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {scope === 'self'
                ? 'Gửi đề nghị chuyển khoa/phòng hoặc đơn xin nghỉ việc và theo dõi tiến độ phê duyệt'
                : 'Điều động nhân lực giữa các khoa lâm sàng/hỗ trợ, kiểm tra bàn giao, thanh lý hợp đồng và thu hồi tài khoản'}
            </p>
          </div>
        ) : (
          <div />
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-blue-50 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('transfers')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'transfers' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Điều chuyển ({transferRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('resignations')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'resignations' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Nghỉ việc & Bàn giao ({resignationRequests.length})
            </button>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setTrfForm((f) => ({
                  ...f,
                  employeeId:
                    scope === 'self'
                      ? currentUser.employeeId || ''
                      : f.employeeId || roster[0]?.id || '',
                  toDepartment: f.toDepartment || departments[0]?.name || '',
                }));
                setModalMode('transfer');
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" />
              {scope === 'self' ? 'Đề nghị điều chuyển' : 'Đề xuất điều chuyển'}
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setRsgForm((f) => ({
                  ...f,
                  employeeId: currentUser.employeeId || f.employeeId || roster[0]?.id || '',
                }));
                setModalMode('resignation');
              }}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Đơn xin nghỉ việc
            </button>
          )}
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

      {tab === 'transfers' ? (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Mã ĐC</th>
                  <th className="py-3 px-4">Nhân viên</th>
                  <th className="py-3 px-4">Từ khoa → Đến khoa</th>
                  <th className="py-3 px-4">Ngày hiệu lực & Lý do</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Phê duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {transferRequests.map((t) => {
                  const isOwn = currentUser.employeeId === t.employeeId;
                  const canAct =
                    canApprove &&
                    !isOwn &&
                    ((t.status === 'pending_hr' && role === 'hr_manager') ||
                      ((t.status === 'pending_hr' || t.status === 'pending_director') && role === 'director'));
                  return (
                    <tr key={t.id} className="hover:bg-blue-50/30">
                      <td className="py-3 px-4 font-mono font-bold text-blue-800">{t.requestCode}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{t.employeeName}</p>
                        <p className="text-[11px] text-slate-500">Đề xuất: {t.requestedBy}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-slate-600">{t.fromDepartment}</p>
                        <p className="font-semibold text-blue-800">→ {t.toDepartment} ({t.toTitle})</p>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <p className="font-mono text-[11px] text-slate-500">{formatDateOnly(t.effectiveDate)}</p>
                        <p className="text-slate-700 mt-0.5">{t.reason}</p>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            t.status === 'approved'
                              ? 'text-emerald-700'
                              : t.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }
                        >
                          {t.status === 'pending_hr'
                            ? 'Chờ Phòng NS'
                            : t.status === 'pending_director'
                            ? 'Chờ Giám đốc'
                            : t.status === 'approved'
                            ? 'Đã điều chuyển'
                            : 'Từ chối'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canAct ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleReviewTransfer(t.id, 'approved')}
                              className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Duyệt
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleReviewTransfer(t.id, 'rejected')}
                              className="px-2.5 py-1 rounded border border-red-200 text-red-700 font-semibold cursor-pointer"
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">{t.approvedBy || '—'}</span>
                        )}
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
                  <th className="py-3 px-4">Mã Đơn</th>
                  <th className="py-3 px-4">Nhân viên & Ngày nghỉ</th>
                  <th className="py-3 px-4">Bàn giao / Thanh lý / Tài khoản</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {resignationRequests.map((r) => {
                  const isOwn = currentUser.employeeId === r.employeeId;
                  const canAct =
                    canApprove &&
                    !isOwn &&
                    ((r.status === 'pending_dept' && role === 'dept_head') ||
                      ((r.status === 'pending_dept' || r.status === 'pending_hr') && role === 'hr_manager') ||
                      (['pending_dept', 'pending_hr', 'pending_director'].includes(r.status) && role === 'director'));
                  return (
                    <tr key={r.id} className="hover:bg-blue-50/30">
                      <td className="py-3 px-4 font-mono font-bold text-blue-800">{r.requestCode}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-slate-900">{r.employeeName}</p>
                        <p className="text-[11px] text-slate-500">
                          {r.department} · Ngày cuối: {formatDateOnly(r.lastWorkingDate)}
                        </p>
                        <p className="text-slate-600 mt-1">{r.reason}</p>
                      </td>
                      <td className="py-3 px-4 space-y-1">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            disabled={!canUpdate || r.status === 'approved'}
                            checked={r.handoverCompleted}
                            onChange={(e) =>
                              void handleUpdateResignation(r.id, { handoverCompleted: e.target.checked })
                            }
                          />
                          <span>Đã bàn giao hồ sơ/ca trực</span>
                        </label>
                        <p className="text-[11px] text-slate-500">
                          Thanh lý HĐ: {r.contractSettled ? 'Hoàn tất' : 'Chưa'} · Tài khoản:{' '}
                          {r.accountRevoked ? 'Đã thu hồi' : 'Đang mở'}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-semibold">
                        <span
                          className={
                            r.status === 'approved'
                              ? 'text-emerald-700'
                              : r.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }
                        >
                          {r.status === 'pending_dept'
                            ? 'Chờ Trưởng khoa'
                            : r.status === 'pending_hr'
                            ? 'Chờ Phòng NS'
                            : r.status === 'pending_director'
                            ? 'Chờ Giám đốc'
                            : r.status === 'approved'
                            ? 'Đã nghỉ việc & Khóa TK'
                            : 'Từ chối'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canAct ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleUpdateResignation(r.id, { decision: 'approved' })}
                              className="px-2.5 py-1 rounded bg-blue-700 text-white font-semibold cursor-pointer"
                            >
                              Duyệt bước
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleUpdateResignation(r.id, { decision: 'rejected' })}
                              className="px-2.5 py-1 rounded border border-red-200 text-red-700 font-semibold cursor-pointer"
                            >
                              Từ chối
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">{r.reviewedBy || '—'}</span>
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

      {modalMode === 'transfer' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đề xuất Điều chuyển Nhân sự</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateTransfer} className="p-6 space-y-4">
              {scope !== 'self' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự điều chuyển *</label>
                  <select
                    value={trfForm.employeeId}
                    onChange={(e) => setTrfForm({ ...trfForm, employeeId: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    {roster.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.empCode} · {r.fullName} ({r.department})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa / Phòng chuyển đến *</label>
                <select
                  value={trfForm.toDepartment}
                  onChange={(e) => setTrfForm({ ...trfForm, toDepartment: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chức danh mới</label>
                  <input
                    value={trfForm.toTitle}
                    onChange={(e) => setTrfForm({ ...trfForm, toTitle: e.target.value })}
                    placeholder="Giữ nguyên nếu để trống"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hiệu lực</label>
                  <input
                    type="date"
                    value={trfForm.effectiveDate}
                    onChange={(e) => setTrfForm({ ...trfForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do điều chuyển *</label>
                <textarea
                  required
                  rows={2}
                  value={trfForm.reason}
                  onChange={(e) => setTrfForm({ ...trfForm, reason: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalMode(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Gửi đề xuất
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalMode === 'resignation' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Gửi Đơn Xin Nghỉ Việc</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateResignation} className="p-6 space-y-4">
              {scope !== 'self' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự</label>
                  <select
                    value={rsgForm.employeeId}
                    onChange={(e) => setRsgForm({ ...rsgForm, employeeId: e.target.value })}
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
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày làm việc cuối cùng *</label>
                <input
                  type="date"
                  required
                  value={rsgForm.lastWorkingDate}
                  onChange={(e) => setRsgForm({ ...rsgForm, lastWorkingDate: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do nghỉ việc *</label>
                <textarea
                  required
                  rows={3}
                  value={rsgForm.reason}
                  onChange={(e) => setRsgForm({ ...rsgForm, reason: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalMode(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Gửi đơn
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
