import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  ACTION_LABELS,
  ALL_HR_ROLES,
  formatTimestamp,
  HR_ROLE_LABELS,
  HR_ROLE_SHORT,
  MODULE_LABELS,
  SCOPE_LABELS,
} from '../../lib/format';
import type {
  ApprovalHistoryItem,
  HrAccount,
  HrAuditLog,
  HrDepartment,
  HrRole,
  HrRosterItem,
  LoginLog,
  ModuleCode,
  PermissionAction,
  PermissionScope,
  RolePermissionEntry,
  SystemConfig,
} from '../../types/hr';

const ALL_MODULES: ModuleCode[] = [
  'dashboard',
  'employees',
  'departments',
  'positions',
  'contracts',
  'attendance',
  'shifts',
  'leaves',
  'payroll',
  'recruitment',
  'training',
  'evaluations',
  'rewards_discipline',
  'transfers_resignations',
  'notifications',
  'reports',
  'accounts',
  'audit_logs',
];

const ALL_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'update',
  'delete',
  'approve',
  'reject',
  'export',
  'print',
];

const ALL_SCOPES: PermissionScope[] = ['all', 'dept', 'self', 'payroll_scope', 'none'];

function generateClientRandomPassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789@#$';
  const buf = new Uint32Array(length);
  window.crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

// ================= 1. ACCOUNTS MANAGEMENT VIEW =================

interface AccountsViewProps {
  accounts: HrAccount[];
  departments: HrDepartment[];
  roster: HrRosterItem[];
  rolePermissions: RolePermissionEntry[];
  systemConfig: SystemConfig | null;
  onRefresh: () => Promise<void>;
}

interface OneTimeCredential {
  username: string;
  fullName: string;
  role: HrRole;
  temporaryPassword: string;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  accounts,
  departments,
  roster,
  rolePermissions,
  systemConfig,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<'accounts' | 'permissions'>('accounts');
  const [selectedRbacRole, setSelectedRbacRole] = useState<HrRole>('director');
  const [draftPerms, setDraftPerms] = useState<RolePermissionEntry[]>(rolePermissions);
  const [savingPerms, setSavingPerms] = useState(false);
  const [togglingSalary, setTogglingSalary] = useState(false);

  useEffect(() => {
    setDraftPerms(rolePermissions);
  }, [rolePermissions]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending' | 'locked'>('all');

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editAcc, setEditAcc] = useState<HrAccount | null>(null);
  const [approveAcc, setApproveAcc] = useState<HrAccount | null>(null);
  const [resetTarget, setResetTarget] = useState<HrAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HrAccount | null>(null);
  const [isBulkResetOpen, setIsBulkResetOpen] = useState(false);

  const [tempPassword, setTempPassword] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(true);
  const [showCreatePwd, setShowCreatePwd] = useState(true);

  const [bulkMode, setBulkMode] = useState<'shared' | 'random'>('shared');
  const [bulkSharedPwd, setBulkSharedPwd] = useState('');
  const [showBulkPwd, setShowBulkPwd] = useState(true);

  // One-time revealed password(s) after reset/create — NEVER stored, cleared on dismiss
  const [oneTimeCredentials, setOneTimeCredentials] = useState<OneTimeCredential[] | null>(null);
  const [oneTimeTitle, setOneTimeTitle] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState({
    username: '',
    fullName: '',
    email: '',
    password: '',
    role: 'employee' as HrRole,
    employeeId: '',
    assignedDepartments: [] as string[],
  });

  const [editForm, setEditForm] = useState({
    role: 'employee' as HrRole,
    employeeId: '',
    assignedDepartments: [] as string[],
  });

  const [approveForm, setApproveForm] = useState({
    role: 'employee' as HrRole,
    employeeId: '',
    assignedDepartments: [] as string[],
  });

  const pendingCount = useMemo(
    () => accounts.filter((a) => Boolean(a.pendingApproval)).length,
    [accounts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => {
      const matchesQuery =
        !q ||
        a.username.toLowerCase().includes(q) ||
        a.fullName.toLowerCase().includes(q) ||
        a.email.toLowerCase().includes(q) ||
        HR_ROLE_LABELS[a.role].toLowerCase().includes(q) ||
        (a.department || '').toLowerCase().includes(q);
      if (!matchesQuery) return false;
      if (statusFilter === 'pending') return Boolean(a.pendingApproval);
      if (statusFilter === 'locked') return !a.pendingApproval && !a.active;
      if (statusFilter === 'active') return !a.pendingApproval && a.active;
      return true;
    });
  }, [accounts, search, statusFilter]);

  const toggleDept = (list: string[], deptName: string): string[] =>
    list.includes(deptName) ? list.filter((d) => d !== deptName) : [...list, deptName];

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked in some contexts; text remains selectable
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const createdPwd = createForm.password.trim();
    const createdUsername = createForm.username.trim().toLowerCase();
    const createdFullName = createForm.fullName.trim();
    const createdRole = createForm.role;
    try {
      await apiFetch('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({
          ...createForm,
          username: createdUsername,
          fullName: createdFullName,
          password: createdPwd,
        }),
      });
      setIsCreateOpen(false);
      setCreateForm({
        username: '',
        fullName: '',
        email: '',
        password: '',
        role: 'employee',
        employeeId: '',
        assignedDepartments: [],
      });
      setOneTimeTitle(`Đã tạo tài khoản mới: ${createdUsername}`);
      setOneTimeCredentials([
        {
          username: createdUsername,
          fullName: createdFullName,
          role: createdRole,
          temporaryPassword: createdPwd,
        },
      ]);
      setSuccessMsg(`Đã tạo tài khoản ${createdUsername}. Người dùng sẽ phải đổi mật khẩu khi đăng nhập lần đầu.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tạo tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAcc) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/accounts/${editAcc.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditAcc(null);
      setSuccessMsg(`Đã cập nhật vai trò và khoa/phòng cho ${editAcc.username}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approveAcc) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/accounts/${approveAcc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...approveForm,
          approve: true,
        }),
      });
      setApproveAcc(null);
      setSuccessMsg(`Đã phê duyệt tài khoản ${approveAcc.username} với vai trò ${HR_ROLE_LABELS[approveForm.role]}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể phê duyệt tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLock = async (acc: HrAccount) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch(`/api/accounts/${acc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !acc.active, unlock: true }),
      });
      setSuccessMsg(acc.active ? `Đã khóa tài khoản ${acc.username}.` : `Đã mở khóa tài khoản ${acc.username}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thay đổi trạng thái tài khoản.');
    }
  };

  const handleUnlockTempLock = async (acc: HrAccount) => {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/accounts/${acc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ unlock: true }),
      });
      setSuccessMsg(`Đã gỡ tạm khóa cho ${acc.username}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể gỡ khóa.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const cleanPwd = tempPassword.trim();
    if (cleanPwd.length < 8) {
      setErrorMsg('Mật khẩu tạm mới phải có tối thiểu 8 ký tự.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    const targetSnap = resetTarget;
    try {
      await apiFetch(`/api/accounts/${targetSnap.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ temporaryPassword: cleanPwd }),
      });
      setResetTarget(null);
      setTempPassword('');
      setOneTimeTitle(`Mật khẩu tạm mới cho tài khoản ${targetSnap.username}`);
      setOneTimeCredentials([
        {
          username: targetSnap.username,
          fullName: targetSnap.fullName,
          role: targetSnap.role,
          temporaryPassword: cleanPwd,
        },
      ]);
      setSuccessMsg(`Đã đặt lại mật khẩu tạm cho ${targetSnap.username}.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu.');
    } finally {
      setSaving(false);
    }
  };

  const handleBulkResetStarter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bulkMode === 'shared' && bulkSharedPwd.trim().length < 8) {
      setErrorMsg('Mật khẩu tạm dùng chung phải có tối thiểu 8 ký tự.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ resetAccounts: OneTimeCredential[] }>(
        '/api/accounts/reset-starter-passwords',
        {
          method: 'POST',
          body: JSON.stringify({
            mode: bulkMode,
            sharedPassword: bulkMode === 'shared' ? bulkSharedPwd.trim() : undefined,
          }),
        }
      );
      setIsBulkResetOpen(false);
      setBulkSharedPwd('');
      setOneTimeTitle(`Đã đặt lại mật khẩu tạm cho ${res.resetAccounts.length} tài khoản mẫu`);
      setOneTimeCredentials(res.resetAccounts);
      setSuccessMsg(
        `Đã cấp lại mật khẩu tạm và kích hoạt lại ${res.resetAccounts.length} tài khoản. Người dùng phải đổi mật khẩu khi đăng nhập.`
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể đặt lại mật khẩu hàng loạt.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/accounts/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setSuccessMsg(`Đã xóa tài khoản ${deleteTarget.username}.`);
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xóa tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/admin/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `anlao-hr-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccessMsg('Đã xuất tệp sao lưu JSON toàn hệ thống.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể xuất sao lưu.');
    }
  };

  const handleToggleShowSalaryToHr = async () => {
    if (!systemConfig) return;
    setTogglingSalary(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    const nextVal = !(systemConfig.showSalaryToHr !== false);
    try {
      await apiFetch('/api/system-config', {
        method: 'PATCH',
        body: JSON.stringify({ showSalaryToHr: nextVal }),
      });
      setSuccessMsg(
        nextVal
          ? 'Đã BẬT quyền xem mức lương & phụ cấp cho Phòng Nhân sự (tp_nhansu, nv_nhansu).'
          : 'Đã ẨN mức lương & phụ cấp đối với Phòng Nhân sự (chỉ Admin và Kế toán được xem).'
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật cấu hình hiển thị lương.');
    } finally {
      setTogglingSalary(false);
    }
  };

  const getDraftEntry = (r: HrRole, m: ModuleCode): RolePermissionEntry => {
    const found = draftPerms.find((p) => p.role === r && p.module === m);
    return found || { id: `${r}:${m}`, role: r, module: m, scope: 'none', actions: [] };
  };

  const updateDraftScope = (r: HrRole, m: ModuleCode, nextScope: PermissionScope) => {
    setDraftPerms((prev) => {
      const idx = prev.findIndex((p) => p.role === r && p.module === m);
      const current = idx >= 0 ? prev[idx] : { id: `${r}:${m}`, role: r, module: m, scope: 'none' as PermissionScope, actions: [] as PermissionAction[] };
      const nextActions: PermissionAction[] =
        nextScope === 'none'
          ? []
          : current.actions.length === 0
          ? ['view']
          : current.actions;
      const updated: RolePermissionEntry = { ...current, scope: nextScope, actions: nextActions };
      if (idx >= 0) return prev.map((p, i) => (i === idx ? updated : p));
      return [...prev, updated];
    });
  };

  const toggleDraftAction = (r: HrRole, m: ModuleCode, act: PermissionAction) => {
    setDraftPerms((prev) => {
      const idx = prev.findIndex((p) => p.role === r && p.module === m);
      const current = idx >= 0 ? prev[idx] : { id: `${r}:${m}`, role: r, module: m, scope: 'all' as PermissionScope, actions: [] as PermissionAction[] };
      const has = current.actions.includes(act);
      let nextActions = has ? current.actions.filter((a) => a !== act) : [...current.actions, act];
      if (!has && act !== 'view' && !nextActions.includes('view')) {
        nextActions = ['view', ...nextActions];
      }
      const nextScope: PermissionScope =
        nextActions.length === 0 ? 'none' : current.scope === 'none' ? 'all' : current.scope;
      const updated: RolePermissionEntry = { ...current, scope: nextScope, actions: nextActions };
      if (idx >= 0) return prev.map((p, i) => (i === idx ? updated : p));
      return [...prev, updated];
    });
  };

  const handleSaveRolePermissions = async () => {
    setSavingPerms(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/permissions', {
        method: 'PUT',
        body: JSON.stringify({ rolePermissions: draftPerms }),
      });
      setSuccessMsg('Đã lưu bảng phân quyền theo vai trò và áp dụng ngay trên toàn hệ thống.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu bảng phân quyền.');
    } finally {
      setSavingPerms(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Quản lý Tài khoản &amp; Phân quyền Hệ thống
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tạo tài khoản mới, phê duyệt đăng ký chờ duyệt, đặt lại mật khẩu tạm, đổi vai trò, khóa/mở khóa và theo dõi lần đăng nhập gần nhất
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setBulkMode('shared');
              setBulkSharedPwd('');
              setIsBulkResetOpen(true);
            }}
            className="px-3.5 py-2 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Đặt lại MK 6 tài khoản mẫu
          </button>
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            Sao lưu JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setCreateForm({
                username: '',
                fullName: '',
                email: '',
                password: '',
                role: 'employee',
                employeeId: '',
                assignedDepartments: [],
              });
              setIsCreateOpen(true);
            }}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            Tạo tài khoản mới
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-blue-100 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex bg-blue-50 p-1 rounded-lg border border-blue-100">
          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              activeTab === 'accounts' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Danh sách Tài khoản ({accounts.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('permissions')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'permissions' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Bảng Phân quyền Theo Vai trò
          </button>
        </div>
        {activeTab === 'permissions' && (
          <button
            type="button"
            disabled={savingPerms}
            onClick={() => void handleSaveRolePermissions()}
            className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingPerms ? 'Đang lưu...' : 'Lưu bảng phân quyền'}
          </button>
        )}
      </div>

      {activeTab === 'permissions' ? (
        <div className="space-y-5">
          {/* Salary Visibility Switch for HR */}
          <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="font-display font-bold text-sm text-slate-900">
                Quyền xem mức lương &amp; phụ cấp của Phòng Nhân sự
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Khi tắt, tài khoản Trưởng phòng NS (tp_nhansu) và Nhân viên NS (nv_nhansu) sẽ thấy lương hiển thị là &ldquo;Đã ẩn theo phân quyền&rdquo;. Admin và Kế toán luôn xem được đầy đủ.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 cursor-pointer shrink-0 select-none">
              <input
                type="checkbox"
                disabled={togglingSalary}
                checked={systemConfig?.showSalaryToHr !== false}
                onChange={() => void handleToggleShowSalaryToHr()}
                className="w-4 h-4 accent-blue-700 cursor-pointer"
              />
              <span className="text-xs font-semibold text-blue-900">
                {systemConfig?.showSalaryToHr !== false
                  ? 'Đang cho phép Phòng NS xem lương'
                  : 'Đang ẩn lương với Phòng NS'}
              </span>
            </label>
          </div>

          {/* Role Selector & Matrix Table */}
          <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
            <div className="p-4 border-b border-blue-100 bg-blue-50/40 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {ALL_HR_ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSelectedRbacRole(r)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                      selectedRbacRole === r
                        ? 'bg-blue-700 text-white'
                        : 'bg-white border border-blue-200 text-blue-800 hover:bg-blue-50'
                    }`}
                  >
                    {HR_ROLE_SHORT[r]}
                  </button>
                ))}
              </div>
              <span className="text-xs font-semibold text-blue-900">
                Vai trò đang chỉnh: {HR_ROLE_LABELS[selectedRbacRole]}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                    <th className="py-3 px-4">Chức năng / Phân hệ</th>
                    <th className="py-3 px-4">Phạm vi dữ liệu</th>
                    {ALL_ACTIONS.map((act) => (
                      <th key={act} className="py-3 px-2 text-center">
                        {ACTION_LABELS[act]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 text-xs">
                  {ALL_MODULES.map((mod) => {
                    const entry = getDraftEntry(selectedRbacRole, mod);
                    const lockedAdminRow =
                      selectedRbacRole === 'super_admin' &&
                      (mod === 'accounts' || mod === 'audit_logs');
                    return (
                      <tr key={mod} className="hover:bg-blue-50/30">
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {MODULE_LABELS[mod]}
                          {lockedAdminRow && (
                            <span className="ml-2 text-[10px] text-blue-700 font-medium">
                              (Mặc định khóa bảo vệ Admin)
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            disabled={lockedAdminRow}
                            value={entry.scope}
                            onChange={(e) =>
                              updateDraftScope(selectedRbacRole, mod, e.target.value as PermissionScope)
                            }
                            className="px-2.5 py-1 rounded border border-blue-200 bg-white text-xs disabled:bg-slate-100"
                          >
                            {ALL_SCOPES.map((sc) => (
                              <option key={sc} value={sc}>
                                {SCOPE_LABELS[sc]}
                              </option>
                            ))}
                          </select>
                        </td>
                        {ALL_ACTIONS.map((act) => {
                          const checked = entry.scope !== 'none' && entry.actions.includes(act);
                          return (
                            <td key={act} className="py-2.5 px-2 text-center">
                              <input
                                type="checkbox"
                                disabled={lockedAdminRow}
                                checked={checked}
                                onChange={() => toggleDraftAction(selectedRbacRole, mod, act)}
                                className="w-4 h-4 accent-blue-700 cursor-pointer disabled:cursor-not-allowed"
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>
      {pendingCount > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Có <strong>{pendingCount} tài khoản nhân viên tự đăng ký</strong> đang ở trạng thái <strong>Chờ duyệt</strong>. Vui lòng kiểm tra, phân vai trò và phê duyệt.
          </span>
          <button
            type="button"
            onClick={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
            className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
          >
            {statusFilter === 'pending' ? 'Hiện tất cả' : 'Lọc tài khoản Chờ duyệt'}
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-blue-100 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm theo tên đăng nhập, họ tên, khoa/phòng, vai trò..."
            className="w-full pl-9 pr-3 py-2 border border-blue-200 rounded-lg text-xs"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[
            { id: 'all', label: `Tất cả (${accounts.length})` },
            { id: 'active', label: 'Hoạt động' },
            { id: 'pending', label: `Chờ duyệt (${pendingCount})` },
            { id: 'locked', label: 'Bị khóa' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
              className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-blue-700 text-white'
                  : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                <th className="py-3 px-4">Tên đăng nhập</th>
                <th className="py-3 px-4">Họ tên</th>
                <th className="py-3 px-4">Vai trò</th>
                <th className="py-3 px-4">Khoa / Phòng</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Lần đăng nhập gần nhất</th>
                <th className="py-3 px-4 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-50 text-xs">
              {filtered.map((acc) => {
                const isTempLocked = Boolean(
                  acc.active && !acc.pendingApproval && acc.lockedUntil && new Date(acc.lockedUntil).getTime() > Date.now()
                );
                const linkedRoster = roster.find((r) => r.id === acc.employeeId);
                return (
                  <tr key={acc.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-blue-900">{acc.username}</p>
                      <p className="text-[11px] text-slate-500">{acc.email}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{acc.fullName}</p>
                      {linkedRoster && (
                        <p className="text-[11px] font-mono text-blue-700">
                          {linkedRoster.empCode}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold text-blue-800">
                      {acc.pendingApproval ? (
                        <span className="text-amber-700">Chưa phân vai trò</span>
                      ) : (
                        HR_ROLE_LABELS[acc.role]
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {acc.assignedDepartments?.length
                        ? acc.assignedDepartments.join(', ')
                        : acc.department || 'Toàn bệnh viện'}
                    </td>
                    <td className="py-3 px-4">
                      {acc.pendingApproval ? (
                        <span className="font-semibold text-amber-700">Chờ duyệt</span>
                      ) : !acc.active ? (
                        <span className="font-semibold text-red-700">Bị khóa</span>
                      ) : isTempLocked ? (
                        <span className="font-semibold text-amber-700">Tạm khóa 5p</span>
                      ) : (
                        <span className="font-semibold text-emerald-700">Hoạt động</span>
                      )}
                      {acc.mustChangePassword && !acc.pendingApproval && (
                        <p className="text-[11px] text-amber-700">Phải đổi MK lần đầu</p>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {acc.lastLoginAt ? formatTimestamp(acc.lastLoginAt) : 'Chưa đăng nhập'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {acc.pendingApproval && (
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMsg(null);
                              setApproveAcc(acc);
                              setApproveForm({
                                role: acc.role || 'employee',
                                employeeId: acc.employeeId || '',
                                assignedDepartments:
                                  acc.assignedDepartments?.length
                                    ? acc.assignedDepartments
                                    : acc.department
                                    ? [acc.department]
                                    : [],
                              });
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <UserCheck className="w-3 h-3" />
                            Duyệt
                          </button>
                        )}

                        {isTempLocked && (
                          <button
                            type="button"
                            onClick={() => void handleUnlockTempLock(acc)}
                            className="px-2.5 py-1 rounded border border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold cursor-pointer"
                          >
                            Gỡ tạm khóa
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            setResetTarget(acc);
                            setTempPassword('');
                            setShowResetPwd(true);
                          }}
                          className="px-2.5 py-1 rounded border border-blue-200 text-blue-800 hover:bg-blue-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          Đặt lại mật khẩu
                        </button>

                        {acc.role !== 'super_admin' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setEditAcc(acc);
                                setEditForm({
                                  role: acc.role,
                                  employeeId: acc.employeeId || '',
                                  assignedDepartments: acc.assignedDepartments || [],
                                });
                              }}
                              className="px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 font-semibold cursor-pointer"
                            >
                              Đổi vai trò
                            </button>

                            {!acc.pendingApproval && (
                              <button
                                type="button"
                                onClick={() => void handleToggleLock(acc)}
                                className={`px-2.5 py-1 rounded border font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                  acc.active
                                    ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                                    : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                }`}
                              >
                                {acc.active ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                                {acc.active ? 'Khóa' : 'Mở khóa'}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setErrorMsg(null);
                                setDeleteTarget(acc);
                              }}
                              className="px-2.5 py-1 rounded border border-red-200 text-red-700 hover:bg-red-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Xóa
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    Không có tài khoản nào phù hợp với bộ lọc hiện tại.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
        </>
      )}

      {/* One-time Password Reveal Modal (NEVER persisted or shown again once closed) */}
      {oneTimeCredentials && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-emerald-200 w-full max-w-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-emerald-700 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5" />
                <h3 className="font-display font-bold text-base">{oneTimeTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOneTimeCredentials(null)}
                className="cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                <strong>Lưu ý bảo mật:</strong> Mật khẩu tạm dưới đây chỉ hiển thị <strong>DUY NHẤT MỘT LẦN</strong> ngay lúc này và không được lưu dạng văn bản thường. Vui lòng sao chép để gửi cho người dùng; khi đăng nhập lần đầu, hệ thống sẽ bắt buộc người dùng tự đổi mật khẩu mới.
              </div>
              <div className="border border-blue-100 rounded-xl divide-y divide-blue-50">
                {oneTimeCredentials.map((item) => (
                  <div key={item.username} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        <span className="font-mono text-blue-800">{item.username}</span> · {item.fullName}
                      </p>
                      <p className="text-[11px] text-slate-500">{HR_ROLE_LABELS[item.role]}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <code className="px-2.5 py-1 rounded bg-slate-100 border border-slate-200 font-mono font-bold text-slate-900 select-all">
                        {item.temporaryPassword}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(item.temporaryPassword, item.username)}
                        className="px-2.5 py-1 rounded border border-blue-200 text-blue-700 hover:bg-blue-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        {copiedKey === item.username ? 'Đã chép' : 'Sao chép'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2 pt-2">
                {oneTimeCredentials.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        oneTimeCredentials
                          .map((c) => `${c.username} (${HR_ROLE_LABELS[c.role]}): ${c.temporaryPassword}`)
                          .join('\n'),
                        'ALL'
                      )
                    }
                    className="px-3.5 py-2 rounded-lg border border-blue-200 text-blue-800 hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedKey === 'ALL' ? 'Đã sao chép toàn bộ' : 'Sao chép toàn bộ danh sách'}
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => setOneTimeCredentials(null)}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Tôi đã lưu lại, đóng cửa sổ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {isCreateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-lg shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between shrink-0">
              <h3 className="font-display font-bold text-base">Tạo Tài khoản Mới</h3>
              <button type="button" onClick={() => setIsCreateOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tên đăng nhập *</label>
                  <input
                    required
                    value={createForm.username}
                    onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                    placeholder="vd: bs.hung"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">Mật khẩu tạm (≥8 ký tự) *</label>
                    <button
                      type="button"
                      onClick={() =>
                        setCreateForm({ ...createForm, password: generateClientRandomPassword(10) })
                      }
                      className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Tạo ngẫu nhiên
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      required
                      type={showCreatePwd ? 'text' : 'password'}
                      minLength={8}
                      value={createForm.password}
                      onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                      className="w-full pl-3 pr-9 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCreatePwd((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 cursor-pointer"
                    >
                      {showCreatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên *</label>
                  <input
                    required
                    value={createForm.fullName}
                    onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email (tùy chọn)</label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    placeholder="Mặc định theo username"
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vai trò RBAC *</label>
                  <select
                    value={createForm.role}
                    onChange={(e) => setCreateForm({ ...createForm, role: e.target.value as HrRole })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    {ALL_HR_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                      <option key={r} value={r}>
                        {HR_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Liên kết Hồ sơ NV</label>
                  <select
                    value={createForm.employeeId}
                    onChange={(e) => setCreateForm({ ...createForm, employeeId: e.target.value })}
                    className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                  >
                    <option value="">-- Không liên kết --</option>
                    {roster.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.empCode} · {r.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Khoa / Phòng phụ trách (bắt buộc với Trưởng khoa)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2 border border-blue-100 rounded-lg bg-blue-50/30">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={createForm.assignedDepartments.includes(d.name)}
                        onChange={() =>
                          setCreateForm({
                            ...createForm,
                            assignedDepartments: toggleDept(createForm.assignedDepartments, d.name),
                          })
                        }
                      />
                      <span className="truncate">{d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsCreateOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang tạo...' : 'Tạo tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Approve Pending Account Modal */}
      {approveAcc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-emerald-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Phê duyệt Tài khoản · {approveAcc.username}</h3>
              <button type="button" onClick={() => setApproveAcc(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleApproveSubmit} className="p-6 space-y-4">
              <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs text-slate-700">
                <p className="font-semibold text-slate-900">{approveAcc.fullName}</p>
                <p className="font-mono text-[11px] text-slate-500">
                  {approveAcc.username} · {approveAcc.email}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gán vai trò *</label>
                <select
                  value={approveForm.role}
                  onChange={(e) => setApproveForm({ ...approveForm, role: e.target.value as HrRole })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {ALL_HR_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                    <option key={r} value={r}>
                      {HR_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Liên kết Hồ sơ NV (nếu có)</label>
                <select
                  value={approveForm.employeeId}
                  onChange={(e) => setApproveForm({ ...approveForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Tự tạo hồ sơ nhân sự mới khi duyệt --</option>
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.empCode} · {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Khoa / Phòng phụ trách</label>
                <div className="grid grid-cols-1 gap-1 max-h-40 overflow-y-auto p-2 border border-blue-100 rounded-lg">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={approveForm.assignedDepartments.includes(d.name)}
                        onChange={() =>
                          setApproveForm({
                            ...approveForm,
                            assignedDepartments: toggleDept(approveForm.assignedDepartments, d.name),
                          })
                        }
                      />
                      <span>{d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setApproveAcc(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang duyệt...' : 'Phê duyệt & Kích hoạt'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Role / Dept Modal */}
      {editAcc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đổi vai trò &amp; Khoa · {editAcc.username}</h3>
              <button type="button" onClick={() => setEditAcc(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Vai trò</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm({ ...editForm, role: e.target.value as HrRole })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  {ALL_HR_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                    <option key={r} value={r}>
                      {HR_ROLE_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Liên kết Hồ sơ NV</label>
                <select
                  value={editForm.employeeId}
                  onChange={(e) => setEditForm({ ...editForm, employeeId: e.target.value })}
                  className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                >
                  <option value="">-- Không liên kết --</option>
                  {roster.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.empCode} · {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Khoa phụ trách</label>
                <div className="grid grid-cols-1 gap-1 max-h-40 overflow-y-auto p-2 border border-blue-100 rounded-lg">
                  {departments.map((d) => (
                    <label key={d.id} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={editForm.assignedDepartments.includes(d.name)}
                        onChange={() =>
                          setEditForm({
                            ...editForm,
                            assignedDepartments: toggleDept(editForm.assignedDepartments, d.name),
                          })
                        }
                      />
                      <span>{d.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditAcc(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đặt lại Mật khẩu Tạm</h3>
              <button type="button" onClick={() => setResetTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleResetPassword} className="p-6 space-y-4">
              <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs text-slate-700">
                <p>
                  Tài khoản: <strong className="font-mono text-blue-900">{resetTarget.username}</strong>
                </p>
                <p className="text-slate-600">
                  {resetTarget.fullName} · {HR_ROLE_LABELS[resetTarget.role]}
                </p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Mật khẩu tạm mới (≥8 ký tự) *
                  </label>
                  <button
                    type="button"
                    onClick={() => setTempPassword(generateClientRandomPassword(10))}
                    className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    Tạo ngẫu nhiên
                  </button>
                </div>
                <div className="relative">
                  <input
                    required
                    type={showResetPwd ? 'text' : 'password'}
                    minLength={8}
                    value={tempPassword}
                    onChange={(e) => setTempPassword(e.target.value)}
                    placeholder="Nhập mật khẩu tạm hoặc bấm Tạo ngẫu nhiên..."
                    className="w-full pl-3 pr-9 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPwd((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 cursor-pointer"
                  >
                    {showResetPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Sau khi lưu, hệ thống sẽ hiển thị mật khẩu tạm một lần duy nhất để bạn gửi cho người dùng. Người dùng sẽ bị buộc đổi mật khẩu mới khi đăng nhập.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setResetTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang lưu...' : 'Xác nhận đặt lại'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Reset 6 Starter Accounts Modal */}
      {isBulkResetOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 w-full max-w-md shadow-2xl overflow-hidden">
            <div className="bg-blue-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đặt lại MK 6 tài khoản mẫu</h3>
              <button type="button" onClick={() => setIsBulkResetOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleBulkResetStarter} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Cấp lại mật khẩu tạm đồng loạt cho 6 tài khoản còn lại (
                <code className="font-mono text-blue-800">giamdoc, tp_nhansu, nv_nhansu, tk_noi, ketoan, nhanvien</code>
                ) mà không ảnh hưởng tới tài khoản <strong className="font-mono">admin</strong> hay bất kỳ dữ liệu bệnh viện nào.
              </p>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setBulkMode('shared')}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    bulkMode === 'shared'
                      ? 'bg-blue-50 border-blue-600 text-blue-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Đặt 1 mật khẩu chung
                </button>
                <button
                  type="button"
                  onClick={() => setBulkMode('random')}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    bulkMode === 'random'
                      ? 'bg-blue-50 border-blue-600 text-blue-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Tạo ngẫu nhiên từng TK
                </button>
              </div>

              {bulkMode === 'shared' ? (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700">
                      Mật khẩu tạm chung (≥8 ký tự) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setBulkSharedPwd(generateClientRandomPassword(10))}
                      className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Tạo ngẫu nhiên
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      required
                      type={showBulkPwd ? 'text' : 'password'}
                      minLength={8}
                      value={bulkSharedPwd}
                      onChange={(e) => setBulkSharedPwd(e.target.value)}
                      placeholder="Nhập mật khẩu tạm cho 6 tài khoản..."
                      className="w-full pl-3 pr-9 py-2 border border-blue-200 rounded-lg text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBulkPwd((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-700 cursor-pointer"
                    >
                      {showBulkPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs text-blue-900">
                  Hệ thống sẽ sinh 6 mật khẩu ngẫu nhiên an toàn khác nhau và hiển thị một lần sau khi xác nhận.
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setIsBulkResetOpen(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang đặt lại...' : 'Cấp lại mật khẩu 6 tài khoản'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-red-200 w-full max-w-sm shadow-2xl overflow-hidden">
            <div className="bg-red-700 text-white px-6 py-4 flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Xác nhận xóa tài khoản</h3>
              <button type="button" onClick={() => setDeleteTarget(null)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-700 leading-relaxed">
                Bạn có chắc muốn xóa tài khoản <strong className="font-mono text-red-700">{deleteTarget.username}</strong> ({deleteTarget.fullName})? Hành động này thu hồi toàn bộ quyền truy cập của tài khoản đó ngay lập tức.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang xóa...' : 'Xác nhận xóa'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ================= 2. AUDIT LOGS VIEW =================

interface AuditLogsViewProps {
  auditLogs: HrAuditLog[];
  loginLogs: LoginLog[];
  approvalHistory: ApprovalHistoryItem[];
}

export const AuditLogsView: React.FC<AuditLogsViewProps> = ({
  auditLogs,
  loginLogs,
  approvalHistory,
}) => {
  const [tab, setTab] = useState<'audit' | 'login' | 'approvals'>('audit');
  const [search, setSearch] = useState('');

  const filteredAudit = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter(
      (a) =>
        !q ||
        a.actorName.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q) ||
        a.module.toLowerCase().includes(q) ||
        (a.details || '').toLowerCase().includes(q)
    );
  }, [auditLogs, search]);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-lg text-slate-900">
            Nhật ký Hệ thống, Bảo mật & Lịch sử Phê duyệt
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Theo dõi toàn bộ thao tác thay đổi dữ liệu, truy cập trái phép (403), lịch sử đăng nhập và quyết định duyệt
          </p>
        </div>
        <div className="flex bg-blue-50 p-1 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'audit' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Thao tác hệ thống ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('login')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'login' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Nhật ký đăng nhập ({loginLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('approvals')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
              tab === 'approvals' ? 'bg-white text-blue-800 shadow-xs' : 'text-blue-700'
            }`}
          >
            Lịch sử phê duyệt ({approvalHistory.length})
          </button>
        </div>
      </div>

      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-blue-100 p-4">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Lọc theo người thực hiện, hành động, phân hệ hoặc 403..."
                className="w-full pl-9 pr-3 py-2 border border-blue-200 rounded-lg text-xs"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                    <th className="py-3 px-4">Thời gian</th>
                    <th className="py-3 px-4">Người thực hiện</th>
                    <th className="py-3 px-4">Hành động & Phân hệ</th>
                    <th className="py-3 px-4">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 text-xs">
                  {filteredAudit.map((log) => {
                    const isDenied = log.action.includes('403') || log.action.includes('ACCESS_DENIED');
                    return (
                      <tr key={log.id} className={isDenied ? 'bg-red-50/50' : 'hover:bg-blue-50/30'}>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{log.actorName}</p>
                          <p className="text-[11px] text-slate-500">
                            {HR_ROLE_SHORT[log.actorRole as HrRole] || log.actorRole}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className={`font-semibold ${isDenied ? 'text-red-700' : 'text-blue-800'}`}>
                            {log.action}
                          </p>
                          <p className="text-[11px] text-slate-500">{log.module}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-700 max-w-md">{log.details || log.afterSummary || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'login' && (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Tài khoản đăng nhập</th>
                  <th className="py-3 px-4">Kết quả</th>
                  <th className="py-3 px-4">Lý do / Ghi chú</th>
                  <th className="py-3 px-4">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {loginLogs.map((l) => (
                  <tr key={l.id} className={!l.success ? 'bg-red-50/30' : 'hover:bg-blue-50/30'}>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatTimestamp(l.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-mono font-semibold text-slate-900">{l.usernameOrEmail}</p>
                      {l.fullName && <p className="text-[11px] text-slate-500">{l.fullName}</p>}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span className={l.success ? 'text-emerald-700' : 'text-red-700'}>
                        {l.success ? 'Thành công' : 'Thất bại'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{l.reason}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{l.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'approvals' && (
        <div className="bg-white rounded-xl border border-blue-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase text-blue-800">
                  <th className="py-3 px-4">Thời gian</th>
                  <th className="py-3 px-4">Phân hệ & Mã đơn</th>
                  <th className="py-3 px-4">Nội dung & Bước duyệt</th>
                  <th className="py-3 px-4">Người duyệt</th>
                  <th className="py-3 px-4">Quyết định</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {approvalHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-blue-50/30">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatTimestamp(h.actedAt)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-mono font-bold text-blue-800">{h.requestCode}</p>
                      <p className="text-[11px] text-slate-500">{h.module}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{h.targetSummary}</p>
                      <p className="text-[11px] text-slate-500">{h.stepLabel}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-800">{h.actorName}</p>
                      <p className="text-[11px] text-slate-500">{HR_ROLE_SHORT[h.actorRole]}</p>
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span
                        className={
                          h.decision === 'approved'
                            ? 'text-emerald-700'
                            : h.decision === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }
                      >
                        {h.decision === 'approved'
                          ? 'Đã duyệt'
                          : h.decision === 'rejected'
                          ? 'Từ chối'
                          : 'Yêu cầu bổ sung'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
