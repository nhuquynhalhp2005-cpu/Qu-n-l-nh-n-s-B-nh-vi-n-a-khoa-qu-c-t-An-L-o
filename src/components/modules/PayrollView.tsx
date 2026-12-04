import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FilePlus2,
  Lock,
  Plus,
  Printer,
  Settings,
  ShieldAlert,
  Wallet,
  X,
} from 'lucide-react';
import { HospitalLogo } from '../HospitalLogo';
import { apiFetch } from '../../lib/api';
import { canRoleViewSalary, formatVND, getPermScope, hasPerm, PAYROLL_STATUS_MAP } from '../../lib/format';
import type {
  DutyShift,
  HrEmployee,
  HrRole,
  PayrollAdjustment,
  PayrollFormulaConfig,
  PayrollRecord,
  PayrollStatus,
  RolePermissionEntry,
  SystemConfig,
} from '../../types/hr';

interface PayrollViewProps {
  role: HrRole;
  permissions: RolePermissionEntry[];
  employees: HrEmployee[];
  shifts: DutyShift[];
  payrolls: PayrollRecord[];
  payrollFormula: PayrollFormulaConfig | null;
  payrollAdjustments: PayrollAdjustment[];
  systemConfig?: SystemConfig | null;
  onRefresh: () => Promise<void>;
}

export const PayrollView: React.FC<PayrollViewProps> = ({
  role,
  permissions,
  employees,
  shifts,
  payrolls,
  payrollFormula,
  payrollAdjustments,
  systemConfig,
  onRefresh,
}) => {
  const scope = getPermScope(permissions, role, 'payroll');
  const canView = hasPerm(permissions, role, 'payroll', 'view');
  const canCreate = hasPerm(permissions, role, 'payroll', 'create');
  const canUpdate = hasPerm(permissions, role, 'payroll', 'update');
  const canApprove = hasPerm(permissions, role, 'payroll', 'approve');
  const canPrint = hasPerm(permissions, role, 'payroll', 'print');
  const canSeeSalaryNumbers = canRoleViewSalary(role, systemConfig?.showSalaryToHr !== false);

  const [activeTab, setActiveTab] = useState<'payrolls' | 'adjustments' | 'formula'>('payrolls');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [selectedSlip, setSelectedSlip] = useState<PayrollRecord | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Create payroll modal state
  const [targetMonth, setTargetMonth] = useState('2026-12');
  const [selectedEmpId, setSelectedEmpId] = useState(employees[0]?.id || '');
  const [respAllowance, setRespAllowance] = useState('1000000');
  const [bonus, setBonus] = useState('1500000');
  const [otherDeductions, setOtherDeductions] = useState('0');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  // Adjustment modal state
  const [adjTarget, setAdjTarget] = useState<PayrollRecord | null>(null);
  const [adjDelta, setAdjDelta] = useState('500000');
  const [adjReason, setAdjReason] = useState('');

  // Formula form
  const [formulaForm, setFormulaForm] = useState<PayrollFormulaConfig>(() => ({
    standardWorkDays: payrollFormula?.standardWorkDays ?? 26,
    overtimeWeekdayRate: payrollFormula?.overtimeWeekdayRate ?? 150,
    overtimeWeekendRate: payrollFormula?.overtimeWeekendRate ?? 200,
    overtimeHolidayRate: payrollFormula?.overtimeHolidayRate ?? 300,
    socialInsuranceRate: payrollFormula?.socialInsuranceRate ?? 8,
    healthInsuranceRate: payrollFormula?.healthInsuranceRate ?? 1.5,
    unemploymentInsuranceRate: payrollFormula?.unemploymentInsuranceRate ?? 1,
    baseCoefficientUnit: payrollFormula?.baseCoefficientUnit ?? 2340000,
  }));

  const availableMonths = useMemo(() => {
    const set = new Set<string>(payrolls.map((p) => p.month));
    return Array.from(set).sort().reverse();
  }, [payrolls]);

  const filtered = useMemo(() => {
    return payrolls.filter((p) => (monthFilter === 'ALL' ? true : p.month === monthFilter));
  }, [payrolls, monthFilter]);

  const totalNet = useMemo(
    () => filtered.reduce((sum, p) => sum + (p.netSalary || 0), 0),
    [filtered]
  );

  const computedPreview = useMemo(() => {
    const emp = employees.find((e) => e.id === selectedEmpId);
    if (!emp) return null;
    const empShifts = shifts.filter(
      (s) => s.employeeId === emp.id && s.shiftDate.startsWith(targetMonth) && s.status !== 'absent'
    );
    const dutyShiftCount = empShifts.length;
    const dutyAllowance = empShifts.reduce((sum, s) => sum + (s.allowanceAmount || 0), 0);
    const insPct =
      (formulaForm.socialInsuranceRate +
        formulaForm.healthInsuranceRate +
        formulaForm.unemploymentInsuranceRate) /
      100;
    const estInsurance = Math.round(emp.baseSalary * insPct);
    const respNum = Math.max(0, Number(respAllowance) || 0);
    const bonusNum = Math.max(0, Number(bonus) || 0);
    const otherDedNum = Math.max(0, Number(otherDeductions) || 0);
    const netSalary = Math.max(
      0,
      emp.baseSalary + emp.allowance + respNum + dutyAllowance + bonusNum - estInsurance - otherDedNum
    );
    return {
      emp,
      dutyShiftCount,
      dutyAllowance,
      estInsurance,
      respNum,
      bonusNum,
      otherDedNum,
      netSalary,
    };
  }, [employees, shifts, selectedEmpId, targetMonth, respAllowance, bonus, otherDeductions, formulaForm]);

  const handleCreatePayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!computedPreview) {
      setFormError('Vui lòng chọn nhân sự hợp lệ.');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/payrolls', {
        method: 'POST',
        body: JSON.stringify({
          month: targetMonth,
          employeeId: computedPreview.emp.id,
          responsibilityAllowance: computedPreview.respNum,
          bonus: computedPreview.bonusNum,
          otherDeductions: computedPreview.otherDedNum,
        }),
      });
      await onRefresh();
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể tạo bảng lương.');
    } finally {
      setSaving(false);
    }
  };

  const handleAdvanceStatus = async (rec: PayrollRecord, nextStatus: PayrollStatus) => {
    setFormError(null);
    try {
      await apiFetch(`/api/payrolls/${rec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái bảng lương.');
    }
  };

  const handleSaveFormula = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/payroll-formula', {
        method: 'PATCH',
        body: JSON.stringify(formulaForm),
      });
      await onRefresh();
      setActionMsg('Đã lưu cấu hình công thức tính lương & tỷ lệ bảo hiểm động.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lỗi lưu công thức lương.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjTarget || !adjReason.trim()) return;
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch('/api/payroll-adjustments', {
        method: 'POST',
        body: JSON.stringify({
          payrollId: adjTarget.id,
          deltaAmount: Number(adjDelta) || 0,
          reason: adjReason.trim(),
        }),
      });
      await onRefresh();
      setAdjTarget(null);
      setAdjReason('');
      setActiveTab('adjustments');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể lập phiếu điều chỉnh.');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewAdjustment = async (id: string, status: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/payroll-adjustments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể duyệt điều chỉnh lương.');
    }
  };

  const handlePrintPayslip = (rec: PayrollRecord) => {
    setSelectedSlip(rec);
    setTimeout(() => window.print(), 120);
  };

  if (!canView) {
    return (
      <div className="bg-white rounded-xl border border-blue-100 p-8 text-center">
        <Wallet className="w-8 h-8 text-blue-700 mx-auto mb-2" />
        <h3 className="font-display font-bold text-slate-900">Phân quyền Bảng lương (403)</h3>
        <p className="text-sm text-slate-600 mt-1">
          Dữ liệu tiền lương chỉ mở cho Kế toán Tiền lương, Trưởng phòng Nhân sự, Ban Giám đốc và Phiếu lương cá nhân của từng nhân viên.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {scope === 'self' ? 'Phiếu lương Cá nhân của tôi' : 'Tiền lương, Phụ cấp & Công thức Động'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {scope === 'self'
              ? 'Xem chi tiết thu nhập hàng tháng, phụ cấp ca trực, khấu trừ bảo hiểm và in phiếu lương.'
              : 'Tính lương tự động từ bảng công đã chốt và ca trực 24/24; duyệt đa cấp và bảo vệ sổ lương đã khóa.'}
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedEmpId(employees[0]?.id || '');
              setFormError(null);
              setIsModalOpen(true);
            }}
            className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Tính &amp; Lập phiếu lương
          </button>
        )}
      </div>

      {actionMsg && (
        <div className="no-print p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs flex items-center justify-between">
          <span>{actionMsg}</span>
          <button type="button" onClick={() => setActionMsg(null)} className="font-semibold cursor-pointer">
            Đóng
          </button>
        </div>
      )}

      {formError && (
        <div className="no-print p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {/* Tabs (hidden if self scope only) */}
      {scope !== 'self' && (
        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('payrolls')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'payrolls'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            Bảng lương tháng ({payrolls.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('adjustments')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              activeTab === 'adjustments'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            Điều chỉnh sau khóa sổ ({payrollAdjustments.length})
          </button>
          {canUpdate && (
            <button
              type="button"
              onClick={() => setActiveTab('formula')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'formula'
                  ? 'bg-blue-700 text-white'
                  : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Cấu hình Công thức Lương
            </button>
          )}
        </div>
      )}

      {activeTab === 'payrolls' && (
        <>
          <div className="no-print bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-slate-600">Kỳ lương:</span>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
              >
                <option value="ALL">Tất cả kỳ lương</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    Tháng {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500">Tổng thực lĩnh trong danh sách: </span>
              <span className="font-display text-lg font-bold text-blue-800 font-mono tabular-nums">
                {canSeeSalaryNumbers ? formatVND(totalNet) : 'Đã ẩn theo phân quyền'}
              </span>
            </div>
          </div>

          <div className="no-print bg-white rounded-xl border border-blue-100 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] uppercase tracking-wider text-blue-900 font-semibold">
                    <th className="py-3 px-4">Kỳ / Mã phiếu</th>
                    <th className="py-3 px-4">Cán bộ Y tế</th>
                    <th className="py-3 px-4 text-right">Công / Lương CB</th>
                    <th className="py-3 px-4 text-right">PC CV &amp; Trực / OT</th>
                    <th className="py-3 px-4 text-right">Thưởng / Khấu trừ</th>
                    <th className="py-3 px-4 text-right">Thực lĩnh</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 text-sm">
                  {filtered.map((rec) => {
                    const st = PAYROLL_STATUS_MAP[rec.status];
                    return (
                      <tr key={rec.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-3.5 px-4 font-mono tabular-nums">
                          <p className="font-semibold text-blue-800">{rec.month}</p>
                          <p className="text-xs text-slate-500">{rec.payrollCode}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">{rec.employeeName}</p>
                          <p className="text-xs text-slate-500">
                            {rec.empCode} · {rec.department}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                          <p className="font-semibold text-slate-800">
                            {canSeeSalaryNumbers ? formatVND(rec.baseSalary) : 'Đã ẩn'}
                          </p>
                          <p className="text-slate-500">
                            {rec.actualWorkDays}/{rec.standardDays} ngày công
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                          <p className="font-semibold text-slate-800">
                            {canSeeSalaryNumbers
                              ? formatVND(rec.positionAllowance + rec.responsibilityAllowance + rec.dutyAllowance + rec.otAmount)
                              : 'Đã ẩn'}
                          </p>
                          <p className="text-slate-500">
                            {rec.dutyShiftCount} ca trực · {rec.otHours}g OT
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs">
                          {canSeeSalaryNumbers ? (
                            <>
                              <p className="text-emerald-700">+{formatVND(rec.bonus)}</p>
                              <p className="text-red-600">-{formatVND(rec.deductions)}</p>
                            </>
                          ) : (
                            <p className="text-slate-400">Đã ẩn</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {canSeeSalaryNumbers ? formatVND(rec.netSalary) : (
                            <span className="text-xs font-sans font-normal text-slate-400">Đã ẩn theo phân quyền</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold">
                          <span className={st.colorClass}>{st.label}</span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {canUpdate && rec.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => void handleAdvanceStatus(rec, 'pending_hr')}
                                className="px-2.5 py-1 rounded-md bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Trình HR
                              </button>
                            )}
                            {canApprove && rec.status === 'pending_hr' && role === 'hr_manager' && (
                              <button
                                type="button"
                                onClick={() => void handleAdvanceStatus(rec, 'pending_director')}
                                className="px-2.5 py-1 rounded-md bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Trình Giám đốc
                              </button>
                            )}
                            {canApprove &&
                              (rec.status === 'pending_director' ||
                                (rec.status === 'pending_hr' && role === 'director')) && (
                                <button
                                  type="button"
                                  onClick={() => void handleAdvanceStatus(rec, 'approved')}
                                  className="px-2.5 py-1 rounded-md bg-emerald-600 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Duyệt bảng lương
                                </button>
                              )}
                            {canApprove && rec.status === 'approved' && (
                              <button
                                type="button"
                                onClick={() => void handleAdvanceStatus(rec, 'locked')}
                                className="px-2.5 py-1 rounded-md bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Lock className="w-3 h-3" />
                                Khóa sổ
                              </button>
                            )}
                            {role === 'accountant' && (rec.status === 'approved' || rec.status === 'locked') && (
                              <button
                                type="button"
                                onClick={() => void handleAdvanceStatus(rec, 'paid')}
                                className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Xác nhận chi trả
                              </button>
                            )}
                            {canCreate && rec.status === 'locked' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAdjTarget(rec);
                                  setAdjDelta('500000');
                                  setAdjReason('');
                                }}
                                className="px-2.5 py-1 rounded-md border border-amber-200 text-amber-800 hover:bg-amber-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <FilePlus2 className="w-3 h-3" />
                                Điều chỉnh
                              </button>
                            )}
                            {(canPrint || scope === 'self') && (
                              <button
                                type="button"
                                onClick={() => handlePrintPayslip(rec)}
                                className="px-2.5 py-1 rounded-md border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                In phiếu
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                        Chưa có dữ liệu bảng lương trong kỳ đã chọn.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'adjustments' && scope !== 'self' && (
        <div className="no-print space-y-3">
          {payrollAdjustments.map((adj) => (
            <div
              key={adj.id}
              className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {adj.employeeName}{' '}
                  <span className="font-mono text-xs text-slate-500">
                    · {adj.adjustmentCode} (BL: {adj.payrollCode})
                  </span>
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Khoản chênh lệch:{' '}
                  <strong className="font-mono text-blue-800">
                    {adj.deltaAmount >= 0 ? '+' : ''}
                    {formatVND(adj.deltaAmount)}
                  </strong>{' '}
                  · Lý do: {adj.reason}
                </p>
                <p className="text-xs text-slate-400 mt-0.5">Người lập: {adj.requestedBy}</p>
              </div>
              <div className="flex items-center gap-2">
                {adj.status === 'pending_director' && canApprove ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReviewAdjustment(adj.id, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Duyệt điều chỉnh
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewAdjustment(adj.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-semibold text-slate-600">
                    {adj.status === 'approved'
                      ? `Đã duyệt (${adj.approvedBy || ''})`
                      : adj.status === 'rejected'
                      ? 'Đã từ chối'
                      : 'Chờ Giám đốc / HR duyệt'}
                  </span>
                )}
              </div>
            </div>
          ))}
          {payrollAdjustments.length === 0 && (
            <div className="bg-white rounded-xl border border-blue-100 p-8 text-center text-sm text-slate-500">
              Chưa có phiếu điều chỉnh lương sau khóa sổ nào.
            </div>
          )}
        </div>
      )}

      {activeTab === 'formula' && canUpdate && (
        <form
          onSubmit={handleSaveFormula}
          className="no-print bg-white rounded-xl border border-blue-100 p-6 shadow-xs space-y-4 max-w-3xl"
        >
          <h3 className="font-display font-bold text-base text-slate-900">
            Cấu hình Công thức Tính lương &amp; Tỷ lệ Bảo hiểm Động
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày công chuẩn / tháng</label>
              <input
                type="number"
                min={1}
                max={31}
                value={formulaForm.standardWorkDays}
                onChange={(e) => setFormulaForm({ ...formulaForm, standardWorkDays: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">OT Ngày thường (%)</label>
              <input
                type="number"
                min={100}
                value={formulaForm.overtimeWeekdayRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, overtimeWeekdayRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">OT Cuối tuần (%)</label>
              <input
                type="number"
                min={100}
                value={formulaForm.overtimeWeekendRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, overtimeWeekendRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">OT Ngày lễ (%)</label>
              <input
                type="number"
                min={100}
                value={formulaForm.overtimeHolidayRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, overtimeHolidayRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">BHXH NLĐ (%)</label>
              <input
                type="number"
                step={0.5}
                value={formulaForm.socialInsuranceRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, socialInsuranceRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">BHYT NLĐ (%)</label>
              <input
                type="number"
                step={0.5}
                value={formulaForm.healthInsuranceRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, healthInsuranceRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">BHTN NLĐ (%)</label>
              <input
                type="number"
                step={0.5}
                value={formulaForm.unemploymentInsuranceRate}
                onChange={(e) => setFormulaForm({ ...formulaForm, unemploymentInsuranceRate: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lương cơ sở (VNĐ)</label>
              <input
                type="number"
                step={10000}
                value={formulaForm.baseCoefficientUnit}
                onChange={(e) => setFormulaForm({ ...formulaForm, baseCoefficientUnit: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
              />
            </div>
          </div>
          <div className="pt-3 border-t border-blue-100 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
            >
              {saving ? 'Đang lưu...' : 'Lưu công thức tính lương'}
            </button>
          </div>
        </form>
      )}

      {/* Printable Payslip */}
      {selectedSlip && (
        <div className="print-only p-8 bg-white text-slate-900">
          <div className="border-b-2 border-blue-800 pb-4 mb-6 flex justify-between items-start gap-4">
            <div className="flex items-center gap-3">
              <HospitalLogo size={46} className="ring-1 ring-blue-200" />
              <div>
                <h1 className="text-xl font-bold uppercase text-blue-900">
                  Bệnh viện Đa khoa Quốc tế An Lão
                </h1>
                <p className="text-xs text-slate-600">Phòng Tài chính Kế toán &amp; Tổ chức Nhân sự</p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-lg font-bold uppercase">Phiếu Lương Cán bộ Y tế</p>
              <p className="text-xs font-mono">
                Kỳ: {selectedSlip.month} · Mã: {selectedSlip.payrollCode}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm mb-6">
            <p>
              <span className="text-slate-500">Họ và tên:</span> <strong>{selectedSlip.employeeName}</strong>
            </p>
            <p>
              <span className="text-slate-500">Mã nhân viên:</span>{' '}
              <strong className="font-mono">{selectedSlip.empCode}</strong>
            </p>
            <p>
              <span className="text-slate-500">Khoa / Phòng:</span> {selectedSlip.department}
            </p>
            <p>
              <span className="text-slate-500">Ngày công thực tế:</span>{' '}
              <span className="font-mono">{selectedSlip.actualWorkDays} / {selectedSlip.standardDays} ngày</span>
            </p>
          </div>
          <table className="w-full border border-slate-300 text-sm mb-6">
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="p-2.5">Lương cơ bản theo ngày công</td>
                <td className="p-2.5 text-right font-mono">{formatVND(selectedSlip.baseSalary)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="p-2.5">Phụ cấp chức vụ &amp; Trách nhiệm</td>
                <td className="p-2.5 text-right font-mono">
                  {formatVND(selectedSlip.positionAllowance + selectedSlip.responsibilityAllowance)}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="p-2.5">Phụ cấp trực 24/24 ({selectedSlip.dutyShiftCount} ca) &amp; OT ({selectedSlip.otHours}g)</td>
                <td className="p-2.5 text-right font-mono">
                  {formatVND(selectedSlip.dutyAllowance + selectedSlip.otAmount)}
                </td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="p-2.5">Thưởng hoàn thành chuyên môn &amp; KPI</td>
                <td className="p-2.5 text-right font-mono">{formatVND(selectedSlip.bonus)}</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="p-2.5">Khấu trừ BHXH, BHYT, BHTN &amp; khác</td>
                <td className="p-2.5 text-right font-mono text-red-700">
                  -{formatVND(selectedSlip.deductions)}
                </td>
              </tr>
              <tr className="bg-blue-50 font-bold">
                <td className="p-3">TỔNG THỰC LĨNH</td>
                <td className="p-3 text-right font-mono text-base text-blue-900">
                  {formatVND(selectedSlip.netSalary)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {/* Create Payroll Modal */}
      {isModalOpen && canCreate && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Tính &amp; Tạo Phiếu lương Tháng</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreatePayroll} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kỳ lương *</label>
                  <input
                    type="month"
                    required
                    value={targetMonth}
                    onChange={(e) => setTargetMonth(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cán bộ Y tế *</label>
                  <select
                    value={selectedEmpId}
                    onChange={(e) => setSelectedEmpId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.empCode} – {emp.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PC Trách nhiệm</label>
                  <input
                    type="number"
                    min={0}
                    value={respAllowance}
                    onChange={(e) => setRespAllowance(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Thưởng KPI</label>
                  <input
                    type="number"
                    min={0}
                    value={bonus}
                    onChange={(e) => setBonus(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khấu trừ khác</label>
                  <input
                    type="number"
                    min={0}
                    value={otherDeductions}
                    onChange={(e) => setOtherDeductions(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                  />
                </div>
              </div>

              {computedPreview && (
                <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-100 text-xs space-y-1.5">
                  <p className="font-semibold text-blue-900">Tổng hợp dự kiến theo công thức động:</p>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Lương CB + PC Chức vụ:</span>
                    <span className="font-mono font-semibold">
                      {formatVND(computedPreview.emp.baseSalary + computedPreview.emp.allowance)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Ca trực ({computedPreview.dutyShiftCount} ca):</span>
                    <span className="font-mono font-semibold">+{formatVND(computedPreview.dutyAllowance)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">BHXH/BHYT/BHTN tự động:</span>
                    <span className="font-mono text-red-700">-{formatVND(computedPreview.estInsurance)}</span>
                  </div>
                  <div className="flex justify-between border-t border-blue-200 pt-1.5 text-sm font-bold text-blue-900">
                    <span>Thực lĩnh dự kiến:</span>
                    <span className="font-mono">{formatVND(computedPreview.netSalary)}</span>
                  </div>
                </div>
              )}

              <div className="pt-3 flex justify-end gap-2 border-t border-blue-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang tạo...' : 'Lưu phiếu lương'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Locked Payroll Adjustment Modal */}
      {adjTarget && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Lập Phiếu Điều chỉnh Sau Khóa Sổ</h3>
              <button
                type="button"
                onClick={() => setAdjTarget(null)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateAdjustment} className="p-6 space-y-4">
              <p className="text-xs text-slate-600">
                Bảng lương <strong>{adjTarget.payrollCode}</strong> ({adjTarget.employeeName}) đã khóa sổ. Nhập khoản truy lĩnh (+) hoặc truy thu (-).
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Số tiền chênh lệch (VNĐ) *</label>
                <input
                  type="number"
                  required
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do điều chỉnh *</label>
                <textarea
                  rows={2}
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAdjTarget(null)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Trình Giám đốc duyệt
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
