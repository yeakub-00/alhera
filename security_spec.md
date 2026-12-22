# Firestore Security Specification — AL-HERA DAKHIL MADRASAH

## 1. Data Invariants
1. **Strict Tenant & Identity Isolation**: Every record belongs to `madrasaId == 'al_hera_dakhil'` and tracks an immutable `ownerUid` matching `request.auth.uid` on creation.
2. **Email-Verified Admin & Staff Gate**: Access requires `request.auth != null && request.auth.token.email_verified == true`.
   - Bootstrapped Admin: `mollabrothers157@gmail.com` (verified email).
   - Additional Admins: Document present in `/admins/{uid}`.
   - Active Staff: Document present in `/staff_members/{uid}` with `isActive == true`.
   - No client custom claims (`request.auth.token.role`) are trusted; roles are always checked against trusted Firestore docs (`/admins/{uid}`, `/staff_members/{uid}`, `/staff_invites/{inviteId}`).
3. **No Self-Assigned Escalation**: Non-admin users cannot write `/admins/{uid}` or `/staff_invites/{inviteId}` and can only activate `/staff_members/{uid}` when an active `/staff_invites/{inviteId}` exists matching their verified email and exact invited `role`.
4. **Immutable Financial Receipts & Terminal State Locking**:
   - `/receipts/{receiptId}` is strictly append-only (`allow update, delete: if false;`) and must link to an existing `/students/{studentId}`.
   - `/waivers/{waiverId}` locks `approvalStatus` once it reaches `approved` or `rejected` (non-admins cannot change it; only `isAdmin()` can approve/reject).
5. **Relational & Temporal Integrity**:
   - `createdAt == request.time` on create; `createdAt == existing().createdAt` and `ownerUid == existing().ownerUid` on update.
   - `updatedAt == request.time` on every mutable update.
   - Referenced students (`/students/{studentId}`) must exist on `invoices`, `receipts`, and `waivers` creation.
6. **Zero Unbounded Arrays & Strict String Bounds**: Every string field enforces `.size() <= MAX` and every bounded array (e.g. `billingMonths`, `feeItems`, `allocations` on `/receipts`) enforces `.size() <= 36`.
7. **Query Enforcement (`allow list`)**: Every `allow list` rule evaluates `resource.data` directly (e.g. `resource.data.madrasaId == 'al_hera_dakhil'`).

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Student Read**: `get(/students/stu-001)` with `auth == null`.
2. **Unverified Admin Email Spoof**: Write `/students/stu-999` with `{ email: 'mollabrothers157@gmail.com', email_verified: false }`.
3. **Non-Staff Authenticated PII Read**: `get(/students/stu-001)` by random Gmail user not in `/admins` or `/staff_members`.
4. **ID Poisoning Attack**: Create `/students/` with a 200-char ID or ID containing spaces/slashes.
5. **Ghost / Shadow Field Injection**: Create `/students/stu-999` adding unexpected field `isSuperAdmin: true`.
6. **Identity Spoofing on Create**: Staff creates `/expenses/exp-999` with `ownerUid: 'other-user-uid'`.
7. **Client Timestamp Tampering**: Create `/expenses/exp-999` with backdated `createdAt: Timestamp.fromDate(...)` instead of `serverTimestamp()`.
8. **Self-Assigned Admin Escalation**: Non-admin user tries creating `/staff_members/{ownUid}` with `role: 'admin'` without matching `/staff_invites`.
9. **Receipt Mutation / Deletion**: Admin or staff tries `updateDoc` or `deleteDoc` on `/receipts/rcpt-001`.
10. **Terminal Waiver Lock Bypass**: Staff tries updating `/waivers/wav-001` after `approvalStatus == 'approved'` (or approving a waiver without `isAdmin()`).
11. **Oversized String / Resource Exhaustion**: Create `/expenses/exp-999` with a 5,000-char `titleBn`.
12. **Blanket List Scraping Without Boundary**: Non-staff user executes `list(/receipts)` or staff queries without matching `madrasaId == 'al_hera_dakhil'`.
