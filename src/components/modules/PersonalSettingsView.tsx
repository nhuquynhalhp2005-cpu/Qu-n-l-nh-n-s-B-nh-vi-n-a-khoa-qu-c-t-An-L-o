import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarOff,
  FileText,
  KeyRound,
  Save,
  Send,
  ShieldAlert,
  UserCircle2,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  canRoleViewSalary,
  CONTRACT_LABELS,
  CONTRACT_STATUS_MAP,
  formatDateOnly,
  formatVND,
  HR_ROLE_LABELS,
} from '../../lib/format';
import type {
  ContractRecord,
  EvaluationRecord,
  HrAccount,
  HrEmployee,
  LeaveBalance,
  ProfileChangeRequest,
  SystemConfig,
} from '../../types/hr';

interface PersonalSettingsViewProps {
  currentUser: HrAccount;
  employees: HrEmployee[];
  contracts: ContractRecord[];
  leaveBalances: LeaveBalance[];
  evaluations: EvaluationRecord[];
  profileChangeRequests: ProfileChangeRequest[];
  systemConfig: SystemConfig | null;
  onOpenChangePassword: () => void;
  onRefresh: () => Promise<void>;
}

export const PersonalSettingsView: React.FC<PersonalSettingsViewProps> = ({
  currentUser,
  employees,
  contracts,
  leaveBalances,
  evaluations,
  profileChangeRequests,
  systemConfig,
  onOpenChangePassword,
  onRefresh,
}) => {
  const myEmp = useMemo(
    () => employees.find((e) => e.id === currentUser.employeeId) || null,
    [employees, currentUser.employeeId]
  );

  const myBalance = useMemo(
    () => leaveBalances.find((b) => b.employeeId === currentUser.employeeId) || null,
    [leaveBalances, currentUser.employeeId]
  );

  const myContracts = useMemo(
    () => contracts.filter((c) => c.employeeId === currentUser.employeeId),
    [contracts, currentUser.employeeId]
  );

  const myEvals = useMemo(
    () => evaluations.filter((ev) => ev.employeeId === currentUser.employeeId),
    [evaluations, currentUser.employeeId]
  );

  const myRequests = useMemo(
    () => profileChangeRequests.filter((r) => r.employeeId === currentUser.employeeId),
    [profileChangeRequests, currentUser.employeeId]
  );

  const [phone, setPhone] = useState(myEmp?.phone || '');
  const [address, setAddress] = useState(myEmp?.address || '');
  const [emergencyContactName, setEmergencyContactName] = useState(myEmp?.emergencyContactName || '');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(myEmp?.emergencyContactPhone || '');

  useEffect(() => {
    setPhone(myEmp?.phone || '');
    setAddress(myEmp?.address || '');
    setEmergencyContactName(myEmp?.emergencyContactName || '');
    setEmergencyContactPhone(myEmp?.emergencyContactPhone || '');
  }, [myEmp?.id, myEmp?.phone, myEmp?.address, myEmp?.emergencyContactName, myEmp?.emergencyContactPhone]);

  const [fieldLabel, setFieldLabel] = useState('Bằng cấp chuyên môn / CCHN');
  const [newValue, setNewValue] = useState('');
  const [reason, setReason] = useState('');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const allowSelfEdit = systemConfig?.allowEmployeeSelfEditPhoneAddress ?? true;

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myEmp) return;
    if (!/^0\d{9}$/.test(phone.trim())) {
      setErrorMsg('Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).');
      return;
    }
    if (emergencyContactPhone.trim() && !/^0\d{9}$/.test(emergencyContactPhone.trim())) {
      setErrorMsg('SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/employees/${myEmp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          phone: phone.trim(),
          address: address.trim(),
          emergencyContactName: emergencyContactName.trim(),
          emergencyContactPhone: emergencyContactPhone.trim(),
        }),
      });
      setSuccessMsg('Đã cập nhật thông tin liên hệ cá nhân.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật thông tin.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitProfileRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/profile-change-requests', {
        method: 'POST',
        body: JSON.stringify({ fieldLabel, newValue, reason }),
      });
      setNewValue('');
      setReason('');
      setSuccessMsg('Đã gửi yêu cầu cập nhật hồ sơ đến Phòng Tổ chức Nhân sự.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi yêu cầu.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-blue-700 text-white flex items-center justify-center font-display font-bold text-lg">
            {currentUser.fullName.split(' ').slice(-1)[0]?.[0] || 'U'}
          </div>
          <div>
            <h2 className="font-display font-bold text-lg text-slate-900">{currentUser.fullName}</h2>
            <p className="text-xs text-blue-700 font-semibold">
              {HR_ROLE_LABELS[currentUser.role]} · {currentUser.username} ({currentUser.email})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenChangePassword}
          className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <KeyRound className="w-4 h-4" />
          Đổi mật khẩu cá nhân
        </button>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Personal Info & Self Edit */}
        <div className="bg-white rounded-xl border border-blue-100 p-6 space-y-4">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <UserCircle2 className="w-4 h-4 text-blue-700" />
            Thông tin Hồ sơ Nhân sự & Liên hệ
          </h3>
          {myEmp ? (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs bg-blue-50/40 p-3.5 rounded-lg">
                <div>
                  <span className="text-slate-500">Mã NV:</span>{' '}
                  <strong className="font-mono text-blue-800">{myEmp.empCode}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Khoa/Phòng:</span>{' '}
                  <strong>{myEmp.department}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Chức danh:</span> <strong>{myEmp.title}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Ngày vào viện:</span>{' '}
                  <strong className="font-mono">{formatDateOnly(myEmp.joinDate)}</strong>
                </div>
              </div>

              {allowSelfEdit && (
                <form onSubmit={handleSaveContact} className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Số điện thoại</label>
                      <input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full px-3 py-2 border border-blue-200 rounded-lg font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">SĐT người thân khẩn cấp</label>
                      <input
                        value={emergencyContactPhone}
                        onChange={(e) => setEmergencyContactPhone(e.target.value)}
                        className="w-full px-3 py-2 border border-blue-200 rounded-lg font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Người liên hệ khẩn cấp</label>
                    <input
                      value={emergencyContactName}
                      onChange={(e) => setEmergencyContactName(e.target.value)}
                      className="w-full px-3 py-2 border border-blue-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Địa chỉ hiện tại</label>
                    <input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full px-3 py-2 border border-blue-200 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-blue-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Lưu thông tin liên hệ
                  </button>
                </form>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500">
              Tài khoản quản trị/nghiệp vụ này chưa gắn mã hồ sơ nhân viên cá nhân hoặc không thuộc phạm vi xem hồ sơ.
            </p>
          )}
        </div>

        {/* Restricted Profile Change Request */}
        <div className="bg-white rounded-xl border border-blue-100 p-6 space-y-4">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <Send className="w-4 h-4 text-blue-700" />
            Gửi yêu cầu điều chỉnh thông tin hồ sơ (qua Phòng NS)
          </h3>
          {currentUser.employeeId ? (
            <form onSubmit={handleSubmitProfileRequest} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Trường thông tin cần chỉnh</label>
                <select
                  value={fieldLabel}
                  onChange={(e) => setFieldLabel(e.target.value)}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg bg-white"
                >
                  <option value="Bằng cấp chuyên môn / CCHN">Bằng cấp chuyên môn / CCHN</option>
                  <option value="Số CCCD / Giấy tờ tùy thân">Số CCCD / Giấy tờ tùy thân</option>
                  <option value="Thông tin người phụ thuộc giảm trừ gia cảnh">Người phụ thuộc giảm trừ gia cảnh</option>
                  <option value="Tài khoản ngân hàng nhận lương">Tài khoản ngân hàng nhận lương</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Giá trị cập nhật mới *</label>
                <input
                  required
                  value={newValue}
                  onChange={(e) => setNewValue(e.target.value)}
                  placeholder="Nhập thông tin mới chính xác..."
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Lý do / Minh chứng kèm theo *</label>
                <textarea
                  required
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                Gửi Phòng Nhân sự phê duyệt
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-500">Chỉ áp dụng cho tài khoản đã liên kết mã nhân viên.</p>
          )}

          {myRequests.length > 0 && (
            <div className="pt-3 border-t border-blue-50 space-y-2 text-xs">
              <p className="font-semibold text-slate-700">Lịch sử yêu cầu đã gửi:</p>
              {myRequests.map((req) => (
                <div key={req.id} className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-lg">
                  <span>
                    <strong className="font-mono text-blue-800">{req.requestCode}</strong> · {req.fieldLabel}: {req.newValue}
                  </span>
                  <span
                    className={`font-semibold ${
                      req.status === 'approved'
                        ? 'text-emerald-700'
                        : req.status === 'rejected'
                        ? 'text-red-700'
                        : 'text-amber-700'
                    }`}
                  >
                    {req.status === 'approved' ? 'Đã duyệt' : req.status === 'rejected' ? 'Từ chối' : 'Chờ NS'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Personal Leave Balance, Contracts, Evaluations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <CalendarOff className="w-4 h-4 text-blue-700" />
            Quỹ Phép Năm & Nghỉ Bù
          </h3>
          {myBalance ? (
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Phép năm tiêu chuẩn:</span>
                <span className="font-mono font-bold">{myBalance.entitledDays} ngày</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Đã sử dụng:</span>
                <span className="font-mono font-bold text-amber-700">{myBalance.usedDays} ngày</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Phép năm còn lại:</span>
                <span className="font-mono font-bold text-emerald-700">
                  {myBalance.entitledDays - myBalance.usedDays} ngày
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Quỹ nghỉ bù trực đêm:</span>
                <span className="font-mono font-bold text-blue-700">{myBalance.compensatoryDays} ngày</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">Chưa có dữ liệu quỹ phép.</p>
          )}
        </div>

        <div className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-700" />
            Hợp đồng Lao động của tôi
          </h3>
          {myContracts.length === 0 ? (
            <p className="text-xs text-slate-500">Chưa có dữ liệu hợp đồng cá nhân.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {myContracts.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-blue-50/40">
                  <p className="font-mono font-bold text-blue-800">{c.contractNo}</p>
                  <p className="text-slate-700">{CONTRACT_LABELS[c.contractType]}</p>
                  <p className="font-mono text-slate-600">
                    Lương HĐ:{' '}
                    {canRoleViewSalary(currentUser.role, systemConfig?.showSalaryToHr ?? true)
                      ? formatVND(c.agreedSalary)
                      : 'Đã ẩn theo phân quyền'}
                  </p>
                  <p className={`font-semibold ${CONTRACT_STATUS_MAP[c.status].colorClass}`}>
                    {CONTRACT_STATUS_MAP[c.status].label}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-blue-100 p-5 space-y-3">
          <h3 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-700" />
            Thông tin Phê duyệt &amp; Trạng thái Tài khoản
          </h3>
          {myEvals.length > 0 ? (
            <div className="space-y-2 text-xs">
              {myEvals.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg bg-blue-50/40">
                  <div className="flex justify-between font-bold">
                    <span className="font-mono text-blue-800">{ev.period}</span>
                    <span className="text-emerald-700">
                      {ev.score}/100 (Loại {ev.grade})
                    </span>
                  </div>
                  <p className="text-slate-700 mt-1">{ev.strengths}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2 text-xs text-slate-600">
              <p>
                Trạng thái công tác:{' '}
                <strong className="text-emerald-700">{myEmp ? 'Đang công tác' : 'Đã xác thực'}</strong>
              </p>
              <p>Đơn vị: <strong className="text-slate-800">{myEmp?.department || currentUser.department}</strong></p>
              <p>Chức danh: <strong className="text-slate-800">{myEmp?.title || HR_ROLE_LABELS[currentUser.role]}</strong></p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
