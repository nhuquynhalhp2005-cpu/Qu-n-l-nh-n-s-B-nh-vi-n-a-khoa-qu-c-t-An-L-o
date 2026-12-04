# An Lão International General Hospital — HR Security Specification

## 1. Data Invariants
1. **Strict RBAC & Non-Self-Escalation**: Only verified Admins (`nhuquynhalhp2005@gmail.com` or active `admin` in `hr_accounts`) may assign or modify `role` and `active` status on `hr_accounts/{uid}`. New sign-ups default strictly to `role == 'pending'` and `active == false`.
2. **PII & Payroll Confidentiality**: Sensitive employee records (`hr_employees`) and salary records (`hr_payrolls`) restrict listing and reads to active HR personnel (`admin`, `hr_manager`, `dept_head`, or `employee` strictly viewing their own linked records). Non-PII operational directory lives in `hr_roster`.
3. **Immutable Audit Logs**: `hr_audit_logs` is append-only (`allow update, delete: if false`) with `actorUid == request.auth.uid`.
4. **Relational Integrity**: `hr_licenses`, `hr_shifts`, `hr_leaves`, `hr_payrolls` require an existing `hr_employees/{employeeId}` document upon creation.
5. **Terminal State Protection**: Paid `hr_payrolls` (`status == 'paid'`) and finalized `hr_leaves` (`status != 'pending'`) cannot be modified by non-admins.
6. **Temporal Integrity & Bounded Inputs**: All `createdAt`/`updatedAt` timestamps enforce `request.time`, and every string validates explicit `.size()` limits.
