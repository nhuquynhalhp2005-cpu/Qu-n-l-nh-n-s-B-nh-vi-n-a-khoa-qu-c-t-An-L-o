import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Edit3,
  Eye,
  FileUp,
  History,
  Paperclip,
  Plus,
  Printer,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  CONTRACT_LABELS,
  EMP_STATUS_MAP,
  HR_ROLE_SHORT,
  STAFF_GROUP_LABELS,
  canRoleViewSalary,
  daysUntil,
  exportCsvUtf8,
  formatDateOnly,
  formatTimestamp,
  formatVND,
  generateCode,
  hasPerm,
} from '../../lib/format';
import type {
  ContractRecord,
  ContractType,
  EmployeeProfileEditLog,
  EmployeeWorkHistoryItem,
  EmploymentStatus,
  HrAccount,
  HrDepartment,
  HrEmployee,
  HrPosition,
  HrRole,
  MedicalLicense,
  ProfileChangeRequest,
  RolePermissionEntry,
  SystemConfig,
} from '../../types/hr';

interface EmployeeDirectoryViewProps {
  currentUser: HrAccount;
  role: HrRole;
  permissions: RolePermissionEntry[];
  systemConfig?: SystemConfig | null;
  departments: HrDepartment[];
  positions: HrPosition[];
  employees: HrEmployee[];
  workHistory: EmployeeWorkHistoryItem[];
  profileChangeRequests: ProfileChangeRequest[];
  profileEditLogs: EmployeeProfileEditLog[];
  contracts: ContractRecord[];
  licenses: MedicalLicense[];
  initialOpenEmpId?: string | null;
  onConsumeInitialOpen?: () => void;
  onOpenOnboarding?: () => void;
  onRefresh: () => Promise<void>;
}

interface EmployeeFormState {
  empCode: string;
  fullName: string;
  gender: 'Nam' | 'Nữ' | 'Khác';
  dob: string;
  phone: string;
  email: string;
  address: string;
  cccd: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  department: string;
  positionId: string;
  title: string;
  degree: string;
  specialty: string;
  contractType: ContractType;
  joinDate: string;
  contractEndDate: string;
  baseSalary: string;
  allowance: string;
  status: EmploymentStatus;
}

interface Profile360Draft {
  fullName: string;
  gender: 'Nam' | 'Nữ' | 'Khác';
  dob: string;
  phone: string;
  email: string;
  cccd: string;
  title: string;
  degree: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  department: string;
}

const emptyForm = (defaultDept: string): EmployeeFormState => ({
  empCode: generateCode('AL-NV'),
  fullName: '',
  gender: 'Nam',
  dob: '',
  phone: '',
  email: '',
  address: '',
  cccd: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  department: defaultDept,
  positionId: '',
  title: 'Bác sĩ điều trị',
  degree: '',
  specialty: '',
  contractType: 'fixed_term',
  joinDate: new Date().toISOString().slice(0, 10),
  contractEndDate: '',
  baseSalary: '18000000',
  allowance: '3500000',
  status: 'active',
});

const VN_PHONE_REGEX = /^0\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CCCD_REGEX = /^\d{12}$/;
const AUTO_TRANSFER_ID = 'tmp_auto_transfer';
const PAGE_SIZE = 8;

function isSafeDownloadUrl(url?: string): boolean {
  if (!url) return false;
  return (
    /^https:\/\/[^\s<>"']+$/i.test(url) ||
    /^data:(application\/pdf|image\/(png|jpeg|jpg|webp)|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document);base64,[A-Za-z0-9+/=]+$/i.test(
      url
    )
  );
}

export const EmployeeDirectoryView: React.FC<EmployeeDirectoryViewProps> = ({
  currentUser,
  role,
  permissions,
  systemConfig,
  departments,
  positions,
  employees,
  workHistory,
  profileChangeRequests,
  profileEditLogs,
  contracts,
  licenses,
  initialOpenEmpId,
  onConsumeInitialOpen,
  onOpenOnboarding,
  onRefresh,
}) => {
  const canCreate = hasPerm(permissions, role, 'employees', 'create');
  const canUpdate = hasPerm(permissions, role, 'employees', 'update');
  const canExport = hasPerm(permissions, role, 'employees', 'export');
  const canPrint = hasPerm(permissions, role, 'employees', 'print');
  const canViewSalary = canRoleViewSalary(role, systemConfig?.showSalaryToHr ?? true);
  const isAccountant = role === 'accountant';

  const isAdminOrHr = ['super_admin', 'hr_manager', 'hr_staff'].includes(role);
  const canFullEdit = isAdminOrHr && canUpdate;
  const canSelfEditEmp = (emp: HrEmployee) =>
    role === 'employee' && canUpdate && currentUser.employeeId === emp.id;
  const canEditEmp = (emp: HrEmployee) => canFullEdit || canSelfEditEmp(emp);

  const [tab, setTab] = useState<'list' | 'requests'>('list');
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EmploymentStatus>('ALL');
  const [page, setPage] = useState(1);

  // Create new employee modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [form, setForm] = useState<EmployeeFormState>(() =>
    emptyForm(departments[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch')
  );
  const [savingCreate, setSavingCreate] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Import CSV modal
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);

  // 360 Detail / Inline Edit modal state
  const [detailEmpId, setDetailEmpId] = useState<string | null>(null);
  const [isEditing360, setIsEditing360] = useState(false);
  const [draftProfile, setDraftProfile] = useState<Profile360Draft | null>(null);
  const [draftWorkHistory, setDraftWorkHistory] = useState<EmployeeWorkHistoryItem[]>([]);
  const [draftContracts, setDraftContracts] = useState<ContractRecord[]>([]);
  const [draftLicenses, setDraftLicenses] = useState<MedicalLicense[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving360, setSaving360] = useState(false);
  const [save360Error, setSave360Error] = useState<string | null>(null);
  const [save360Success, setSave360Success] = useState<string | null>(null);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const activeDetailEmp = useMemo(
    () => (detailEmpId ? employees.find((e) => e.id === detailEmpId) || null : null),
    [detailEmpId, employees]
  );

  const activeDetailWorkHistory = useMemo(
    () => (activeDetailEmp ? workHistory.filter((w) => w.employeeId === activeDetailEmp.id) : []),
    [workHistory, activeDetailEmp]
  );

  const activeDetailContracts = useMemo(
    () => (activeDetailEmp ? contracts.filter((c) => c.employeeId === activeDetailEmp.id) : []),
    [contracts, activeDetailEmp]
  );

  const activeDetailLicenses = useMemo(
    () => (activeDetailEmp ? licenses.filter((l) => l.employeeId === activeDetailEmp.id) : []),
    [licenses, activeDetailEmp]
  );

  const activeDetailEditLogs = useMemo(
    () => (activeDetailEmp ? profileEditLogs.filter((l) => l.employeeId === activeDetailEmp.id) : []),
    [profileEditLogs, activeDetailEmp]
  );

  const buildDraftFromEmp = (emp: HrEmployee): Profile360Draft => ({
    fullName: emp.fullName,
    gender: emp.gender,
    dob: emp.dob || '',
    phone: emp.phone,
    email: emp.email || '',
    cccd: emp.cccd || '',
    title: emp.title,
    degree: emp.degree || '',
    address: emp.address || '',
    emergencyContactName: emp.emergencyContactName || '',
    emergencyContactPhone: emp.emergencyContactPhone || '',
    department: emp.department,
  });

  const resetDraftsForEmployee = (emp: HrEmployee) => {
    setDraftProfile(buildDraftFromEmp(emp));
    setDraftWorkHistory(
      workHistory.filter((w) => w.employeeId === emp.id).map((w) => ({ ...w }))
    );
    setDraftContracts(
      contracts.filter((c) => c.employeeId === emp.id).map((c) => ({ ...c }))
    );
    setDraftLicenses(
      licenses.filter((l) => l.employeeId === emp.id).map((l) => ({ ...l }))
    );
    setFieldErrors({});
    setSave360Error(null);
  };

  const openDetail360 = (emp: HrEmployee, startInEdit: boolean) => {
    setDetailEmpId(emp.id);
    resetDraftsForEmployee(emp);
    setSave360Success(null);
    setShowDiscardConfirm(false);
    setIsEditing360(startInEdit && canEditEmp(emp));
  };

  useEffect(() => {
    if (!initialOpenEmpId) return;
    const target = employees.find((e) => e.id === initialOpenEmpId);
    if (target) {
      setTab('list');
      openDetail360(target, false);
      onConsumeInitialOpen?.();
    }
  }, [initialOpenEmpId, employees]);

  useEffect(() => {
    if (activeDetailEmp && !isEditing360) {
      setDraftProfile(buildDraftFromEmp(activeDetailEmp));
      setDraftWorkHistory(activeDetailWorkHistory.map((w) => ({ ...w })));
      setDraftContracts(activeDetailContracts.map((c) => ({ ...c })));
      setDraftLicenses(activeDetailLicenses.map((l) => ({ ...l })));
    }
  }, [
    activeDetailEmp,
    isEditing360,
    activeDetailWorkHistory,
    activeDetailContracts,
    activeDetailLicenses,
  ]);

  const hasUnsavedChanges = useMemo(() => {
    if (!isEditing360 || !activeDetailEmp || !draftProfile) return false;
    const orig = buildDraftFromEmp(activeDetailEmp);
    if (canSelfEditEmp(activeDetailEmp)) {
      return (
        draftProfile.phone !== orig.phone ||
        draftProfile.address !== orig.address ||
        draftProfile.emergencyContactName !== orig.emergencyContactName ||
        draftProfile.emergencyContactPhone !== orig.emergencyContactPhone
      );
    }
    const scalarChanged = JSON.stringify(draftProfile) !== JSON.stringify(orig);
    const workChanged =
      JSON.stringify(draftWorkHistory) !== JSON.stringify(activeDetailWorkHistory);
    const contractsChanged =
      JSON.stringify(draftContracts) !== JSON.stringify(activeDetailContracts);
    const licensesChanged =
      JSON.stringify(draftLicenses) !== JSON.stringify(activeDetailLicenses);
    return scalarChanged || workChanged || contractsChanged || licensesChanged;
  }, [
    isEditing360,
    activeDetailEmp,
    draftProfile,
    draftWorkHistory,
    draftContracts,
    draftLicenses,
    activeDetailWorkHistory,
    activeDetailContracts,
    activeDetailLicenses,
  ]);

  const handleRequestClose360 = () => {
    if (isEditing360 && hasUnsavedChanges) {
      setShowDiscardConfirm(true);
      return;
    }
    setIsEditing360(false);
    setShowDiscardConfirm(false);
    setDetailEmpId(null);
  };

  const handleCancelEdit360 = () => {
    if (activeDetailEmp) {
      resetDraftsForEmployee(activeDetailEmp);
    }
    setIsEditing360(false);
    setShowDiscardConfirm(false);
  };

  const handleDepartmentChangeIn360 = (newDept: string) => {
    if (!draftProfile || !activeDetailEmp) return;
    setDraftProfile({ ...draftProfile, department: newDept });
    const today = new Date().toISOString().slice(0, 10);

    setDraftWorkHistory((prev) => {
      const withoutAuto = prev.filter((w) => w.id !== AUTO_TRANSFER_ID);
      if (newDept !== activeDetailEmp.department) {
        return [
          {
            id: AUTO_TRANSFER_ID,
            employeeId: activeDetailEmp.id,
            fromDepartment: activeDetailEmp.department,
            toDepartment: newDept,
            fromTitle: activeDetailEmp.title,
            toTitle: draftProfile.title.trim() || activeDetailEmp.title,
            effectiveDate: today,
            note: 'Điều chuyển khoa/phòng công tác',
            createdAt: new Date().toISOString(),
          },
          ...withoutAuto,
        ];
      }
      return withoutAuto;
    });
  };

  const validate360Draft = (): boolean => {
    if (!activeDetailEmp || !draftProfile) return false;
    const errors: Record<string, string> = {};

    if (!VN_PHONE_REGEX.test(draftProfile.phone.trim())) {
      errors.phone = 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).';
    }
    if (
      draftProfile.emergencyContactPhone.trim() &&
      !VN_PHONE_REGEX.test(draftProfile.emergencyContactPhone.trim())
    ) {
      errors.emergencyContactPhone = 'SĐT liên hệ khẩn cấp phải gồm 10 chữ số (bắt đầu bằng 0).';
    }

    if (canFullEdit) {
      if (!draftProfile.fullName.trim()) {
        errors.fullName = 'Họ và tên không được để trống.';
      }
      if (draftProfile.email.trim()) {
        if (!EMAIL_REGEX.test(draftProfile.email.trim())) {
          errors.email = 'Email công vụ không đúng định dạng.';
        } else if (
          employees.some(
            (e) =>
              e.id !== activeDetailEmp.id &&
              e.email?.toLowerCase() === draftProfile.email.trim().toLowerCase()
          )
        ) {
          errors.email = 'Email này đã được sử dụng cho nhân viên khác.';
        }
      }
      if (draftProfile.cccd.trim()) {
        if (!CCCD_REGEX.test(draftProfile.cccd.trim())) {
          errors.cccd = 'Số CCCD phải gồm đúng 12 chữ số.';
        } else if (
          employees.some(
            (e) => e.id !== activeDetailEmp.id && e.cccd === draftProfile.cccd.trim()
          )
        ) {
          errors.cccd = 'Số CCCD này đã tồn tại trên hồ sơ khác.';
        }
      }
      if (!draftProfile.title.trim()) {
        errors.title = 'Chức danh không được để trống.';
      }
      if (!draftProfile.department.trim()) {
        errors.department = 'Vui lòng chọn Khoa/Phòng đang công tác.';
      }

      draftWorkHistory.forEach((w, idx) => {
        if (!w.toDepartment.trim() || !w.effectiveDate.trim()) {
          errors[`wh_${idx}`] = 'Vui lòng nhập đầy đủ Khoa/Phòng và Từ ngày.';
        }
      });

      const seenContractNos = new Set<string>();
      draftContracts.forEach((c, idx) => {
        const no = c.contractNo.trim();
        if (!no || !c.startDate.trim()) {
          errors[`ctr_${idx}`] = 'Vui lòng nhập Số hợp đồng và Ngày bắt đầu.';
          return;
        }
        const low = no.toLowerCase();
        if (seenContractNos.has(low)) {
          errors[`ctr_${idx}`] = `Số hợp đồng "${no}" bị trùng trong hồ sơ.`;
          return;
        }
        seenContractNos.add(low);
        if (
          contracts.some(
            (existing) =>
              existing.employeeId !== activeDetailEmp.id &&
              existing.contractNo.toLowerCase() === low
          )
        ) {
          errors[`ctr_${idx}`] = `Số hợp đồng "${no}" đã thuộc về nhân viên khác.`;
        }
      });

      draftLicenses.forEach((l, idx) => {
        if (
          !l.licenseNumber.trim() ||
          !l.issueDate.trim() ||
          !l.issuedBy.trim() ||
          !l.scopeOfPractice.trim() ||
          !l.expiryDate.trim()
        ) {
          errors[`lic_${idx}`] =
            'Vui lòng nhập đủ Số chứng chỉ, Ngày cấp, Nơi cấp, Phạm vi chuyên môn và Ngày hết hạn.';
        }
      });
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave360 = async () => {
    if (!activeDetailEmp || !draftProfile) return;
    setSave360Error(null);
    setSave360Success(null);

    if (!validate360Draft()) {
      setSave360Error('Vui lòng kiểm tra và sửa các ô nhập chưa hợp lệ bên dưới.');
      return;
    }

    setSaving360(true);
    try {
      const isSelfOnly = canSelfEditEmp(activeDetailEmp) && !canFullEdit;
      const payload = isSelfOnly
        ? {
            phone: draftProfile.phone.trim(),
            address: draftProfile.address.trim(),
            emergencyContactName: draftProfile.emergencyContactName.trim(),
            emergencyContactPhone: draftProfile.emergencyContactPhone.trim(),
          }
        : {
            fullName: draftProfile.fullName.trim(),
            gender: draftProfile.gender,
            dob: draftProfile.dob.trim(),
            phone: draftProfile.phone.trim(),
            email: draftProfile.email.trim(),
            cccd: draftProfile.cccd.trim(),
            title: draftProfile.title.trim(),
            degree: draftProfile.degree.trim(),
            address: draftProfile.address.trim(),
            emergencyContactName: draftProfile.emergencyContactName.trim(),
            emergencyContactPhone: draftProfile.emergencyContactPhone.trim(),
            department: draftProfile.department,
            workHistory: draftWorkHistory.map((w) => ({
              ...w,
              id: w.id === AUTO_TRANSFER_ID ? undefined : w.id,
              toDepartment: w.toDepartment.trim(),
              fromDepartment: w.fromDepartment?.trim() || undefined,
              toTitle: (w.toTitle || draftProfile.title).trim(),
              effectiveDate: w.effectiveDate.trim(),
              endDate: w.endDate?.trim() || undefined,
              note: w.note?.trim() || undefined,
            })),
            contracts: draftContracts.map((c) => ({
              id: c.id.startsWith('tmp_') ? undefined : c.id,
              contractNo: c.contractNo.trim(),
              contractType: c.contractType,
              startDate: c.startDate.trim(),
              endDate: c.contractType === 'permanent' ? undefined : c.endDate?.trim() || undefined,
              attachmentName: c.attachmentName,
              attachmentDataUrl: c.attachmentDataUrl,
              notes: c.notes,
            })),
            licenses: draftLicenses.map((l) => ({
              id: l.id.startsWith('tmp_') ? undefined : l.id,
              licenseNumber: l.licenseNumber.trim(),
              issueDate: l.issueDate.trim(),
              issuedBy: l.issuedBy.trim(),
              scopeOfPractice: l.scopeOfPractice.trim(),
              expiryDate: l.expiryDate.trim(),
              cmeHours: l.cmeHours,
              cmeRequired: l.cmeRequired,
            })),
          };

      await apiFetch(`/api/employees/${activeDetailEmp.id}/profile-360`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });

      await onRefresh();
      setIsEditing360(false);
      setFieldErrors({});
      setSave360Success('Đã cập nhật hồ sơ');
    } catch (err) {
      setSave360Error(err instanceof Error ? err.message : 'Không thể lưu thay đổi hồ sơ.');
    } finally {
      setSaving360(false);
    }
  };

  const handleContractFileUpload = (index: number, file?: File) => {
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setFieldErrors((prev) => ({
        ...prev,
        [`ctr_${index}`]: 'File đính kèm tối đa 1.5MB.',
      }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!isSafeDownloadUrl(result)) {
        setFieldErrors((prev) => ({
          ...prev,
          [`ctr_${index}`]: 'Định dạng file không được hỗ trợ (chỉ nhận PDF, PNG, JPG, WEBP, DOC, DOCX).',
        }));
        return;
      }
      setFieldErrors((prev) => {
        const copy = { ...prev };
        delete copy[`ctr_${index}`];
        return copy;
      });
      setDraftContracts((prev) =>
        prev.map((item, i) =>
          i === index
            ? { ...item, attachmentName: file.name, attachmentDataUrl: result }
            : item
        )
      );
    };
    reader.readAsDataURL(file);
  };

  const filteredEmployees = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter !== 'ALL' && e.department !== deptFilter) return false;
      if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.empCode.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q) ||
        (e.cccd || '').toLowerCase().includes(q)
      );
    });
  }, [employees, searchTerm, deptFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / PAGE_SIZE));
  const pagedEmployees = useMemo(() => {
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredEmployees.slice(start, start + PAGE_SIZE);
  }, [filteredEmployees, page, totalPages]);

  const openCreateModal = () => {
    setForm(emptyForm(departments[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch'));
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.empCode.trim() || !form.phone.trim() || !form.title.trim()) {
      setFormError('Vui lòng nhập đầy đủ Mã NV, Họ tên, Số điện thoại và Chức danh.');
      return;
    }
    if (!VN_PHONE_REGEX.test(form.phone.trim())) {
      setFormError('Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).');
      return;
    }
    if (form.cccd.trim() && !CCCD_REGEX.test(form.cccd.trim())) {
      setFormError('Số CCCD phải gồm đúng 12 chữ số.');
      return;
    }
    if (form.email.trim() && !EMAIL_REGEX.test(form.email.trim())) {
      setFormError('Email công vụ không đúng định dạng.');
      return;
    }

    setSavingCreate(true);
    setFormError(null);
    try {
      const payload = {
        empCode: form.empCode.trim(),
        fullName: form.fullName.trim(),
        gender: form.gender,
        dob: form.dob.trim() || undefined,
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        cccd: form.cccd.trim() || undefined,
        emergencyContactName: form.emergencyContactName.trim() || undefined,
        emergencyContactPhone: form.emergencyContactPhone.trim() || undefined,
        department: form.department,
        positionId: form.positionId || undefined,
        title: form.title.trim(),
        degree: form.degree.trim() || undefined,
        specialty: form.specialty.trim() || undefined,
        contractType: form.contractType,
        joinDate: form.joinDate,
        contractEndDate: form.contractEndDate.trim() || undefined,
        baseSalary: Math.max(0, Number(form.baseSalary) || 0),
        allowance: Math.max(0, Number(form.allowance) || 0),
        status: form.status,
      };

      await apiFetch('/api/employees', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      await onRefresh();
      setIsModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể tạo hồ sơ nhân sự.');
    } finally {
      setSavingCreate(false);
    }
  };

  const handleExportCsv = () => {
    exportCsvUtf8(
      `ho-so-nhan-su-an-lao-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Mã NV',
        'Họ và tên',
        'Giới tính',
        'Ngày sinh',
        'SĐT',
        'Email',
        'Khoa/Phòng',
        'Chức danh',
        'Học vị',
        'Loại HĐ',
        'Ngày vào',
        'Trạng thái',
      ],
      filteredEmployees.map((e) => [
        e.empCode,
        e.fullName,
        e.gender,
        e.dob || '',
        e.phone,
        e.email || '',
        e.department,
        e.title,
        e.degree || '',
        CONTRACT_LABELS[e.contractType],
        e.joinDate,
        EMP_STATUS_MAP[e.status].label,
      ])
    );
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportResult(null);
    const lines = importText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const rows = lines.map((line) => {
      const parts = line.split(/[,\t;]/).map((p) => p.trim());
      return {
        empCode: parts[0],
        fullName: parts[1],
        phone: parts[2],
        department: parts[3] || departments[0]?.name,
        title: parts[4] || 'Bác sĩ điều trị',
        email: parts[5] || undefined,
        cccd: parts[6] || undefined,
      };
    });

    setSavingCreate(true);
    try {
      const res = await apiFetch<{ importedCount: number; errors: string[] }>('/api/employees/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      await onRefresh();
      setImportResult(
        `Đã import ${res.importedCount} nhân sự.${res.errors.length ? ` Bỏ qua ${res.errors.length} dòng: ${res.errors.join(' | ')}` : ''}`
      );
      if (res.errors.length === 0) setImportText('');
    } catch (err) {
      setImportResult(err instanceof Error ? err.message : 'Lỗi import danh sách.');
    } finally {
      setSavingCreate(false);
    }
  };

  const handleReviewChangeReq = async (id: string, status: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/profile-change-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không thể xử lý yêu cầu.');
    }
  };

  const handlePrintProfile = (emp: HrEmployee) => {
    openDetail360(emp, false);
    setTimeout(() => window.print(), 120);
  };

  const renderLicenseWarning = (expiryDate: string) => {
    const days = daysUntil(expiryDate);
    if (days <= 0) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded">
          <AlertTriangle className="w-3 h-3" />
          Đã hết hạn
        </span>
      );
    }
    if (days <= 90) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
          <AlertTriangle className="w-3 h-3" />
          Sắp hết hạn ({days} ngày)
        </span>
      );
    }
    return (
      <span className="text-[11px] font-semibold text-emerald-700">
        Còn hiệu lực
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            {role === 'employee'
              ? 'Hồ sơ Cá nhân của tôi (360°)'
              : isAccountant
              ? 'Thông tin Nhân sự Cơ bản (Phục vụ Tiền lương)'
              : 'Hồ sơ Nhân viên Bệnh viện (360°)'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {role === 'employee'
              ? 'Xem thông tin lý lịch cá nhân, hợp đồng, chứng chỉ và tự cập nhật số điện thoại, địa chỉ, liên hệ khẩn cấp.'
              : isAccountant
              ? 'Xem danh sách nhân sự cơ bản, số CCCD đầy đủ và mức lương tham chiếu để lập bảng lương hàng tháng.'
              : 'Quản lý lý lịch cán bộ, quá trình công tác, hợp đồng, chứng chỉ và tiếp nhận yêu cầu cập nhật từ nhân viên.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white text-blue-800 hover:bg-blue-50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Xuất CSV
            </button>
          )}
          {canCreate && isAdminOrHr && (
            <>
              <button
                type="button"
                onClick={() => {
                  setImportResult(null);
                  setImportOpen(true);
                }}
                className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white text-blue-800 hover:bg-blue-50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={() => (onOpenOnboarding ? onOpenOnboarding() : openCreateModal())}
                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Thêm nhân sự mới
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      {!isAccountant && role !== 'employee' && (
        <div className="no-print flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'list'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            Danh sách hồ sơ ({employees.length})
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
            Yêu cầu cập nhật hồ sơ ({profileChangeRequests.filter((r) => r.status === 'pending').length} chờ duyệt)
          </button>
        </div>
      )}

      {tab === 'list' && (
        <>
          <div className="no-print bg-white rounded-xl border border-blue-100 p-4 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPage(1);
                }}
                placeholder="Tìm mã NV, họ tên, CCCD, SĐT, chức danh..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-blue-100 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <select
              value={deptFilter}
              onChange={(e) => {
                setDeptFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">Tất cả Khoa / Phòng được phép xem</option>
              {departments.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | EmploymentStatus);
                setPage(1);
              }}
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">Tất cả trạng thái công tác</option>
              <option value="active">Đang công tác</option>
              <option value="on_leave">Đang nghỉ phép</option>
              <option value="maternity">Nghỉ thai sản</option>
              <option value="suspended">Tạm hoãn HĐ</option>
              <option value="resigned">Đã nghỉ việc</option>
            </select>
          </div>

          <div className="no-print bg-white rounded-xl border border-blue-100 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] uppercase tracking-wider text-blue-900 font-semibold">
                    <th className="py-3 px-4">Mã NV / Họ tên</th>
                    <th className="py-3 px-4">Khoa / Chức danh</th>
                    <th className="py-3 px-4">Liên hệ</th>
                    <th className="py-3 px-4">Hợp đồng</th>
                    <th className="py-3 px-4 text-right">Lương + PC</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-4 text-right">Chi tiết &amp; Sửa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-50 text-sm">
                  {pagedEmployees.map((emp) => {
                    const st = EMP_STATUS_MAP[emp.status];
                    return (
                      <tr key={emp.id} className="hover:bg-blue-50/40 transition-colors">
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900">{emp.fullName}</p>
                          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                            {emp.empCode} · {emp.gender}
                          </p>
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-medium text-slate-800">{emp.department}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {emp.title}
                            {emp.degree ? ` · ${emp.degree}` : ''}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-700">
                          <p className="font-mono tabular-nums">{emp.phone}</p>
                          <p className="text-slate-500 truncate max-w-[180px]">{emp.email || '—'}</p>
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <p className="font-medium text-slate-800">{CONTRACT_LABELS[emp.contractType]}</p>
                          <p className="text-slate-500 font-mono tabular-nums mt-0.5">
                            Vào: {formatDateOnly(emp.joinDate)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                          {canViewSalary && emp.baseSalary > 0 ? (
                            <>
                              <p className="font-semibold text-slate-900">
                                {formatVND(emp.baseSalary + emp.allowance)}
                              </p>
                              <p className="text-[11px] text-slate-500">CB: {formatVND(emp.baseSalary)}</p>
                            </>
                          ) : (
                            <span className="font-sans text-xs text-slate-400">Đã ẩn theo phân quyền</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold">
                          <span className={st.colorClass}>{st.label}</span>
                        </td>
                        <td className="py-3.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openDetail360(emp, false)}
                              className="px-2.5 py-1.5 rounded-md border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              360°
                            </button>
                            {canEditEmp(emp) && (
                              <button
                                type="button"
                                onClick={() => openDetail360(emp, true)}
                                className="px-2.5 py-1.5 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Sửa
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {pagedEmployees.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-slate-500">
                        Không tìm thấy hồ sơ nhân sự nào phù hợp bộ lọc.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-blue-50 flex items-center justify-between text-xs text-slate-600">
                <span className="font-mono">
                  Trang {Math.min(page, totalPages)} / {totalPages} · Tổng {filteredEmployees.length} hồ sơ
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded border border-blue-200 disabled:opacity-40 cursor-pointer"
                  >
                    Trước
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1 rounded border border-blue-200 disabled:opacity-40 cursor-pointer"
                  >
                    Sau
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'requests' && (
        <div className="no-print space-y-3">
          {profileChangeRequests.map((req) => (
            <div
              key={req.id}
              className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
            >
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900">
                  {req.employeeName}{' '}
                  <span className="font-mono text-xs font-normal text-slate-500">· {req.requestCode}</span>
                </p>
                <p className="text-xs text-slate-600">
                  Đề nghị cập nhật: <strong>{req.fieldLabel}</strong> →{' '}
                  <span className="text-blue-800 font-semibold">{req.newValue}</span>
                </p>
                <p className="text-xs text-slate-500">Lý do: {req.reason}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {req.status === 'pending' && isAdminOrHr ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleReviewChangeReq(req.id, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Chấp thuận
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewChangeReq(req.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 text-xs font-semibold cursor-pointer"
                    >
                      Từ chối
                    </button>
                  </>
                ) : (
                  <span className="text-xs font-semibold text-slate-600">
                    {req.status === 'approved'
                      ? `Đã duyệt (${req.reviewedBy || 'HR'})`
                      : req.status === 'rejected'
                      ? 'Từ chối'
                      : 'Chờ Phòng Nhân sự'}
                  </span>
                )}
              </div>
            </div>
          ))}
          {profileChangeRequests.length === 0 && (
            <div className="bg-white rounded-xl border border-blue-100 p-8 text-center text-sm text-slate-500">
              Chưa có yêu cầu chỉnh sửa hồ sơ nào.
            </div>
          )}
        </div>
      )}

      {/* 360 Detail + Inline Edit Modal */}
      {activeDetailEmp && draftProfile && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4 overflow-y-auto">
          <div className="relative bg-white rounded-2xl border border-blue-100 max-w-4xl w-full shadow-xl overflow-hidden my-6">
            {/* Header */}
            <div className="no-print px-6 py-4 bg-blue-700 text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display font-bold text-base truncate">
                  Hồ sơ 360°: {isEditing360 ? draftProfile.fullName || activeDetailEmp.fullName : activeDetailEmp.fullName}
                </h3>
                <p className="text-xs text-blue-100 font-mono truncate">
                  {activeDetailEmp.empCode} · {isEditing360 ? draftProfile.department : activeDetailEmp.department}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!isEditing360 && canEditEmp(activeDetailEmp) && (
                  <button
                    type="button"
                    onClick={() => {
                      resetDraftsForEmployee(activeDetailEmp);
                      setSave360Success(null);
                      setIsEditing360(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white text-blue-800 hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Chỉnh sửa
                  </button>
                )}
                {!isEditing360 && canPrint && (
                  <button
                    type="button"
                    onClick={() => handlePrintProfile(activeDetailEmp)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white border border-blue-400/50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    In hồ sơ
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRequestClose360}
                  aria-label="Đóng cửa sổ"
                  className="p-1.5 rounded-lg hover:bg-blue-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto text-sm">
              {save360Success && (
                <div className="no-print p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Check className="w-4 h-4 shrink-0" />
                    {save360Success}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSave360Success(null)}
                    className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {save360Error && (
                <div className="no-print p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{save360Error}</span>
                </div>
              )}

              {isEditing360 && !canFullEdit && canSelfEditEmp(activeDetailEmp) && (
                <div className="no-print p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs">
                  Bạn đang ở chế độ tự cập nhật thông tin cá nhân: chỉ được chỉnh sửa <strong>Số điện thoại</strong>, <strong>Địa chỉ</strong> và <strong>Liên hệ khẩn cấp</strong>.
                </div>
              )}

              {/* Core 2-Column Info Box */}
              {!isEditing360 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-blue-50/50 border border-blue-100 rounded-xl p-4 text-xs">
                  <p>
                    <span className="text-slate-500">Họ và tên:</span>{' '}
                    <strong className="text-slate-900">{activeDetailEmp.fullName}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Mã nhân viên:</span>{' '}
                    <strong className="font-mono text-blue-800">{activeDetailEmp.empCode}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Giới tính / Ngày sinh:</span>{' '}
                    {activeDetailEmp.gender} · {formatDateOnly(activeDetailEmp.dob)}
                  </p>
                  <p>
                    <span className="text-slate-500">Số CCCD:</span>{' '}
                    <span className="font-mono">{activeDetailEmp.cccd || 'Chưa cập nhật'}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">Điện thoại:</span>{' '}
                    <span className="font-mono">{activeDetailEmp.phone}</span>
                  </p>
                  <p>
                    <span className="text-slate-500">Email công vụ:</span> {activeDetailEmp.email || '—'}
                  </p>
                  <p>
                    <span className="text-slate-500">Chức danh &amp; Học vị:</span>{' '}
                    {activeDetailEmp.staffGroup ? `${STAFF_GROUP_LABELS[activeDetailEmp.staffGroup]} · ` : ''}
                    {activeDetailEmp.title} {activeDetailEmp.degree ? `(${activeDetailEmp.degree})` : ''}
                  </p>
                  {!isAccountant && (
                    <p>
                      <span className="text-slate-500">Địa chỉ:</span> {activeDetailEmp.address || '—'}
                    </p>
                  )}
                  <p>
                    <span className="text-slate-500">Khoa/Phòng đang công tác:</span>{' '}
                    <strong className="text-slate-900">{activeDetailEmp.department}</strong>
                  </p>
                  {!isAccountant && (
                    <p>
                      <span className="text-slate-500">Liên hệ khẩn cấp:</span>{' '}
                      {activeDetailEmp.emergencyContactName || '—'} ·{' '}
                      <span className="font-mono">{activeDetailEmp.emergencyContactPhone || '—'}</span>
                    </p>
                  )}
                  <p>
                    <span className="text-slate-500">Lương cơ bản &amp; Phụ cấp:</span>{' '}
                    {canViewSalary ? (
                      <span className="font-mono font-semibold text-slate-900">
                        {formatVND(activeDetailEmp.baseSalary)} + {formatVND(activeDetailEmp.allowance)} PC
                      </span>
                    ) : (
                      <span className="text-slate-400">Đã ẩn theo phân quyền</span>
                    )}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-blue-50/50 border border-blue-100 rounded-xl p-4 text-xs">
                  {/* Họ và tên */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Họ và tên *</label>
                    {canFullEdit ? (
                      <>
                        <input
                          type="text"
                          value={draftProfile.fullName}
                          onChange={(e) => {
                            setDraftProfile({ ...draftProfile, fullName: e.target.value });
                            if (fieldErrors.fullName) setFieldErrors({ ...fieldErrors, fullName: '' });
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                            fieldErrors.fullName ? 'border-red-400' : 'border-blue-200'
                          }`}
                        />
                        {fieldErrors.fullName && (
                          <p className="text-red-600 text-[11px] mt-1">{fieldErrors.fullName}</p>
                        )}
                      </>
                    ) : (
                      <p className="py-1.5 font-semibold text-slate-900">{activeDetailEmp.fullName}</p>
                    )}
                  </div>

                  {/* Mã nhân viên (Read-only always) */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Mã nhân viên <span className="text-slate-400 font-normal">(Chỉ xem)</span>
                    </label>
                    <div className="px-3 py-1.5 rounded-lg border border-blue-100 bg-slate-100/80 font-mono font-semibold text-blue-800 select-all">
                      {activeDetailEmp.empCode}
                    </div>
                  </div>

                  {/* Giới tính + Ngày sinh */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Giới tính &amp; Ngày sinh</label>
                    {canFullEdit ? (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={draftProfile.gender}
                          onChange={(e) =>
                            setDraftProfile({
                              ...draftProfile,
                              gender: e.target.value as 'Nam' | 'Nữ' | 'Khác',
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                          <option value="Khác">Khác</option>
                        </select>
                        <input
                          type="date"
                          value={draftProfile.dob}
                          onChange={(e) => setDraftProfile({ ...draftProfile, dob: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    ) : (
                      <p className="py-1.5 text-slate-700">
                        {activeDetailEmp.gender} · {formatDateOnly(activeDetailEmp.dob)}
                      </p>
                    )}
                  </div>

                  {/* Số CCCD */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Số CCCD (12 chữ số)</label>
                    {canFullEdit ? (
                      <>
                        <input
                          type="text"
                          maxLength={12}
                          value={draftProfile.cccd}
                          placeholder="031090001234"
                          onChange={(e) => {
                            setDraftProfile({ ...draftProfile, cccd: e.target.value.replace(/\s/g, '') });
                            if (fieldErrors.cccd) setFieldErrors({ ...fieldErrors, cccd: '' });
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg border bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                            fieldErrors.cccd ? 'border-red-400' : 'border-blue-200'
                          }`}
                        />
                        {fieldErrors.cccd && (
                          <p className="text-red-600 text-[11px] mt-1">{fieldErrors.cccd}</p>
                        )}
                      </>
                    ) : (
                      <p className="py-1.5 font-mono text-slate-700">
                        {activeDetailEmp.cccd || 'Chưa cập nhật'}
                      </p>
                    )}
                  </div>

                  {/* Số điện thoại (Editable by Admin/HR and self employee) */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Số điện thoại (10 số) *</label>
                    <input
                      type="text"
                      maxLength={10}
                      value={draftProfile.phone}
                      placeholder="0912345678"
                      onChange={(e) => {
                        setDraftProfile({ ...draftProfile, phone: e.target.value.replace(/\s/g, '') });
                        if (fieldErrors.phone) setFieldErrors({ ...fieldErrors, phone: '' });
                      }}
                      className={`w-full px-3 py-1.5 rounded-lg border bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        fieldErrors.phone ? 'border-red-400' : 'border-blue-200'
                      }`}
                    />
                    {fieldErrors.phone && (
                      <p className="text-red-600 text-[11px] mt-1">{fieldErrors.phone}</p>
                    )}
                  </div>

                  {/* Email công vụ */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Email công vụ</label>
                    {canFullEdit ? (
                      <>
                        <input
                          type="email"
                          value={draftProfile.email}
                          placeholder="ten@anlaohospital.vn"
                          onChange={(e) => {
                            setDraftProfile({ ...draftProfile, email: e.target.value });
                            if (fieldErrors.email) setFieldErrors({ ...fieldErrors, email: '' });
                          }}
                          className={`w-full px-3 py-1.5 rounded-lg border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                            fieldErrors.email ? 'border-red-400' : 'border-blue-200'
                          }`}
                        />
                        {fieldErrors.email && (
                          <p className="text-red-600 text-[11px] mt-1">{fieldErrors.email}</p>
                        )}
                      </>
                    ) : (
                      <p className="py-1.5 text-slate-700">{activeDetailEmp.email || '—'}</p>
                    )}
                  </div>

                  {/* Chức danh & Học vị */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Chức danh &amp; Học vị *</label>
                    {canFullEdit ? (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={draftProfile.title}
                            placeholder="Chức danh"
                            onChange={(e) => {
                              setDraftProfile({ ...draftProfile, title: e.target.value });
                              if (fieldErrors.title) setFieldErrors({ ...fieldErrors, title: '' });
                            }}
                            className={`px-2.5 py-1.5 rounded-lg border bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                              fieldErrors.title ? 'border-red-400' : 'border-blue-200'
                            }`}
                          />
                          <input
                            type="text"
                            value={draftProfile.degree}
                            placeholder="Học vị (BS.CKI, ThS...)"
                            onChange={(e) => setDraftProfile({ ...draftProfile, degree: e.target.value })}
                            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        {fieldErrors.title && (
                          <p className="text-red-600 text-[11px] mt-1">{fieldErrors.title}</p>
                        )}
                      </>
                    ) : (
                      <p className="py-1.5 text-slate-700">
                        {activeDetailEmp.title} {activeDetailEmp.degree ? `(${activeDetailEmp.degree})` : ''}
                      </p>
                    )}
                  </div>

                  {/* Địa chỉ */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Địa chỉ</label>
                    <input
                      type="text"
                      value={draftProfile.address}
                      placeholder="Số nhà, đường, quận/huyện..."
                      onChange={(e) => setDraftProfile({ ...draftProfile, address: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  {/* Khoa/Phòng đang công tác */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Khoa/Phòng đang công tác *</label>
                    {canFullEdit ? (
                      <>
                        <select
                          value={draftProfile.department}
                          onChange={(e) => handleDepartmentChangeIn360(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                        >
                          {departments
                            .filter((d) => d.active || d.name === draftProfile.department)
                            .map((d) => (
                              <option key={d.id} value={d.name}>
                                {d.name}
                              </option>
                            ))}
                        </select>
                        {draftProfile.department !== activeDetailEmp.department && (
                          <p className="text-[11px] text-blue-700 mt-1">
                            Đã tự động ghi nhận 1 dòng điều chuyển sang {draftProfile.department}.
                          </p>
                        )}
                      </>
                    ) : (
                      <p className="py-1.5 font-medium text-slate-900">{activeDetailEmp.department}</p>
                    )}
                  </div>

                  {/* Liên hệ khẩn cấp */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Liên hệ khẩn cấp (Tên &amp; SĐT)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={draftProfile.emergencyContactName}
                        placeholder="Họ tên người liên hệ"
                        onChange={(e) =>
                          setDraftProfile({ ...draftProfile, emergencyContactName: e.target.value })
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <input
                        type="text"
                        maxLength={10}
                        value={draftProfile.emergencyContactPhone}
                        placeholder="SĐT 10 số"
                        onChange={(e) => {
                          setDraftProfile({
                            ...draftProfile,
                            emergencyContactPhone: e.target.value.replace(/\s/g, ''),
                          });
                          if (fieldErrors.emergencyContactPhone) {
                            setFieldErrors({ ...fieldErrors, emergencyContactPhone: '' });
                          }
                        }}
                        className={`px-2.5 py-1.5 rounded-lg border bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                          fieldErrors.emergencyContactPhone ? 'border-red-400' : 'border-blue-200'
                        }`}
                      />
                    </div>
                    {fieldErrors.emergencyContactPhone && (
                      <p className="text-red-600 text-[11px] mt-1">{fieldErrors.emergencyContactPhone}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Quá trình công tác & điều chuyển (Ẩn đối với Kế toán - chỉ xem thông tin cơ bản) */}
              {!isAccountant && (
                <>
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-display font-bold text-slate-900 text-xs uppercase tracking-wider">
                    Quá trình công tác &amp; Điều chuyển
                  </h4>
                  {isEditing360 && canFullEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftWorkHistory((prev) => [
                          {
                            id: `tmp_wh_${Date.now()}_${Math.floor(Math.random() * 100)}`,
                            employeeId: activeDetailEmp.id,
                            fromDepartment: '',
                            toDepartment: draftProfile.department,
                            toTitle: draftProfile.title,
                            effectiveDate: new Date().toISOString().slice(0, 10),
                            endDate: '',
                            note: '',
                            createdAt: new Date().toISOString(),
                          },
                          ...prev,
                        ])
                      }
                      className="px-2.5 py-1 rounded-md border border-blue-200 bg-white hover:bg-blue-50 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Thêm dòng
                    </button>
                  )}
                </div>

                <div className="border border-blue-100 rounded-xl divide-y divide-blue-50 text-xs">
                  {!isEditing360 || !canFullEdit ? (
                    <>
                      {activeDetailWorkHistory.map((w) => (
                        <div key={w.id} className="p-3 flex justify-between gap-4">
                          <div>
                            <p className="font-semibold text-slate-800">
                              {w.fromDepartment ? `${w.fromDepartment} → ` : ''}
                              {w.toDepartment}
                            </p>
                            <p className="text-slate-500">
                              {w.toTitle} {w.note ? `· ${w.note}` : ''}
                            </p>
                          </div>
                          <span className="font-mono text-slate-500 shrink-0">
                            {formatDateOnly(w.effectiveDate)}
                            {w.endDate ? ` – ${formatDateOnly(w.endDate)}` : ''}
                          </span>
                        </div>
                      ))}
                      {activeDetailWorkHistory.length === 0 && (
                        <p className="p-3 text-slate-500">
                          Công tác liên tục tại {activeDetailEmp.department} từ {formatDateOnly(activeDetailEmp.joinDate)}.
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      {draftWorkHistory.map((w, idx) => (
                        <div key={w.id} className="p-3 space-y-2 bg-white">
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                            <div className="sm:col-span-4">
                              <label className="block text-[11px] text-slate-500 mb-0.5">Khoa/Phòng *</label>
                              <select
                                value={w.toDepartment}
                                onChange={(e) =>
                                  setDraftWorkHistory((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, toDepartment: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1.5 rounded border border-blue-200 bg-white text-xs"
                              >
                                {departments.map((d) => (
                                  <option key={d.id} value={d.name}>
                                    {d.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-500 mb-0.5">Từ ngày *</label>
                              <input
                                type="date"
                                value={w.effectiveDate}
                                onChange={(e) =>
                                  setDraftWorkHistory((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, effectiveDate: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-500 mb-0.5">Đến ngày</label>
                              <input
                                type="date"
                                value={w.endDate || ''}
                                onChange={(e) =>
                                  setDraftWorkHistory((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, endDate: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] text-slate-500 mb-0.5">Ghi chú</label>
                              <input
                                type="text"
                                value={w.note || ''}
                                placeholder="Lý do / Quyết định..."
                                onChange={(e) =>
                                  setDraftWorkHistory((prev) =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, note: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                              />
                            </div>
                            <div className="sm:col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftWorkHistory((prev) => prev.filter((_, i) => i !== idx))
                                }
                                title="Xóa dòng quá trình công tác"
                                className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          {w.fromDepartment && (
                            <p className="text-[11px] text-slate-500">
                              Chuyển từ: <span className="font-medium">{w.fromDepartment}</span> → {w.toDepartment}
                            </p>
                          )}
                          {fieldErrors[`wh_${idx}`] && (
                            <p className="text-red-600 text-[11px]">{fieldErrors[`wh_${idx}`]}</p>
                          )}
                        </div>
                      ))}
                      {draftWorkHistory.length === 0 && (
                        <p className="p-3 text-slate-500">
                          Chưa có dòng quá trình công tác nào. Bấm &ldquo;Thêm dòng&rdquo; nếu cần bổ sung.
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Hợp đồng lao động & Chứng chỉ hành nghề */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Hợp đồng lao động */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-display font-bold text-slate-900 text-xs uppercase tracking-wider">
                      Hợp đồng lao động ({isEditing360 && canFullEdit ? draftContracts.length : activeDetailContracts.length})
                    </h4>
                    {isEditing360 && canFullEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftContracts((prev) => [
                            {
                              id: `tmp_ctr_${Date.now()}_${Math.floor(Math.random() * 100)}`,
                              contractNo: generateCode('HĐLĐ'),
                              employeeId: activeDetailEmp.id,
                              empCode: activeDetailEmp.empCode,
                              employeeName: draftProfile.fullName,
                              department: draftProfile.department,
                              contractType: 'fixed_term',
                              startDate: new Date().toISOString().slice(0, 10),
                              endDate: '',
                              agreedSalary: activeDetailEmp.baseSalary,
                              positionAllowance: activeDetailEmp.allowance,
                              status: 'active',
                              createdBy: currentUser.id,
                              createdAt: new Date().toISOString(),
                              updatedAt: new Date().toISOString(),
                            },
                            ...prev,
                          ])
                        }
                        className="px-2.5 py-1 rounded-md border border-blue-200 bg-white hover:bg-blue-50 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Thêm hợp đồng
                      </button>
                    )}
                  </div>

                  <div className="border border-blue-100 rounded-xl divide-y divide-blue-50 text-xs">
                    {!isEditing360 || !canFullEdit ? (
                      <>
                        {activeDetailContracts.map((c) => (
                          <div key={c.id} className="p-3 space-y-1">
                            <p className="font-mono font-semibold text-blue-800">{c.contractNo}</p>
                            <p className="text-slate-600">
                              {CONTRACT_LABELS[c.contractType]} · {formatDateOnly(c.startDate)}
                              {c.endDate ? ` – ${formatDateOnly(c.endDate)}` : ''}
                            </p>
                            {c.attachmentName && isSafeDownloadUrl(c.attachmentDataUrl) && (
                              <a
                                href={c.attachmentDataUrl}
                                download={c.attachmentName}
                                className="inline-flex items-center gap-1 text-[11px] text-blue-700 hover:underline font-medium"
                              >
                                <Paperclip className="w-3 h-3" />
                                {c.attachmentName}
                              </a>
                            )}
                          </div>
                        ))}
                        {activeDetailContracts.length === 0 && (
                          <p className="p-3 text-slate-500">Chưa có bản ghi hợp đồng chi tiết.</p>
                        )}
                      </>
                    ) : (
                      <>
                        {draftContracts.map((c, idx) => (
                          <div key={c.id} className="p-3 space-y-2 bg-white">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-blue-800">
                                Hợp đồng #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftContracts((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Xóa
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Loại hợp đồng</label>
                                <select
                                  value={c.contractType}
                                  onChange={(e) =>
                                    setDraftContracts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? {
                                              ...item,
                                              contractType: e.target.value as ContractType,
                                              endDate:
                                                e.target.value === 'permanent' ? undefined : item.endDate,
                                            }
                                          : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 bg-white text-xs"
                                >
                                  <option value="fixed_term">Có thời hạn</option>
                                  <option value="permanent">Không xác định thời hạn</option>
                                  <option value="probation">Thử việc / Tập sự</option>
                                  <option value="collaborator">Chuyên gia / Cộng tác</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Số hợp đồng *</label>
                                <input
                                  type="text"
                                  value={c.contractNo}
                                  onChange={(e) =>
                                    setDraftContracts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, contractNo: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Ngày bắt đầu *</label>
                                <input
                                  type="date"
                                  value={c.startDate}
                                  onChange={(e) =>
                                    setDraftContracts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, startDate: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Ngày kết thúc</label>
                                <input
                                  type="date"
                                  disabled={c.contractType === 'permanent'}
                                  value={c.contractType === 'permanent' ? '' : c.endDate || ''}
                                  onChange={(e) =>
                                    setDraftContracts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, endDate: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs disabled:bg-slate-100"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label className="inline-flex items-center gap-1.5 text-[11px] text-blue-700 font-medium cursor-pointer hover:underline">
                                <FileUp className="w-3.5 h-3.5" />
                                <span>{c.attachmentName ? `Đổi file (${c.attachmentName})` : 'Đính kèm file hợp đồng'}</span>
                                <input
                                  type="file"
                                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                  className="hidden"
                                  onChange={(e) => handleContractFileUpload(idx, e.target.files?.[0])}
                                />
                              </label>
                              {c.attachmentName && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftContracts((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, attachmentName: undefined, attachmentDataUrl: undefined }
                                          : item
                                      )
                                    )
                                  }
                                  className="text-[11px] text-red-600 hover:underline cursor-pointer"
                                >
                                  Gỡ file
                                </button>
                              )}
                            </div>
                            {fieldErrors[`ctr_${idx}`] && (
                              <p className="text-red-600 text-[11px]">{fieldErrors[`ctr_${idx}`]}</p>
                            )}
                          </div>
                        ))}
                        {draftContracts.length === 0 && (
                          <p className="p-3 text-slate-500">Chưa có bản ghi hợp đồng chi tiết.</p>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Chứng chỉ hành nghề (CCHN) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="font-display font-bold text-slate-900 text-xs uppercase tracking-wider">
                      Chứng chỉ hành nghề (CCHN)
                    </h4>
                    {isEditing360 && canFullEdit && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftLicenses((prev) => [
                            {
                              id: `tmp_lic_${Date.now()}_${Math.floor(Math.random() * 100)}`,
                              employeeId: activeDetailEmp.id,
                              empCode: activeDetailEmp.empCode,
                              employeeName: draftProfile.fullName,
                              department: draftProfile.department,
                              licenseNumber: '',
                              issueDate: new Date().toISOString().slice(0, 10),
                              issuedBy: 'Sở Y tế Hải Phòng',
                              scopeOfPractice: '',
                              expiryDate: new Date(Date.now() + 365 * 5 * 86400000).toISOString().slice(0, 10),
                              cmeHours: 0,
                              cmeRequired: 120,
                              status: 'valid',
                              createdBy: currentUser.id,
                            },
                            ...prev,
                          ])
                        }
                        className="px-2.5 py-1 rounded-md border border-blue-200 bg-white hover:bg-blue-50 text-blue-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Thêm CCHN
                      </button>
                    )}
                  </div>

                  <div className="border border-blue-100 rounded-xl divide-y divide-blue-50 text-xs">
                    {!isEditing360 || !canFullEdit ? (
                      <>
                        {activeDetailLicenses.map((l) => (
                          <div key={l.id} className="p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-mono font-semibold text-blue-800">{l.licenseNumber}</p>
                              {renderLicenseWarning(l.expiryDate)}
                            </div>
                            <p className="text-slate-700">{l.scopeOfPractice}</p>
                            <p className="text-slate-500">
                              Nơi cấp: {l.issuedBy} · Cấp {formatDateOnly(l.issueDate)}
                            </p>
                            <p className="text-slate-500 font-mono">
                              CME: {l.cmeHours}/{l.cmeRequired}g · Hạn {formatDateOnly(l.expiryDate)}
                            </p>
                          </div>
                        ))}
                        {activeDetailLicenses.length === 0 && (
                          <p className="p-3 text-slate-500">Không áp dụng hoặc chưa cập nhật CCHN.</p>
                        )}
                      </>
                    ) : (
                      <>
                        {draftLicenses.map((l, idx) => (
                          <div key={l.id} className="p-3 space-y-2 bg-white">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-semibold text-blue-800">
                                  CCHN #{idx + 1}
                                </span>
                                {l.expiryDate && renderLicenseWarning(l.expiryDate)}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftLicenses((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="px-2 py-1 rounded border border-red-200 text-red-600 hover:bg-red-50 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                                Xóa
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Số chứng chỉ *</label>
                                <input
                                  type="text"
                                  value={l.licenseNumber}
                                  placeholder="004512/HP-CCHN"
                                  onChange={(e) =>
                                    setDraftLicenses((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, licenseNumber: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 font-mono text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Nơi cấp *</label>
                                <input
                                  type="text"
                                  value={l.issuedBy}
                                  onChange={(e) =>
                                    setDraftLicenses((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, issuedBy: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Ngày cấp *</label>
                                <input
                                  type="date"
                                  value={l.issueDate}
                                  onChange={(e) =>
                                    setDraftLicenses((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, issueDate: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-slate-500 mb-0.5">Ngày hết hạn *</label>
                                <input
                                  type="date"
                                  value={l.expiryDate}
                                  onChange={(e) =>
                                    setDraftLicenses((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, expiryDate: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                                />
                              </div>
                              <div className="col-span-2">
                                <label className="block text-[11px] text-slate-500 mb-0.5">Phạm vi chuyên môn *</label>
                                <input
                                  type="text"
                                  value={l.scopeOfPractice}
                                  placeholder="Khám chữa bệnh chuyên khoa..."
                                  onChange={(e) =>
                                    setDraftLicenses((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, scopeOfPractice: e.target.value } : item
                                      )
                                    )
                                  }
                                  className="w-full px-2 py-1.5 rounded border border-blue-200 text-xs"
                                />
                              </div>
                            </div>
                            {fieldErrors[`lic_${idx}`] && (
                              <p className="text-red-600 text-[11px]">{fieldErrors[`lic_${idx}`]}</p>
                            )}
                          </div>
                        ))}
                        {draftLicenses.length === 0 && (
                          <p className="p-3 text-slate-500">Không áp dụng hoặc chưa cập nhật CCHN.</p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
              </>
              )}

              {/* Edit Action Footer */}
              {isEditing360 && (
                <div className="no-print pt-4 border-t border-blue-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={saving360}
                    onClick={handleCancelEdit360}
                    className="px-4 py-2 rounded-lg border border-blue-200 text-slate-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={saving360}
                    onClick={() => void handleSave360()}
                    className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving360 ? 'Đang lưu...' : 'Lưu thay đổi'}
                  </button>
                </div>
              )}

              {/* Profile Edit History (Visible ONLY to Admin & HR) */}
              {isAdminOrHr && (
                <div className="no-print pt-3 border-t border-blue-100">
                  <h4 className="font-display font-bold text-slate-900 text-xs uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-blue-700" />
                    Lịch sử chỉnh sửa ({activeDetailEditLogs.length})
                  </h4>
                  <div className="border border-blue-100 rounded-xl divide-y divide-blue-50 text-xs max-h-56 overflow-y-auto">
                    {activeDetailEditLogs.map((log) => (
                      <div key={log.id} className="p-3 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-slate-900">
                            {log.editorName}{' '}
                            <span className="text-[11px] font-normal text-blue-700">
                              ({HR_ROLE_SHORT[log.editorRole]})
                            </span>
                          </p>
                          <span className="font-mono text-[11px] text-slate-500">
                            {formatTimestamp(log.editedAt)}
                          </span>
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-slate-600">
                          {log.changes.map((c, idx) => (
                            <li key={`${log.id}_${idx}`}>
                              <span className="font-semibold text-slate-700">{c.label}:</span>{' '}
                              <span className="text-slate-500 line-through">{c.oldValue}</span> →{' '}
                              <span className="text-blue-800 font-medium">{c.newValue}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    {activeDetailEditLogs.length === 0 && (
                      <p className="p-3 text-slate-500">Chưa có lịch sử chỉnh sửa nào được ghi nhận.</p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Unsaved changes confirmation dialog */}
            {showDiscardConfirm && (
              <div className="absolute inset-0 z-20 bg-slate-900/45 flex items-center justify-center p-4">
                <div className="bg-white rounded-xl border border-blue-100 max-w-sm w-full p-5 shadow-xl space-y-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-display font-bold text-sm text-slate-900">
                        Xác nhận hủy thay đổi
                      </h4>
                      <p className="text-xs text-slate-600 mt-1">
                        Bạn có thay đổi chưa lưu, bạn có muốn bỏ không?
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDiscardConfirm(false)}
                      className="px-3.5 py-1.5 rounded-lg border border-blue-200 text-slate-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                    >
                      Tiếp tục sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDiscardConfirm(false);
                        setIsEditing360(false);
                        setDetailEmpId(null);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Bỏ thay đổi
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bulk CSV Import Modal */}
      {importOpen && canCreate && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-xl w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Import nhanh Danh sách Nhân sự (CSV)</h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleBulkImport} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Dán từng dòng theo định dạng: <span className="font-mono text-blue-800">Mã NV, Họ tên, SĐT, Khoa/Phòng, Chức danh, Email, CCCD</span>
              </p>
              {importResult && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                  {importResult}
                </div>
              )}
              <textarea
                rows={6}
                required
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="AL-NV-099, BS. Nguyễn Văn Hùng, 0912888999, Khoa Nội Tổng hợp & Tim mạch, Bác sĩ điều trị, hung.nv@anlaohospital.vn, 031091009999"
                className="w-full px-3 py-2 rounded-lg border border-blue-200 text-xs font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingCreate ? 'Đang xử lý...' : 'Thực hiện Import'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create New Employee Modal */}
      {isModalOpen && canCreate && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-2xl w-full shadow-xl overflow-hidden my-8">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Tiếp nhận Nhân sự Mới</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCreate} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Mã nhân viên *</label>
                  <input
                    type="text"
                    required
                    value={form.empCode}
                    onChange={(e) => setForm({ ...form, empCode: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Họ và tên *</label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giới tính</label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value as 'Nam' | 'Nữ' | 'Khác' })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="Nam">Nam</option>
                    <option value="Nữ">Nữ</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày sinh</label>
                  <input
                    type="date"
                    value={form.dob}
                    onChange={(e) => setForm({ ...form, dob: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số điện thoại *</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Email nội bộ</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số CCCD (12 chữ số)</label>
                  <input
                    type="text"
                    maxLength={12}
                    value={form.cccd}
                    onChange={(e) => setForm({ ...form, cccd: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Địa chỉ thường trú</label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa / Phòng *</label>
                  <select
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Vị trí chức danh</label>
                  <select
                    value={form.positionId}
                    onChange={(e) => {
                      const pos = positions.find((p) => p.id === e.target.value);
                      setForm({
                        ...form,
                        positionId: e.target.value,
                        title: pos ? pos.name : form.title,
                        allowance: pos ? String(pos.defaultAllowance) : form.allowance,
                      });
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="">-- Nhập tay --</option>
                    {positions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chức danh *</label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Học hàm / Học vị</label>
                  <input
                    type="text"
                    value={form.degree}
                    onChange={(e) => setForm({ ...form, degree: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chuyên khoa</label>
                  <input
                    type="text"
                    value={form.specialty}
                    onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lương cơ bản (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={form.baseSalary}
                    onChange={(e) => setForm({ ...form, baseSalary: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phụ cấp chức vụ (VNĐ)</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={form.allowance}
                    onChange={(e) => setForm({ ...form, allowance: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Trạng thái</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as EmploymentStatus })}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="active">Đang công tác</option>
                    <option value="on_leave">Đang nghỉ phép</option>
                    <option value="maternity">Nghỉ thai sản</option>
                    <option value="suspended">Tạm hoãn HĐ</option>
                    <option value="resigned">Đã nghỉ việc</option>
                  </select>
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-blue-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-slate-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingCreate ? 'Đang lưu...' : 'Tạo hồ sơ nhân sự'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
