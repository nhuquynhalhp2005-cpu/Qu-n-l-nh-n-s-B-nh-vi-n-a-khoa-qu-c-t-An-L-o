import React, { useMemo, useState } from 'react';
import {
  Award,
  Building2,
  MapPin,
  Minus,
  Plus,
  Power,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  DEPT_CATEGORY_LABELS,
  formatDateOnly,
  formatVND,
  hasPerm,
} from '../../lib/format';
import type {
  DepartmentCategory,
  HrDepartment,
  HrPosition,
  HrRole,
  HrRosterItem,
  PositionHistoryItem,
  PositionType,
  RolePermissionEntry,
} from '../../types/hr';

interface DepartmentsViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  onRefresh: () => Promise<void>;
}

export const DepartmentsView: React.FC<DepartmentsViewProps> = ({
  role,
  permissions,
  departments,
  roster,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'departments', 'create');
  const canUpdate = hasPerm(permissions, role, 'departments', 'update');
  const canDelete = hasPerm(permissions, role, 'departments', 'delete');

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | DepartmentCategory>('ALL');
  const [selectedDeptName, setSelectedDeptName] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    category: 'clinical' as DepartmentCategory,
    headName: '',
    location: '',
    description: '',
    targetHeadcount: '15',
  });

  const filteredDepts = useMemo(() => {
    if (categoryFilter === 'ALL') return departments;
    return departments.filter((d) => d.category === categoryFilter);
  }, [departments, categoryFilter]);

  const deptCounts = useMemo(() => {
    const counts = new Map<string, number>();
    roster.forEach((r) => {
      if (r.status !== 'resigned') {
        counts.set(r.department, (counts.get(r.department) || 0) + 1);
      }
    });
    return counts;
  }, [roster]);

  const selectedDeptRoster = useMemo(() => {
    if (!selectedDeptName) return [];
    return roster.filter((r) => r.department === selectedDeptName);
  }, [roster, selectedDeptName]);

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/departments', {
        method: 'POST',
        body: JSON.stringify({
          code: form.code.trim(),
          name: form.name.trim(),
          category: form.category,
          headName: form.headName.trim() || undefined,
          location: form.location.trim() || undefined,
          description: form.description.trim() || undefined,
          targetHeadcount: Number(form.targetHeadcount) || 10,
        }),
      });
      setIsModalOpen(false);
      setForm({
        code: '',
        name: '',
        category: 'clinical',
        headName: '',
        location: '',
        description: '',
        targetHeadcount: '15',
      });
      setSuccessMsg('Đã thêm Khoa / Phòng ban mới thành công.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo khoa/phòng.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustQuota = async (dept: HrDepartment, delta: number) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/departments/${dept.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ targetHeadcount: Math.max(1, dept.targetHeadcount + delta) }),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật định biên.');
    }
  };

  const handleToggleActive = async (dept: HrDepartment) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/departments/${dept.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !dept.active }),
      });
      setSuccessMsg(
        dept.active
          ? `Đã chuyển ${dept.name} sang trạng thái Ngừng hoạt động.`
          : `Đã kích hoạt lại ${dept.name}.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thay đổi trạng thái khoa.');
    }
  };

  const handleDeleteDept = async (dept: HrDepartment) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/departments/${dept.id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSuccessMsg(`Đã xóa đơn vị ${dept.name}.`);
      await onRefresh();
    } catch (err) {
      setConfirmDeleteId(null);
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa khoa/phòng.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Cơ cấu Tổ chức · Khoa & Phòng ban
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Quản lý định biên nhân sự, trưởng khoa phụ trách, vị trí tòa nhà và nhân sự trực thuộc
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | DepartmentCategory)}
            className="px-3 py-2 border border-blue-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL">Tất cả khối ({departments.length})</option>
            <option value="clinical">Khoa Lâm sàng</option>
            <option value="paraclinical_support">Cận lâm sàng / Hỗ trợ</option>
            <option value="admin_hr">Phòng Chức năng / Điều hành</option>
          </select>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setIsModalOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Thêm Khoa / Phòng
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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredDepts.map((dept) => {
          const currentCount = deptCounts.get(dept.name) || 0;
          const pct = Math.min(100, Math.round((currentCount / Math.max(1, dept.targetHeadcount)) * 100));
          return (
            <div
              key={dept.id}
              className={`bg-white rounded-xl border p-5 flex flex-col justify-between gap-4 ${
                dept.active ? 'border-blue-100' : 'border-slate-200 opacity-75'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-mono font-bold text-blue-700">
                      {dept.code} · {DEPT_CATEGORY_LABELS[dept.category]}
                    </p>
                    <h3 className="font-display font-bold text-sm text-slate-900 mt-0.5 truncate">
                      {dept.name}
                    </h3>
                  </div>
                  <span
                    className={`text-[11px] font-semibold shrink-0 ${
                      dept.active ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {dept.active ? 'Hoạt động' : 'Ngừng HĐ'}
                  </span>
                </div>

                <div className="text-xs text-slate-600 space-y-1">
                  <p className="flex items-center gap-1.5 truncate">
                    <UserCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Trưởng đơn vị: <span className="font-semibold text-slate-800">{dept.headName || 'Chưa bổ nhiệm'}</span>
                  </p>
                  <p className="flex items-center gap-1.5 truncate">
                    <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    Vị trí: <span>{dept.location || 'Chưa cập nhật'}</span>
                  </p>
                  {dept.description && (
                    <p className="text-[11px] text-slate-500 line-clamp-2">{dept.description}</p>
                  )}
                </div>

                <div className="pt-1">
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-slate-500">Biên chế hiện tại / Định biên</span>
                    <span className="font-mono font-bold tabular-nums text-blue-800">
                      {currentCount} / {dept.targetHeadcount} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-blue-50 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-700 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-blue-50 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDeptName(dept.name)}
                  className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  Nhân sự ({currentCount})
                </button>

                <div className="flex items-center gap-1.5">
                  {canUpdate && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleAdjustQuota(dept, -1)}
                        className="p-1.5 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-800 cursor-pointer"
                        title="Giảm định biên"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAdjustQuota(dept, 1)}
                        className="p-1.5 rounded-lg border border-blue-200 hover:bg-blue-50 text-blue-800 cursor-pointer"
                        title="Tăng định biên"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(dept)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                        title={dept.active ? 'Ngừng hoạt động' : 'Kích hoạt lại'}
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                  {canDelete && (
                    confirmDeleteId === dept.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteDept(dept)}
                          className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Xóa
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 rounded border border-slate-200 text-[11px] cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(dept.id)}
                        className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-700 cursor-pointer"
                        title="Xóa đơn vị"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Department Member Drawer/Modal */}
      {selectedDeptName && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                <h3 className="font-display font-bold text-base">
                  Nhân sự trực thuộc · {selectedDeptName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDeptName(null)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 max-h-[65vh] overflow-y-auto">
              {selectedDeptRoster.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Chưa có nhân viên trực thuộc đơn vị này.
                </p>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                      <th className="py-2 pr-3">Mã NV</th>
                      <th className="py-2 pr-3">Họ và tên</th>
                      <th className="py-2 pr-3">Chức danh</th>
                      <th className="py-2">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50 text-xs">
                    {selectedDeptRoster.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-mono font-bold text-blue-800">{r.empCode}</td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">{r.fullName}</td>
                        <td className="py-2.5 pr-3 text-slate-600">{r.title}</td>
                        <td className="py-2.5 font-semibold text-emerald-700">{r.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create Department Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Thêm Khoa / Phòng ban mới</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateDept} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mã khoa/phòng *</label>
                  <input
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="VD: K-NOITONGHOP"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khối chuyên môn</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as DepartmentCategory })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="clinical">Khoa Lâm sàng</option>
                    <option value="paraclinical_support">Cận lâm sàng / Hỗ trợ</option>
                    <option value="admin_hr">Phòng Chức năng / Điều hành</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tên Khoa / Phòng ban *</label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="VD: Khoa Khám bệnh Đa khoa"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Trưởng đơn vị</label>
                  <input
                    value={form.headName}
                    onChange={(e) => setForm({ ...form, headName: e.target.value })}
                    placeholder="Họ tên trưởng khoa"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Định biên (người)</label>
                  <input
                    type="number"
                    min={1}
                    value={form.targetHeadcount}
                    onChange={(e) => setForm({ ...form, targetHeadcount: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vị trí / Tòa nhà</label>
                  <input
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="VD: Tầng 2 - Nhà A"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chức năng nhiệm vụ</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Đang lưu...' : 'Tạo đơn vị'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

interface PositionsViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  positions: HrPosition[];
  positionHistory: PositionHistoryItem[];
  roster: HrRosterItem[];
  onRefresh: () => Promise<void>;
}

export const PositionsView: React.FC<PositionsViewProps> = ({
  role,
  permissions,
  positions,
  positionHistory,
  roster,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'positions', 'create');
  const canApprove = hasPerm(permissions, role, 'positions', 'approve');

  const [tab, setTab] = useState<'catalog' | 'history'>('catalog');
  const [isPosModalOpen, setIsPosModalOpen] = useState(false);
  const [isAppointModalOpen, setIsAppointModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [posForm, setPosForm] = useState({
    code: '',
    name: '',
    type: 'professional' as PositionType,
    defaultAllowance: '2500000',
    description: '',
  });

  const [appointForm, setAppointForm] = useState({
    employeeId: roster[0]?.id || '',
    positionId: positions[0]?.id || '',
    action: 'appointed' as 'appointed' | 'dismissed',
    effectiveDate: new Date().toISOString().slice(0, 10),
    decisionNo: '',
    note: '',
  });

  const handleCreatePosition = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/positions', {
        method: 'POST',
        body: JSON.stringify({
          code: posForm.code.trim(),
          name: posForm.name.trim(),
          type: posForm.type,
          defaultAllowance: Number(posForm.defaultAllowance) || 0,
          description: posForm.description.trim() || undefined,
        }),
      });
      setIsPosModalOpen(false);
      setPosForm({ code: '', name: '', type: 'professional', defaultAllowance: '2500000', description: '' });
      setSuccessMsg('Đã thêm chức vụ / chức danh chuyên môn mới.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo chức vụ.');
    } finally {
      setSaving(false);
    }
  };

  const handleAppoint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/positions/appoint', {
        method: 'POST',
        body: JSON.stringify(appointForm),
      });
      setIsAppointModalOpen(false);
      setSuccessMsg('Đã ban hành quyết định bổ nhiệm / miễn nhiệm chức vụ.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thực hiện bổ nhiệm.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Chức vụ, Chức danh & Quyết định Bổ nhiệm
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Chuẩn hóa ngạch chức danh y tế, định mức phụ cấp chức vụ và lịch sử bổ nhiệm / miễn nhiệm
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-blue-50 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('catalog')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                tab === 'catalog' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Danh mục chức vụ ({positions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('history')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                tab === 'history' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
              }`}
            >
              Lịch sử bổ nhiệm ({positionHistory.length})
            </button>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setIsPosModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm chức vụ
            </button>
          )}
          {canApprove && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setAppointForm((f) => ({
                  ...f,
                  employeeId: f.employeeId || roster[0]?.id || '',
                  positionId: f.positionId || positions[0]?.id || '',
                }));
                setIsAppointModalOpen(true);
              }}
              className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Award className="w-3.5 h-3.5" />
              Bổ nhiệm / Miễn nhiệm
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

      {tab === 'catalog' ? (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Mã CV</th>
                  <th className="py-3 px-4">Tên Chức vụ / Chức danh</th>
                  <th className="py-3 px-4">Nhóm</th>
                  <th className="py-3 px-4 text-right">Phụ cấp chuẩn</th>
                  <th className="py-3 px-4">Mô tả nhiệm vụ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {positions.map((pos) => (
                  <tr key={pos.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4 font-mono font-bold text-blue-800">{pos.code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{pos.name}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {pos.type === 'management' ? 'Chức vụ Quản lý' : 'Chức danh Chuyên môn'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                      {formatVND(pos.defaultAllowance)}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{pos.description || '—'}</td>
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
                  <th className="py-3 px-4">Số Quyết định</th>
                  <th className="py-3 px-4">Nhân sự</th>
                  <th className="py-3 px-4">Chức vụ</th>
                  <th className="py-3 px-4">Hình thức</th>
                  <th className="py-3 px-4">Ngày hiệu lực</th>
                  <th className="py-3 px-4">Người ký / Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {positionHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4 font-mono font-bold text-blue-800">{h.decisionNo || '—'}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{h.employeeName}</p>
                      <p className="text-[11px] text-slate-500">{h.department}</p>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800">{h.positionName}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-semibold ${
                          h.action === 'dismissed' ? 'text-red-700' : 'text-emerald-700'
                        }`}
                      >
                        {h.action === 'appointed'
                          ? 'Bổ nhiệm'
                          : h.action === 'dismissed'
                          ? 'Miễn nhiệm'
                          : 'Điều chuyển'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">
                      {formatDateOnly(h.effectiveDate)}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {h.createdBy}
                      {h.note ? ` · ${h.note}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Add Position */}
      {isPosModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Thêm Chức vụ / Chức danh</h3>
              <button type="button" onClick={() => setIsPosModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreatePosition} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mã chức vụ *</label>
                <input
                  required
                  value={posForm.code}
                  onChange={(e) => setPosForm({ ...posForm, code: e.target.value })}
                  placeholder="VD: CV-DDT"
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên chức vụ *</label>
                <input
                  required
                  value={posForm.name}
                  onChange={(e) => setPosForm({ ...posForm, name: e.target.value })}
                  placeholder="VD: Điều dưỡng trưởng khoa"
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nhóm</label>
                  <select
                    value={posForm.type}
                    onChange={(e) => setPosForm({ ...posForm, type: e.target.value as PositionType })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="management">Quản lý</option>
                    <option value="professional">Chuyên môn</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phụ cấp chuẩn (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={posForm.defaultAllowance}
                    onChange={(e) => setPosForm({ ...posForm, defaultAllowance: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả</label>
                <textarea
                  rows={2}
                  value={posForm.description}
                  onChange={(e) => setPosForm({ ...posForm, description: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPosModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang lưu...' : 'Lưu chức vụ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Appoint/Dismiss */}
      {isAppointModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Quyết định Bổ nhiệm / Miễn nhiệm</h3>
              <button type="button" onClick={() => setIsAppointModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAppoint} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Cán bộ nhân viên *</label>
                <select
                  required
                  value={appointForm.employeeId}
                  onChange={(e) => setAppointForm({ ...appointForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.empCode} · {r.fullName} ({r.department})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Chức vụ áp dụng *</label>
                <select
                  required
                  value={appointForm.positionId}
                  onChange={(e) => setAppointForm({ ...appointForm, positionId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatVND(p.defaultAllowance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hình thức</label>
                  <select
                    value={appointForm.action}
                    onChange={(e) =>
                      setAppointForm({ ...appointForm, action: e.target.value as 'appointed' | 'dismissed' })
                    }
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="appointed">Bổ nhiệm mới</option>
                    <option value="dismissed">Miễn nhiệm chức vụ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hiệu lực</label>
                  <input
                    type="date"
                    value={appointForm.effectiveDate}
                    onChange={(e) => setAppointForm({ ...appointForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Số Quyết định</label>
                <input
                  value={appointForm.decisionNo}
                  onChange={(e) => setAppointForm({ ...appointForm, decisionNo: e.target.value })}
                  placeholder="VD: QĐ-BN-2026/08"
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú quyết định</label>
                <textarea
                  rows={2}
                  value={appointForm.note}
                  onChange={(e) => setAppointForm({ ...appointForm, note: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsAppointModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang xử lý...' : 'Ban hành quyết định'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
