import React, { useMemo, useState } from 'react';
import { FilePlus2, FileText, Plus, Printer, Search, ShieldAlert, X } from 'lucide-react';
import { HospitalLogo } from '../HospitalLogo';
import { apiFetch } from '../../lib/api';
import {
  CONTRACT_LABELS,
  CONTRACT_STATUS_MAP,
  canRoleViewSalary,
  daysUntil,
  exportCsvUtf8,
  formatDateOnly,
  formatVND,
  generateCode,
  hasPerm,
} from '../../lib/format';
import type {
  ContractAppendix,
  ContractRecord,
  ContractStatus,
  ContractType,
  HrEmployee,
  HrRole,
  RolePermissionEntry,
  SystemConfig,
} from '../../types/hr';

interface ContractsViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  systemConfig?: SystemConfig | null;
  employees: HrEmployee[];
  contracts: ContractRecord[];
  appendices: ContractAppendix[];
  onRefresh: () => Promise<void>;
}

export const ContractsView: React.FC<ContractsViewProps> = ({
  role,
  permissions,
  systemConfig,
  employees,
  contracts,
  appendices,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'contracts', 'create');
  const canUpdate = hasPerm(permissions, role, 'contracts', 'update');
  const canExport = hasPerm(permissions, role, 'contracts', 'export');
  const canPrint = hasPerm(permissions, role, 'contracts', 'print');
  const canViewSalary = canRoleViewSalary(role, systemConfig?.showSalaryToHr ?? true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ContractStatus>('ALL');
  const [isNewOpen, setIsNewOpen] = useState(false);
  const [appendixTarget, setAppendixTarget] = useState<ContractRecord | null>(null);
  const [printTarget, setPrintTarget] = useState<ContractRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    employeeId: employees[0]?.id || '',
    contractNo: generateCode('HĐLĐ'),
    contractType: 'fixed_term' as ContractType,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '2027-12-31',
    agreedSalary: '18000000',
    positionAllowance: '3000000',
    notes: '',
  });

  const [appForm, setAppForm] = useState({
    appendixNo: generateCode('PLHĐ'),
    effectiveDate: new Date().toISOString().slice(0, 10),
    salaryDelta: '2000000',
    summary: '',
  });

  const expiringCount = useMemo(
    () =>
      contracts.filter(
        (c) => (c.status === 'active' || c.status === 'expiring_soon') && c.endDate && daysUntil(c.endDate) <= 60
      ).length,
    [contracts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contracts.filter((c) => {
      const matchSearch =
        !q ||
        c.contractNo.toLowerCase().includes(q) ||
        c.employeeName.toLowerCase().includes(q) ||
        c.empCode.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q);
      const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [contracts, search, statusFilter]);

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/contracts', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          endDate: form.contractType === 'permanent' ? undefined : form.endDate || undefined,
          agreedSalary: Number(form.agreedSalary) || 0,
          positionAllowance: Number(form.positionAllowance) || 0,
        }),
      });
      setIsNewOpen(false);
      setSuccessMsg('Đã ký kết / gia hạn Hợp đồng lao động mới.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo hợp đồng.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAppendix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appendixTarget) return;
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/contracts/${appendixTarget.id}/appendices`, {
        method: 'POST',
        body: JSON.stringify({
          appendixNo: appForm.appendixNo.trim(),
          effectiveDate: appForm.effectiveDate,
          salaryDelta: Number(appForm.salaryDelta) || 0,
          summary: appForm.summary.trim(),
        }),
      });
      setAppendixTarget(null);
      setSuccessMsg(`Đã bổ sung Phụ lục hợp đồng cho ${appendixTarget.contractNo}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thêm phụ lục.');
    } finally {
      setSaving(false);
    }
  };

  const handleTerminate = async (c: ContractRecord) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/contracts/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'terminated' }),
      });
      setSuccessMsg(`Đã thanh lý hợp đồng ${c.contractNo}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thanh lý hợp đồng.');
    }
  };

  const handleExport = () => {
    const headers = [
      'Số HĐ',
      'Mã NV',
      'Họ tên',
      'Khoa/Phòng',
      'Loại HĐ',
      'Ngày BĐ',
      'Ngày KT',
      ...(canViewSalary ? ['Lương thỏa thuận'] : []),
      'Trạng thái',
    ];
    exportCsvUtf8(
      'hop-dong-lao-dong-an-lao.csv',
      headers,
      filtered.map((c) => [
        c.contractNo,
        c.empCode,
        c.employeeName,
        c.department,
        CONTRACT_LABELS[c.contractType],
        c.startDate,
        c.endDate || 'Không xác định',
        ...(canViewSalary ? [c.agreedSalary] : []),
        CONTRACT_STATUS_MAP[c.status].label,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Hợp đồng Lao động & Phụ lục Điều chỉnh
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi hiệu lực hợp đồng, cảnh báo sắp hết hạn ({expiringCount} HĐ dưới 60 ngày) và lịch sử phụ lục
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={handleExport}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Xuất CSV
            </button>
          )}
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setForm((f) => ({
                  ...f,
                  employeeId: f.employeeId || employees[0]?.id || '',
                  contractNo: generateCode('HĐLĐ'),
                }));
                setIsNewOpen(true);
              }}
              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Ký / Gia hạn Hợp đồng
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

      <div className="bg-white rounded-xl border border-blue-100 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo số hợp đồng, tên nhân viên, khoa/phòng..."
            className="w-full pl-9 pr-3 py-2 border border-blue-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | ContractStatus)}
          className="px-3 py-2 border border-blue-200 rounded-lg text-xs bg-white"
        >
          <option value="ALL">Tất cả trạng thái ({contracts.length})</option>
          <option value="active">Đang hiệu lực</option>
          <option value="expiring_soon">Sắp hết hạn</option>
          <option value="expired">Đã hết hạn</option>
          <option value="terminated">Đã thanh lý</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                <th className="py-3 px-4">Số Hợp đồng</th>
                <th className="py-3 px-4">Nhân viên & Khoa</th>
                <th className="py-3 px-4">Loại Hợp đồng</th>
                <th className="py-3 px-4">Thời hạn</th>
                {canViewSalary && <th className="py-3 px-4 text-right">Lương thỏa thuận</th>}
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50 text-xs">
              {filtered.map((c) => {
                const cApps = appendices.filter((a) => a.contractId === c.id);
                const statusInfo = CONTRACT_STATUS_MAP[c.status];
                const remDays = c.endDate ? daysUntil(c.endDate) : null;
                return (
                  <tr key={c.id} className="hover:bg-blue-50/30 align-top">
                    <td className="py-3.5 px-4">
                      <p className="font-mono font-bold text-blue-800">{c.contractNo}</p>
                      {cApps.length > 0 && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{cApps.length} phụ lục kèm theo</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{c.employeeName}</p>
                      <p className="text-[11px] text-slate-500">
                        <span className="font-mono">{c.empCode}</span> · {c.department}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">{CONTRACT_LABELS[c.contractType]}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                      <p>
                        {formatDateOnly(c.startDate)} → {c.endDate ? formatDateOnly(c.endDate) : 'Vô thời hạn'}
                      </p>
                      {remDays !== null && remDays > 0 && remDays <= 60 && (
                        <p className="text-[11px] text-amber-700 font-semibold">Còn {remDays} ngày</p>
                      )}
                    </td>
                    {canViewSalary && (
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                        <p className="font-bold text-slate-900">{formatVND(c.agreedSalary)}</p>
                        <p className="text-[11px] text-slate-500">+ {formatVND(c.positionAllowance)} PC</p>
                      </td>
                    )}
                    <td className="py-3.5 px-4">
                      <span className={`font-semibold ${statusInfo.colorClass}`}>{statusInfo.label}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canPrint && (
                          <button
                            type="button"
                            onClick={() => setPrintTarget(c)}
                            className="px-2 py-1 rounded border border-blue-200 text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            In
                          </button>
                        )}
                        {canUpdate && c.status !== 'terminated' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setAppForm({
                                  appendixNo: generateCode('PLHĐ'),
                                  effectiveDate: new Date().toISOString().slice(0, 10),
                                  salaryDelta: '1500000',
                                  summary: '',
                                });
                                setAppendixTarget(c);
                              }}
                              className="px-2 py-1 rounded border border-blue-200 text-blue-800 hover:bg-blue-50 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <FilePlus2 className="w-3 h-3" />
                              Phụ lục
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTerminate(c)}
                              className="px-2 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 whitespace-nowrap cursor-pointer"
                            >
                              Thanh lý
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Appendices Summary */}
      {appendices.length > 0 && (
        <div className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-700" />
            Phụ lục Hợp đồng đã ban hành ({appendices.length})
          </h3>
          <div className="divide-y divide-blue-50 text-xs">
            {appendices.map((a) => {
              const parent = contracts.find((c) => c.id === a.contractId);
              return (
                <div key={a.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      <span className="font-mono text-blue-800">{a.appendixNo}</span> ·{' '}
                      {parent ? `${parent.contractNo} (${parent.employeeName})` : a.contractId}
                    </p>
                    <p className="text-slate-600 mt-0.5">{a.summary}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    {canViewSalary ? (
                      <p className="font-bold text-emerald-700">
                        {a.salaryDelta >= 0 ? '+' : ''}
                        {formatVND(a.salaryDelta)}
                      </p>
                    ) : (
                      <p className="font-sans text-slate-400">Đã ẩn theo phân quyền</p>
                    )}
                    <p className="text-[11px] text-slate-500">Hiệu lực: {formatDateOnly(a.effectiveDate)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal New Contract */}
      {isNewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-lg shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Ký kết / Gia hạn Hợp đồng Lao động</h3>
              <button type="button" onClick={() => setIsNewOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateContract} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự *</label>
                <select
                  required
                  value={form.employeeId}
                  onChange={(e) => {
                    const emp = employees.find((x) => x.id === e.target.value);
                    setForm({
                      ...form,
                      employeeId: e.target.value,
                      agreedSalary: emp ? String(emp.baseSalary) : form.agreedSalary,
                      positionAllowance: emp ? String(emp.allowance) : form.positionAllowance,
                    });
                  }}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.empCode} · {e.fullName} ({e.department})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số hợp đồng *</label>
                  <input
                    required
                    value={form.contractNo}
                    onChange={(e) => setForm({ ...form, contractNo: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Loại hợp đồng</label>
                  <select
                    value={form.contractType}
                    onChange={(e) => setForm({ ...form, contractType: e.target.value as ContractType })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="permanent">Không xác định thời hạn</option>
                    <option value="fixed_term">Hợp đồng có thời hạn</option>
                    <option value="probation">Thử việc / Tập sự</option>
                    <option value="collaborator">Chuyên gia / Cộng tác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hiệu lực</label>
                  <input
                    type="date"
                    required
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hết hạn</label>
                  <input
                    type="date"
                    disabled={form.contractType === 'permanent'}
                    value={form.endDate}
                    onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lương thỏa thuận (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    step={500000}
                    value={form.agreedSalary}
                    onChange={(e) => setForm({ ...form, agreedSalary: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phụ cấp chức vụ (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={form.positionAllowance}
                    onChange={(e) => setForm({ ...form, positionAllowance: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Ghi chú hợp đồng</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsNewOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang lưu...' : 'Ký & Lưu hợp đồng'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Add Appendix */}
      {appendixTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Phụ lục cho HĐ {appendixTarget.contractNo}</h3>
              <button type="button" onClick={() => setAppendixTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddAppendix} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số phụ lục *</label>
                  <input
                    required
                    value={appForm.appendixNo}
                    onChange={(e) => setAppForm({ ...appForm, appendixNo: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hiệu lực</label>
                  <input
                    type="date"
                    value={appForm.effectiveDate}
                    onChange={(e) => setAppForm({ ...appForm, effectiveDate: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Điều chỉnh lương (+/- VNĐ)</label>
                <input
                  type="number"
                  step={100000}
                  value={appForm.salaryDelta}
                  onChange={(e) => setAppForm({ ...appForm, salaryDelta: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nội dung điều chỉnh *</label>
                <textarea
                  required
                  rows={2}
                  value={appForm.summary}
                  onChange={(e) => setAppForm({ ...appForm, summary: e.target.value })}
                  placeholder="VD: Nâng bậc lương định kỳ theo quy chế bệnh viện..."
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAppendixTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Lưu phụ lục
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Contract Preview */}
      {printTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-2xl shadow-2xl overflow-hidden">
            <div className="no-print bg-blue-700 text-white px-6 py-3.5 flex items-center justify-between">
              <span className="font-display font-bold text-sm">Bản in Hợp đồng Lao động</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1 rounded bg-white text-blue-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  In ngay
                </button>
                <button type="button" onClick={() => setPrintTarget(null)} className="cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-8 space-y-4 text-sm text-slate-800">
              <div className="text-center space-y-1 border-b border-blue-100 pb-4">
                <div className="flex justify-center pb-1">
                  <HospitalLogo size={46} className="ring-1 ring-blue-200" />
                </div>
                <p className="text-xs font-bold uppercase text-blue-800">BỆNH VIỆN ĐA KHOA QUỐC TẾ AN LÃO</p>
                <h3 className="font-display font-bold text-lg text-slate-900">HỢP ĐỒNG LAO ĐỘNG</h3>
                <p className="font-mono text-xs text-slate-600">Số: {printTarget.contractNo}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <p><strong>Người lao động:</strong> {printTarget.employeeName}</p>
                <p><strong>Mã nhân viên:</strong> <span className="font-mono">{printTarget.empCode}</span></p>
                <p><strong>Khoa / Phòng công tác:</strong> {printTarget.department}</p>
                <p><strong>Loại hợp đồng:</strong> {CONTRACT_LABELS[printTarget.contractType]}</p>
                <p><strong>Ngày bắt đầu:</strong> {formatDateOnly(printTarget.startDate)}</p>
                <p><strong>Ngày kết thúc:</strong> {printTarget.endDate ? formatDateOnly(printTarget.endDate) : 'Không xác định thời hạn'}</p>
                {canViewSalary && (
                  <>
                    <p><strong>Mức lương cơ bản thỏa thuận:</strong> <span className="font-mono font-bold">{formatVND(printTarget.agreedSalary)}</span></p>
                    <p><strong>Phụ cấp chức vụ / trách nhiệm:</strong> <span className="font-mono font-bold">{formatVND(printTarget.positionAllowance)}</span></p>
                  </>
                )}
              </div>
              {printTarget.notes && (
                <p className="text-xs bg-blue-50/50 p-3 rounded-lg"><strong>Ghi chú:</strong> {printTarget.notes}</p>
              )}
              <div className="grid grid-cols-2 gap-8 pt-6 text-center text-xs">
                <div>
                  <p className="font-bold">ĐẠI DIỆN NGƯỜI LAO ĐỘNG</p>
                  <p className="text-slate-500 mt-10">{printTarget.employeeName}</p>
                </div>
                <div>
                  <p className="font-bold">GIÁM ĐỐC BỆNH VIỆN</p>
                  <p className="text-slate-500 mt-10">(Ký tên, đóng dấu)</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
