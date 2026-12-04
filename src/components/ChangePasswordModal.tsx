import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, LogOut, ShieldAlert, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { HR_ROLE_LABELS } from '../lib/format';
import type { HrAccount, RolePermissionEntry } from '../types/hr';
import { HospitalLogo } from './HospitalLogo';

interface ChangePasswordModalProps {
  user: HrAccount;
  forced?: boolean;
  onSuccess: (updatedUser: HrAccount, rolePermissions?: RolePermissionEntry[]) => void;
  onClose?: () => void;
  onLogout?: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  user,
  forced = false,
  onSuccess,
  onClose,
  onLogout,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.trim().length < 8) {
      setErrorMsg('Mật khẩu mới phải có tối thiểu 8 ký tự.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không trùng khớp.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: HrAccount; rolePermissions?: RolePermissionEntry[] }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword,
            newPassword: newPassword.trim(),
          }),
        }
      );
      onSuccess(res.user, res.rolePermissions);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đổi mật khẩu.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={
        forced
          ? 'min-h-screen bg-[#F4F8FE] flex items-center justify-center p-4'
          : 'fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4'
      }
    >
      <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
        <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {forced ? <HospitalLogo size={32} className="ring-1 ring-white/40" /> : <KeyRound className="w-5 h-5" />}
            <h3 className="font-display font-bold text-base">
              {forced ? 'Đổi mật khẩu lần đầu đăng nhập' : 'Đổi mật khẩu tài khoản'}
            </h3>
          </div>
          {!forced && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-xs text-slate-700 space-y-0.5">
            <p className="font-semibold text-blue-900">{user.fullName}</p>
            <p>
              {user.username} · {HR_ROLE_LABELS[user.role]}
            </p>
            {forced && (
              <p className="text-blue-800 pt-1">
                Vì lý do bảo mật, bạn cần đổi mật khẩu tạm do Quản trị viên cấp trước khi truy cập dữ liệu bệnh viện.
              </p>
            )}
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                Mật khẩu hiện tại (hoặc mật khẩu tạm) *
              </label>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="text-[11px] font-medium text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                {showPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showPasswords ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              </button>
            </div>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Mật khẩu mới (tối thiểu 8 ký tự) *
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Xác nhận mật khẩu mới *
            </label>
            <input
              type={showPasswords ? 'text' : 'password'}
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
            />
          </div>

          <div className="pt-3 flex items-center justify-between gap-2 border-t border-blue-100">
            {forced && onLogout ? (
              <button
                type="button"
                onClick={onLogout}
                className="px-3 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Đăng xuất
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              {!forced && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
              )}
              <button
                type="submit"
                disabled={loading}
                className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                {loading ? 'Đang cập nhật...' : 'Xác nhận đổi mật khẩu'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
