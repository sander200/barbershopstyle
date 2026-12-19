# Medicare-SaaS Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: All unmatched Firestore paths are strictly denied (`allow read, write: if false`).
2. **Verified Identity**: Every write operation requires `request.auth != null && request.auth.token.email_verified == true`.
3. **PII Isolation**: Patient appointments (`appointments/{appointmentId}`) contain sensitive PII and clinical triage data. `get` and `list` are strictly restricted to the owning patient (`resource.data.patientUid == request.auth.uid`), an active verified clinic staff member (`isStaff()`), or the clinic admin (`isAdmin()`).
4. **Zero Self-Assigned Privileges**: A user cannot assign themselves `role: 'admin'` in `staffMembers/{uid}`. Creating a `staffMembers/{uid}` document requires either `isAdmin()` or a matching active `accessKeys/{accessKeyHash}` document bound to the user's verified email (or wildcard `'*'`) with `role: 'doctor'`.
5. **Relational & Atomic Booking Integrity**: Creating an `appointments/{appointmentId}` requires an existing `professionals/{professionalId}` document and an atomically created `bookedSlots/{slotId}` document (`existsAfter`) in the same batch.
6. **Terminal State Locking**: Appointments in `'completed'` or `'cancelled'` state cannot be modified by patients or standard staff (only `isAdmin()` can correct terminal states).
7. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
8. **Shadow Field & Payload Size Protection**: Every entity enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` per action on update, and `.size()` bounds on every string and array.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Booking**: Patient A creates an appointment with `patientUid: "patient_B"`.
2. **Ghost Field / Shadow Update**: Patient appends `isApproved: true` or `role: "admin"` to an appointment create/update.
3. **PII Blanket Scrape**: Authenticated non-staff Patient B calls `get` or `list` on Patient A's appointment.
4. **Self-Assigned Admin Escalation**: Regular user creates `staffMembers/{uid}` with `role: "admin"` and fake `accessKeyHash`.
5. **Unverified Email Admin Spoof**: User with admin email string but `email_verified: false` attempts to read `accessKeys` or write `clinicSettings`.
6. **Orphaned Professional Reference**: Patient creates an appointment pointing to a non-existent `professionalId: "ghost_doc_999"`.
7. **Clinical Notes Tampering by Patient**: Patient attempts to update `clinicalNotes` or `prescriptionSummary` on their own appointment.
8. **Terminal State Resurrection**: Patient or doctor attempts to change a `'completed'` appointment back to `'scheduled'`.
9. **Client Timestamp Forgery**: Payload submits a backdated `createdAt` or `updatedAt` instead of `request.time`.
10. **ID Poisoning / Denial of Wallet**: Attacker writes to `/appointments/invalid$id!with_huge_length...` or sends a 50KB `chiefComplaint`.
11. **Access Key Enumeration**: Non-admin user attempts `list` on `/accessKeys`.
12. **Type Poisoning on Whitelisted Update Key**: Doctor updates `status` with a boolean `true` or invalid string `'hacked'`.
