import React, { useState } from 'react';
import { Award, Check, ClipboardCheck, Gavel, Plus, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatDateOnly, formatVND, hasPerm } from '../../lib/format';
import type {
  DisciplinaryRecord,
  EvaluationRecord,
  HrAccount,
  HrRole,
  HrRosterItem,
  RewardRecord,
  RolePermissionEntry,
} from '../../types/hr';

interface EvaluationsViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  roster: HrRosterItem[];
  evaluations: EvaluationRecord[];
  onRefresh: () => Promise<void>;
}

export const EvaluationsView: React.FC<EvaluationsViewProps> = ({
  currentUser,
  permissions,
  roster,
  evaluations,
  onRefresh,
}) => {
  const role = currentUser.role;
  const canCreate = hasPerm(permissions, role, 'evaluations', 'create');

  const [isOpen, setIsOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    employeeId: roster[0]?.id || '',
    period: '2026-Q4',
    score: '90',
    strengths: '',
    improvements: '',
    publishedToEmployee: true,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/evaluations', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: form.employeeId,
          period: form.period,
          score: Number(form.score) || 85,
          strengths: form.strengths.trim(),
          improvements: form.improvements.trim() || undefined,
          publishedToEmployee: form.publishedToEmployee,
        }),
      });
      setIsOpen(false);
      setForm((f) => ({ ...f, strengths: '', improvements: '' }));
      setSuccessMsg('Đã lưu phiếu đánh giá KPI định kỳ.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu đánh giá.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Đánh giá Hiệu suất & KPI Chuyên môn
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Đánh giá định kỳ theo quý/năm, xếp loại A–D và công bố kết quả cho nhân viên
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setForm((f) => ({ ...f, employeeId: f.employeeId || roster[0]?.id || '' }));
              setIsOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Lập phiếu đánh giá KPI
          </button>
        )}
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

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {evaluations.length === 0 ? (
          <div className="md:col-span-2 bg-white rounded-xl border border-blue-100 p-8 text-center text-xs text-slate-500">
            Chưa có phiếu đánh giá KPI nào trong phạm vi hiển thị.
          </div>
        ) : (
          evaluations.map((ev) => (
            <div key={ev.id} className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono font-bold text-blue-700">
                    {ev.evalCode} · Kỳ {ev.period}
                  </p>
                  <h3 className="font-display font-bold text-sm text-slate-900 mt-0.5">{ev.employeeName}</h3>
                  <p className="text-xs text-slate-500">{ev.department}</p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <p className="text-xl font-bold text-blue-800">{ev.score}/100</p>
                  <p
                    className={`text-xs font-bold ${
                      ev.grade === 'A'
                        ? 'text-emerald-700'
                        : ev.grade === 'B'
                        ? 'text-blue-700'
                        : 'text-amber-700'
                    }`}
                  >
                    Xếp loại {ev.grade}
                  </p>
                </div>
              </div>
              <div className="text-xs text-slate-700 space-y-1 bg-blue-50/40 p-3 rounded-lg">
                <p>
                  <strong>Ưu điểm:</strong> {ev.strengths}
                </p>
                {ev.improvements && (
                  <p>
                    <strong>Cần cải thiện:</strong> {ev.improvements}
                  </p>
                )}
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>Người đánh giá: {ev.evaluatorName}</span>
                <span>{ev.publishedToEmployee ? 'Đã công bố cho NV' : 'Nội bộ quản lý'}</span>
              </div>
            </div>
          ))
        )}
      </div>

      {isOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4" />
                <h3 className="font-display font-bold text-base">Đánh giá KPI Nhân viên</h3>
              </div>
              <button type="button" onClick={() => setIsOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân viên được đánh giá *</label>
                <select
                  required
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {roster
                    .filter((r) => r.id !== currentUser.employeeId)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.empCode} · {r.fullName} ({r.department})
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kỳ đánh giá</label>
                  <input
                    required
                    value={form.period}
                    onChange={(e) => setForm({ ...form, period: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Điểm KPI (0-100)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.score}
                    onChange={(e) => setForm({ ...form, score: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhận xét ưu điểm *</label>
                <textarea
                  required
                  rows={2}
                  value={form.strengths}
                  onChange={(e) => setForm({ ...form, strengths: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Điểm cần cải thiện</label>
                <textarea
                  rows={2}
                  value={form.improvements}
                  onChange={(e) => setForm({ ...form, improvements: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={form.publishedToEmployee}
                  onChange={(e) => setForm({ ...form, publishedToEmployee: e.target.checked })}
                />
                Công bố kết quả đánh giá cho nhân viên xem
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Lưu đánh giá
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface RewardsDisciplineViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  roster: HrRosterItem[];
  rewards: RewardRecord[];
  disciplinaryRecords: DisciplinaryRecord[];
  onRefresh: () => Promise<void>;
}

const DISCIPLINE_FORM_LABELS: Record<DisciplinaryRecord['form'], string> = {
  reprimand: 'Khiển trách',
  warning: 'Cảnh cáo chuyên môn',
  salary_deduction: 'Giảm trừ thưởng / thu nhập',
  dismissal: 'Sa thải / Chấm dứt HĐ',
};

export const RewardsDisciplineView: React.FC<RewardsDisciplineViewProps> = ({
  role,
  permissions,
  roster,
  rewards,
  disciplinaryRecords,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'rewards_discipline', 'create');
  const canApprove = hasPerm(permissions, role, 'rewards_discipline', 'approve');

  const [tab, setTab] = useState<'rewards' | 'discipline'>('rewards');
  const [modalMode, setModalMode] = useState<'reward' | 'discipline' | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [rewardForm, setRewardForm] = useState({
    employeeId: roster[0]?.id || '',
    title: '',
    amount: '2000000',
    reason: '',
    attachmentNote: '',
  });

  const [discForm, setDiscForm] = useState({
    employeeId: roster[0]?.id || '',
    form: 'reprimand' as DisciplinaryRecord['form'],
    deductionAmount: '0',
    reason: '',
    attachmentNote: '',
  });

  const handleCreateReward = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/rewards', {
        method: 'POST',
        body: JSON.stringify({
          ...rewardForm,
          amount: Number(rewardForm.amount) || 0,
        }),
      });
      setModalMode(null);
      setSuccessMsg('Đã gửi đề xuất khen thưởng theo quy trình phê duyệt.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo đề xuất.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDisc = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch('/api/disciplinary', {
        method: 'POST',
        body: JSON.stringify({
          ...discForm,
          deductionAmount: Number(discForm.deductionAmount) || 0,
        }),
      });
      setModalMode(null);
      setSuccessMsg('Đã lập biên bản / đề xuất xử lý kỷ luật.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lập hồ sơ kỷ luật.');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveReward = async (id: string, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/rewards/${id}`, { method: 'PATCH', body: JSON.stringify({ decision }) });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xử lý khen thưởng.');
    }
  };

  const handleApproveDisc = async (id: string, decision: 'approved' | 'rejected') => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/disciplinary/${id}`, { method: 'PATCH', body: JSON.stringify({ decision }) });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xử lý kỷ luật.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Khen thưởng & Xử lý Kỷ luật
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Đề xuất khen thưởng thành tích chuyên môn, ghi nhận biên bản vi phạm và trình Ban Giám đốc phê duyệt
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-blue-50 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('rewards')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'rewards' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Khen thưởng ({rewards.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('discipline')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'discipline' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Kỷ luật ({disciplinaryRecords.length})
            </button>
          </div>
          {canCreate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setRewardForm((f) => ({ ...f, employeeId: f.employeeId || roster[0]?.id || '' }));
                  setModalMode('reward');
                }}
                className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Award className="w-3.5 h-3.5" />
                Đề xuất khen thưởng
              </button>
              <button
                type="button"
                onClick={() => {
                  setDiscForm((f) => ({ ...f, employeeId: f.employeeId || roster[0]?.id || '' }));
                  setModalMode('discipline');
                }}
                className="px-3.5 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Gavel className="w-3.5 h-3.5" />
                Lập kỷ luật
              </button>
            </>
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

      {tab === 'rewards' ? (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Số QĐ</th>
                  <th className="py-3 px-4">Nhân viên & Khoa</th>
                  <th className="py-3 px-4">Danh hiệu & Lý do</th>
                  <th className="py-3 px-4 text-right">Tiền thưởng</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Phê duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {rewards.map((r) => (
                  <tr key={r.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4 font-mono font-bold text-blue-800">
                      <p>{r.decisionNo}</p>
                      <p className="text-[11px] text-slate-500 font-normal">{formatDateOnly(r.decisionDate)}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{r.employeeName}</p>
                      <p className="text-[11px] text-slate-500">{r.department}</p>
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <p className="font-semibold text-slate-900">{r.title}</p>
                      <p className="text-slate-600 mt-0.5">{r.reason}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                      {formatVND(r.amount)}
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
                        {r.status === 'pending_hr'
                          ? 'Chờ Phòng NS'
                          : r.status === 'pending_director'
                          ? 'Chờ Giám đốc'
                          : r.status === 'approved'
                          ? 'Đã duyệt'
                          : 'Từ chối'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canApprove &&
                      ((r.status === 'pending_hr' && role === 'hr_manager') ||
                        ((r.status === 'pending_hr' || r.status === 'pending_director') && role === 'director')) ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleApproveReward(r.id, 'approved')}
                            className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Duyệt
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApproveReward(r.id, 'rejected')}
                            className="px-2.5 py-1 rounded border border-red-200 text-red-700 font-semibold cursor-pointer"
                          >
                            Từ chối
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">{r.approvedBy || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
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
                  <th className="py-3 px-4">Số Biên bản</th>
                  <th className="py-3 px-4">Nhân viên & Khoa</th>
                  <th className="py-3 px-4">Hình thức & Lý do</th>
                  <th className="py-3 px-4 text-right">Khấu trừ</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4 text-right">Phê duyệt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {disciplinaryRecords.map((d) => (
                  <tr key={d.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4 font-mono font-bold text-red-800">{d.decisionNo}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{d.employeeName}</p>
                      <p className="text-[11px] text-slate-500">{d.department}</p>
                    </td>
                    <td className="py-3 px-4 max-w-md">
                      <p className="font-semibold text-red-700">{DISCIPLINE_FORM_LABELS[d.form]}</p>
                      <p className="text-slate-600 mt-0.5">{d.reason}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-800">
                      {formatVND(d.deductionAmount)}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span
                        className={
                          d.status === 'approved'
                            ? 'text-emerald-700'
                            : d.status === 'rejected'
                            ? 'text-slate-500'
                            : 'text-amber-700'
                        }
                      >
                        {d.status === 'pending_hr'
                          ? 'Chờ Phòng NS'
                          : d.status === 'pending_director'
                          ? 'Chờ Giám đốc'
                          : d.status === 'approved'
                          ? 'Đã ban hành'
                          : 'Đã hủy'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {canApprove &&
                      ((d.status === 'pending_hr' && role === 'hr_manager') ||
                        ((d.status === 'pending_hr' || d.status === 'pending_director') && role === 'director')) ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleApproveDisc(d.id, 'approved')}
                            className="px-2.5 py-1 rounded bg-blue-700 text-white font-semibold cursor-pointer"
                          >
                            Duyệt QĐ
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApproveDisc(d.id, 'rejected')}
                            className="px-2.5 py-1 rounded border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                          >
                            Hủy bỏ
                          </button>
                        </div>
                      ) : (
                        <span className="text-slate-400">{d.approvedBy || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalMode === 'reward' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đề xuất Khen thưởng</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateReward} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân viên *</label>
                <select
                  value={rewardForm.employeeId}
                  onChange={(e) => setRewardForm({ ...rewardForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.empCode} · {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Danh hiệu / Thành tích *</label>
                <input
                  required
                  value={rewardForm.title}
                  onChange={(e) => setRewardForm({ ...rewardForm, title: e.target.value })}
                  placeholder="VD: Thầy thuốc xuất sắc quý IV"
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mức thưởng đề xuất (VNĐ)</label>
                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={rewardForm.amount}
                  onChange={(e) => setRewardForm({ ...rewardForm, amount: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do chi tiết *</label>
                <textarea
                  required
                  rows={2}
                  value={rewardForm.reason}
                  onChange={(e) => setRewardForm({ ...rewardForm, reason: e.target.value })}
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

      {modalMode === 'discipline' && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Lập biên bản / Đề xuất Kỷ luật</h3>
              <button type="button" onClick={() => setModalMode(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDisc} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân viên *</label>
                <select
                  value={discForm.employeeId}
                  onChange={(e) => setDiscForm({ ...discForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.empCode} · {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hình thức</label>
                  <select
                    value={discForm.form}
                    onChange={(e) =>
                      setDiscForm({ ...discForm, form: e.target.value as DisciplinaryRecord['form'] })
                    }
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="reprimand">Khiển trách</option>
                    <option value="warning">Cảnh cáo</option>
                    <option value="salary_deduction">Giảm trừ thưởng</option>
                    <option value="dismissal">Sa thải</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khấu trừ (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={discForm.deductionAmount}
                    onChange={(e) => setDiscForm({ ...discForm, deductionAmount: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung vi phạm *</label>
                <textarea
                  required
                  rows={2}
                  value={discForm.reason}
                  onChange={(e) => setDiscForm({ ...discForm, reason: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModalMode(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold cursor-pointer">
                  Lưu biên bản
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
