import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  CLINICAL_STAFF_GROUPS,
  CONTRACT_LABELS,
  formatDateOnly,
  formatVND,
  HR_ROLE_LABELS,
  STAFF_GROUP_LABELS,
} from '../../lib/format';
import type {
  ContractRecord,
  ContractType,
  HrAccount,
  HrDepartment,
  HrEmployee,
  HrRole,
  MedicalLicense,
  OnboardingExcelPreviewRow,
  OnboardingLicenseInput,
  OnboardingSubmitPayload,
  StaffGroup,
} from '../../types/hr';

interface OnboardingViewProps {
  currentUser: HrAccount;
  departments: HrDepartment[];
  onRefresh: () => Promise<void>;
  onViewEmployeeProfile: (employeeId: string) => void;
}

interface WizardDraft {
  step: number;
  fullName: string;
  gender: 'Nam' | 'Nữ' | 'Khác';
  dob: string;
  cccd: string;
  phone: string;
  email: string;
  address: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  staffGroup: StaffGroup;
  title: string;
  degree: string;
  specialty: string;
  department: string;
  joinDate: string;
  licenses: OnboardingLicenseInput[];
  contractType: ContractType;
  contractNo: string;
  contractStartDate: string;
  contractEndDate: string;
  baseSalary: string;
  allowance: string;
  contractNotes: string;
  attachmentName: string;
  attachmentDataUrl?: string;
  createAccountEnabled: boolean;
  accountUsername: string;
  accountRole: HrRole;
  updatedAt: string;
}

interface DuplicateCheckResponse {
  hasDuplicate: boolean;
  cccd?: string;
  phone?: string;
  email?: string;
  contractNo?: string;
  username?: string;
  licenses: Record<number, string>;
}

interface OnboardingSuccessResult {
  employee: HrEmployee;
  contract: ContractRecord;
  licenses: MedicalLicense[];
  accountCredentials?: {
    username: string;
    role: HrRole;
    temporaryPassword: string;
    status: 'pending';
  };
}

const VN_PHONE_REGEX = /^0\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CCCD_REGEX = /^\d{12}$/;
const USERNAME_REGEX = /^[a-z0-9_.]{3,40}$/;

const STEP_LABELS = [
  'Thông tin cá nhân',
  'Vị trí công tác',
  'Chứng chỉ hành nghề',
  'Hợp đồng lao động',
  'Xem lại & Xác nhận',
];

const DEFAULT_TITLES_BY_GROUP: Record<StaffGroup, string> = {
  doctor: 'Bác sĩ Điều trị',
  nurse: 'Điều dưỡng viên',
  technician: 'Kỹ thuật viên Y tế',
  pharmacist: 'Dược sĩ Lâm sàng',
  midwife: 'Hộ sinh viên',
  admin_support: 'Chuyên viên Hành chính',
};

const DEFAULT_SALARY_BY_GROUP: Record<StaffGroup, string> = {
  doctor: '20000000',
  nurse: '11500000',
  technician: '12000000',
  pharmacist: '15000000',
  midwife: '11500000',
  admin_support: '10500000',
};

function stripVietnameseAccents(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function suggestUsernameFromName(fullName: string): string {
  const cleaned = stripVietnameseAccents(fullName)
    .toLowerCase()
    .replace(/\b(pgs|ts|ths|bs|cki|ckii|cndd|dd|ds|ktv)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0].slice(0, 30);
  const last = cleaned[cleaned.length - 1];
  const initials = cleaned
    .slice(0, -1)
    .map((p) => p[0])
    .join('');
  return `${last}.${initials}`.slice(0, 30);
}

function suggestContractNo(): string {
  const now = new Date();
  const y = now.getFullYear();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  return `HĐLĐ-${y}-${suffix}`;
}

function emptyLicense(): OnboardingLicenseInput {
  return {
    licenseNumber: '',
    issueDate: '',
    issuedBy: 'Sở Y tế Hải Phòng',
    scopeOfPractice: '',
    expiryDate: '',
  };
}

function createInitialDraft(defaultDept: string): WizardDraft {
  const today = new Date().toISOString().slice(0, 10);
  return {
    step: 1,
    fullName: '',
    gender: 'Nam',
    dob: '',
    cccd: '',
    phone: '',
    email: '',
    address: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    staffGroup: 'doctor',
    title: DEFAULT_TITLES_BY_GROUP.doctor,
    degree: '',
    specialty: '',
    department: defaultDept,
    joinDate: today,
    licenses: [emptyLicense()],
    contractType: 'fixed_term',
    contractNo: suggestContractNo(),
    contractStartDate: today,
    contractEndDate: '',
    baseSalary: DEFAULT_SALARY_BY_GROUP.doctor,
    allowance: '3000000',
    contractNotes: '',
    attachmentName: '',
    attachmentDataUrl: undefined,
    createAccountEnabled: false,
    accountUsername: '',
    accountRole: 'employee',
    updatedAt: new Date().toISOString(),
  };
}

function hasMeaningfulDraftData(draft: WizardDraft): boolean {
  return Boolean(
    draft.fullName.trim() ||
      draft.cccd.trim() ||
      draft.phone.trim() ||
      draft.email.trim() ||
      draft.address.trim() ||
      draft.step > 1 ||
      draft.licenses.some((l) => l.licenseNumber.trim() || l.scopeOfPractice.trim())
  );
}

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  currentUser,
  departments,
  onRefresh,
  onViewEmployeeProfile,
}) => {
  const activeDepartments = useMemo(() => departments.filter((d) => d.active), [departments]);
  const defaultDept = activeDepartments[0]?.name || 'Khoa Nội Tổng hợp & Tim mạch';
  const draftStorageKey = `anlao_onboarding_draft_v1_${currentUser.id}`;

  const [mode, setMode] = useState<'wizard' | 'excel'>('wizard');
  const [draft, setDraft] = useState<WizardDraft>(() => createInitialDraft(defaultDept));
  const [savedDraftPrompt, setSavedDraftPrompt] = useState<WizardDraft | null>(null);
  const [draftCheckDone, setDraftCheckDone] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [dupWarnings, setDupWarnings] = useState<DuplicateCheckResponse>({
    hasDuplicate: false,
    licenses: {},
  });
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedResult, setCompletedResult] = useState<OnboardingSuccessResult | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  // Excel bulk import state
  const [excelFileName, setExcelFileName] = useState('');
  const [parsingExcel, setParsingExcel] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [excelPreviewRows, setExcelPreviewRows] = useState<OnboardingExcelPreviewRow[]>([]);
  const [importingExcel, setImportingExcel] = useState(false);
  const [excelImportSuccess, setExcelImportSuccess] = useState<{
    importedCount: number;
    imported: Array<{ employee: HrEmployee; contract: ContractRecord; licenses: MedicalLicense[] }>;
    failedRows: Array<{ index: number; fullName: string; message: string }>;
  } | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Detect saved draft once on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(draftStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as WizardDraft;
        if (parsed && typeof parsed === 'object' && hasMeaningfulDraftData(parsed)) {
          setSavedDraftPrompt(parsed);
        }
      }
    } catch {
      // Ignore storage read errors
    } finally {
      setDraftCheckDone(true);
    }
  }, [draftStorageKey]);

  // Keep default department synced if activeDepartments loaded after mount
  useEffect(() => {
    if (!draft.department && defaultDept) {
      setDraft((prev) => ({ ...prev, department: defaultDept }));
    }
  }, [defaultDept, draft.department]);

  // Auto-save draft whenever editing wizard
  useEffect(() => {
    if (!draftCheckDone || savedDraftPrompt || completedResult) return;
    if (!hasMeaningfulDraftData(draft)) return;
    try {
      const safeToStore: WizardDraft = {
        ...draft,
        attachmentDataUrl: undefined,
        updatedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(draftStorageKey, JSON.stringify(safeToStore));
    } catch {
      // Ignore quota errors
    }
  }, [draft, draftCheckDone, savedDraftPrompt, completedResult, draftStorageKey]);

  const clearSavedDraft = useCallback(() => {
    try {
      window.localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore
    }
  }, [draftStorageKey]);

  // Check duplicates against backend whenever key unique fields change
  const runDuplicateCheck = useCallback(
    async (current: WizardDraft): Promise<DuplicateCheckResponse> => {
      const cccd = current.cccd.trim();
      const phone = current.phone.trim();
      const email = current.email.trim();
      const contractNo = current.contractNo.trim();
      const username = current.createAccountEnabled ? current.accountUsername.trim() : '';
      const licenseNumbers = current.licenses.map((l) => l.licenseNumber.trim());

      if (
        !cccd &&
        !phone &&
        !email &&
        !contractNo &&
        !username &&
        licenseNumbers.every((x) => !x)
      ) {
        const empty: DuplicateCheckResponse = { hasDuplicate: false, licenses: {} };
        setDupWarnings(empty);
        return empty;
      }

      try {
        const res = await apiFetch<DuplicateCheckResponse>('/api/onboarding/check-duplicates', {
          method: 'POST',
          body: JSON.stringify({
            cccd: cccd || undefined,
            phone: phone || undefined,
            email: email || undefined,
            contractNo: contractNo || undefined,
            username: username || undefined,
            licenseNumbers,
          }),
        });
        setDupWarnings(res);
        return res;
      } catch {
        return { hasDuplicate: false, licenses: {} };
      }
    },
    []
  );

  useEffect(() => {
    if (mode !== 'wizard' || completedResult) return;
    const timer = window.setTimeout(() => {
      void runDuplicateCheck(draft);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    mode,
    completedResult,
    draft.cccd,
    draft.phone,
    draft.email,
    draft.contractNo,
    draft.accountUsername,
    draft.createAccountEnabled,
    draft.licenses,
    runDuplicateCheck,
  ]);

  const updateDraft = <K extends keyof WizardDraft>(key: K, val: WizardDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: val }));
    setFieldErrors((prev) => {
      if (!prev[key as string]) return prev;
      const next = { ...prev };
      delete next[key as string];
      return next;
    });
    setSubmitError(null);
  };

  const handleStaffGroupChange = (nextGroup: StaffGroup) => {
    setDraft((prev) => {
      const isDefaultTitle =
        !prev.title.trim() || Object.values(DEFAULT_TITLES_BY_GROUP).includes(prev.title.trim());
      const isDefaultSalary =
        !prev.baseSalary.trim() || Object.values(DEFAULT_SALARY_BY_GROUP).includes(prev.baseSalary.trim());
      return {
        ...prev,
        staffGroup: nextGroup,
        title: isDefaultTitle ? DEFAULT_TITLES_BY_GROUP[nextGroup] : prev.title,
        baseSalary: isDefaultSalary ? DEFAULT_SALARY_BY_GROUP[nextGroup] : prev.baseSalary,
        licenses:
          CLINICAL_STAFF_GROUPS.includes(nextGroup) && prev.licenses.length === 0
            ? [emptyLicense()]
            : prev.licenses,
      };
    });
    setFieldErrors({});
  };

  const handleLicenseChange = (idx: number, field: keyof OnboardingLicenseInput, val: string) => {
    setDraft((prev) => {
      const next = prev.licenses.map((l, i) => (i === idx ? { ...l, [field]: val } : l));
      return { ...prev, licenses: next };
    });
    setFieldErrors((prev) => {
      const key = `license_${idx}_${field}`;
      if (!prev[key] && !prev.licensesRequired) return prev;
      const next = { ...prev };
      delete next[key];
      delete next.licensesRequired;
      return next;
    });
  };

  const handleAttachmentChange = (file?: File) => {
    if (!file) return;
    const allowedExt = /\.(pdf|png|jpe?g|webp|doc|docx)$/i;
    if (!allowedExt.test(file.name)) {
      setFieldErrors((prev) => ({
        ...prev,
        attachment: 'Chỉ hỗ trợ file PDF, PNG, JPG, WEBP, DOC hoặc DOCX.',
      }));
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setFieldErrors((prev) => ({
        ...prev,
        attachment: 'Dung lượng file đính kèm tối đa 1.5MB.',
      }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setDraft((prev) => ({
          ...prev,
          attachmentName: file.name,
          attachmentDataUrl: reader.result as string,
        }));
        setFieldErrors((prev) => {
          const next = { ...prev };
          delete next.attachment;
          return next;
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const validateStep = (stepNum: number, dup?: DuplicateCheckResponse): Record<string, string> => {
    const errs: Record<string, string> = {};
    const d = dup || dupWarnings;

    if (stepNum === 1) {
      if (!draft.fullName.trim()) {
        errs.fullName = 'Vui lòng nhập Họ và tên nhân sự.';
      } else if (draft.fullName.trim().length > 120) {
        errs.fullName = 'Họ và tên không vượt quá 120 ký tự.';
      }
      if (draft.dob.trim()) {
        const dt = new Date(draft.dob);
        if (Number.isNaN(dt.getTime()) || dt.getTime() > Date.now()) {
          errs.dob = 'Ngày sinh không hợp lệ.';
        }
      }
      if (!draft.cccd.trim()) {
        errs.cccd = 'Vui lòng nhập Số CCCD (12 chữ số).';
      } else if (!CCCD_REGEX.test(draft.cccd.trim())) {
        errs.cccd = 'Số CCCD phải gồm đúng 12 chữ số.';
      } else if (d.cccd) {
        errs.cccd = d.cccd;
      }

      if (!draft.phone.trim()) {
        errs.phone = 'Vui lòng nhập Số điện thoại.';
      } else if (!VN_PHONE_REGEX.test(draft.phone.trim())) {
        errs.phone = 'Số điện thoại phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).';
      } else if (d.phone) {
        errs.phone = d.phone;
      }

      if (draft.email.trim()) {
        if (!EMAIL_REGEX.test(draft.email.trim())) {
          errs.email = 'Email không đúng định dạng.';
        } else if (d.email) {
          errs.email = d.email;
        }
      }

      if (draft.emergencyContactPhone.trim() && !VN_PHONE_REGEX.test(draft.emergencyContactPhone.trim())) {
        errs.emergencyContactPhone = 'SĐT liên hệ khẩn cấp phải gồm đúng 10 chữ số Việt Nam (bắt đầu bằng 0).';
      }
    }

    if (stepNum === 2) {
      if (!draft.staffGroup) errs.staffGroup = 'Vui lòng chọn Nhóm nhân sự.';
      if (!draft.title.trim()) errs.title = 'Vui lòng nhập Chức danh công tác.';
      if (!draft.department.trim()) errs.department = 'Vui lòng chọn Khoa / Phòng.';
      if (!draft.joinDate.trim() || Number.isNaN(new Date(draft.joinDate).getTime())) {
        errs.joinDate = 'Vui lòng chọn Ngày bắt đầu làm việc hợp lệ.';
      }
    }

    if (stepNum === 3) {
      const isClinical = CLINICAL_STAFF_GROUPS.includes(draft.staffGroup);
      const nonEmptyLicenses = draft.licenses
        .map((l, idx) => ({ l, idx }))
        .filter(
          ({ l }) =>
            l.licenseNumber.trim() ||
            l.issueDate.trim() ||
            l.scopeOfPractice.trim() ||
            l.expiryDate.trim()
        );

      if (isClinical && nonEmptyLicenses.length === 0) {
        errs.licensesRequired = `Nhóm "${STAFF_GROUP_LABELS[draft.staffGroup]}" bắt buộc có ít nhất 1 Chứng chỉ hành nghề.`;
      }

      nonEmptyLicenses.forEach(({ l, idx }) => {
        if (!l.licenseNumber.trim()) errs[`license_${idx}_licenseNumber`] = 'Nhập Số CCHN.';
        else if (d.licenses[idx]) errs[`license_${idx}_licenseNumber`] = d.licenses[idx];
        if (!l.issueDate.trim()) errs[`license_${idx}_issueDate`] = 'Chọn Ngày cấp.';
        if (!l.issuedBy.trim()) errs[`license_${idx}_issuedBy`] = 'Nhập Nơi cấp.';
        if (!l.scopeOfPractice.trim()) errs[`license_${idx}_scopeOfPractice`] = 'Nhập Phạm vi hành nghề.';
        if (!l.expiryDate.trim()) errs[`license_${idx}_expiryDate`] = 'Chọn Ngày hết hạn.';
        else if (l.issueDate && new Date(l.expiryDate).getTime() < new Date(l.issueDate).getTime()) {
          errs[`license_${idx}_expiryDate`] = 'Ngày hết hạn phải sau hoặc bằng Ngày cấp.';
        }
      });
    }

    if (stepNum === 4) {
      if (!draft.contractNo.trim()) {
        errs.contractNo = 'Vui lòng nhập Số hợp đồng lao động.';
      } else if (d.contractNo) {
        errs.contractNo = d.contractNo;
      }

      if (!draft.contractStartDate.trim() || Number.isNaN(new Date(draft.contractStartDate).getTime())) {
        errs.contractStartDate = 'Vui lòng chọn Ngày bắt đầu hợp đồng.';
      }

      if (draft.contractType !== 'permanent') {
        if (!draft.contractEndDate.trim() || Number.isNaN(new Date(draft.contractEndDate).getTime())) {
          errs.contractEndDate = 'Hợp đồng thử việc / xác định thời hạn bắt buộc có Ngày kết thúc.';
        } else if (
          draft.contractStartDate &&
          new Date(draft.contractEndDate).getTime() <= new Date(draft.contractStartDate).getTime()
        ) {
          errs.contractEndDate = 'Ngày kết thúc hợp đồng phải sau Ngày bắt đầu.';
        }
      }

      const sal = Number(draft.baseSalary);
      if (!Number.isFinite(sal) || sal <= 0) {
        errs.baseSalary = 'Mức lương cơ bản phải lớn hơn 0 VNĐ.';
      }
      if (Number(draft.allowance) < 0) {
        errs.allowance = 'Phụ cấp không được âm.';
      }
    }

    if (stepNum === 5 && draft.createAccountEnabled) {
      const uname = draft.accountUsername.trim().toLowerCase();
      if (!USERNAME_REGEX.test(uname)) {
        errs.accountUsername = 'Tên đăng nhập gồm 3–40 ký tự chữ thường không dấu, số, "." hoặc "_".';
      } else if (d.username) {
        errs.accountUsername = d.username;
      }
    }

    return errs;
  };

  const handleNextStep = async () => {
    const freshDup = await runDuplicateCheck(draft);
    const errs = validateStep(draft.step, freshDup);
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setDraft((prev) => {
      const nextStep = Math.min(5, prev.step + 1);
      const nextUsername =
        nextStep === 5 && !prev.accountUsername.trim() && prev.fullName.trim()
          ? suggestUsernameFromName(prev.fullName)
          : prev.accountUsername;
      const nextRole: HrRole =
        prev.accountRole === 'employee' && prev.staffGroup === 'admin_support'
          ? 'employee'
          : prev.accountRole;
      return {
        ...prev,
        step: nextStep,
        accountUsername: nextUsername,
        accountRole: nextRole,
      };
    });
  };

  const handleSubmitWizard = async () => {
    const freshDup = await runDuplicateCheck(draft);
    const allErrs: Record<string, string> = {};
    for (let s = 1; s <= 5; s++) {
      Object.assign(allErrs, validateStep(s, freshDup));
    }
    if (Object.keys(allErrs).length > 0) {
      setFieldErrors(allErrs);
      setSubmitError('Vui lòng kiểm tra lại các trường còn thiếu hoặc trùng lặp trước khi xác nhận.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      const activeLicenses = draft.licenses.filter(
        (l) =>
          l.licenseNumber.trim() ||
          l.issueDate.trim() ||
          l.scopeOfPractice.trim() ||
          l.expiryDate.trim()
      );

      const payload: OnboardingSubmitPayload = {
        fullName: draft.fullName.trim(),
        gender: draft.gender,
        dob: draft.dob.trim() || undefined,
        cccd: draft.cccd.trim() || undefined,
        phone: draft.phone.trim(),
        email: draft.email.trim() || undefined,
        address: draft.address.trim() || undefined,
        emergencyContactName: draft.emergencyContactName.trim() || undefined,
        emergencyContactPhone: draft.emergencyContactPhone.trim() || undefined,
        staffGroup: draft.staffGroup,
        title: draft.title.trim(),
        degree: draft.degree.trim() || undefined,
        specialty: draft.specialty.trim() || undefined,
        department: draft.department,
        joinDate: draft.joinDate,
        licenses: activeLicenses.map((l) => ({
          licenseNumber: l.licenseNumber.trim(),
          issueDate: l.issueDate.trim(),
          issuedBy: l.issuedBy.trim(),
          scopeOfPractice: l.scopeOfPractice.trim(),
          expiryDate: l.expiryDate.trim(),
        })),
        contract: {
          contractType: draft.contractType,
          contractNo: draft.contractNo.trim(),
          startDate: draft.contractStartDate.trim(),
          endDate: draft.contractType === 'permanent' ? undefined : draft.contractEndDate.trim(),
          baseSalary: Math.round(Number(draft.baseSalary) || 0),
          allowance: Math.max(0, Math.round(Number(draft.allowance) || 0)),
          notes: draft.contractNotes.trim() || undefined,
          attachmentName: draft.attachmentName || undefined,
          attachmentDataUrl: draft.attachmentDataUrl || undefined,
        },
        createAccount: draft.createAccountEnabled
          ? {
              enabled: true,
              username: draft.accountUsername.trim().toLowerCase(),
              role: draft.accountRole,
            }
          : { enabled: false },
      };

      const res = await apiFetch<OnboardingSuccessResult>('/api/onboarding/submit', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      clearSavedDraft();
      setCompletedResult(res);
      await onRefresh();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Không thể tiếp nhận nhân sự mới.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetWizard = () => {
    clearSavedDraft();
    setSavedDraftPrompt(null);
    setCompletedResult(null);
    setFieldErrors({});
    setSubmitError(null);
    setDupWarnings({ hasDuplicate: false, licenses: {} });
    setCopiedPwd(false);
    setDraft(createInitialDraft(defaultDept));
  };

  const handleDownloadTemplate = async () => {
    setExcelError(null);
    try {
      const res = await fetch('/api/onboarding/excel-template', { credentials: 'include' });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || 'Không thể tải file mẫu Excel.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'mau-tiep-nhan-nhan-su-an-lao.xlsx';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setExcelError(err instanceof Error ? err.message : 'Không thể tải file mẫu Excel.');
    }
  };

  const handleExcelFileSelected = (file?: File) => {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setExcelError('Vui lòng chọn đúng file Excel định dạng .xlsx.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setExcelError('File Excel không được vượt quá 2MB.');
      return;
    }

    setExcelFileName(file.name);
    setExcelError(null);
    setExcelImportSuccess(null);
    setParsingExcel(true);

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const res = await apiFetch<{ rows: OnboardingExcelPreviewRow[] }>('/api/onboarding/parse-excel', {
          method: 'POST',
          body: JSON.stringify({ fileBase64: dataUrl }),
        });
        setExcelPreviewRows(res.rows || []);
      } catch (err) {
        setExcelPreviewRows([]);
        setExcelError(err instanceof Error ? err.message : 'Không thể đọc file Excel.');
      } finally {
        setParsingExcel(false);
      }
    };
    reader.onerror = () => {
      setParsingExcel(false);
      setExcelError('Không thể đọc file từ thiết bị.');
    };
    reader.readAsDataURL(file);
  };

  const handleBulkImportValidRows = async () => {
    const validRows = excelPreviewRows.filter((r) => r.valid).map((r) => r.data);
    if (validRows.length === 0) return;
    setImportingExcel(true);
    setExcelError(null);
    try {
      const res = await apiFetch<{
        importedCount: number;
        imported: Array<{ employee: HrEmployee; contract: ContractRecord; licenses: MedicalLicense[] }>;
        failedRows: Array<{ index: number; fullName: string; message: string }>;
      }>('/api/onboarding/bulk-import', {
        method: 'POST',
        body: JSON.stringify({ rows: validRows }),
      });
      setExcelImportSuccess(res);
      setExcelPreviewRows([]);
      setExcelFileName('');
      if (excelInputRef.current) excelInputRef.current.value = '';
      await onRefresh();
    } catch (err) {
      setExcelError(err instanceof Error ? err.message : 'Không thể nhập danh sách nhân sự.');
    } finally {
      setImportingExcel(false);
    }
  };

  const validExcelCount = excelPreviewRows.filter((r) => r.valid).length;
  const invalidExcelCount = excelPreviewRows.length - validExcelCount;
  const isClinicalGroup = CLINICAL_STAFF_GROUPS.includes(draft.staffGroup);

  const renderFieldError = (key: string) =>
    fieldErrors[key] ? (
      <p className="mt-1 text-[11px] font-medium text-red-600">{fieldErrors[key]}</p>
    ) : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Tuyển dụng &amp; Tiếp nhận nhân sự mới
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Quy trình tiếp nhận Bác sĩ, Điều dưỡng và Nhân viên y tế vào Bệnh viện Đa khoa Quốc tế An Lão.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('wizard');
              setExcelError(null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              mode === 'wizard'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            Biểu mẫu từng người (5 bước)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('excel');
              setSubmitError(null);
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              mode === 'excel'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-50'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            Nhập từ file Excel
          </button>
        </div>
      </div>

      {/* MODE 1: 5-STEP ONBOARDING WIZARD */}
      {mode === 'wizard' && (
        <>
          {/* Resume Draft Prompt */}
          {savedDraftPrompt && !completedResult && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-blue-900">
                <RotateCcw className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-sm">Tiếp tục bản nháp trước đó?</p>
                  <p className="text-blue-800 mt-0.5">
                    Hệ thống tìm thấy hồ sơ đang nhập dở
                    {savedDraftPrompt.fullName ? ` (${savedDraftPrompt.fullName})` : ''} ở Bước{' '}
                    {savedDraftPrompt.step}/5. Bạn có muốn khôi phục lại không?
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setDraft(savedDraftPrompt);
                    setSavedDraftPrompt(null);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Tiếp tục bản nháp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSavedDraft();
                    setSavedDraftPrompt(null);
                    setDraft(createInitialDraft(defaultDept));
                  }}
                  className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold cursor-pointer"
                >
                  Bắt đầu mới
                </button>
              </div>
            </div>
          )}

          {/* Completed Confirmation Screen */}
          {completedResult ? (
            <div className="bg-white rounded-2xl border border-emerald-200 shadow-xs overflow-hidden">
              <div className="px-6 py-5 bg-emerald-600 text-white flex items-center gap-3">
                <CheckCircle2 className="w-7 h-7 shrink-0" />
                <div>
                  <h3 className="font-display font-bold text-lg">Đã tiếp nhận nhân sự mới</h3>
                  <p className="text-xs text-emerald-50">
                    Hồ sơ nhân sự, quá trình công tác, hợp đồng và CCHN đã được lưu và đồng bộ toàn hệ thống.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5 text-sm">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-blue-50/50 border border-blue-100 rounded-xl p-4 text-xs">
                  <p>
                    <span className="text-slate-500">Mã nhân viên:</span>{' '}
                    <strong className="font-mono text-blue-800 text-sm">
                      {completedResult.employee.empCode}
                    </strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Họ và tên:</span>{' '}
                    <strong className="text-slate-900">{completedResult.employee.fullName}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Chức danh:</span>{' '}
                    <strong>{completedResult.employee.title}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Khoa / Phòng:</span>{' '}
                    <strong className="text-blue-800">{completedResult.employee.department}</strong>
                  </p>
                  <p>
                    <span className="text-slate-500">Hợp đồng lao động:</span>{' '}
                    <span className="font-mono font-semibold">{completedResult.contract.contractNo}</span> (
                    {CONTRACT_LABELS[completedResult.contract.contractType]})
                  </p>
                  <p>
                    <span className="text-slate-500">Chứng chỉ hành nghề:</span>{' '}
                    <strong>{completedResult.licenses.length} chứng chỉ</strong>
                  </p>
                </div>

                {completedResult.accountCredentials && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                    <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                      Thông tin tài khoản đăng nhập (Mật khẩu tạm chỉ hiển thị một lần)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-slate-800 pt-1">
                      <div>
                        <span className="text-slate-500 block">Tên đăng nhập:</span>
                        <span className="font-mono font-bold text-blue-900">
                          {completedResult.accountCredentials.username}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Mật khẩu tạm:</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-amber-200">
                            {completedResult.accountCredentials.temporaryPassword}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard?.writeText(
                                completedResult.accountCredentials!.temporaryPassword
                              );
                              setCopiedPwd(true);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-amber-300 bg-white text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            {copiedPwd ? 'Đã chép' : 'Sao chép'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Trạng thái:</span>
                        <span className="font-semibold text-amber-800">
                          Chờ Admin duyệt ({HR_ROLE_LABELS[completedResult.accountCredentials.role]})
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleResetWizard}
                    className="px-4 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    Thêm người khác
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewEmployeeProfile(completedResult.employee.id)}
                    className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    Xem hồ sơ
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-blue-100 shadow-xs overflow-hidden">
              {/* Step Progress Bar */}
              <div className="px-6 py-4 bg-blue-50/60 border-b border-blue-100">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {STEP_LABELS.map((label, idx) => {
                    const stepNum = idx + 1;
                    const isActive = draft.step === stepNum;
                    const isDone = draft.step > stepNum;
                    return (
                      <button
                        key={label}
                        type="button"
                        disabled={stepNum > draft.step}
                        onClick={() => {
                          if (stepNum < draft.step) {
                            setFieldErrors({});
                            updateDraft('step', stepNum);
                          }
                        }}
                        className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left transition-colors ${
                          isActive
                            ? 'bg-blue-700 border-blue-700 text-white shadow-xs'
                            : isDone
                            ? 'bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-50 cursor-pointer'
                            : 'bg-white/70 border-blue-100 text-slate-400 cursor-default'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                            isActive
                              ? 'bg-white text-blue-700'
                              : isDone
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {isDone ? <Check className="w-3.5 h-3.5" /> : stepNum}
                        </span>
                        <div className="min-w-0">
                          <p
                            className={`text-[10px] uppercase tracking-wider font-semibold ${
                              isActive ? 'text-blue-100' : 'text-slate-400'
                            }`}
                          >
                            Bước {stepNum}
                          </p>
                          <p className="text-xs font-semibold truncate">{label}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 h-1.5 w-full bg-blue-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-700 transition-all duration-300"
                    style={{ width: `${(draft.step / 5) * 100}%` }}
                  />
                </div>
              </div>

              {/* Step Content */}
              <div className="p-6 space-y-5">
                {submitError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                )}

                {/* STEP 1: PERSONAL INFO */}
                {draft.step === 1 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display font-bold text-base text-slate-900">
                        Bước 1 – Thông tin cá nhân
                      </h3>
                      <span className="text-[11px] text-slate-500">Các trường dấu * là bắt buộc</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div className="sm:col-span-2 lg:col-span-1">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Họ và tên <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={draft.fullName}
                          onChange={(e) => updateDraft('fullName', e.target.value)}
                          placeholder="Ví dụ: BS. Nguyễn Văn An"
                          className={`w-full px-3 py-2 border rounded-lg text-sm ${
                            fieldErrors.fullName ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('fullName')}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Giới tính <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={draft.gender}
                          onChange={(e) =>
                            updateDraft('gender', e.target.value as 'Nam' | 'Nữ' | 'Khác')
                          }
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                        >
                          <option value="Nam">Nam</option>
                          <option value="Nữ">Nữ</option>
                          <option value="Khác">Khác</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Ngày sinh
                        </label>
                        <input
                          type="date"
                          value={draft.dob}
                          onChange={(e) => updateDraft('dob', e.target.value)}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.dob ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('dob')}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Số CCCD (12 chữ số) <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={draft.cccd}
                          onChange={(e) => updateDraft('cccd', e.target.value)}
                          placeholder="031090001234"
                          maxLength={12}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.cccd || dupWarnings.cccd
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('cccd') ||
                          (dupWarnings.cccd && (
                            <p className="mt-1 text-[11px] font-medium text-red-600">
                              {dupWarnings.cccd}
                            </p>
                          ))}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Số điện thoại (10 số VN) <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={draft.phone}
                          onChange={(e) => updateDraft('phone', e.target.value)}
                          placeholder="0912345678"
                          maxLength={10}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.phone || dupWarnings.phone
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('phone') ||
                          (dupWarnings.phone && (
                            <p className="mt-1 text-[11px] font-medium text-red-600">
                              {dupWarnings.phone}
                            </p>
                          ))}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Email công vụ / liên hệ
                        </label>
                        <input
                          type="email"
                          value={draft.email}
                          onChange={(e) => updateDraft('email', e.target.value)}
                          placeholder="bacsi@anlaohospital.vn"
                          className={`w-full px-3 py-2 border rounded-lg text-sm ${
                            fieldErrors.email || dupWarnings.email
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('email') ||
                          (dupWarnings.email && (
                            <p className="mt-1 text-[11px] font-medium text-red-600">
                              {dupWarnings.email}
                            </p>
                          ))}
                      </div>

                      <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Địa chỉ thường trú / hiện tại
                        </label>
                        <input
                          type="text"
                          value={draft.address}
                          onChange={(e) => updateDraft('address', e.target.value)}
                          placeholder="Số nhà, đường, xã/phường, huyện/quận, thành phố"
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                        />
                      </div>

                      <div className="sm:col-span-2 lg:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Người liên hệ khẩn cấp (Họ tên &amp; quan hệ)
                        </label>
                        <input
                          type="text"
                          value={draft.emergencyContactName}
                          onChange={(e) => updateDraft('emergencyContactName', e.target.value)}
                          placeholder="Ví dụ: Nguyễn Thị Bình (Vợ)"
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          SĐT người liên hệ khẩn cấp
                        </label>
                        <input
                          type="text"
                          value={draft.emergencyContactPhone}
                          onChange={(e) => updateDraft('emergencyContactPhone', e.target.value)}
                          placeholder="0912345679"
                          maxLength={10}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.emergencyContactPhone
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('emergencyContactPhone')}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 2: POSITION & DEPARTMENT */}
                {draft.step === 2 && (
                  <div className="space-y-4">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Bước 2 – Vị trí công tác &amp; Phân công Khoa/Phòng
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Nhóm nhân sự <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={draft.staffGroup}
                          onChange={(e) => handleStaffGroupChange(e.target.value as StaffGroup)}
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                        >
                          {(Object.keys(STAFF_GROUP_LABELS) as StaffGroup[]).map((g) => (
                            <option key={g} value={g}>
                              {STAFF_GROUP_LABELS[g]}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1 text-[11px] text-slate-500">
                          {isClinicalGroup
                            ? 'Nhóm chuyên môn y tế: Bắt buộc nhập Chứng chỉ hành nghề ở Bước 3.'
                            : 'Nhóm Hành chính - Hỗ trợ: Không bắt buộc Chứng chỉ hành nghề.'}
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Chức danh công tác <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={draft.title}
                          onChange={(e) => updateDraft('title', e.target.value)}
                          placeholder="Ví dụ: Bác sĩ Điều trị / Điều dưỡng viên"
                          className={`w-full px-3 py-2 border rounded-lg text-sm ${
                            fieldErrors.title ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('title')}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Học vị / Trình độ chuyên môn
                        </label>
                        <input
                          type="text"
                          value={draft.degree}
                          onChange={(e) => updateDraft('degree', e.target.value)}
                          placeholder="Ví dụ: Thạc sĩ Y khoa / BS.CKI / Cử nhân Điều dưỡng"
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Chuyên khoa / Lĩnh vực
                        </label>
                        <input
                          type="text"
                          value={draft.specialty}
                          onChange={(e) => updateDraft('specialty', e.target.value)}
                          placeholder="Ví dụ: Nội tổng quát / Hồi sức cấp cứu"
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Khoa / Phòng được phân công <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={draft.department}
                          onChange={(e) => updateDraft('department', e.target.value)}
                          className={`w-full px-3 py-2 border rounded-lg text-sm bg-white ${
                            fieldErrors.department ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        >
                          {activeDepartments.map((d) => (
                            <option key={d.id} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                        {renderFieldError('department')}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Ngày bắt đầu làm việc <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="date"
                          value={draft.joinDate}
                          onChange={(e) => {
                            const nextJoin = e.target.value;
                            setDraft((prev) => ({
                              ...prev,
                              joinDate: nextJoin,
                              contractStartDate:
                                !prev.contractStartDate || prev.contractStartDate === prev.joinDate
                                  ? nextJoin
                                  : prev.contractStartDate,
                            }));
                            setFieldErrors((prev) => {
                              const next = { ...prev };
                              delete next.joinDate;
                              return next;
                            });
                          }}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.joinDate ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('joinDate')}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 3: MEDICAL LICENSES (CCHN) */}
                {draft.step === 3 && (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display font-bold text-base text-slate-900">
                          Bước 3 – Chứng chỉ hành nghề (CCHN)
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Nhóm hiện tại: <strong>{STAFF_GROUP_LABELS[draft.staffGroup]}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            licenses: [...prev.licenses, emptyLicense()],
                          }))
                        }
                        className="px-3.5 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start"
                      >
                        <Plus className="w-4 h-4" />
                        Thêm chứng chỉ
                      </button>
                    </div>

                    <div
                      className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                        isClinicalGroup
                          ? 'bg-blue-50 border-blue-200 text-blue-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4 shrink-0 text-blue-700" />
                      <span>
                        {isClinicalGroup
                          ? `Đối với ${STAFF_GROUP_LABELS[draft.staffGroup]}, hệ thống yêu cầu nhập ít nhất 1 Chứng chỉ hành nghề hợp lệ.`
                          : 'Đối với khối Hành chính - Hỗ trợ, Chứng chỉ hành nghề là không bắt buộc. Bạn có thể xóa các dòng trống hoặc bấm Tiếp tục.'}
                      </span>
                    </div>

                    {fieldErrors.licensesRequired && (
                      <p className="text-xs font-semibold text-red-600">
                        {fieldErrors.licensesRequired}
                      </p>
                    )}

                    <div className="space-y-4">
                      {draft.licenses.map((lic, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-blue-100 bg-blue-50/30 p-4 space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-blue-900">
                              Chứng chỉ hành nghề #{idx + 1}
                            </span>
                            {(!isClinicalGroup || draft.licenses.length > 1) && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    licenses: prev.licenses.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="text-xs font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Xóa
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Số CCHN {isClinicalGroup && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                type="text"
                                value={lic.licenseNumber}
                                onChange={(e) =>
                                  handleLicenseChange(idx, 'licenseNumber', e.target.value)
                                }
                                placeholder="001234/BYT-CCHN"
                                className={`w-full px-3 py-2 border rounded-lg text-sm font-mono bg-white ${
                                  fieldErrors[`license_${idx}_licenseNumber`] ||
                                  dupWarnings.licenses[idx]
                                    ? 'border-red-400 bg-red-50/40'
                                    : 'border-blue-200'
                                }`}
                              />
                              {renderFieldError(`license_${idx}_licenseNumber`) ||
                                (dupWarnings.licenses[idx] && (
                                  <p className="mt-1 text-[11px] font-medium text-red-600">
                                    {dupWarnings.licenses[idx]}
                                  </p>
                                ))}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Ngày cấp {isClinicalGroup && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                type="date"
                                value={lic.issueDate}
                                onChange={(e) => handleLicenseChange(idx, 'issueDate', e.target.value)}
                                className={`w-full px-3 py-2 border rounded-lg text-sm font-mono bg-white ${
                                  fieldErrors[`license_${idx}_issueDate`]
                                    ? 'border-red-400 bg-red-50/40'
                                    : 'border-blue-200'
                                }`}
                              />
                              {renderFieldError(`license_${idx}_issueDate`)}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Ngày hết hạn{' '}
                                {isClinicalGroup && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                type="date"
                                value={lic.expiryDate}
                                onChange={(e) =>
                                  handleLicenseChange(idx, 'expiryDate', e.target.value)
                                }
                                className={`w-full px-3 py-2 border rounded-lg text-sm font-mono bg-white ${
                                  fieldErrors[`license_${idx}_expiryDate`]
                                    ? 'border-red-400 bg-red-50/40'
                                    : 'border-blue-200'
                                }`}
                              />
                              {renderFieldError(`license_${idx}_expiryDate`)}
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Nơi cấp {isClinicalGroup && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                type="text"
                                value={lic.issuedBy}
                                onChange={(e) => handleLicenseChange(idx, 'issuedBy', e.target.value)}
                                placeholder="Sở Y tế Hải Phòng / Bộ Y tế"
                                className={`w-full px-3 py-2 border rounded-lg text-sm bg-white ${
                                  fieldErrors[`license_${idx}_issuedBy`]
                                    ? 'border-red-400 bg-red-50/40'
                                    : 'border-blue-200'
                                }`}
                              />
                              {renderFieldError(`license_${idx}_issuedBy`)}
                            </div>

                            <div className="sm:col-span-2">
                              <label className="block text-xs font-semibold text-slate-700 mb-1">
                                Phạm vi hoạt động chuyên môn{' '}
                                {isClinicalGroup && <span className="text-red-600">*</span>}
                              </label>
                              <input
                                type="text"
                                value={lic.scopeOfPractice}
                                onChange={(e) =>
                                  handleLicenseChange(idx, 'scopeOfPractice', e.target.value)
                                }
                                placeholder="Khám bệnh, chữa bệnh chuyên khoa Nội / Thực hiện chăm sóc điều dưỡng"
                                className={`w-full px-3 py-2 border rounded-lg text-sm bg-white ${
                                  fieldErrors[`license_${idx}_scopeOfPractice`]
                                    ? 'border-red-400 bg-red-50/40'
                                    : 'border-blue-200'
                                }`}
                              />
                              {renderFieldError(`license_${idx}_scopeOfPractice`)}
                            </div>
                          </div>
                        </div>
                      ))}

                      {draft.licenses.length === 0 && (
                        <div className="p-6 rounded-xl border border-dashed border-blue-200 text-center text-xs text-slate-500">
                          Chưa có Chứng chỉ hành nghề nào. Bấm &ldquo;+ Thêm chứng chỉ&rdquo; nếu cần bổ sung.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* STEP 4: EMPLOYMENT CONTRACT */}
                {draft.step === 4 && (
                  <div className="space-y-4">
                    <h3 className="font-display font-bold text-base text-slate-900">
                      Bước 4 – Hợp đồng lao động
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Loại hợp đồng <span className="text-red-600">*</span>
                        </label>
                        <select
                          value={draft.contractType}
                          onChange={(e) => {
                            const nextType = e.target.value as ContractType;
                            setDraft((prev) => ({
                              ...prev,
                              contractType: nextType,
                              contractEndDate: nextType === 'permanent' ? '' : prev.contractEndDate,
                            }));
                            setFieldErrors((prev) => {
                              const next = { ...prev };
                              delete next.contractEndDate;
                              return next;
                            });
                          }}
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                        >
                          <option value="probation">Thử việc</option>
                          <option value="fixed_term">Xác định thời hạn</option>
                          <option value="permanent">Không xác định thời hạn</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Số hợp đồng <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="text"
                          value={draft.contractNo}
                          onChange={(e) => updateDraft('contractNo', e.target.value)}
                          placeholder="HĐLĐ-2026-0101"
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.contractNo || dupWarnings.contractNo
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('contractNo') ||
                          (dupWarnings.contractNo && (
                            <p className="mt-1 text-[11px] font-medium text-red-600">
                              {dupWarnings.contractNo}
                            </p>
                          ))}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Ngày bắt đầu hợp đồng <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="date"
                          value={draft.contractStartDate}
                          onChange={(e) => updateDraft('contractStartDate', e.target.value)}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.contractStartDate
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('contractStartDate')}
                      </div>

                      {draft.contractType !== 'permanent' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Ngày kết thúc hợp đồng <span className="text-red-600">*</span>
                          </label>
                          <input
                            type="date"
                            value={draft.contractEndDate}
                            onChange={(e) => updateDraft('contractEndDate', e.target.value)}
                            className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                              fieldErrors.contractEndDate
                                ? 'border-red-400 bg-red-50/40'
                                : 'border-blue-200'
                            }`}
                          />
                          {renderFieldError('contractEndDate')}
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Mức lương cơ bản (VNĐ) <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={100000}
                          value={draft.baseSalary}
                          onChange={(e) => updateDraft('baseSalary', e.target.value)}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.baseSalary
                              ? 'border-red-400 bg-red-50/40'
                              : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('baseSalary')}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Phụ cấp vị trí / nghề (VNĐ)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={100000}
                          value={draft.allowance}
                          onChange={(e) => updateDraft('allowance', e.target.value)}
                          className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                            fieldErrors.allowance ? 'border-red-400 bg-red-50/40' : 'border-blue-200'
                          }`}
                        />
                        {renderFieldError('allowance')}
                      </div>

                      <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          File hợp đồng đính kèm (nếu có · PDF, ảnh hoặc Word ≤ 1.5MB)
                        </label>
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                            <Paperclip className="w-4 h-4" />
                            Chọn file đính kèm
                            <input
                              type="file"
                              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx"
                              className="hidden"
                              onChange={(e) => handleAttachmentChange(e.target.files?.[0])}
                            />
                          </label>
                          {draft.attachmentName && (
                            <span className="inline-flex items-center gap-2 text-xs text-slate-700 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-lg">
                              <FileText className="w-3.5 h-3.5 text-blue-700" />
                              {draft.attachmentName}
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    attachmentName: '',
                                    attachmentDataUrl: undefined,
                                  }))
                                }
                                className="text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          )}
                        </div>
                        {renderFieldError('attachment')}
                      </div>

                      <div className="sm:col-span-2 lg:col-span-3">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Ghi chú hợp đồng
                        </label>
                        <input
                          type="text"
                          value={draft.contractNotes}
                          onChange={(e) => updateDraft('contractNotes', e.target.value)}
                          placeholder="Điều khoản thử việc, cam kết đào tạo hoặc phụ cấp đặc thù..."
                          className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 5: REVIEW & CONFIRM + OPTIONAL ACCOUNT CREATION */}
                {draft.step === 5 && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="font-display font-bold text-base text-slate-900">
                        Bước 5 – Xem lại toàn bộ hồ sơ &amp; Xác nhận tiếp nhận
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Hệ thống sẽ tự động cấp Mã nhân viên theo định dạng{' '}
                        <span className="font-mono font-semibold text-blue-800">AL-NV-xxxx</span> khi xác nhận.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                      {/* Summary Block 1 */}
                      <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                          <span className="font-bold text-blue-900 uppercase tracking-wider text-[11px]">
                            1. Thông tin cá nhân
                          </span>
                          <button
                            type="button"
                            onClick={() => updateDraft('step', 1)}
                            className="text-blue-700 hover:underline font-semibold cursor-pointer"
                          >
                            Sửa
                          </button>
                        </div>
                        <p>
                          <span className="text-slate-500">Họ và tên:</span>{' '}
                          <strong className="text-slate-900">{draft.fullName}</strong>
                        </p>
                        <p>
                          <span className="text-slate-500">Giới tính / Ngày sinh:</span> {draft.gender} ·{' '}
                          {draft.dob ? formatDateOnly(draft.dob) : 'Chưa nhập'}
                        </p>
                        <p>
                          <span className="text-slate-500">Số CCCD:</span>{' '}
                          <span className="font-mono font-semibold">{draft.cccd || '—'}</span>
                        </p>
                        <p>
                          <span className="text-slate-500">SĐT / Email:</span>{' '}
                          <span className="font-mono">{draft.phone}</span> · {draft.email || '—'}
                        </p>
                        <p>
                          <span className="text-slate-500">Địa chỉ:</span> {draft.address || '—'}
                        </p>
                        <p>
                          <span className="text-slate-500">Liên hệ khẩn cấp:</span>{' '}
                          {draft.emergencyContactName || '—'} ·{' '}
                          <span className="font-mono">{draft.emergencyContactPhone || '—'}</span>
                        </p>
                      </div>

                      {/* Summary Block 2 */}
                      <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                          <span className="font-bold text-blue-900 uppercase tracking-wider text-[11px]">
                            2. Vị trí công tác
                          </span>
                          <button
                            type="button"
                            onClick={() => updateDraft('step', 2)}
                            className="text-blue-700 hover:underline font-semibold cursor-pointer"
                          >
                            Sửa
                          </button>
                        </div>
                        <p>
                          <span className="text-slate-500">Nhóm nhân sự:</span>{' '}
                          <strong className="text-blue-800">{STAFF_GROUP_LABELS[draft.staffGroup]}</strong>
                        </p>
                        <p>
                          <span className="text-slate-500">Chức danh:</span>{' '}
                          <strong>{draft.title}</strong>
                        </p>
                        <p>
                          <span className="text-slate-500">Học vị / Chuyên khoa:</span>{' '}
                          {draft.degree || '—'} · {draft.specialty || '—'}
                        </p>
                        <p>
                          <span className="text-slate-500">Khoa / Phòng phân công:</span>{' '}
                          <strong className="text-slate-900">{draft.department}</strong>
                        </p>
                        <p>
                          <span className="text-slate-500">Ngày bắt đầu làm việc:</span>{' '}
                          <span className="font-mono">{formatDateOnly(draft.joinDate)}</span>
                        </p>
                      </div>

                      {/* Summary Block 3 */}
                      <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                          <span className="font-bold text-blue-900 uppercase tracking-wider text-[11px]">
                            3. Chứng chỉ hành nghề (CCHN)
                          </span>
                          <button
                            type="button"
                            onClick={() => updateDraft('step', 3)}
                            className="text-blue-700 hover:underline font-semibold cursor-pointer"
                          >
                            Sửa
                          </button>
                        </div>
                        {draft.licenses.filter((l) => l.licenseNumber.trim()).length === 0 ? (
                          <p className="text-slate-500">Không áp dụng / Chưa nhập CCHN.</p>
                        ) : (
                          draft.licenses
                            .filter((l) => l.licenseNumber.trim())
                            .map((l, idx) => (
                              <div key={idx} className="p-2 bg-white rounded-lg border border-blue-100">
                                <p className="font-mono font-bold text-blue-800">{l.licenseNumber}</p>
                                <p className="text-slate-600">
                                  {l.scopeOfPractice} · {l.issuedBy}
                                </p>
                                <p className="text-slate-500 font-mono">
                                  Cấp: {formatDateOnly(l.issueDate)} · Hết hạn:{' '}
                                  {formatDateOnly(l.expiryDate)}
                                </p>
                              </div>
                            ))
                        )}
                      </div>

                      {/* Summary Block 4 */}
                      <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 space-y-2">
                        <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                          <span className="font-bold text-blue-900 uppercase tracking-wider text-[11px]">
                            4. Hợp đồng lao động
                          </span>
                          <button
                            type="button"
                            onClick={() => updateDraft('step', 4)}
                            className="text-blue-700 hover:underline font-semibold cursor-pointer"
                          >
                            Sửa
                          </button>
                        </div>
                        <p>
                          <span className="text-slate-500">Số &amp; Loại HĐ:</span>{' '}
                          <strong className="font-mono text-slate-900">{draft.contractNo}</strong> ·{' '}
                          {CONTRACT_LABELS[draft.contractType]}
                        </p>
                        <p>
                          <span className="text-slate-500">Hiệu lực:</span>{' '}
                          <span className="font-mono">
                            {formatDateOnly(draft.contractStartDate)} →{' '}
                            {draft.contractType === 'permanent'
                              ? 'Không xác định'
                              : formatDateOnly(draft.contractEndDate)}
                          </span>
                        </p>
                        <p>
                          <span className="text-slate-500">Lương cơ bản / Phụ cấp:</span>{' '}
                          <strong className="font-mono text-blue-800">
                            {formatVND(Number(draft.baseSalary))}
                          </strong>{' '}
                          + {formatVND(Number(draft.allowance))}
                        </p>
                        <p>
                          <span className="text-slate-500">File đính kèm:</span>{' '}
                          {draft.attachmentName || 'Không có'}
                        </p>
                      </div>
                    </div>

                    {/* Optional Account Creation */}
                    <div className="rounded-xl border border-blue-200 bg-white p-4 space-y-3">
                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={draft.createAccountEnabled}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setDraft((prev) => ({
                              ...prev,
                              createAccountEnabled: checked,
                              accountUsername:
                                checked && !prev.accountUsername.trim()
                                  ? suggestUsernameFromName(prev.fullName)
                                  : prev.accountUsername,
                            }));
                          }}
                          className="w-4 h-4 accent-blue-700 rounded cursor-pointer"
                        />
                        <span className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                          <UserCheck className="w-4 h-4 text-blue-700" />
                          Tạo tài khoản đăng nhập cho nhân sự này
                        </span>
                      </label>

                      {draft.createAccountEnabled && (
                        <div className="pt-2 border-t border-blue-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Tên đăng nhập (không dấu) <span className="text-red-600">*</span>
                            </label>
                            <input
                              type="text"
                              value={draft.accountUsername}
                              onChange={(e) =>
                                updateDraft('accountUsername', e.target.value.toLowerCase())
                              }
                              placeholder="vd: an.nv"
                              className={`w-full px-3 py-2 border rounded-lg text-sm font-mono ${
                                fieldErrors.accountUsername || dupWarnings.username
                                  ? 'border-red-400 bg-red-50/40'
                                  : 'border-blue-200'
                              }`}
                            />
                            {renderFieldError('accountUsername') ||
                              (dupWarnings.username && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                  {dupWarnings.username}
                                </p>
                              ))}
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                              Vai trò hệ thống <span className="text-red-600">*</span>
                            </label>
                            <select
                              value={draft.accountRole}
                              onChange={(e) => updateDraft('accountRole', e.target.value as HrRole)}
                              className="w-full px-3 py-2 border border-blue-200 rounded-lg text-sm bg-white"
                            >
                              <option value="employee">Nhân viên Bệnh viện (Bác sĩ / Điều dưỡng / NV)</option>
                              <option value="dept_head">Trưởng khoa / Trưởng phòng ban</option>
                              <option value="hr_staff">Nhân viên Phòng Nhân sự</option>
                              <option value="hr_manager">Trưởng phòng Nhân sự</option>
                              <option value="accountant">Nhân viên Kế toán / Tiền lương</option>
                              <option value="director">Ban Giám đốc Bệnh viện</option>
                            </select>
                          </div>

                          <div className="sm:col-span-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                            Hệ thống sẽ tạo mật khẩu tạm ngẫu nhiên (hiển thị 1 lần sau khi xác nhận) và đặt tài khoản ở trạng thái <strong>Chờ duyệt</strong> cho đến khi Quản trị viên phê duyệt.
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Navigation Footer */}
                <div className="pt-4 border-t border-blue-100 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    {draft.step > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setFieldErrors({});
                          updateDraft('step', draft.step - 1);
                        }}
                        className="px-4 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        {draft.step === 5 ? 'Quay lại sửa' : 'Bước trước'}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {draft.step < 5 ? (
                      <button
                        type="button"
                        onClick={() => void handleNextStep()}
                        className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        Tiếp tục
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleSubmitWizard()}
                        className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                        {submitting ? 'Đang xử lý tiếp nhận...' : 'Xác nhận tiếp nhận'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* MODE 2: EXCEL BULK IMPORT (.XLSX) */}
      {mode === 'excel' && (
        <div className="space-y-5">
          <div className="bg-white rounded-2xl border border-blue-100 p-6 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 pb-4">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Nhập danh sách nhân sự mới từ file Excel (.xlsx)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tải file mẫu chuẩn của bệnh viện, điền thông tin Bước 1–4, hệ thống sẽ kiểm tra lỗi và trùng lặp trước khi nhập chính thức.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadTemplate()}
                className="px-4 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start"
              >
                <Download className="w-4 h-4" />
                Tải file mẫu (.xlsx)
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <label className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer self-start">
                <Upload className="w-4 h-4" />
                {parsingExcel ? 'Đang kiểm tra file...' : 'Chọn file Excel (.xlsx) để xem trước'}
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => handleExcelFileSelected(e.target.files?.[0])}
                />
              </label>
              {excelFileName && (
                <span className="text-xs text-slate-600 font-medium">
                  File đang chọn: <strong className="text-slate-900">{excelFileName}</strong>
                </span>
              )}
            </div>

            {excelError && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{excelError}</span>
              </div>
            )}

            {excelImportSuccess && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
                <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                  <span>Đã tiếp nhận thành công {excelImportSuccess.importedCount} nhân sự từ file Excel</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {excelImportSuccess.imported.map((item) => (
                    <div
                      key={item.employee.id}
                      className="bg-white rounded-lg border border-emerald-200 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          <span className="font-mono text-blue-800">{item.employee.empCode}</span> ·{' '}
                          {item.employee.fullName}
                        </p>
                        <p className="text-slate-500 truncate">
                          {item.employee.title} · {item.employee.department}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onViewEmployeeProfile(item.employee.id)}
                        className="px-2.5 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Xem hồ sơ
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Excel Preview Table */}
          {excelPreviewRows.length > 0 && (
            <div className="bg-white rounded-2xl border border-blue-100 shadow-xs overflow-hidden">
              <div className="px-5 py-4 bg-blue-50/70 border-b border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-slate-900 text-sm">
                    Bảng xem trước dữ liệu ({excelPreviewRows.length} dòng)
                  </p>
                  <p className="text-slate-600">
                    Hợp lệ: <strong className="text-emerald-700">{validExcelCount}</strong> · Lỗi /
                    Trùng lặp: <strong className="text-red-700">{invalidExcelCount}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  disabled={validExcelCount === 0 || importingExcel}
                  onClick={() => void handleBulkImportValidRows()}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start"
                >
                  <Check className="w-4 h-4" />
                  {importingExcel
                    ? 'Đang tiếp nhận...'
                    : `Xác nhận tiếp nhận ${validExcelCount} nhân sự hợp lệ`}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-blue-100 text-[11px] uppercase tracking-wider text-slate-600 font-semibold">
                      <th className="py-2.5 px-3">Dòng</th>
                      <th className="py-2.5 px-3">Trạng thái</th>
                      <th className="py-2.5 px-3">Nhân sự &amp; Liên hệ</th>
                      <th className="py-2.5 px-3">Nhóm &amp; Khoa/Phòng</th>
                      <th className="py-2.5 px-3">CCHN &amp; Hợp đồng</th>
                      <th className="py-2.5 px-3">Chi tiết lỗi / trùng lặp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-50">
                    {excelPreviewRows.map((row) => (
                      <tr
                        key={row.rowNumber}
                        className={row.valid ? 'bg-white' : 'bg-red-50/40'}
                      >
                        <td className="py-3 px-3 font-mono font-bold text-slate-700">
                          #{row.rowNumber}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {row.valid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Hợp lệ
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Không hợp lệ
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-slate-900">
                            {row.data.fullName || '(Thiếu họ tên)'}
                          </p>
                          <p className="text-[11px] text-slate-500 font-mono">
                            CCCD: {row.data.cccd || '—'} · SĐT: {row.data.phone || '—'}
                          </p>
                          {row.data.email && (
                            <p className="text-[11px] text-slate-500">{row.data.email}</p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-semibold text-blue-800">
                            {STAFF_GROUP_LABELS[row.data.staffGroup]} · {row.data.title || '—'}
                          </p>
                          <p className="text-[11px] text-slate-600">{row.data.department || '—'}</p>
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-mono text-slate-800">
                            HĐ: {row.data.contract.contractNo || '—'}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            CCHN: {row.data.licenses[0]?.licenseNumber || 'Không có'}
                          </p>
                        </td>
                        <td className="py-3 px-3 max-w-xs">
                          {row.valid ? (
                            <span className="text-[11px] text-emerald-700">Sẵn sàng nhập</span>
                          ) : (
                            <ul className="space-y-1 text-[11px] text-red-700 list-disc pl-4">
                              {[...row.errors, ...row.warnings].map((msg, i) => (
                                <li key={i}>{msg}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
