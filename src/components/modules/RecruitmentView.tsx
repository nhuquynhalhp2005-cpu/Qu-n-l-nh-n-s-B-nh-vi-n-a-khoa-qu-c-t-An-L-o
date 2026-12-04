import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Plus, ShieldAlert, UserCheck, X } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { CANDIDATE_STAGE_MAP, formatDateOnly, hasPerm } from '../../lib/format';
import type {
  CandidateStage,
  HrDepartment,
  HrRole,
  RecruitmentCandidate,
  RecruitmentRequest,
  RolePermissionEntry,
} from '../../types/hr';

interface RecruitmentViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  recruitmentRequests: RecruitmentRequest[];
  candidates: RecruitmentCandidate[];
  onRefresh: () => Promise<void>;
}

const STAGE_ORDER: CandidateStage[] = [
  'applied',
  'screening',
  'interview',
  'offered',
  'hired',
  'rejected',
];

export const RecruitmentView: React.FC<RecruitmentViewProps> = ({
  role,
  permissions,
  departments,
  recruitmentRequests,
  candidates,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'recruitment', 'create');
  const canUpdate = hasPerm(permissions, role, 'recruitment', 'update');
  const canApprove = hasPerm(permissions, role, 'recruitment', 'approve');
  const isHrUser = ['hr_manager', 'hr_staff'].includes(role);

  const [tab, setTab] = useState<'candidates' | 'requests'>('candidates');
  const [stageFilter, setStageFilter] = useState<'ALL' | CandidateStage>('ALL');
  const [isCandModalOpen, setIsCandModalOpen] = useState(false);
  const [isReqModalOpen, setIsReqModalOpen] = useState(false);

  // Candidate form
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [appliedPosition, setAppliedPosition] = useState('Bác sĩ điều trị');
  const [department, setDepartment] = useState(
    departments[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch'
  );
  const [degree, setDegree] = useState('Bác sĩ Chuyên khoa I');
  const [experienceYears, setExperienceYears] = useState('3');
  const [hasLicense, setHasLicense] = useState(true);
  const [interviewDate, setInterviewDate] = useState('');
  const [notes, setNotes] = useState('');

  // Request form
  const [reqDept, setReqDept] = useState(departments[0]?.name || '');
  const [reqTitle, setReqTitle] = useState('');
  const [reqQty, setReqQty] = useState('1');
  const [reqUrgency, setReqUrgency] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [reqJust, setReqJust] = useState('');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [onboardSuccess, setOnboardSuccess] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return candidates.filter((c) => (stageFilter === 'ALL' ? true : c.stage === stageFilter));
  }, [candidates, stageFilter]);

  const handleCreateCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim() || !appliedPosition.trim()) {
      setFormError('Vui lòng nhập Họ tên, SĐT và Vị trí ứng tuyển.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/candidates', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          appliedPosition: appliedPosition.trim(),
          department,
          degree: degree.trim() || undefined,
          experienceYears: Math.max(0, Number(experienceYears) || 0),
          hasLicense,
          interviewDate: interviewDate.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      await onRefresh();
      setIsCandModalOpen(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setNotes('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể thêm ứng viên.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reqDept || !reqTitle.trim() || !reqJust.trim()) {
      setFormError('Vui lòng nhập đầy đủ Khoa, Vị trí cần tuyển và Lý do.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/recruitment-requests', {
        method: 'POST',
        body: JSON.stringify({
          department: reqDept,
          positionTitle: reqTitle.trim(),
          quantity: Math.max(1, Number(reqQty) || 1),
          urgency: reqUrgency,
          justification: reqJust.trim(),
        }),
      });
      await onRefresh();
      setIsReqModalOpen(false);
      setReqTitle('');
      setReqJust('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể gửi đề xuất.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewReq = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/recruitment-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể duyệt đề xuất.');
    }
  };

  const handleChangeStage = async (
    cand: RecruitmentCandidate,
    patch: { stage?: CandidateStage; interviewScore?: number }
  ) => {
    try {
      await apiFetch(`/api/candidates/${cand.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lỗi cập nhật ứng viên.');
    }
  };

  const handleOnboardToEmployee = async (cand: RecruitmentCandidate) => {
    if (!canApprove) return;
    try {
      const res = await apiFetch<{ employee: { empCode: string; fullName: string } }>(
        `/api/candidates/${cand.id}/onboard`,
        { method: 'POST' }
      );
      await onRefresh();
      setOnboardSuccess(`Đã tạo hồ sơ nhân sự ${res.employee.empCode} cho ${res.employee.fullName}.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lỗi tiếp nhận ứng viên.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Tuyển dụng &amp; Đề xuất Định biên Y tế
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Tiếp nhận đề xuất tuyển dụng từ các khoa, sàng lọc ứng viên, chấm điểm phỏng vấn và chuyển thành nhân sự chính thức.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setReqDept(departments[0]?.name || '');
                setFormError(null);
                setIsReqModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white text-blue-800 hover:bg-blue-50 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Đề xuất tuyển dụng
            </button>
          )}
          {canCreate && isHrUser && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setIsCandModalOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thêm hồ sơ ứng viên
            </button>
          )}
        </div>
      </div>

      {onboardSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between">
          <span>{onboardSuccess}</span>
          <button
            type="button"
            onClick={() => setOnboardSuccess(null)}
            className="font-semibold hover:underline cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {formError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('candidates')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'candidates'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
          }`}
        >
          Hồ sơ ứng viên ({candidates.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('requests')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'requests'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
          }`}
        >
          Đề xuất tuyển dụng khoa/phòng ({recruitmentRequests.length})
        </button>
      </div>

      {tab === 'requests' && (
        <div className="space-y-3">
          {recruitmentRequests.map((rq) => (
            <div
              key={rq.id}
              className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {rq.positionTitle} · <span className="font-mono text-blue-800">SL: {rq.quantity}</span>
                </p>
                <p className="text-xs text-slate-600">
                  {rq.requestCode} · {rq.department} · Người đề xuất: {rq.requestedBy}
                </p>
                <p className="text-xs text-slate-500 mt-1">{rq.justification}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canApprove &&
                ((rq.status === 'pending_hr' && role === 'hr_manager') ||
                  ((rq.status === 'pending_hr' || rq.status === 'pending_director') && role === 'director')) ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReviewReq(rq.id, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Duyệt
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewReq(rq.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-semibold text-slate-600">
                    {rq.status === 'approved'
                      ? `Đã phê duyệt (${rq.approvedBy || ''})`
                      : rq.status === 'rejected'
                      ? 'Từ chối'
                      : rq.status === 'pending_director'
                      ? 'Chờ Giám đốc duyệt'
                      : 'Chờ Phòng Nhân sự'}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'candidates' && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStageFilter('ALL')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                stageFilter === 'ALL'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
              }`}
            >
              Tất cả ({candidates.length})
            </button>
            {STAGE_ORDER.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStageFilter(st)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  stageFilter === st
                    ? 'bg-blue-700 text-white'
                    : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
                }`}
              >
                {CANDIDATE_STAGE_MAP[st].label} ({candidates.filter((c) => c.stage === st).length})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filtered.map((cand) => {
              const stageInfo = CANDIDATE_STAGE_MAP[cand.stage];
              return (
                <div key={cand.id} className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display font-bold text-slate-900">{cand.fullName}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {cand.candidateCode} · {cand.appliedPosition}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold ${stageInfo.colorClass}`}>
                      {stageInfo.label}
                    </span>
                  </div>

                  <div className="text-xs text-slate-700 space-y-1 pt-2 border-t border-blue-50">
                    <p>
                      <span className="text-slate-500">Khoa dự tuyển:</span>{' '}
                      <span className="font-medium text-slate-900">{cand.department}</span>
                    </p>
                    <p className="font-mono tabular-nums">
                      SĐT: {cand.phone}
                      {cand.email ? ` · ${cand.email}` : ''}
                    </p>
                    <p>
                      {cand.degree || 'Chưa rõ bằng cấp'} · Kinh nghiệm{' '}
                      <span className="font-mono font-semibold">{cand.experienceYears} năm</span> ·{' '}
                      {cand.hasLicense ? 'Đã có CCHN' : 'Chưa có CCHN'}
                      {cand.interviewScore !== undefined ? ` · Điểm PV: ${cand.interviewScore}/100` : ''}
                    </p>
                    {cand.interviewDate && (
                      <p className="text-blue-800 font-medium font-mono">
                        Lịch phỏng vấn: {formatDateOnly(cand.interviewDate)}
                      </p>
                    )}
                    {cand.notes && <p className="text-slate-500 italic">{cand.notes}</p>}
                  </div>

                  <div className="pt-2 border-t border-blue-50 flex flex-wrap items-center justify-between gap-2">
                    {canUpdate ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">Chuyển vòng:</span>
                        <select
                          value={cand.stage}
                          onChange={(e) =>
                            void handleChangeStage(cand, { stage: e.target.value as CandidateStage })
                          }
                          className="px-2.5 py-1 rounded-md border border-blue-200 text-xs bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        >
                          {STAGE_ORDER.map((st) => (
                            <option key={st} value={st}>
                              {CANDIDATE_STAGE_MAP[st].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">Chế độ xem</span>
                    )}

                    {canApprove && cand.stage === 'offered' && (
                      <button
                        type="button"
                        onClick={() => void handleOnboardToEmployee(cand)}
                        className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Tiếp nhận vào Hồ sơ NV
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className="lg:col-span-2 bg-white rounded-xl border border-blue-100 p-10 text-center text-sm text-slate-500">
                Chưa có hồ sơ ứng viên nào trong giai đoạn này.
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal: Request Recruitment */}
      {isReqModalOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đề xuất Tuyển dụng Nhân sự</h3>
              <button
                type="button"
                onClick={() => setIsReqModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateRequest} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa / Phòng đề xuất *</label>
                <select
                  value={reqDept}
                  onChange={(e) => setReqDept(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Vị trí chức danh cần tuyển *</label>
                <input
                  type="text"
                  required
                  value={reqTitle}
                  onChange={(e) => setReqTitle(e.target.value)}
                  placeholder="VD: Bác sĩ Nội khoa"
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số lượng</label>
                  <input
                    type="number"
                    min={1}
                    value={reqQty}
                    onChange={(e) => setReqQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mức độ ưu tiên</label>
                  <select
                    value={reqUrgency}
                    onChange={(e) => setReqUrgency(e.target.value as 'normal' | 'high' | 'urgent')}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                  >
                    <option value="normal">Bình thường</option>
                    <option value="high">Ưu tiên cao</option>
                    <option value="urgent">Khẩn cấp</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do &amp; Yêu cầu chuyên môn *</label>
                <textarea
                  rows={2}
                  required
                  value={reqJust}
                  onChange={(e) => setReqJust(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsReqModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang gửi...' : 'Gửi đề xuất'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create Candidate */}
      {isCandModalOpen && canCreate && isHrUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Tiếp nhận Hồ sơ Ứng viên Mới</h3>
              <button
                type="button"
                onClick={() => setIsCandModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCandidate} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên *</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số điện thoại *</label>
                  <input
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vị trí ứng tuyển *</label>
                  <input
                    type="text"
                    required
                    value={appliedPosition}
                    onChange={(e) => setAppliedPosition(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa / Phòng dự tuyển</label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bằng cấp</label>
                  <input
                    type="text"
                    value={degree}
                    onChange={(e) => setDegree(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số năm KN</label>
                  <input
                    type="number"
                    min={0}
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày phỏng vấn</label>
                  <input
                    type="date"
                    value={interviewDate}
                    onChange={(e) => setInterviewDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasLicense}
                    onChange={(e) => setHasLicense(e.target.checked)}
                    className="rounded border-blue-300 text-blue-700"
                  />
                  Đã có Giấy phép hành nghề (CCHN)
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú chuyên môn</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-blue-100">
                <button
                  type="button"
                  onClick={() => setIsCandModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang lưu...' : 'Lưu hồ sơ ứng viên'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
