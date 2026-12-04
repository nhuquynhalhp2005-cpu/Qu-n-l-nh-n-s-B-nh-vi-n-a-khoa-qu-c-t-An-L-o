import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CalendarClock,
  CheckCircle2,
  Clock3,
  CreditCard,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  Lock,
  LogIn,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { HR_ROLE_LABELS } from '../lib/format';
import type { HrAccount, HrRole, RolePermissionEntry } from '../types/hr';
import { HospitalLogo } from './HospitalLogo';

interface AuthResult {
  user: HrAccount;
  rolePermissions?: RolePermissionEntry[];
}

interface RegisterPendingResult {
  pendingApproval: boolean;
  message: string;
}

interface LoginPageProps {
  needsBootstrap: boolean;
  departmentNames?: string[];
  expiredReason?: string | null;
  initialMode?: 'login' | 'register';
  onAuthenticated: (res: AuthResult) => void;
}

const STARTER_PREVIEW_ACCOUNTS: Array<{
  username: string;
  email: string;
  role: HrRole;
  dept: string;
}> = [
  {
    username: 'admin',
    email: 'nhuquynhalhp2005@gmail.com',
    role: 'super_admin',
    dept: 'Quản trị hệ thống & Tài khoản',
  },
  {
    username: 'giamdoc',
    email: 'giamdoc@anlaohospital.vn',
    role: 'director',
    dept: 'Ban Giám đốc Bệnh viện',
  },
  {
    username: 'tp_nhansu',
    email: 'nhansu@anlaohospital.vn',
    role: 'hr_manager',
    dept: 'Phòng Tổ chức Nhân sự & Hành chính',
  },
  {
    username: 'nv_nhansu',
    email: 'hoso@anlaohospital.vn',
    role: 'hr_staff',
    dept: 'Phòng Tổ chức Nhân sự & Hành chính',
  },
  {
    username: 'tk_noi',
    email: 'minh.nh@anlaohospital.vn',
    role: 'dept_head',
    dept: 'Khoa Nội Tổng hợp & Tim mạch',
  },
  {
    username: 'ketoan',
    email: 'ketoan@anlaohospital.vn',
    role: 'accountant',
    dept: 'Phòng Tài chính Kế toán',
  },
  {
    username: 'nhanvien',
    email: 'ngoc.htb@anlaohospital.vn',
    role: 'employee',
    dept: 'Khoa Nội Tổng hợp & Tim mạch',
  },
];

const FALLBACK_DEPARTMENTS = [
  'Khoa Nội Tổng hợp & Tim mạch',
  'Khoa Ngoại Tổng hợp & Chấn thương',
  'Khoa Cấp cứu & Hồi sức ICU',
  'Khoa Chẩn đoán hình ảnh & Xét nghiệm',
  'Khoa Dược & Vật tư Y tế',
  'Phòng Tổ chức Nhân sự & Hành chính',
  'Phòng Tài chính Kế toán',
];

export const LoginPage: React.FC<LoginPageProps> = ({
  needsBootstrap,
  departmentNames,
  expiredReason,
  initialMode = 'login',
  onAuthenticated,
}) => {
  const deptOptions = departmentNames && departmentNames.length > 0 ? departmentNames : FALLBACK_DEPARTMENTS;

  const [viewMode, setViewMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Register state
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regDepartment, setRegDepartment] = useState(deptOptions[0] || '');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPwd, setShowRegPwd] = useState(false);
  const [regSuccess, setRegSuccess] = useState<string | null>(null);

  // Forgot password & emergency admin recovery state
  const [forgotId, setForgotId] = useState('');
  const [forgotNote, setForgotNote] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [showEmergencyAdmin, setShowEmergencyAdmin] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [recoveryNewPwd, setRecoveryNewPwd] = useState('');
  const [recoverySuccess, setRecoverySuccess] = useState<string | null>(null);

  // First-run bootstrap state
  const [bootstrapPwd, setBootstrapPwd] = useState('');
  const [bootstrapConfirm, setBootstrapConfirm] = useState('');
  const [showBootstrapPwd, setShowBootstrapPwd] = useState(false);

  useEffect(() => {
    const syncFromPath = () => {
      if (window.location.pathname === '/register') setViewMode('register');
      else if (window.location.pathname === '/login') setViewMode('login');
    };
    window.addEventListener('popstate', syncFromPath);
    return () => window.removeEventListener('popstate', syncFromPath);
  }, []);

  const switchAuthMode = (nextMode: 'login' | 'register' | 'forgot') => {
    setViewMode(nextMode);
    setErrorMsg(null);
    setForgotSuccess(null);
    setRegSuccess(null);
    setRecoverySuccess(null);
    if (nextMode === 'register' && window.location.pathname !== '/register') {
      window.history.pushState(null, '', '/register');
    } else if (nextMode === 'login' && window.location.pathname !== '/login') {
      window.history.pushState(null, '', '/login');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) {
      setErrorMsg('Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<AuthResult>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
        }),
      });
      onAuthenticated(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tên đăng nhập hoặc mật khẩu không đúng.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regFullName.trim() || !regUsername.trim() || !regEmail.trim()) {
      setErrorMsg('Vui lòng điền đầy đủ Họ tên, Tên đăng nhập và Email.');
      return;
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(regUsername.trim().toLowerCase())) {
      setErrorMsg('Tên đăng nhập chỉ gồm chữ thường, số, dấu chấm/gạch dưới/gạch ngang (3–40 ký tự).');
      return;
    }
    if (regPassword.trim().length < 8) {
      setErrorMsg('Mật khẩu phải có tối thiểu 8 ký tự.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không trùng khớp.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setRegSuccess(null);
    try {
      const res = await apiFetch<RegisterPendingResult>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: regFullName.trim(),
          username: regUsername.trim().toLowerCase(),
          email: regEmail.trim().toLowerCase(),
          phone: regPhone.trim() || undefined,
          department: regDepartment,
          password: regPassword,
          confirmPassword: regConfirmPassword,
        }),
      });
      setRegSuccess(
        res.message ||
          'Đăng ký thành công! Tài khoản đang ở trạng thái Chờ duyệt. Vui lòng chờ Quản trị viên phê duyệt và phân vai trò trước khi đăng nhập.'
      );
      setRegFullName('');
      setRegUsername('');
      setRegEmail('');
      setRegPhone('');
      setRegPassword('');
      setRegConfirmPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Đăng ký tài khoản thất bại.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bootstrapPwd.trim().length < 8) {
      setErrorMsg('Mật khẩu tạm khởi tạo phải có tối thiểu 8 ký tự.');
      return;
    }
    if (bootstrapPwd.trim() !== bootstrapConfirm.trim()) {
      setErrorMsg('Xác nhận mật khẩu chưa khớp.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<AuthResult>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ password: bootstrapPwd.trim() }),
      });
      onAuthenticated(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể khởi tạo tài khoản.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotId.trim()) {
      setErrorMsg('Vui lòng nhập tên đăng nhập hoặc email công vụ.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setForgotSuccess(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier: forgotId.trim(),
          note: forgotNote.trim() || undefined,
        }),
      });
      setForgotSuccess(res.message);
      setForgotId('');
      setForgotNote('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gửi yêu cầu khôi phục mật khẩu.');
    } finally {
      setLoading(false);
    }
  };

  const handleEmergencyAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recoveryKey.trim() || recoveryNewPwd.trim().length < 8) {
      setErrorMsg('Vui lòng nhập Mã khôi phục máy chủ và Mật khẩu Admin mới (tối thiểu 8 ký tự).');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setRecoverySuccess(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/emergency-admin-reset', {
        method: 'POST',
        body: JSON.stringify({
          recoveryKey: recoveryKey.trim(),
          newPassword: recoveryNewPwd.trim(),
        }),
      });
      setRecoverySuccess(res.message);
      setRecoveryKey('');
      setRecoveryNewPwd('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể khôi phục mật khẩu Admin.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F8FE] flex flex-col justify-between">
      <header className="w-full border-b border-blue-800 bg-blue-700 text-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <HospitalLogo size={38} className="ring-2 ring-white/40" />
            <span className="text-lg font-bold tracking-tight text-white font-display">
              Bệnh viện ĐKQT An Lão
            </span>
          </div>
          {!needsBootstrap ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => switchAuthMode('login')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'login'
                    ? 'bg-white text-blue-800'
                    : 'text-blue-100 hover:bg-blue-600'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => switchAuthMode('register')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  viewMode === 'register'
                    ? 'bg-white text-blue-800'
                    : 'text-blue-100 hover:bg-blue-600'
                }`}
              >
                Đăng ký
              </button>
            </div>
          ) : (
            <span className="text-xs text-blue-100 whitespace-nowrap">
              Hệ thống Quản trị Nhân sự Bệnh viện · RBAC 7 Vai trò
            </span>
          )}
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          <div className="flex items-center gap-3.5">
            <HospitalLogo size={52} className="ring-2 ring-blue-200" />
            <div>
              <p className="text-xs font-semibold text-blue-700 tracking-wide uppercase">
                Bệnh viện Đa khoa Quốc tế An Lão
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Cổng Quản trị Nhân sự Nội bộ
              </p>
            </div>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
            Quản lý nhân sự bệnh viện, ca trực 24/24, chấm công và tiền lương toàn diện
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Kiến trúc phân quyền RBAC 7 vai trò kết hợp phạm vi dữ liệu (Toàn viện · Khoa/Phòng · Cá nhân), tách bạch quyền quản trị kỹ thuật với dữ liệu tiền lương nhạy cảm.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-white border border-blue-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                <Users className="w-4 h-4 text-blue-700 shrink-0" />
                <span>Hồ sơ 360° &amp; Hợp đồng</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Quản lý hồ sơ cán bộ, khoa phòng, chức vụ, hợp đồng lao động và điều chuyển công tác.
              </p>
            </div>
            <div className="bg-white border border-blue-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                <Award className="w-4 h-4 text-blue-700 shrink-0" />
                <span>CCHN, CME &amp; Đánh giá KPI</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Cảnh báo hết hạn chứng chỉ hành nghề, khóa đào tạo liên tục, khen thưởng &amp; kỷ luật.
              </p>
            </div>
            <div className="bg-white border border-blue-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                <CalendarClock className="w-4 h-4 text-blue-700 shrink-0" />
                <span>Chấm công &amp; Lịch trực 24/24</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Check-in/out ca trực, giải trình công, cảnh báo trùng ca khi xin nghỉ phép đa cấp.
              </p>
            </div>
            <div className="bg-white border border-blue-100 rounded-xl p-4">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm mb-1">
                <CreditCard className="w-4 h-4 text-blue-700 shrink-0" />
                <span>Công thức lương &amp; Phê duyệt</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Tự động chốt công sang bảng lương động, khóa sổ bảo vệ và xuất phiếu lương cá nhân.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 flex items-center">
          <div className="w-full bg-white border border-blue-100 rounded-2xl p-7 shadow-xs space-y-5">
            {needsBootstrap ? (
              <>
                <div>
                  <div className="flex items-center gap-2 text-blue-800 font-bold text-lg font-display">
                    <KeyRound className="w-5 h-5 text-blue-700" />
                    <span>Khởi tạo Hệ thống Lần đầu</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    Thiết lập mật khẩu tạm ban đầu (tối thiểu 8 ký tự) để hệ thống băm bảo mật và kích hoạt sẵn 7 tài khoản chuẩn, đồng thời mở cổng đăng ký tài khoản nhân viên.
                  </p>
                </div>

                <div className="bg-blue-50/70 border border-blue-100 rounded-xl p-3 space-y-1.5 text-[11px]">
                  <p className="font-semibold text-blue-900">7 tài khoản mẫu sẽ được khởi tạo:</p>
                  {STARTER_PREVIEW_ACCOUNTS.map((acc) => (
                    <div key={acc.username} className="flex items-center justify-between gap-2 text-slate-700">
                      <span className="font-mono font-semibold text-blue-800">{acc.username}</span>
                      <span className="truncate text-slate-600">{HR_ROLE_LABELS[acc.role]}</span>
                    </div>
                  ))}
                </div>

                {errorMsg && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <form onSubmit={handleBootstrap} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Mật khẩu tạm khởi tạo (tối thiểu 8 ký tự)
                    </label>
                    <div className="relative">
                      <input
                        type={showBootstrapPwd ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={bootstrapPwd}
                        onChange={(e) => setBootstrapPwd(e.target.value)}
                        placeholder="Nhập mật khẩu tạm..."
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBootstrapPwd((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 p-1 cursor-pointer"
                        aria-label={showBootstrapPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      >
                        {showBootstrapPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Xác nhận lại mật khẩu tạm
                    </label>
                    <input
                      type={showBootstrapPwd ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={bootstrapConfirm}
                      onChange={(e) => setBootstrapConfirm(e.target.value)}
                      placeholder="Nhập lại mật khẩu..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                  >
                    {loading ? 'Đang khởi tạo...' : 'Khởi tạo 7 tài khoản & Đăng nhập Admin'}
                  </button>
                </form>
              </>
            ) : (
              <>
                {viewMode !== 'forgot' && (
                  <div className="grid grid-cols-2 bg-blue-50 p-1 rounded-xl border border-blue-100">
                    <button
                      type="button"
                      onClick={() => switchAuthMode('login')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        viewMode === 'login'
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'text-blue-800 hover:bg-blue-100/70'
                      }`}
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Đăng nhập
                    </button>
                    <button
                      type="button"
                      onClick={() => switchAuthMode('register')}
                      className={`py-2 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        viewMode === 'register'
                          ? 'bg-blue-700 text-white shadow-xs'
                          : 'text-blue-800 hover:bg-blue-100/70'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Đăng ký tài khoản
                    </button>
                  </div>
                )}

                {viewMode === 'forgot' ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="text-xl font-bold text-slate-900 font-display">
                          Quên mật khẩu
                        </h2>
                        <p className="text-xs text-slate-500 mt-1">
                          Quên mật khẩu? Liên hệ Quản trị viên để được cấp lại mật khẩu tạm.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchAuthMode('login')}
                        className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        Quay lại
                      </button>
                    </div>

                    {errorMsg && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {forgotSuccess && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{forgotSuccess}</span>
                      </div>
                    )}

                    {recoverySuccess && (
                      <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p>{recoverySuccess}</p>
                          <button
                            type="button"
                            onClick={() => switchAuthMode('login')}
                            className="font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            Chuyển sang Đăng nhập ngay →
                          </button>
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleForgotSubmit} className="space-y-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Tên đăng nhập hoặc Email công vụ *
                        </label>
                        <input
                          type="text"
                          required
                          value={forgotId}
                          onChange={(e) => setForgotId(e.target.value)}
                          placeholder="VD: tk_noi hoặc minh.nh@anlaohospital.vn"
                          className="w-full px-3.5 py-2.5 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Thông tin xác minh / SĐT liên hệ lại
                        </label>
                        <textarea
                          rows={2}
                          value={forgotNote}
                          onChange={(e) => setForgotNote(e.target.value)}
                          placeholder="VD: Mã NV AL-NV-001, SĐT nội bộ 102..."
                          className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        {loading ? 'Đang gửi yêu cầu...' : 'Gửi yêu cầu cấp lại mật khẩu'}
                      </button>
                    </form>

                    <div className="border-t border-blue-100 pt-3">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEmergencyAdmin((v) => !v);
                          setErrorMsg(null);
                        }}
                        className="text-xs font-semibold text-slate-600 hover:text-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        {showEmergencyAdmin
                          ? 'Ẩn khôi phục Admin khẩn cấp'
                          : 'Dành cho Chủ hệ thống: Khôi phục mật khẩu Admin khẩn cấp'}
                      </button>

                      {showEmergencyAdmin && (
                        <form onSubmit={handleEmergencyAdminReset} className="mt-3 p-3.5 rounded-xl bg-blue-50/70 border border-blue-100 space-y-3">
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            Nhập mã <code className="font-mono text-blue-800">ADMIN_RECOVERY_KEY</code> đã cấu hình trong phần Secrets của máy chủ để đặt lại mật khẩu tài khoản <strong className="font-mono">admin</strong> mà không làm mất dữ liệu.
                          </p>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Mã khôi phục máy chủ (ADMIN_RECOVERY_KEY) *
                            </label>
                            <input
                              type="password"
                              required
                              value={recoveryKey}
                              onChange={(e) => setRecoveryKey(e.target.value)}
                              placeholder="Nhập mã khôi phục bí mật..."
                              className="w-full px-3 py-2 rounded-lg border border-blue-200 bg-white text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Mật khẩu mới cho Admin (≥8 ký tự) *
                            </label>
                            <input
                              type="password"
                              required
                              minLength={8}
                              value={recoveryNewPwd}
                              onChange={(e) => setRecoveryNewPwd(e.target.value)}
                              placeholder="Nhập mật khẩu Admin mới..."
                              className="w-full px-3 py-2 rounded-lg border border-blue-200 bg-white text-xs"
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={loading}
                            className="w-full py-2 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            {loading ? 'Đang khôi phục...' : 'Đặt lại mật khẩu Admin (giữ nguyên dữ liệu)'}
                          </button>
                        </form>
                      )}
                    </div>
                  </>
                ) : viewMode === 'register' ? (
                  <>
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 font-display">
                        Đăng ký Tài khoản Nhân viên
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Sau khi gửi đăng ký, tài khoản ở trạng thái <strong>Chờ duyệt</strong> cho đến khi Quản trị viên phê duyệt và phân vai trò.
                      </p>
                    </div>

                    {errorMsg && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {regSuccess ? (
                      <div className="space-y-4">
                        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-start gap-2.5 leading-relaxed">
                          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-700" />
                          <span>{regSuccess}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => switchAuthMode('login')}
                          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <LogIn className="w-4 h-4" />
                          <span>Quay lại trang Đăng nhập</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <form onSubmit={handleRegister} className="space-y-3.5">
                          <div>
                            <label htmlFor="reg-fullname" className="block text-xs font-semibold text-slate-700 mb-1">
                              Họ và tên *
                            </label>
                            <input
                              id="reg-fullname"
                              type="text"
                              required
                              value={regFullName}
                              onChange={(e) => setRegFullName(e.target.value)}
                              placeholder="VD: BS. Nguyễn Văn An"
                              className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="reg-username" className="block text-xs font-semibold text-slate-700 mb-1">
                                Tên đăng nhập *
                              </label>
                              <input
                                id="reg-username"
                                type="text"
                                autoComplete="username"
                                required
                                value={regUsername}
                                onChange={(e) => setRegUsername(e.target.value)}
                                placeholder="vd: bs.an"
                                className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                              />
                            </div>
                            <div>
                              <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                                Số điện thoại
                              </label>
                              <input
                                id="reg-phone"
                                type="tel"
                                value={regPhone}
                                onChange={(e) => setRegPhone(e.target.value)}
                                placeholder="09xxxxxxxx"
                                className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                              Email công vụ / cá nhân *
                            </label>
                            <input
                              id="reg-email"
                              type="email"
                              autoComplete="email"
                              required
                              value={regEmail}
                              onChange={(e) => setRegEmail(e.target.value)}
                              placeholder="vd: an.nv@anlaohospital.vn"
                              className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label htmlFor="reg-dept" className="block text-xs font-semibold text-slate-700 mb-1">
                              Khoa / Phòng công tác
                            </label>
                            <select
                              id="reg-dept"
                              value={regDepartment}
                              onChange={(e) => setRegDepartment(e.target.value)}
                              className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                            >
                              {deptOptions.map((dept) => (
                                <option key={dept} value={dept}>
                                  {dept}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label htmlFor="reg-password" className="block text-xs font-semibold text-slate-700 mb-1">
                                Mật khẩu (≥8 ký tự) *
                              </label>
                              <div className="relative">
                                <input
                                  id="reg-password"
                                  type={showRegPwd ? 'text' : 'password'}
                                  autoComplete="new-password"
                                  required
                                  minLength={8}
                                  value={regPassword}
                                  onChange={(e) => setRegPassword(e.target.value)}
                                  placeholder="Tối thiểu 8 ký tự"
                                  className="w-full pl-3.5 pr-9 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowRegPwd((v) => !v)}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 p-1 cursor-pointer"
                                  aria-label={showRegPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                                >
                                  {showRegPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                            <div>
                              <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1">
                                Xác nhận mật khẩu *
                              </label>
                              <input
                                id="reg-confirm"
                                type={showRegPwd ? 'text' : 'password'}
                                autoComplete="new-password"
                                required
                                minLength={8}
                                value={regConfirmPassword}
                                onChange={(e) => setRegConfirmPassword(e.target.value)}
                                placeholder="Nhập lại mật khẩu"
                                className="w-full px-3.5 py-2 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                              />
                            </div>
                          </div>

                          <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                          >
                            <UserPlus className="w-4 h-4" />
                            <span>{loading ? 'Đang gửi đăng ký...' : 'Gửi đăng ký chờ phê duyệt'}</span>
                          </button>
                        </form>

                        <div className="border-t border-slate-100 pt-3.5 space-y-2 text-xs text-slate-500">
                          <p className="leading-relaxed">
                            Tài khoản đăng ký mới chưa thể đăng nhập ngay. Quản trị viên sẽ kiểm tra, phê duyệt và gán vai trò tương ứng.
                          </p>
                          <p className="text-center">
                            Đã có tài khoản?{' '}
                            <button
                              type="button"
                              onClick={() => switchAuthMode('login')}
                              className="font-semibold text-blue-700 hover:underline cursor-pointer"
                            >
                              Đăng nhập ngay
                            </button>
                          </p>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 font-display">
                        Đăng nhập Hệ thống Nhân sự
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Nhập tên đăng nhập và mật khẩu được cấp để truy cập hệ thống.
                      </p>
                    </div>

                    {expiredReason && !errorMsg && (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-start gap-2">
                        <Clock3 className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{expiredReason}</span>
                      </div>
                    )}

                    {errorMsg && (
                      <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    <form onSubmit={handleLogin} className="space-y-4">
                      <div>
                        <label
                          htmlFor="login-identifier"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Tên đăng nhập
                        </label>
                        <input
                          id="login-identifier"
                          type="text"
                          autoComplete="username"
                          required
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="Nhập tên đăng nhập..."
                          className="w-full px-3.5 py-2.5 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label
                            htmlFor="login-password"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Mật khẩu
                          </label>
                          <button
                            type="button"
                            onClick={() => switchAuthMode('forgot')}
                            className="text-xs font-medium text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <HelpCircle className="w-3 h-3" />
                            Quên mật khẩu?
                          </button>
                        </div>
                        <div className="relative">
                          <input
                            id="login-password"
                            type={showPwd ? 'text' : 'password'}
                            autoComplete="current-password"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Nhập mật khẩu..."
                            className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-blue-200 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPwd((v) => !v)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 p-1 cursor-pointer"
                            aria-label={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                          >
                            {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>{loading ? 'Đang xác thực...' : 'Đăng nhập'}</span>
                      </button>
                    </form>

                    <div className="border-t border-slate-100 pt-4 space-y-2.5 text-xs text-slate-500">
                      <p className="text-slate-600">
                        Quên mật khẩu?{' '}
                        <button
                          type="button"
                          onClick={() => switchAuthMode('forgot')}
                          className="font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          Liên hệ Quản trị viên để được cấp lại
                        </button>
                      </p>
                      <div className="flex items-center justify-between">
                        <span>Nhân viên mới chưa có tài khoản?</span>
                        <button
                          type="button"
                          onClick={() => switchAuthMode('register')}
                          className="font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          Đăng ký tài khoản
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-blue-800 font-medium pt-0.5">
                        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
                        <span>Bảo mật đa lớp theo quy chuẩn Bệnh viện</span>
                      </div>
                      <div className="flex items-start gap-2 leading-relaxed">
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          Mật khẩu được mã hóa bcrypt và tự động khóa tạm 5 phút nếu nhập sai quá 5 lần liên tiếp.
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-blue-100 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Bệnh viện Đa khoa Quốc tế An Lão</span>
          <span>Phòng Tổ chức Nhân sự &amp; Công nghệ thông tin</span>
        </div>
      </footer>
    </div>
  );
};
