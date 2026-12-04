import React, { useMemo, useState } from 'react';
import {
  Award,
  BellRing,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  ExternalLink,
  FileUp,
  Lock,
  MapPin,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  daysUntil,
  exportCsvUtf8,
  formatDateOnly,
  formatTimestamp,
  hasPerm,
  isSafeExternalUrl,
  isSafeTrainingCertUrl,
  SHIFT_TYPE_MAP,
  TRAINING_COURSE_STATUS_MAP,
  TRAINING_ENROLLMENT_STATUS_MAP,
  TRAINING_FORMAT_LABELS,
} from '../../lib/format';
import type {
  DutyShift,
  HrAccount,
  HrDepartment,
  HrEmployee,
  LicenseStatus,
  MedicalLicense,
  RolePermissionEntry,
  TrainingCourse,
  TrainingCourseFormat,
  TrainingCourseStatus,
  TrainingEnrollment,
  TrainingEnrollmentStatus,
} from '../../types/hr';

interface LicenseCmeViewProps {
  currentUser: HrAccount;
  permissions: RolePermissionEntry[];
  departments: HrDepartment[];
  employees: HrEmployee[];
  licenses: MedicalLicense[];
  courses: TrainingCourse[];
  enrollments: TrainingEnrollment[];
  shifts: DutyShift[];
  onRefresh: () => Promise<void>;
}

const LICENSE_STATUS_MAP: Record<LicenseStatus, { label: string; colorClass: string }> = {
  valid: { label: 'Còn hiệu lực', colorClass: 'text-emerald-700' },
  expiring_soon: { label: 'Sắp hết hạn / Thiếu CME', colorClass: 'text-amber-700' },
  expired: { label: 'Đã hết hạn', colorClass: 'text-red-700' },
};

type TrainingTab = 'licenses' | 'courses' | 'my_enrollments' | 'approvals' | 'cme_monitor';

function getEffectiveCourseStatus(course: TrainingCourse): TrainingCourseStatus {
  if (course.status === 'cancelled' || course.status === 'closed' || course.status === 'completed') {
    return course.status;
  }
  const occupied = course.participantIds?.length || 0;
  if (occupied >= course.maxParticipants || course.status === 'full') {
    return 'full';
  }
  return 'open';
}

export const LicenseCmeView: React.FC<LicenseCmeViewProps> = ({
  currentUser,
  permissions,
  departments,
  employees,
  licenses,
  courses,
  enrollments,
  shifts,
  onRefresh,
}) => {
  const role = currentUser.role;
  const isHrOrAdmin = role === 'super_admin' || role === 'hr_manager' || role === 'hr_staff';
  const isDeptHead = role === 'dept_head';
  const isDirector = role === 'director';
  const canCreate = isHrOrAdmin && hasPerm(permissions, role, 'training', 'create');
  const canUpdate = isHrOrAdmin && hasPerm(permissions, role, 'training', 'update');
  const canApprove = hasPerm(permissions, role, 'training', 'approve');
  const canViewApprovals = isHrOrAdmin || isDeptHead || isDirector;
  const canViewMonitor = isHrOrAdmin || isDeptHead || isDirector;
  const hasEmployeeProfile = Boolean(currentUser.employeeId);

  const [tab, setTab] = useState<TrainingTab>('courses');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // CCHN filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LicenseStatus>('ALL');

  // Course filters
  const [courseSearch, setCourseSearch] = useState('');
  const [courseFormatFilter, setCourseFormatFilter] = useState<'ALL' | TrainingCourseFormat>('ALL');
  const [courseStatusFilter, setCourseStatusFilter] = useState<'ALL' | TrainingCourseStatus>('ALL');
  const [courseFromDate, setCourseFromDate] = useState('');
  const [courseToDate, setCourseToDate] = useState('');

  // Approval filters
  const [approvalFilter, setApprovalFilter] = useState<'ALL' | TrainingEnrollmentStatus | 'NEED_CONFIRM'>('ALL');

  // CME monitor filters
  const [monitorDeptFilter, setMonitorDeptFilter] = useState('ALL');
  const [monitorOnlyAlert, setMonitorOnlyAlert] = useState(true);

  // Create CCHN modal
  const [isLicenseModalOpen, setIsLicenseModalOpen] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState(employees[0]?.id || '');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [scopeOfPractice, setScopeOfPractice] = useState('');
  const [issuedBy, setIssuedBy] = useState('Sở Y tế Hải Phòng');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [expiryDate, setExpiryDate] = useState('2030-12-31');
  const [cmeHours, setCmeHours] = useState('24');
  const [cmeRequired, setCmeRequired] = useState('120');

  // Create / Edit Course modal
  const [isCourseModalOpen, setIsCourseModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<TrainingCourse | null>(null);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseFormat, setCourseFormat] = useState<TrainingCourseFormat>('in_person');
  const [courseProvider, setCourseProvider] = useState('Trung tâm Đào tạo BV ĐKQT An Lão');
  const [cmeCredits, setCmeCredits] = useState('12');
  const [courseStart, setCourseStart] = useState(new Date().toISOString().slice(0, 10));
  const [courseEnd, setCourseEnd] = useState(new Date().toISOString().slice(0, 10));
  const [courseStartTime, setCourseStartTime] = useState('08:00');
  const [courseEndTime, setCourseEndTime] = useState('17:00');
  const [courseLocationOrUrl, setCourseLocationOrUrl] = useState('Hội trường Tầng 5 - BV ĐKQT An Lão');
  const [courseMaxParticipants, setCourseMaxParticipants] = useState('30');
  const [courseDeadline, setCourseDeadline] = useState(new Date().toISOString().slice(0, 10));
  const [courseDept, setCourseDept] = useState('');
  const [courseIsMandatory, setCourseIsMandatory] = useState(false);
  const [courseDescription, setCourseDescription] = useState('');

  // Confirm Enroll modal
  const [enrollTargetCourse, setEnrollTargetCourse] = useState<TrainingCourse | null>(null);

  // Cancel Course modal
  const [cancelTargetCourse, setCancelTargetCourse] = useState<TrainingCourse | null>(null);
  const [cancelCourseReason, setCancelCourseReason] = useState('');

  // Mandatory Assign modal
  const [assignCourse, setAssignCourse] = useState<TrainingCourse | null>(null);
  const [assignScope, setAssignScope] = useState<'employees' | 'department' | 'hospital'>('department');
  const [assignDept, setAssignDept] = useState(departments[0]?.name || '');
  const [assignEmpIds, setAssignEmpIds] = useState<string[]>([]);
  const [assignDueDate, setAssignDueDate] = useState('');

  // Course Roster modal
  const [rosterCourse, setRosterCourse] = useState<TrainingCourse | null>(null);

  // Reject Enrollment modal
  const [rejectTarget, setRejectTarget] = useState<{
    enrollment: TrainingEnrollment;
    action: 'reject_dept' | 'reject_hr';
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Confirm Complete + Certificate Upload modal
  const [completeTarget, setCompleteTarget] = useState<TrainingEnrollment | null>(null);
  const [certName, setCertName] = useState('');
  const [certDataUrl, setCertDataUrl] = useState('');

  // Cancel Own Enrollment modal
  const [cancelEnrollTarget, setCancelEnrollTarget] = useState<TrainingEnrollment | null>(null);

  const showSuccess = (msg: string) => {
    setBannerError(null);
    setBannerSuccess(msg);
  };

  const showError = (err: unknown, fallback: string) => {
    setBannerSuccess(null);
    setBannerError(err instanceof Error ? err.message : fallback);
  };

  // Current employee's CME gap calculation for "Gợi ý cho bạn"
  const selfCmeSummary = useMemo(() => {
    if (!currentUser.employeeId) return { needsCme: false, missingHours: 0, expiringSoon: false };
    const ownLicenses = licenses.filter((l) => l.employeeId === currentUser.employeeId);
    if (ownLicenses.length === 0) return { needsCme: false, missingHours: 0, expiringSoon: false };
    let maxMissing = 0;
    let expiringSoon = false;
    ownLicenses.forEach((l) => {
      const gap = Math.max(0, l.cmeRequired - l.cmeHours);
      if (gap > maxMissing) maxMissing = gap;
      if (l.status === 'expiring_soon' || l.status === 'expired') expiringSoon = true;
    });
    return {
      needsCme: maxMissing > 0 || expiringSoon,
      missingHours: maxMissing,
      expiringSoon,
    };
  }, [licenses, currentUser.employeeId]);

  const myEnrollments = useMemo(() => {
    if (!currentUser.employeeId) return [];
    return enrollments.filter((e) => e.employeeId === currentUser.employeeId);
  }, [enrollments, currentUser.employeeId]);

  const filteredLicenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return licenses.filter((l) => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (!q) return true;
      return (
        l.employeeName.toLowerCase().includes(q) ||
        l.licenseNumber.toLowerCase().includes(q) ||
        l.scopeOfPractice.toLowerCase().includes(q) ||
        l.department.toLowerCase().includes(q)
      );
    });
  }, [licenses, searchTerm, statusFilter]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return courses.filter((c) => {
      const effStatus = getEffectiveCourseStatus(c);
      if (courseFormatFilter !== 'ALL' && c.format !== courseFormatFilter) return false;
      if (courseStatusFilter !== 'ALL' && effStatus !== courseStatusFilter) return false;
      if (courseFromDate && c.endDate < courseFromDate) return false;
      if (courseToDate && c.startDate > courseToDate) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.courseCode.toLowerCase().includes(q) ||
        c.provider.toLowerCase().includes(q) ||
        (c.locationOrUrl || '').toLowerCase().includes(q) ||
        (c.targetDepartment || '').toLowerCase().includes(q)
      );
    });
  }, [courses, courseSearch, courseFormatFilter, courseStatusFilter, courseFromDate, courseToDate]);

  const pendingApprovalsCount = useMemo(() => {
    if (role === 'dept_head') {
      return enrollments.filter((e) => e.status === 'pending_dept').length;
    }
    if (role === 'hr_manager' || role === 'hr_staff') {
      return enrollments.filter(
        (e) => e.status === 'pending_hr' || (e.status === 'in_progress' && Boolean(e.employeeMarkedCompleteAt))
      ).length;
    }
    if (role === 'super_admin') {
      return enrollments.filter((e) => e.status === 'pending_dept' || e.status === 'pending_hr').length;
    }
    return 0;
  }, [enrollments, role]);

  const filteredApprovals = useMemo(() => {
    return enrollments.filter((e) => {
      if (approvalFilter === 'ALL') return true;
      if (approvalFilter === 'NEED_CONFIRM') {
        return e.status === 'approved' || e.status === 'in_progress';
      }
      return e.status === approvalFilter;
    });
  }, [enrollments, approvalFilter]);

  const monitoredLicenses = useMemo(() => {
    return licenses.filter((l) => {
      if (monitorDeptFilter !== 'ALL' && l.department !== monitorDeptFilter) return false;
      if (monitorOnlyAlert) {
        return l.status === 'expiring_soon' || l.status === 'expired' || l.cmeHours < l.cmeRequired;
      }
      return true;
    });
  }, [licenses, monitorDeptFilter, monitorOnlyAlert]);

  const openCreateCourseModal = () => {
    setEditingCourse(null);
    setCourseTitle('');
    setCourseFormat('in_person');
    setCourseProvider('Trung tâm Đào tạo BV ĐKQT An Lão');
    setCmeCredits('12');
    const today = new Date().toISOString().slice(0, 10);
    setCourseStart(today);
    setCourseEnd(today);
    setCourseStartTime('08:00');
    setCourseEndTime('17:00');
    setCourseLocationOrUrl('Hội trường Tầng 5 - BV ĐKQT An Lão');
    setCourseMaxParticipants('30');
    setCourseDeadline(today);
    setCourseDept('');
    setCourseIsMandatory(false);
    setCourseDescription('');
    setBannerError(null);
    setIsCourseModalOpen(true);
  };

  const openEditCourseModal = (c: TrainingCourse) => {
    setEditingCourse(c);
    setCourseTitle(c.title);
    setCourseFormat(c.format || 'in_person');
    setCourseProvider(c.provider);
    setCmeCredits(String(c.cmeCredits));
    setCourseStart(c.startDate);
    setCourseEnd(c.endDate);
    setCourseStartTime(c.startTime || '08:00');
    setCourseEndTime(c.endTime || '17:00');
    setCourseLocationOrUrl(c.locationOrUrl || '');
    setCourseMaxParticipants(String(c.maxParticipants || 30));
    setCourseDeadline(c.registrationDeadline || c.startDate);
    setCourseDept(c.targetDepartment || '');
    setCourseIsMandatory(Boolean(c.isMandatory));
    setCourseDescription(c.description || '');
    setBannerError(null);
    setIsCourseModalOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseTitle.trim() || !courseProvider.trim() || !courseLocationOrUrl.trim()) {
      setBannerError('Vui lòng nhập đầy đủ tên khóa, đơn vị tổ chức và địa điểm/đường dẫn.');
      return;
    }
    if (courseFormat === 'online' && !isSafeExternalUrl(courseLocationOrUrl)) {
      setBannerError('Khóa học Online yêu cầu đường dẫn bắt đầu bằng http:// hoặc https:// hợp lệ.');
      return;
    }

    setSaving(true);
    setBannerError(null);
    try {
      const payload = {
        title: courseTitle.trim(),
        format: courseFormat,
        provider: courseProvider.trim(),
        cmeCredits: Math.max(1, Number(cmeCredits) || 8),
        startDate: courseStart,
        endDate: courseEnd,
        startTime: courseStartTime,
        endTime: courseEndTime,
        locationOrUrl: courseLocationOrUrl.trim(),
        maxParticipants: Math.max(1, Number(courseMaxParticipants) || 30),
        registrationDeadline: courseDeadline,
        targetDepartment: courseDept || undefined,
        isMandatory: courseIsMandatory,
        description: courseDescription.trim() || undefined,
      };
      if (editingCourse) {
        await apiFetch(`/api/training-courses/${editingCourse.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showSuccess(`Đã cập nhật khóa đào tạo ${editingCourse.courseCode}.`);
      } else {
        await apiFetch('/api/training-courses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showSuccess('Đã tạo khóa đào tạo CME mới.');
      }
      await onRefresh();
      setIsCourseModalOpen(false);
    } catch (err) {
      showError(err, 'Không thể lưu khóa đào tạo.');
    } finally {
      setSaving(false);
    }
  };

  const handleCloseRegistration = async (course: TrainingCourse) => {
    setSaving(true);
    try {
      await apiFetch(`/api/training-courses/${course.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'closed' }),
      });
      await onRefresh();
      showSuccess(`Đã đóng đăng ký khóa ${course.courseCode}.`);
    } catch (err) {
      showError(err, 'Không thể đóng đăng ký.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCancelCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetCourse) return;
    setSaving(true);
    try {
      await apiFetch(`/api/training-courses/${cancelTargetCourse.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'cancelled',
          cancelReason: cancelCourseReason.trim() || 'Điều chỉnh kế hoạch đào tạo bệnh viện',
        }),
      });
      await onRefresh();
      showSuccess(`Đã hủy khóa ${cancelTargetCourse.courseCode} và thông báo tới toàn bộ học viên đã đăng ký.`);
      setCancelTargetCourse(null);
      setCancelCourseReason('');
    } catch (err) {
      showError(err, 'Lỗi hủy khóa đào tạo.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnrollCourse = async () => {
    if (!enrollTargetCourse) return;
    setSaving(true);
    try {
      await apiFetch(`/api/training-courses/${enrollTargetCourse.id}/enroll`, {
        method: 'POST',
      });
      await onRefresh();
      showSuccess(
        `Đã gửi đăng ký khóa "${enrollTargetCourse.title}". Trạng thái hiện tại: Chờ Trưởng khoa duyệt.`
      );
      setEnrollTargetCourse(null);
      setTab('my_enrollments');
    } catch (err) {
      showError(err, 'Không thể đăng ký khóa đào tạo.');
      setEnrollTargetCourse(null);
    } finally {
      setSaving(false);
    }
  };

  const handleEnrollmentAction = async (
    enr: TrainingEnrollment,
    action:
      | 'cancel'
      | 'approve_dept'
      | 'approve_hr'
      | 'start_learning'
      | 'check_in'
      | 'employee_mark_complete'
      | 'hr_check_in'
  ) => {
    setSaving(true);
    try {
      await apiFetch(`/api/training-enrollments/${enr.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      await onRefresh();
      const labels: Record<string, string> = {
        cancel: 'Đã hủy đăng ký khóa đào tạo.',
        approve_dept: `Đã duyệt cấp 1 cho ${enr.employeeName}. Chuyển Phòng Nhân sự duyệt cấp 2.`,
        approve_hr: `Đã duyệt cấp 2 cho ${enr.employeeName} và ghi nhận lịch học lên lịch trực.`,
        start_learning: 'Đã ghi nhận bắt đầu học khóa Online.',
        check_in: 'Đã điểm danh tham gia khóa học trực tiếp.',
        employee_mark_complete: 'Đã đánh dấu hoàn thành khóa học. Đang chờ Phòng Nhân sự xác nhận.',
        hr_check_in: `Đã điểm danh học viên ${enr.employeeName}.`,
      };
      showSuccess(labels[action] || 'Cập nhật thành công.');
    } catch (err) {
      showError(err, 'Không thể xử lý yêu cầu.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setBannerError('Vui lòng nhập lý do từ chối.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/training-enrollments/${rejectTarget.enrollment.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: rejectTarget.action,
          rejectionReason: rejectReason.trim(),
        }),
      });
      await onRefresh();
      showSuccess(`Đã từ chối đăng ký của ${rejectTarget.enrollment.employeeName}.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      showError(err, 'Lỗi từ chối đăng ký.');
    } finally {
      setSaving(false);
    }
  };

  const handleCertFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_600_000) {
      setBannerError('File chứng nhận tối đa 1.6 MB (PDF/PNG/JPG/WEBP).');
      return;
    }
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setBannerError('Chỉ hỗ trợ file PDF, PNG, JPG hoặc WEBP.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCertName(file.name);
        setCertDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget) return;
    setSaving(true);
    try {
      await apiFetch(`/api/training-enrollments/${completeTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'confirm_complete',
          certificateName: certName.trim() || undefined,
          certificateDataUrl: certDataUrl || undefined,
        }),
      });
      await onRefresh();
      showSuccess(
        `Đã xác nhận hoàn thành và tự động cộng +${completeTarget.cmeCredits} giờ CME cho ${completeTarget.employeeName}.`
      );
      setCompleteTarget(null);
      setCertName('');
      setCertDataUrl('');
    } catch (err) {
      showError(err, 'Lỗi xác nhận hoàn thành.');
    } finally {
      setSaving(false);
    }
  };

  const handleMandatoryAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignCourse) return;
    if (assignScope === 'employees' && assignEmpIds.length === 0) {
      setBannerError('Vui lòng chọn ít nhất một nhân viên.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ assignedCount: number }>(
        `/api/training-courses/${assignCourse.id}/assign`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetType: assignScope,
            department: assignScope === 'department' ? assignDept : undefined,
            employeeIds: assignScope === 'employees' ? assignEmpIds : undefined,
            completionDueDate: assignDueDate || assignCourse.endDate,
          }),
        }
      );
      await onRefresh();
      showSuccess(
        `Đã giao khóa bắt buộc "${assignCourse.title}" cho ${res.assignedCount} nhân sự và gửi thông báo hạn hoàn thành.`
      );
      setAssignCourse(null);
    } catch (err) {
      showError(err, 'Lỗi giao khóa đào tạo bắt buộc.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemindCme = async (licenseIds: string[], label: string) => {
    if (licenseIds.length === 0) return;
    setSaving(true);
    try {
      await apiFetch('/api/training/remind-cme', {
        method: 'POST',
        body: JSON.stringify({ licenseIds }),
      });
      await onRefresh();
      showSuccess(`Đã gửi thông báo nhắc nhở hoàn thiện CME tới ${label}.`);
    } catch (err) {
      showError(err, 'Không thể gửi nhắc nhở.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCmeCsv = () => {
    const headers = [
      'Mã NV',
      'Họ và tên',
      'Khoa/Phòng',
      'Số CCHN',
      'Ngày hết hạn',
      'Giờ CME hiện có',
      'Định mức CME',
      'Còn thiếu (giờ)',
      'Trạng thái',
    ];
    const rows = monitoredLicenses.map((l) => [
      l.empCode,
      l.employeeName,
      l.department,
      l.licenseNumber,
      formatDateOnly(l.expiryDate),
      l.cmeHours,
      l.cmeRequired,
      Math.max(0, l.cmeRequired - l.cmeHours),
      LICENSE_STATUS_MAP[l.status].label,
    ]);
    exportCsvUtf8(`theo-doi-cme-cchn-${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
  };

  const handleCreateLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpId || !licenseNumber.trim() || !scopeOfPractice.trim()) {
      setBannerError('Vui lòng chọn cán bộ y tế, nhập Số CCHN và Phạm vi chuyên môn.');
      return;
    }

    setSaving(true);
    setBannerError(null);
    try {
      await apiFetch('/api/licenses', {
        method: 'POST',
        body: JSON.stringify({
          employeeId: selectedEmpId,
          licenseNumber: licenseNumber.trim(),
          scopeOfPractice: scopeOfPractice.trim(),
          issuedBy: issuedBy.trim() || 'Bộ Y tế',
          issueDate,
          expiryDate,
          cmeHours: Math.max(0, Number(cmeHours) || 0),
          cmeRequired: Math.max(1, Number(cmeRequired) || 120),
        }),
      });
      await onRefresh();
      setIsLicenseModalOpen(false);
      setLicenseNumber('');
      setScopeOfPractice('');
      showSuccess('Đã đăng ký Chứng chỉ hành nghề mới.');
    } catch (err) {
      showError(err, 'Lỗi lưu CCHN.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCmeHours = async (lic: MedicalLicense, delta: number) => {
    try {
      await apiFetch(`/api/licenses/${lic.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ addHours: delta }),
      });
      await onRefresh();
      showSuccess(`Đã cộng thêm ${delta} giờ CME cho ${lic.employeeName}.`);
    } catch (err) {
      showError(err, 'Lỗi cập nhật CME.');
    }
  };

  // Department shifts preview helper for Tier 1 approval
  const getDeptShiftsForCourseRange = (dept: string, startDate: string, endDate: string) => {
    return shifts.filter(
      (s) =>
        s.department === dept &&
        s.status !== 'absent' &&
        s.shiftType !== 'training' &&
        s.shiftDate >= startDate &&
        s.shiftDate <= endDate
    );
  };

  // Self shift overlap preview inside confirm enroll modal
  const selfConflictPreview = useMemo(() => {
    if (!enrollTargetCourse || !currentUser.employeeId) return null;
    return shifts.find(
      (s) =>
        s.employeeId === currentUser.employeeId &&
        s.status !== 'absent' &&
        s.shiftDate >= enrollTargetCourse.startDate &&
        s.shiftDate <= enrollTargetCourse.endDate
    );
  }, [enrollTargetCourse, shifts, currentUser.employeeId]);

  const rosterEnrollments = useMemo(() => {
    if (!rosterCourse) return [];
    return enrollments.filter((e) => e.courseId === rosterCourse.id);
  }, [rosterCourse, enrollments]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-blue-100 pb-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Đào tạo liên tục (CME) &amp; Chứng chỉ hành nghề (CCHN)
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Đăng ký khóa tập huấn, phê duyệt hai cấp, ghi nhận hoàn thành học tập và tự động cộng giờ CME.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && tab === 'courses' && (
            <button
              type="button"
              onClick={openCreateCourseModal}
              className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tạo khóa đào tạo
            </button>
          )}
          {canCreate && tab === 'licenses' && (
            <button
              type="button"
              onClick={() => {
                setSelectedEmpId(employees[0]?.id || '');
                setBannerError(null);
                setIsLicenseModalOpen(true);
              }}
              className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Đăng ký CCHN mới
            </button>
          )}
        </div>
      </div>

      {bannerError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{bannerError}</span>
          </div>
          <button type="button" onClick={() => setBannerError(null)} className="text-red-500 hover:text-red-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerSuccess && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            <span>{bannerSuccess}</span>
          </div>
          <button type="button" onClick={() => setBannerSuccess(null)} className="text-emerald-600 hover:text-emerald-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab('courses')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'courses'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
          }`}
        >
          Khóa đào tạo &amp; Tập huấn ({courses.length})
        </button>

        {hasEmployeeProfile && (
          <button
            type="button"
            onClick={() => setTab('my_enrollments')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'my_enrollments'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            Đăng ký của tôi ({myEnrollments.length})
          </button>
        )}

        {canViewApprovals && (
          <button
            type="button"
            onClick={() => setTab('approvals')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
              tab === 'approvals'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            <span>Duyệt đăng ký ({enrollments.length})</span>
            {pendingApprovalsCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                  tab === 'approvals' ? 'bg-white text-blue-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {pendingApprovalsCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => setTab('licenses')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
            tab === 'licenses'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
          }`}
        >
          Chứng chỉ hành nghề ({licenses.length})
        </button>

        {canViewMonitor && (
          <button
            type="button"
            onClick={() => setTab('cme_monitor')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'cme_monitor'
                ? 'bg-blue-700 text-white'
                : 'bg-white border border-blue-100 text-slate-700 hover:bg-blue-50'
            }`}
          >
            Theo dõi CME
          </button>
        )}
      </div>

      {/* TAB 1: DANH SÁCH KHÓA ĐÀO TẠO */}
      {tab === 'courses' && (
        <div className="space-y-4">
          {selfCmeSummary.needsCme && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-0.5">
                <p className="font-bold">
                  Nhắc nhở tiến độ CME cá nhân: {selfCmeSummary.missingHours > 0 ? `Bạn còn thiếu ${selfCmeSummary.missingHours} giờ CME` : 'Chứng chỉ hành nghề của bạn sắp hết hạn'}
                </p>
                <p className="text-amber-800">
                  Hệ thống đã gắn nhãn <strong>&ldquo;Gợi ý cho bạn&rdquo;</strong> trên các khóa đang mở đăng ký phù hợp để bạn hoàn thiện chỉ tiêu đúng hạn.
                </p>
              </div>
            </div>
          )}

          {/* Filter bar */}
          <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="Tìm tên khóa, mã khóa, đơn vị tổ chức, địa điểm..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={courseFormatFilter}
              onChange={(e) => setCourseFormatFilter(e.target.value as 'ALL' | TrainingCourseFormat)}
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
            >
              <option value="ALL">Tất cả hình thức</option>
              <option value="in_person">Trực tiếp</option>
              <option value="online">Online</option>
            </select>
            <select
              value={courseStatusFilter}
              onChange={(e) => setCourseStatusFilter(e.target.value as 'ALL' | TrainingCourseStatus)}
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="open">Đang mở đăng ký</option>
              <option value="full">Hết chỗ</option>
              <option value="closed">Đã đóng</option>
              <option value="completed">Đã kết thúc</option>
              <option value="cancelled">Đã hủy</option>
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={courseFromDate}
                onChange={(e) => setCourseFromDate(e.target.value)}
                title="Từ ngày"
                className="w-full px-2 py-2 rounded-lg border border-blue-100 text-xs focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={courseToDate}
                onChange={(e) => setCourseToDate(e.target.value)}
                title="Đến ngày"
                className="w-full px-2 py-2 rounded-lg border border-blue-100 text-xs focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredCourses.map((c) => {
              const effStatus = getEffectiveCourseStatus(c);
              const statusMeta = TRAINING_COURSE_STATUS_MAP[effStatus];
              const maxCap = Math.max(1, c.maxParticipants || 30);
              const occupied = c.participantIds?.length || 0;
              const remainingSlots = Math.max(0, maxCap - occupied);
              const today = new Date().toISOString().slice(0, 10);
              const isPastDeadline = Boolean(c.registrationDeadline && today > c.registrationDeadline);

              const myActiveEnr = currentUser.employeeId
                ? enrollments.find(
                    (e) =>
                      e.courseId === c.id &&
                      e.employeeId === currentUser.employeeId &&
                      ['pending_dept', 'pending_hr', 'approved', 'in_progress', 'completed'].includes(e.status)
                  )
                : undefined;

              const showRecommended =
                selfCmeSummary.needsCme && effStatus === 'open' && !isPastDeadline && !myActiveEnr;

              const courseRosterCount = enrollments.filter((e) => e.courseId === c.id).length;

              return (
                <div
                  key={c.id}
                  className={`bg-white rounded-xl border p-5 shadow-xs flex flex-col justify-between gap-4 ${
                    showRecommended ? 'border-amber-300 ring-1 ring-amber-100' : 'border-blue-100'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Top badges */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold">
                          {TRAINING_FORMAT_LABELS[c.format || 'in_person']}
                        </span>
                        {c.isMandatory && (
                          <span className="px-2 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 text-[11px] font-semibold">
                            Bắt buộc
                          </span>
                        )}
                        {showRecommended && (
                          <span className="px-2 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3" />
                            Gợi ý cho bạn
                          </span>
                        )}
                      </div>
                      <span className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold ${statusMeta.colorClass}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2 min-w-0">
                          <BookOpen className="w-4 h-4 text-blue-700 shrink-0 mt-1" />
                          <div className="min-w-0">
                            <h3 className="font-display font-bold text-slate-900 text-base leading-snug">
                              {c.title}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              <span className="font-mono font-semibold text-blue-800">{c.courseCode}</span> · {c.provider}
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-lg bg-blue-700 text-white font-mono text-xs font-bold shrink-0">
                          +{c.cmeCredits} giờ CME
                        </span>
                      </div>
                    </div>

                    {showRecommended && (
                      <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                        {selfCmeSummary.missingHours > 0
                          ? `Khóa này giúp bù ${c.cmeCredits} giờ, bạn còn thiếu ${selfCmeSummary.missingHours} giờ.`
                          : `Khóa này giúp bổ sung ${c.cmeCredits} giờ CME (CCHN của bạn sắp hết hạn).`}
                      </div>
                    )}

                    {c.description && <p className="text-xs text-slate-600 leading-relaxed">{c.description}</p>}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-blue-50 text-xs text-slate-700">
                      <p className="flex items-center gap-1.5">
                        <CalendarClock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        <span>
                          {formatDateOnly(c.startDate)}
                          {c.endDate !== c.startDate ? ` – ${formatDateOnly(c.endDate)}` : ''} ·{' '}
                          <strong className="font-mono">{c.startTime || '08:00'}–{c.endTime || '17:00'}</strong>
                        </span>
                      </p>
                      <p className="flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                        <span>
                          Còn <strong className="font-mono text-blue-800">{remainingSlots}</strong> /{' '}
                          <span className="font-mono">{maxCap}</span> chỗ
                        </span>
                      </p>
                      <p className="sm:col-span-2 flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
                        {c.format === 'online' && isSafeExternalUrl(c.locationOrUrl) ? (
                          <a
                            href={c.locationOrUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-700 hover:underline break-all inline-flex items-center gap-1"
                          >
                            <span>{c.locationOrUrl}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span>{c.locationOrUrl || 'Chưa cập nhật địa điểm'}</span>
                        )}
                      </p>
                      <p className="text-slate-500">
                        Hạn đăng ký:{' '}
                        <strong className={`font-mono ${isPastDeadline ? 'text-red-700' : 'text-slate-800'}`}>
                          {formatDateOnly(c.registrationDeadline)}
                        </strong>
                      </p>
                      {c.targetDepartment && (
                        <p className="text-slate-500">
                          Khoa ưu tiên: <strong className="text-slate-800">{c.targetDepartment}</strong>
                        </p>
                      )}
                      {c.isMandatory && c.completionDueDate && (
                        <p className="text-red-700 font-medium sm:col-span-2">
                          Hạn hoàn thành khóa bắt buộc: <span className="font-mono">{formatDateOnly(c.completionDueDate)}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Footer action bar */}
                  <div className="pt-3 border-t border-blue-50 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {hasEmployeeProfile && (
                        <>
                          {myActiveEnr ? (
                            <span
                              className={`px-2.5 py-1 rounded-md border text-xs font-semibold ${
                                TRAINING_ENROLLMENT_STATUS_MAP[myActiveEnr.status].colorClass
                              }`}
                            >
                              {TRAINING_ENROLLMENT_STATUS_MAP[myActiveEnr.status].label}
                            </span>
                          ) : effStatus === 'open' && !isPastDeadline && remainingSlots > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setBannerError(null);
                                setEnrollTargetCourse(c);
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                            >
                              Đăng ký
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {isPastDeadline && effStatus === 'open' ? 'Đã quá hạn đăng ký' : 'Không thể đăng ký'}
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    {isHrOrAdmin && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setRosterCourse(c)}
                          className="px-2.5 py-1.5 rounded-lg border border-blue-200 text-blue-800 hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Users className="w-3.5 h-3.5" />
                          Học viên ({courseRosterCount})
                        </button>
                        {c.status !== 'cancelled' && c.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAssignCourse(c);
                              setAssignScope('department');
                              setAssignDept(departments[0]?.name || '');
                              setAssignEmpIds([]);
                              setAssignDueDate(c.completionDueDate || c.endDate);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-indigo-200 text-indigo-700 hover:bg-indigo-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Giao bắt buộc
                          </button>
                        )}
                        {canUpdate && (
                          <button
                            type="button"
                            onClick={() => openEditCourseModal(c)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Sửa
                          </button>
                        )}
                        {canUpdate && (effStatus === 'open' || effStatus === 'full') && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleCloseRegistration(c)}
                            className="px-2.5 py-1.5 rounded-lg border border-amber-200 text-amber-800 hover:bg-amber-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            Đóng đăng ký
                          </button>
                        )}
                        {canUpdate && c.status !== 'cancelled' && c.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTargetCourse(c);
                              setCancelCourseReason('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Hủy khóa
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {filteredCourses.length === 0 && (
              <div className="lg:col-span-2 bg-white rounded-xl border border-blue-100 p-10 text-center text-sm text-slate-500">
                Không tìm thấy khóa đào tạo nào phù hợp bộ lọc.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ĐĂNG KÝ CỦA TÔI */}
      {tab === 'my_enrollments' && hasEmployeeProfile && (
        <div className="space-y-4">
          {myEnrollments.length === 0 ? (
            <div className="bg-white rounded-xl border border-blue-100 p-10 text-center space-y-2">
              <p className="text-sm text-slate-600">Bạn chưa đăng ký khóa đào tạo nào.</p>
              <button
                type="button"
                onClick={() => setTab('courses')}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Xem danh sách khóa đào tạo đang mở
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {myEnrollments.map((enr) => {
                const st = TRAINING_ENROLLMENT_STATUS_MAP[enr.status];
                const canCancelOwn = ['pending_dept', 'pending_hr', 'approved'].includes(enr.status);
                const safeLearnUrl = isSafeExternalUrl(enr.locationOrUrl) ? enr.locationOrUrl : null;
                const safeCertUrl = isSafeTrainingCertUrl(enr.certificateDataUrl) ? enr.certificateDataUrl : null;

                return (
                  <div key={enr.id} className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-blue-800">{enr.enrollmentCode}</span>
                          <span className="px-2 py-0.5 rounded border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-semibold">
                            {TRAINING_FORMAT_LABELS[enr.courseFormat]}
                          </span>
                          {enr.isMandatory && (
                            <span className="px-2 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 text-[11px] font-semibold">
                              Khóa bắt buộc {enr.dueDate ? `· Hạn ${formatDateOnly(enr.dueDate)}` : ''}
                            </span>
                          )}
                        </div>
                        <h3 className="font-display font-bold text-slate-900 text-base mt-1">{enr.courseTitle}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Mã khóa: <span className="font-mono">{enr.courseCode}</span> · +{enr.cmeCredits} giờ CME ·{' '}
                          {formatDateOnly(enr.startDate)}
                          {enr.endDate !== enr.startDate ? ` – ${formatDateOnly(enr.endDate)}` : ''} ({enr.startTime}–
                          {enr.endTime})
                        </p>
                      </div>
                      <span className={`px-3 py-1 rounded-md border text-xs font-semibold self-start ${st.colorClass}`}>
                        {st.label}
                      </span>
                    </div>

                    {enr.status === 'rejected' && enr.rejectionReason && (
                      <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                        <strong>Lý do từ chối ({enr.rejectedBy || 'Người duyệt'}):</strong> {enr.rejectionReason}
                      </div>
                    )}

                    {enr.status === 'cancelled' && enr.rejectionReason && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                        {enr.rejectionReason}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
                      <span>Đăng ký lúc: {formatTimestamp(enr.createdAt)}</span>
                      {enr.deptReviewerName && (
                        <span>Cấp 1 ({enr.deptReviewerName}): {formatTimestamp(enr.deptReviewedAt)}</span>
                      )}
                      {enr.hrReviewerName && (
                        <span>Cấp 2 ({enr.hrReviewerName}): {formatTimestamp(enr.hrReviewedAt)}</span>
                      )}
                    </div>

                    <div className="pt-3 border-t border-blue-50 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        {enr.courseFormat === 'online' && enr.status === 'approved' && (
                          <>
                            {safeLearnUrl ? (
                              <a
                                href={safeLearnUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => void handleEnrollmentAction(enr, 'start_learning')}
                                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Vào học
                              </a>
                            ) : (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleEnrollmentAction(enr, 'start_learning')}
                                className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                              >
                                Bắt đầu học
                              </button>
                            )}
                          </>
                        )}

                        {enr.courseFormat === 'online' && enr.status === 'in_progress' && (
                          <>
                            {safeLearnUrl && (
                              <a
                                href={safeLearnUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Mở lớp Online
                              </a>
                            )}
                            {!enr.employeeMarkedCompleteAt ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void handleEnrollmentAction(enr, 'employee_mark_complete')}
                                className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Đánh dấu hoàn thành
                              </button>
                            ) : (
                              <span className="px-3 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium">
                                Đã học xong · Chờ Phòng Nhân sự xác nhận CME
                              </span>
                            )}
                          </>
                        )}

                        {enr.courseFormat === 'in_person' && enr.status === 'approved' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleEnrollmentAction(enr, 'check_in')}
                            className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            Điểm danh tham gia
                          </button>
                        )}

                        {enr.status === 'completed' && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-3 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                              Đã cộng +{enr.cmeCredits} giờ CME vào CCHN
                            </span>
                            {safeCertUrl && (
                              <a
                                href={safeCertUrl}
                                download={enr.certificateName || `chung-nhan-${enr.courseCode}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Download className="w-3.5 h-3.5" />
                                {enr.certificateName || 'Tải chứng nhận'}
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {canCancelOwn && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setCancelEnrollTarget(enr)}
                          className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                        >
                          Hủy đăng ký
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DUYỆT ĐĂNG KÝ HAI CẤP */}
      {tab === 'approvals' && canViewApprovals && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="text-xs text-slate-600">
              {isDeptHead && 'Cấp 1 (Trưởng khoa): Xem và duyệt yêu cầu của nhân sự thuộc khoa phụ trách kèm đối chiếu lịch trực khoa.'}
              {isHrOrAdmin &&
                'Cấp 2 (Phòng Nhân sự / Admin): Kiểm tra chỉ tiêu chỗ, duyệt cấp 2 (tự động ghi lịch học lên lịch trực) và xác nhận hoàn thành cộng giờ CME.'}
              {isDirector && 'Ban Giám đốc: Theo dõi tiến độ duyệt đào tạo toàn viện (chế độ chỉ xem).'}
            </div>
            <select
              value={approvalFilter}
              onChange={(e) =>
                setApprovalFilter(e.target.value as 'ALL' | TrainingEnrollmentStatus | 'NEED_CONFIRM')
              }
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
            >
              <option value="ALL">Tất cả trạng thái ({enrollments.length})</option>
              <option value="pending_dept">Chờ Trưởng khoa duyệt</option>
              <option value="pending_hr">Chờ Phòng Nhân sự duyệt</option>
              <option value="NEED_CONFIRM">Đã duyệt / Đang học (Chờ xác nhận HT)</option>
              <option value="completed">Hoàn thành</option>
              <option value="rejected">Bị từ chối</option>
            </select>
          </div>

          <div className="space-y-3">
            {filteredApprovals.map((enr) => {
              const st = TRAINING_ENROLLMENT_STATUS_MAP[enr.status];
              const course = courses.find((c) => c.id === enr.courseId);
              const maxCap = course ? course.maxParticipants : 30;
              const occupied = course ? course.participantIds.length : 0;
              const remainSlots = Math.max(0, maxCap - occupied);
              const deptShiftsInRange = getDeptShiftsForCourseRange(
                enr.department,
                enr.startDate,
                enr.endDate
              );

              const canTier1Act =
                canApprove &&
                (role === 'dept_head' || role === 'super_admin') &&
                enr.status === 'pending_dept' &&
                !(role !== 'super_admin' && currentUser.employeeId === enr.employeeId);

              const canTier2Act =
                canApprove && isHrOrAdmin && enr.status === 'pending_hr';

              const canHrCheckIn =
                isHrOrAdmin && enr.courseFormat === 'in_person' && enr.status === 'approved';

              const canConfirmCompletion =
                canApprove && isHrOrAdmin && (enr.status === 'approved' || enr.status === 'in_progress');

              return (
                <div key={enr.id} className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-blue-800">{enr.enrollmentCode}</span>
                        <span className="font-bold text-sm text-slate-900">{enr.employeeName}</span>
                        <span className="text-xs text-slate-500">({enr.empCode} · {enr.department})</span>
                      </div>
                      <p className="text-sm font-semibold text-blue-900">
                        {enr.courseTitle}{' '}
                        <span className="text-xs font-mono text-slate-500">
                          ({enr.courseCode} · {TRAINING_FORMAT_LABELS[enr.courseFormat]} · +{enr.cmeCredits}h CME)
                        </span>
                      </p>
                      <p className="text-xs text-slate-600">
                        Thời gian: {formatDateOnly(enr.startDate)}
                        {enr.endDate !== enr.startDate ? ` – ${formatDateOnly(enr.endDate)}` : ''} ({enr.startTime}–
                        {enr.endTime}) · Chỗ còn lại:{' '}
                        <strong className="font-mono text-blue-800">
                          {remainSlots} / {maxCap}
                        </strong>
                      </p>
                    </div>
                    <span className={`px-3 py-1 rounded-md border text-xs font-semibold self-start ${st.colorClass}`}>
                      {st.label}
                    </span>
                  </div>

                  {/* Dept head shift coverage preview */}
                  {(isDeptHead || role === 'super_admin') && enr.status === 'pending_dept' && (
                    <div className="p-3 rounded-lg bg-blue-50/70 border border-blue-100 text-xs space-y-1">
                      <p className="font-semibold text-blue-900">
                        Lịch trực tại {enr.department} trong thời gian khóa học ({deptShiftsInRange.length} ca):
                      </p>
                      {deptShiftsInRange.length === 0 ? (
                        <p className="text-slate-600">Chưa có ca trực nào phân công trong khoa vào các ngày này.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {deptShiftsInRange.map((s) => (
                            <span key={s.id} className="px-2 py-0.5 rounded bg-white border border-blue-200 text-slate-700">
                              {formatDateOnly(s.shiftDate)}: <strong>{s.employeeName}</strong> ({SHIFT_TYPE_MAP[s.shiftType].label})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {enr.employeeMarkedCompleteAt && enr.status === 'in_progress' && (
                    <div className="p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800 font-medium">
                      Học viên đã tự đánh dấu hoàn thành lúc {formatTimestamp(enr.employeeMarkedCompleteAt)}. Vui lòng kiểm tra và xác nhận cộng CME.
                    </div>
                  )}

                  {enr.rejectionReason && enr.status === 'rejected' && (
                    <p className="text-xs text-red-700">
                      <strong>Lý do từ chối:</strong> {enr.rejectionReason}
                    </p>
                  )}

                  {(canTier1Act || canTier2Act || canHrCheckIn || canConfirmCompletion) && (
                    <div className="pt-3 border-t border-blue-50 flex flex-wrap items-center gap-2">
                      {canTier1Act && (
                        <>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleEnrollmentAction(enr, 'approve_dept')}
                            className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                          >
                            Duyệt cấp 1
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setRejectReason('');
                              setRejectTarget({ enrollment: enr, action: 'reject_dept' });
                            }}
                            className="px-3.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                          >
                            Từ chối
                          </button>
                        </>
                      )}

                      {canTier2Act && (
                        <>
                          <button
                            type="button"
                            disabled={saving || remainSlots <= 0}
                            onClick={() => void handleEnrollmentAction(enr, 'approve_hr')}
                            className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
                          >
                            Duyệt cấp 2
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setRejectReason('');
                              setRejectTarget({ enrollment: enr, action: 'reject_hr' });
                            }}
                            className="px-3.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                          >
                            Từ chối
                          </button>
                        </>
                      )}

                      {canHrCheckIn && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleEnrollmentAction(enr, 'hr_check_in')}
                          className="px-3.5 py-1.5 rounded-lg border border-blue-200 text-blue-800 hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                        >
                          Điểm danh tại lớp
                        </button>
                      )}

                      {canConfirmCompletion && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setCertName(enr.certificateName || '');
                            setCertDataUrl(enr.certificateDataUrl || '');
                            setCompleteTarget(enr);
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Xác nhận hoàn thành &amp; Cộng CME
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {filteredApprovals.length === 0 && (
              <div className="bg-white rounded-xl border border-blue-100 p-10 text-center text-sm text-slate-500">
                Không có yêu cầu đăng ký nào trong bộ lọc này.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: CHỨNG CHỈ HÀNH NGHỀ */}
      {tab === 'licenses' && (
        <>
          <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative md:col-span-2">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Tìm theo bác sĩ/điều dưỡng, số CCHN hoặc phạm vi hành nghề..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | LicenseStatus)}
              className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
            >
              <option value="ALL">Tất cả trạng thái CCHN</option>
              <option value="valid">Còn hiệu lực &amp; Đủ CME</option>
              <option value="expiring_soon">Sắp hết hạn / Thiếu CME</option>
              <option value="expired">Đã hết hạn</option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredLicenses.map((lic) => {
              const st = LICENSE_STATUS_MAP[lic.status];
              const cmePct =
                lic.cmeRequired > 0
                  ? Math.min(100, Math.round((lic.cmeHours / lic.cmeRequired) * 100))
                  : 100;
              const remain = daysUntil(lic.expiryDate);

              return (
                <div key={lic.id} className="bg-white rounded-xl border border-blue-100 p-5 shadow-xs space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Award className="w-4 h-4 text-blue-700 shrink-0" />
                        <h3 className="font-display font-bold text-slate-900 truncate">
                          {lic.employeeName}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lic.empCode} · {lic.department}
                      </p>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${st.colorClass}`}>{st.label}</span>
                  </div>

                  <div className="pt-2 border-t border-blue-50 text-xs space-y-1.5">
                    <p className="text-slate-700">
                      <span className="text-slate-500">Số CCHN:</span>{' '}
                      <span className="font-mono font-semibold text-blue-800">{lic.licenseNumber}</span>
                      <span className="text-slate-400"> · Cấp bởi {lic.issuedBy}</span>
                    </p>
                    <p className="text-slate-700">
                      <span className="text-slate-500">Phạm vi chuyên môn:</span> {lic.scopeOfPractice}
                    </p>
                    <p className="text-slate-600 font-mono tabular-nums">
                      Cấp ngày {formatDateOnly(lic.issueDate)} · Hết hạn {formatDateOnly(lic.expiryDate)}{' '}
                      <span className={remain <= 90 ? 'text-amber-700 font-semibold' : 'text-slate-400'}>
                        ({remain > 0 ? `còn ${remain} ngày` : 'đã quá hạn'})
                      </span>
                    </p>
                  </div>

                  <div className="pt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 font-medium">Tiến độ Đào tạo liên tục (CME)</span>
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {lic.cmeHours} / {lic.cmeRequired} giờ ({cmePct}%)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-blue-50 rounded-md overflow-hidden">
                      <div
                        className={`h-full rounded-md ${cmePct >= 100 ? 'bg-emerald-600' : 'bg-blue-700'}`}
                        style={{ width: `${cmePct}%` }}
                      />
                    </div>
                  </div>

                  {canUpdate && (
                    <div className="pt-2 flex items-center justify-between border-t border-blue-50">
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-blue-700" />
                        Cộng trực tiếp giờ CME
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleAddCmeHours(lic, 4)}
                          className="px-2.5 py-1 rounded-md border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold font-mono cursor-pointer"
                        >
                          +4 giờ
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAddCmeHours(lic, 12)}
                          className="px-2.5 py-1 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold font-mono cursor-pointer"
                        >
                          +12 giờ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {filteredLicenses.length === 0 && (
              <div className="lg:col-span-2 bg-white rounded-xl border border-blue-100 p-10 text-center text-sm text-slate-500">
                Chưa có chứng chỉ hành nghề nào trong phạm vi hiển thị.
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 5: THEO DÕI CME */}
      {tab === 'cme_monitor' && canViewMonitor && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-blue-100 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              {!isDeptHead && (
                <select
                  value={monitorDeptFilter}
                  onChange={(e) => setMonitorDeptFilter(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                >
                  <option value="ALL">Tất cả Khoa / Phòng</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={monitorOnlyAlert}
                  onChange={(e) => setMonitorOnlyAlert(e.target.checked)}
                  className="rounded border-blue-300 text-blue-700"
                />
                Chỉ hiện nhân sự sắp hết hạn CCHN hoặc thiếu CME
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isHrOrAdmin && monitoredLicenses.length > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void handleRemindCme(
                      monitoredLicenses.map((l) => l.id),
                      `${monitoredLicenses.length} nhân sự trong danh sách`
                    )
                  }
                  className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BellRing className="w-3.5 h-3.5" />
                  Nhắc nhở tất cả ({monitoredLicenses.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleExportCmeCsv}
                className="px-3.5 py-2 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Xuất Excel
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-blue-100 shadow-xs overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-blue-50/70 border-b border-blue-100 text-[11px] font-bold uppercase tracking-wider text-blue-900">
                  <th className="px-4 py-3">Mã NV</th>
                  <th className="px-4 py-3">Nhân sự</th>
                  <th className="px-4 py-3">Khoa / Phòng</th>
                  <th className="px-4 py-3">Số CCHN</th>
                  <th className="px-4 py-3">Hết hạn</th>
                  <th className="px-4 py-3">Giờ CME</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  {isHrOrAdmin && <th className="px-4 py-3 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-50 text-xs">
                {monitoredLicenses.map((lic) => {
                  const missing = Math.max(0, lic.cmeRequired - lic.cmeHours);
                  const remain = daysUntil(lic.expiryDate);
                  const st = LICENSE_STATUS_MAP[lic.status];
                  return (
                    <tr key={lic.id} className="hover:bg-blue-50/30">
                      <td className="px-4 py-3 font-mono font-semibold text-blue-800">{lic.empCode}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">{lic.employeeName}</td>
                      <td className="px-4 py-3 text-slate-600">{lic.department}</td>
                      <td className="px-4 py-3 font-mono text-slate-700">{lic.licenseNumber}</td>
                      <td className="px-4 py-3 font-mono">
                        {formatDateOnly(lic.expiryDate)}{' '}
                        <span className={remain <= 90 ? 'text-amber-700 font-semibold' : 'text-slate-400'}>
                          ({remain > 0 ? `còn ${remain}d` : 'quá hạn'})
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono">
                        <strong>{lic.cmeHours}</strong> / {lic.cmeRequired}
                        {missing > 0 && <span className="text-red-700 font-semibold"> (thiếu {missing}h)</span>}
                      </td>
                      <td className={`px-4 py-3 font-semibold ${st.colorClass}`}>{st.label}</td>
                      {isHrOrAdmin && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleRemindCme([lic.id], lic.employeeName)}
                            className="px-2.5 py-1 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <BellRing className="w-3 h-3" />
                            Nhắc nhở
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
                {monitoredLicenses.length === 0 && (
                  <tr>
                    <td colSpan={isHrOrAdmin ? 8 : 7} className="px-4 py-8 text-center text-slate-500">
                      Không có hồ sơ nào cần cảnh báo theo bộ lọc hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM ENROLLMENT */}
      {enrollTargetCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Xác nhận đăng ký khóa đào tạo</h3>
              <button
                type="button"
                onClick={() => setEnrollTargetCourse(null)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-700">
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-900">{enrollTargetCourse.title}</p>
                <p className="text-slate-500">
                  {enrollTargetCourse.courseCode} · {TRAINING_FORMAT_LABELS[enrollTargetCourse.format]} · +
                  {enrollTargetCourse.cmeCredits} giờ CME
                </p>
                <p>
                  Thời gian: {formatDateOnly(enrollTargetCourse.startDate)} – {formatDateOnly(enrollTargetCourse.endDate)} (
                  {enrollTargetCourse.startTime}–{enrollTargetCourse.endTime})
                </p>
              </div>
              {selfConflictPreview && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                  Lưu ý: Bạn đang có ca trực <strong>{selfConflictPreview.shiftCode}</strong> ngày{' '}
                  {formatDateOnly(selfConflictPreview.shiftDate)} ({SHIFT_TYPE_MAP[selfConflictPreview.shiftType].label}). Hệ thống sẽ kiểm tra xung đột giờ cụ thể khi gửi yêu cầu.
                </div>
              )}
              <p className="text-slate-600">
                Yêu cầu sẽ được gửi ở trạng thái <strong>Chờ Trưởng khoa duyệt</strong> trước khi chuyển Phòng Nhân sự duyệt cấp 2.
              </p>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEnrollTargetCourse(null)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleEnrollCourse()}
                  className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Đang gửi...' : 'Xác nhận đăng ký'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCEL OWN ENROLLMENT */}
      {cancelEnrollTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Xác nhận hủy đăng ký</h3>
              <button type="button" onClick={() => setCancelEnrollTarget(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-700">
              <p>
                Bạn có chắc muốn hủy đăng ký khóa <strong>{cancelEnrollTarget.courseTitle}</strong> ({cancelEnrollTarget.enrollmentCode})?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelEnrollTarget(null)}
                  className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer"
                >
                  Giữ lại
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={async () => {
                    await handleEnrollmentAction(cancelEnrollTarget, 'cancel');
                    setCancelEnrollTarget(null);
                  }}
                  className="px-5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Xác nhận hủy
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REJECT ENROLLMENT */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Từ chối đăng ký khóa học</h3>
              <button type="button" onClick={() => setRejectTarget(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-6 space-y-4">
              <p className="text-xs text-slate-700">
                Học viên: <strong>{rejectTarget.enrollment.employeeName}</strong> · Khóa{' '}
                <strong>{rejectTarget.enrollment.courseTitle}</strong>
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do từ chối *</label>
                <textarea
                  required
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Nhập lý do rõ ràng để nhân viên nắm thông tin..."
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer">
                  Xác nhận từ chối
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM COMPLETE + CERTIFICATE */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Xác nhận hoàn thành &amp; Cộng giờ CME</h3>
              <button type="button" onClick={() => setCompleteTarget(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmComplete} className="p-6 space-y-4">
              <div className="text-xs text-slate-700 space-y-1">
                <p>Học viên: <strong>{completeTarget.employeeName}</strong> ({completeTarget.empCode})</p>
                <p>Khóa học: <strong>{completeTarget.courseTitle}</strong></p>
                <p className="text-emerald-700 font-semibold">
                  Hệ thống sẽ tự động cộng +{completeTarget.cmeCredits} giờ CME vào CCHN và cập nhật trạng thái chứng chỉ.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Đính kèm giấy chứng nhận hoàn thành (PDF / PNG / JPG - tùy chọn)
                </label>
                <label className="flex items-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-blue-300 bg-blue-50/40 hover:bg-blue-50 text-xs text-blue-800 cursor-pointer">
                  <FileUp className="w-4 h-4 shrink-0" />
                  <span className="truncate">{certName || 'Chọn tệp chứng nhận CME...'}</span>
                  <input type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={handleCertFileChange} className="hidden" />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCompleteTarget(null)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang xử lý...' : 'Xác nhận hoàn thành'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MANDATORY ASSIGN */}
      {assignCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Giao khóa đào tạo bắt buộc</h3>
              <button type="button" onClick={() => setAssignCourse(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMandatoryAssign} className="p-6 space-y-4">
              <p className="text-xs text-slate-700">
                Khóa học: <strong>{assignCourse.title}</strong> ({assignCourse.courseCode})
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phạm vi áp dụng *</label>
                <select
                  value={assignScope}
                  onChange={(e) => setAssignScope(e.target.value as 'employees' | 'department' | 'hospital')}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                >
                  <option value="department">Theo Khoa / Phòng ban</option>
                  <option value="employees">Chọn nhân viên cụ thể</option>
                  <option value="hospital">Toàn bệnh viện</option>
                </select>
              </div>

              {assignScope === 'department' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn Khoa / Phòng *</label>
                  <select
                    value={assignDept}
                    onChange={(e) => setAssignDept(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>
              )}

              {assignScope === 'employees' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chọn nhân sự ({assignEmpIds.length} đã chọn) *</label>
                  <div className="max-h-48 overflow-y-auto border border-blue-100 rounded-lg divide-y divide-blue-50">
                    {employees
                      .filter((emp) => emp.status !== 'resigned')
                      .map((emp) => {
                        const checked = assignEmpIds.includes(emp.id);
                        return (
                          <label key={emp.id} className="flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-blue-50/40 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(ev) => {
                                if (ev.target.checked) setAssignEmpIds((prev) => [...prev, emp.id]);
                                else setAssignEmpIds((prev) => prev.filter((id) => id !== emp.id));
                              }}
                              className="rounded border-blue-300 text-blue-700"
                            />
                            <span className="font-semibold text-slate-900">{emp.fullName}</span>
                            <span className="text-slate-500">({emp.department})</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Hạn hoàn thành *</label>
                <input
                  type="date"
                  required
                  value={assignDueDate}
                  onChange={(e) => setAssignDueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAssignCourse(null)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang giao...' : 'Giao khóa bắt buộc'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: COURSE ROSTER & ATTENDANCE */}
      {rosterCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-3xl w-full max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-display font-bold text-base">Danh sách học viên &amp; Điểm danh</h3>
                <p className="text-xs text-blue-100">{rosterCourse.courseCode} · {rosterCourse.title}</p>
              </div>
              <button type="button" onClick={() => setRosterCourse(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-3">
              {rosterEnrollments.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-6">Chưa có học viên nào đăng ký khóa học này.</p>
              ) : (
                rosterEnrollments.map((enr) => {
                  const st = TRAINING_ENROLLMENT_STATUS_MAP[enr.status];
                  return (
                    <div key={enr.id} className="p-3.5 rounded-xl border border-blue-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {enr.employeeName}{' '}
                          <span className="font-mono text-xs font-normal text-slate-500">({enr.empCode})</span>
                        </p>
                        <p className="text-xs text-slate-500">{enr.department} · Mã ĐK: {enr.enrollmentCode}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2.5 py-1 rounded border text-xs font-semibold ${st.colorClass}`}>
                          {st.label}
                        </span>
                        {isHrOrAdmin && enr.status === 'pending_hr' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleEnrollmentAction(enr, 'approve_hr')}
                            className="px-2.5 py-1 rounded bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Duyệt cấp 2
                          </button>
                        )}
                        {isHrOrAdmin && enr.courseFormat === 'in_person' && enr.status === 'approved' && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleEnrollmentAction(enr, 'hr_check_in')}
                            className="px-2.5 py-1 rounded border border-blue-200 text-blue-700 text-xs font-semibold cursor-pointer"
                          >
                            Điểm danh
                          </button>
                        )}
                        {isHrOrAdmin && (enr.status === 'approved' || enr.status === 'in_progress') && (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              setCertName(enr.certificateName || '');
                              setCertDataUrl(enr.certificateDataUrl || '');
                              setCompleteTarget(enr);
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                          >
                            Xác nhận HT
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CANCEL COURSE */}
      {cancelTargetCourse && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-md w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Xác nhận hủy khóa đào tạo</h3>
              <button type="button" onClick={() => setCancelTargetCourse(null)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleConfirmCancelCourse} className="p-6 space-y-4">
              <p className="text-xs text-slate-700">
                Hủy khóa <strong>{cancelTargetCourse.title}</strong> sẽ giải phóng lịch học trên lịch trực và tự động gửi thông báo tới tất cả học viên đã đăng ký/được duyệt.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lý do hủy khóa</label>
                <input
                  type="text"
                  value={cancelCourseReason}
                  onChange={(e) => setCancelCourseReason(e.target.value)}
                  placeholder="VD: Dời lịch sang tháng sau..."
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCancelTargetCourse(null)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Đóng
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer">
                  Xác nhận hủy khóa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT COURSE */}
      {isCourseModalOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between shrink-0">
              <h3 className="font-display font-bold text-base">
                {editingCourse ? `Chỉnh sửa khóa ${editingCourse.courseCode}` : 'Tạo Khóa Đào tạo Liên tục CME'}
              </h3>
              <button
                type="button"
                onClick={() => setIsCourseModalOpen(false)}
                className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCourse} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tên khóa đào tạo *</label>
                <input
                  type="text"
                  required
                  value={courseTitle}
                  onChange={(e) => setCourseTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hình thức đào tạo *</label>
                  <select
                    value={courseFormat}
                    onChange={(e) => setCourseFormat(e.target.value as TrainingCourseFormat)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white"
                  >
                    <option value="in_person">Trực tiếp</option>
                    <option value="online">Online</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đơn vị tổ chức *</label>
                  <input
                    type="text"
                    required
                    value={courseProvider}
                    onChange={(e) => setCourseProvider(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {courseFormat === 'online' ? 'Đường dẫn học Online (https://...) *' : 'Địa điểm tổ chức *'}
                </label>
                <input
                  type={courseFormat === 'online' ? 'url' : 'text'}
                  required
                  value={courseLocationOrUrl}
                  onChange={(e) => setCourseLocationOrUrl(e.target.value)}
                  placeholder={courseFormat === 'online' ? 'https://elearning.anlaohospital.vn/...' : 'Hội trường Tầng 5...'}
                  className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Từ ngày</label>
                  <input type="date" required value={courseStart} onChange={(e) => setCourseStart(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-blue-100 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Đến ngày</label>
                  <input type="date" required value={courseEnd} onChange={(e) => setCourseEnd(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-blue-100 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ bắt đầu</label>
                  <input type="time" required value={courseStartTime} onChange={(e) => setCourseStartTime(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-blue-100 text-xs" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ kết thúc</label>
                  <input type="time" required value={courseEndTime} onChange={(e) => setCourseEndTime(e.target.value)} className="w-full px-2.5 py-2 rounded-lg border border-blue-100 text-xs" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số giờ CME</label>
                  <input type="number" min={1} value={cmeCredits} onChange={(e) => setCmeCredits(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số chỗ tối đa</label>
                  <input type="number" min={1} value={courseMaxParticipants} onChange={(e) => setCourseMaxParticipants(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Hạn đăng ký</label>
                  <input type="date" required value={courseDeadline} onChange={(e) => setCourseDeadline(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Khoa ưu tiên</label>
                  <select value={courseDept} onChange={(e) => setCourseDept(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white">
                    <option value="">Toàn bệnh viện</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 pt-4 cursor-pointer">
                  <input type="checkbox" checked={courseIsMandatory} onChange={(e) => setCourseIsMandatory(e.target.checked)} className="rounded border-blue-300 text-blue-700" />
                  Đánh dấu là khóa học bắt buộc
                </label>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mô tả nội dung khóa học</label>
                <textarea rows={2} value={courseDescription} onChange={(e) => setCourseDescription(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-blue-100">
                <button type="button" onClick={() => setIsCourseModalOpen(false)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang lưu...' : editingCourse ? 'Lưu cập nhật' : 'Tạo khóa học'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CREATE CCHN */}
      {isLicenseModalOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-blue-100 max-w-lg w-full shadow-xl overflow-hidden">
            <div className="px-6 py-4 bg-blue-700 text-white flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Đăng ký Chứng chỉ hành nghề mới</h3>
              <button type="button" onClick={() => setIsLicenseModalOpen(false)} className="p-1 rounded-lg hover:bg-blue-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateLicense} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nhân sự Y tế *</label>
                <select value={selectedEmpId} onChange={(e) => setSelectedEmpId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm bg-white">
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.empCode} – {emp.fullName} ({emp.department})</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Số CCHN *</label>
                  <input type="text" required value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Cơ quan cấp</label>
                  <input type="text" value={issuedBy} onChange={(e) => setIssuedBy(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Phạm vi hoạt động chuyên môn *</label>
                <input type="text" required value={scopeOfPractice} onChange={(e) => setScopeOfPractice(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày cấp</label>
                  <input type="date" required value={issueDate} onChange={(e) => setIssueDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ngày hết hạn</label>
                  <input type="date" required value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Giờ CME hiện có</label>
                  <input type="number" min={0} value={cmeHours} onChange={(e) => setCmeHours(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Định mức CME yêu cầu</label>
                  <input type="number" min={1} value={cmeRequired} onChange={(e) => setCmeRequired(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-blue-100 text-sm font-mono" />
                </div>
              </div>
              <div className="pt-3 flex justify-end gap-2 border-t border-blue-100">
                <button type="button" onClick={() => setIsLicenseModalOpen(false)} className="px-4 py-2 rounded-lg border border-blue-200 text-xs font-semibold cursor-pointer">
                  Hủy
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold cursor-pointer">
                  {saving ? 'Đang lưu...' : 'Lưu CCHN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
