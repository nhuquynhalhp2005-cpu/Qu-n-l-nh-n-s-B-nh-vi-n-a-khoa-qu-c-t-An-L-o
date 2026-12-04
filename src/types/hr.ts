export type OperationType = 'create' | 'update' | 'delete' | 'list' | 'get' | 'write';

export type HrRole =
  | 'super_admin'
  | 'director'
  | 'hr_manager'
  | 'hr_staff'
  | 'dept_head'
  | 'accountant'
  | 'employee';

export type PermissionAction =
  | 'view'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'reject'
  | 'export'
  | 'print';

export type PermissionScope = 'all' | 'dept' | 'self' | 'payroll_scope' | 'none';

export type ModuleCode =
  | 'dashboard'
  | 'employees'
  | 'departments'
  | 'positions'
  | 'contracts'
  | 'attendance'
  | 'shifts'
  | 'leaves'
  | 'payroll'
  | 'recruitment'
  | 'training'
  | 'evaluations'
  | 'rewards_discipline'
  | 'transfers_resignations'
  | 'notifications'
  | 'reports'
  | 'accounts'
  | 'audit_logs';

export interface RolePermissionEntry {
  id: string;
  role: HrRole;
  module: ModuleCode;
  scope: PermissionScope;
  actions: PermissionAction[];
}

export type DepartmentCategory = 'clinical' | 'paraclinical_support' | 'admin_hr';

export interface HrAccount {
  id: string;
  uid: string;
  username: string;
  fullName: string;
  email: string;
  role: HrRole;
  department?: string;
  assignedDepartments: string[];
  employeeId?: string;
  mustChangePassword: boolean;
  active: boolean;
  pendingApproval?: boolean;
  failedLoginAttempts?: number;
  lockedUntil?: string | null;
  lastLoginAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface HrDepartment {
  id: string;
  code: string;
  name: string;
  category: DepartmentCategory;
  headName?: string;
  headEmployeeId?: string;
  location?: string;
  description?: string;
  targetHeadcount: number;
  active: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type PositionType = 'management' | 'professional';

export interface HrPosition {
  id: string;
  code: string;
  name: string;
  type: PositionType;
  defaultAllowance: number;
  description?: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PositionHistoryItem {
  id: string;
  employeeId: string;
  employeeName: string;
  positionId: string;
  positionName: string;
  department: string;
  action: 'appointed' | 'dismissed' | 'transferred';
  effectiveDate: string;
  endDate?: string;
  decisionNo?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface EmployeeWorkHistoryItem {
  id: string;
  employeeId: string;
  fromDepartment?: string;
  toDepartment: string;
  fromTitle?: string;
  toTitle: string;
  effectiveDate: string;
  endDate?: string;
  decisionNo?: string;
  note?: string;
  createdAt: string;
}

export type EmploymentStatus = 'active' | 'on_leave' | 'maternity' | 'suspended' | 'resigned';
export type ContractType = 'permanent' | 'fixed_term' | 'probation' | 'collaborator';
export type StaffGroup =
  | 'doctor'
  | 'nurse'
  | 'technician'
  | 'pharmacist'
  | 'midwife'
  | 'admin_support';

export interface HrRosterItem {
  id: string;
  empCode: string;
  fullName: string;
  title: string;
  positionName?: string;
  degree?: string;
  department: string;
  specialty?: string;
  staffGroup?: StaffGroup;
  status: EmploymentStatus;
  dob?: string;
}

export interface HrEmployee {
  id: string;
  empCode: string;
  fullName: string;
  avatarText?: string;
  gender: 'Nam' | 'Nữ' | 'Khác';
  dob?: string;
  phone: string;
  email?: string;
  address?: string;
  cccd?: string;
  cccdIssueDate?: string;
  cccdIssuePlace?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  educationLevel?: string;
  staffGroup?: StaffGroup;
  department: string;
  positionId?: string;
  positionName?: string;
  title: string;
  degree?: string;
  specialty?: string;
  contractType: ContractType;
  joinDate: string;
  contractEndDate?: string;
  baseSalary: number;
  allowance: number;
  salaryCoefficient?: number;
  status: EmploymentStatus;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type ContractStatus = 'draft' | 'active' | 'expiring_soon' | 'expired' | 'terminated';

export interface ContractRecord {
  id: string;
  contractNo: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  contractType: ContractType;
  startDate: string;
  endDate?: string;
  agreedSalary: number;
  positionAllowance: number;
  status: ContractStatus;
  notes?: string;
  attachmentName?: string;
  attachmentDataUrl?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmployeeProfileEditChange {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface EmployeeProfileEditLog {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  editorId: string;
  editorName: string;
  editorRole: HrRole;
  editedAt: string;
  changes: EmployeeProfileEditChange[];
}

export interface ContractAppendix {
  id: string;
  contractId: string;
  appendixNo: string;
  effectiveDate: string;
  salaryDelta: number;
  summary: string;
  createdBy: string;
  createdAt: string;
}

export type LicenseStatus = 'valid' | 'expiring_soon' | 'expired';

export interface MedicalLicense {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  licenseNumber: string;
  scopeOfPractice: string;
  issuedBy: string;
  issueDate: string;
  expiryDate: string;
  cmeHours: number;
  cmeRequired: number;
  status: LicenseStatus;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type ShiftType = 'morning' | 'afternoon' | 'night_duty' | 'on_call_24h' | 'training';
export type ShiftStatus = 'scheduled' | 'checked_in' | 'completed' | 'absent';

export interface DutyShift {
  id: string;
  shiftCode: string;
  employeeId: string;
  employeeName: string;
  title?: string;
  department: string;
  shiftDate: string;
  shiftType: ShiftType;
  allowanceAmount: number;
  status: ShiftStatus;
  notes?: string;
  trainingStartTime?: string;
  trainingEndTime?: string;
  trainingEnrollmentId?: string;
  checkedInAt?: string;
  checkedOutAt?: string;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type AttendanceStatus =
  | 'present'
  | 'late'
  | 'early_leave'
  | 'missing_punch'
  | 'leave'
  | 'overtime';

export type AttendanceLockState =
  | 'open'
  | 'dept_confirmed'
  | 'hr_verified'
  | 'locked_for_payroll';

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  workDate: string;
  month: string;
  shiftLabel: string;
  checkInTime?: string;
  checkOutTime?: string;
  workUnits: number; // e.g., 1.0 or 0.5
  lateMinutes: number;
  earlyMinutes: number;
  otHours: number;
  status: AttendanceStatus;
  lockState: AttendanceLockState;
  confirmedByDept?: string;
  verifiedByHr?: string;
  notes?: string;
}

export interface AttendanceAdjustment {
  id: string;
  adjustmentCode: string;
  attendanceId?: string;
  employeeId: string;
  employeeName: string;
  department: string;
  workDate: string;
  requestType: 'forgot_punch' | 'late_explain' | 'overtime' | 'dispute';
  requestedCheckIn?: string;
  requestedCheckOut?: string;
  requestedOtHours?: number;
  reason: string;
  status: 'pending_dept' | 'pending_hr' | 'approved' | 'rejected';
  deptReviewer?: string;
  hrReviewer?: string;
  reviewNote?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type LeaveType =
  | 'annual'
  | 'sick'
  | 'personal_paid'
  | 'compensatory'
  | 'maternity'
  | 'unpaid'
  | 'other';

export type LeaveStatus =
  | 'pending_dept'
  | 'pending_hr'
  | 'pending_director'
  | 'need_supplement'
  | 'approved'
  | 'rejected';

export interface LeaveBalance {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  year: number;
  entitledDays: number;
  usedDays: number;
  compensatoryDays: number;
}

export interface LeaveRequest {
  id: string;
  requestCode: string;
  employeeId: string;
  employeeName: string;
  department: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  coverPerson?: string;
  attachmentNote?: string;
  hasShiftConflict?: boolean;
  conflictShiftCode?: string;
  status: LeaveStatus;
  currentStepLabel?: string;
  reviewerName?: string;
  reviewNote?: string;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PayrollFormulaConfig {
  standardWorkDays: number;
  overtimeWeekdayRate: number; // %
  overtimeWeekendRate: number; // %
  overtimeHolidayRate: number; // %
  socialInsuranceRate: number; // % NLĐ
  healthInsuranceRate: number; // % NLĐ
  unemploymentInsuranceRate: number; // % NLĐ
  baseCoefficientUnit: number; // VNĐ if coefficient mode used
  updatedBy?: string;
  updatedAt?: string;
}

export type PayrollStatus = 'draft' | 'pending_hr' | 'pending_director' | 'approved' | 'locked' | 'paid';

export interface PayrollRecord {
  id: string;
  payrollCode: string;
  month: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  title?: string;
  standardDays: number;
  actualWorkDays: number;
  baseSalary: number;
  positionAllowance: number;
  responsibilityAllowance: number;
  dutyShiftCount: number;
  dutyAllowance: number;
  otHours: number;
  otAmount: number;
  bonus: number;
  insuranceDeduction: number;
  otherDeductions: number;
  deductions: number;
  netSalary: number;
  status: PayrollStatus;
  approvedBy?: string;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface PayrollAdjustment {
  id: string;
  adjustmentCode: string;
  payrollId: string;
  payrollCode: string;
  month: string;
  employeeId: string;
  employeeName: string;
  deltaAmount: number;
  reason: string;
  status: 'pending_director' | 'approved' | 'rejected';
  requestedBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface RecruitmentRequest {
  id: string;
  requestCode: string;
  department: string;
  positionTitle: string;
  quantity: number;
  urgency: 'normal' | 'high' | 'urgent';
  justification: string;
  status: 'pending_hr' | 'pending_director' | 'approved' | 'rejected';
  requestedBy: string;
  approvedBy?: string;
  createdAt: string;
}

export type CandidateStage = 'applied' | 'screening' | 'interview' | 'offered' | 'hired' | 'rejected';

export interface RecruitmentCandidate {
  id: string;
  candidateCode: string;
  recruitmentRequestId?: string;
  fullName: string;
  phone: string;
  email?: string;
  appliedPosition: string;
  department: string;
  degree?: string;
  experienceYears: number;
  hasLicense: boolean;
  stage: CandidateStage;
  interviewDate?: string;
  interviewScore?: number;
  notes?: string;
  createdBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type TrainingCourseFormat = 'in_person' | 'online';

export type TrainingCourseStatus =
  | 'open'
  | 'full'
  | 'closed'
  | 'completed'
  | 'cancelled';

export interface TrainingCourse {
  id: string;
  courseCode: string;
  title: string;
  format: TrainingCourseFormat;
  provider: string;
  cmeCredits: number;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  locationOrUrl: string;
  maxParticipants: number;
  registrationDeadline: string;
  targetDepartment?: string;
  isMandatory?: boolean;
  completionDueDate?: string;
  description?: string;
  status: TrainingCourseStatus;
  participantIds: string[];
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type TrainingEnrollmentStatus =
  | 'pending_dept'
  | 'pending_hr'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'in_progress'
  | 'completed';

export interface TrainingEnrollment {
  id: string;
  enrollmentCode: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  courseFormat: TrainingCourseFormat;
  cmeCredits: number;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  locationOrUrl: string;
  employeeId: string;
  empCode: string;
  employeeName: string;
  department: string;
  isMandatory: boolean;
  dueDate?: string;
  status: TrainingEnrollmentStatus;
  startedAt?: string;
  checkedInAt?: string;
  employeeMarkedCompleteAt?: string;
  completedAt?: string;
  cmeCredited?: boolean;
  deptReviewerName?: string;
  deptReviewedAt?: string;
  hrReviewerName?: string;
  hrReviewedAt?: string;
  rejectionReason?: string;
  rejectedBy?: string;
  cancelledAt?: string;
  certificateName?: string;
  certificateDataUrl?: string;
  blockedShiftIds?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface EvaluationRecord {
  id: string;
  evalCode: string;
  employeeId: string;
  employeeName: string;
  department: string;
  period: string; // e.g. 2026-Q4
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  strengths: string;
  improvements?: string;
  evaluatorName: string;
  publishedToEmployee: boolean;
  createdAt: string;
}

export interface RewardRecord {
  id: string;
  decisionNo: string;
  employeeId: string;
  employeeName: string;
  department: string;
  title: string;
  amount: number;
  reason: string;
  attachmentNote?: string;
  status: 'pending_hr' | 'pending_director' | 'approved' | 'rejected';
  proposedBy: string;
  approvedBy?: string;
  decisionDate: string;
}

export interface DisciplinaryRecord {
  id: string;
  decisionNo: string;
  employeeId: string;
  employeeName: string;
  department: string;
  form: 'reprimand' | 'warning' | 'salary_deduction' | 'dismissal';
  deductionAmount: number;
  reason: string;
  attachmentNote?: string;
  status: 'pending_hr' | 'pending_director' | 'approved' | 'rejected';
  proposedBy: string;
  approvedBy?: string;
  decisionDate: string;
}

export interface TransferRequest {
  id: string;
  requestCode: string;
  employeeId: string;
  employeeName: string;
  fromDepartment: string;
  toDepartment: string;
  fromTitle: string;
  toTitle: string;
  effectiveDate: string;
  reason: string;
  status: 'pending_hr' | 'pending_director' | 'approved' | 'rejected';
  requestedBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface ResignationRequest {
  id: string;
  requestCode: string;
  employeeId: string;
  employeeName: string;
  department: string;
  lastWorkingDate: string;
  reason: string;
  handoverCompleted: boolean;
  contractSettled: boolean;
  accountRevoked: boolean;
  status: 'pending_dept' | 'pending_hr' | 'pending_director' | 'approved' | 'rejected';
  reviewedBy?: string;
  createdAt: string;
}

export interface HospitalNotification {
  id: string;
  title: string;
  content: string;
  scope: 'hospital' | 'department' | 'user';
  targetDepartment?: string;
  targetUserId?: string;
  category: 'general' | 'contract' | 'shift' | 'leave' | 'payroll' | 'approval' | 'license';
  readByUserIds: string[];
  createdBy: string;
  createdAt: string;
}

export interface ProfileChangeRequest {
  id: string;
  requestCode: string;
  employeeId: string;
  employeeName: string;
  department: string;
  fieldLabel: string;
  newValue: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewedBy?: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketCode: string;
  employeeId: string;
  employeeName: string;
  department: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  reply?: string;
  handledBy?: string;
  createdAt: string;
}

export interface ApprovalHistoryItem {
  id: string;
  module: string;
  requestCode: string;
  targetSummary: string;
  stepLabel: string;
  decision: 'approved' | 'rejected' | 'need_supplement';
  actorName: string;
  actorRole: HrRole;
  comment?: string;
  actedAt: string;
}

export interface WorkflowDefinition {
  id: string;
  code: 'leave_annual' | 'leave_sick' | 'attendance_adjust' | 'payroll' | 'transfer' | 'recruitment';
  name: string;
  steps: string[];
  autoDirectorThresholdDays: number;
  updatedAt: string;
}

export interface SystemConfig {
  contractExpiryAlertDays: number;
  licenseExpiryAlertDays: number;
  maxFailedLoginAttempts: number;
  idleTimeoutMinutes: number;
  autoCompensatoryDayPerNightShift: boolean;
  allowEmployeeSelfEditPhoneAddress: boolean;
  showSalaryToHr: boolean;
}

export interface HrAuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  module: string;
  targetId?: string;
  beforeSummary?: string;
  afterSummary?: string;
  details?: string;
  ip?: string;
  createdAt?: string | null;
}

export interface LoginLog {
  id: string;
  usernameOrEmail: string;
  userId?: string;
  fullName?: string;
  role?: string;
  success: boolean;
  reason: string;
  ip: string;
  userAgent?: string;
  createdAt: string;
}

export type HrNavId =
  | 'dashboard'
  | 'employees'
  | 'onboarding'
  | 'departments'
  | 'positions'
  | 'contracts'
  | 'attendance'
  | 'shifts'
  | 'leaves'
  | 'payroll'
  | 'recruitment'
  | 'training'
  | 'evaluations'
  | 'rewards_discipline'
  | 'transfers_resignations'
  | 'notifications'
  | 'reports'
  | 'accounts'
  | 'audit_logs'
  | 'profile';

export interface OnboardingLicenseInput {
  licenseNumber: string;
  issueDate: string;
  issuedBy: string;
  scopeOfPractice: string;
  expiryDate: string;
}

export interface OnboardingSubmitPayload {
  fullName: string;
  gender: 'Nam' | 'Nữ' | 'Khác';
  dob?: string;
  cccd?: string;
  phone: string;
  email?: string;
  address?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  staffGroup: StaffGroup;
  title: string;
  degree?: string;
  specialty?: string;
  department: string;
  joinDate: string;
  licenses: OnboardingLicenseInput[];
  contract: {
    contractType: ContractType;
    contractNo: string;
    startDate: string;
    endDate?: string;
    baseSalary: number;
    allowance?: number;
    notes?: string;
    attachmentName?: string;
    attachmentDataUrl?: string;
  };
  createAccount?: {
    enabled: boolean;
    username?: string;
    role?: HrRole;
  };
}

export interface OnboardingExcelPreviewRow {
  rowNumber: number;
  valid: boolean;
  errors: string[];
  warnings: string[];
  data: OnboardingSubmitPayload;
}
