# Barbershopstyle — Multi-Tenant Security Specification

## 1. Data Invariants
1. **Default Deny**: All unmatched Firestore paths are strictly denied (`allow read, write: if false`).
2. **Identity & Verification Split**:
   - **Staff / Shop Admin / Master Admin** operations (`barbershops`, `clinicSettings`, `professionals`, `accessKeys`, `staffMembers`, staff appointment/slot actions) strictly require `request.auth != null && request.auth.token.email_verified == true`.
   - **Client** self-service operations (`appointments`, `bookedSlots`, `clientProfiles`, `tokenRequests`) require `request.auth != null` (`isSignedIn()`), scoped strictly to `request.auth.uid`, so newly registered Email/Password clients can book immediately while keeping zero cross-user visibility.
3. **Strict Multi-Tenant (`shopId`) & PII Isolation**:
   - Every barbershop lives under `barbershops/{shopId}` with independent branding, PIX key, regional mode, and BRL/USD service price tables.
   - `appointments/{appointmentId}` and `bookedSlots/{slotId}` enforce `shopId == professionalShopId(professionalId)`. Staff (`isStaffForShop(shopId)`) and Shop Admins (`isAdminForShop(shopId)`) can only read/manage records belonging to their assigned `shopId`.
4. **Zero Self-Assigned Privileges & Atomic Single-Use SHA-256 Tokens**:
   - Only the verified Master Admin (`beisander2@gmail.com`, case-insensitive) can create/list/revoke `accessKeys/{keyHash}` or list/manage `staffMembers`.
   - Onboarding via `staffMembers/{uid}` requires a valid, active, non-expired `accessKeys/{keyHash}` bound to the user's verified email (or `*`), strictly inheriting `role`, `professionalId`, and `shopId` from the key.
   - If `singleUse == true`, Firestore rules enforce atomic consumption (`getAfter(...).data.active == false && usedByUid == request.auth.uid`) in the same batch.
5. **Relational & Atomic Booking Integrity**:
   - Creating `appointments/{appointmentId}` requires an existing `professionals/{professionalId}` in the same `shopId` AND an atomically created/updated `bookedSlots/{profId}_{date}_{hh-mm}` (`existsAfter` + matching `appointmentId`, `status == 'reserved'`, and `shopId`).
   - Clients cannot delete their `bookedSlots` unless the linked appointment is atomically transitioning to `'cancelled'`.
6. **Financial Anti-Tampering (15% / 85%)**:
   - When a client submits payment proof (`triage_completed`), Firestore rules freeze `triage.allergies` (service/price/currency/slots metadata), `triage.bloodPressure`, `triage.temperature`, `triage.painLevel`, `triage.symptomDuration`, and `triage.chiefComplaint`.
7. **Terminal State Locking & 1h Confirmation Format**:
   - Appointments in `'completed'` or `'cancelled'` state cannot be modified by clients or standard barbers (only `isMasterAdmin()` or `isAdminForShop(shopId)`).
   - Client 1-hour attendance confirmation only allows updating `whatsappSessionStartedAt` matching `^CONFIRMED\|.{10,30}$`.
8. **Temporal & Payload Size Integrity**:
   - `createdAt` on create and `updatedAt` on create/update must strictly equal `request.time`.
   - Every entity enforces `hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` bounds on every string and array.
   - `tokenRequests` enforces `requesterUid == request.auth.uid` and `requesterEmail.lower() == request.auth.token.email.lower()`.

## 2. Adversarial Payloads Covered ("Dirty Dozen" + Multi-Tenant & Token Hardening)
1. **Identity Spoofing on Booking**: Client A creates an appointment with `patientUid: "client_B"`.
2. **Ghost Field / Shadow Update**: Client appends `isApproved: true` or `role: "admin"` to an appointment create/update.
3. **PII Cross-Client Read**: Authenticated non-staff Client B calls `get` or `list` on Client A's appointment.
4. **Self-Assigned Admin Escalation**: Regular user creates `staffMembers/{uid}` with `role: "admin"` and fake/mismatched `accessKeyHash`.
5. **Unverified Email Admin Spoof**: User with Master Admin email string but `email_verified: false` attempts to read `accessKeys` or write `barbershops`.
6. **Orphaned Professional Reference**: Client creates an appointment pointing to a non-existent `professionalId`.
7. **Barber Notes / Financial Price Tampering by Client**: Client attempts to edit `clinicalNotes` or alter `triage.allergies` / `bloodPressure` / `temperature` to reduce service price.
8. **Terminal State Resurrection**: Client or barber attempts to change a `'completed'` or `'cancelled'` appointment back to `'scheduled'`.
9. **Client Timestamp Forgery**: Payload submits a backdated `createdAt` or `updatedAt` instead of `request.time`.
10. **ID Poisoning / Oversized Payload**: Attacker writes to `/appointments/bad$id!...` or sends oversized strings.
11. **Access Key Enumeration**: Non-master user attempts `list` on `/accessKeys`.
12. **Type/Enum Poisoning on Whitelisted Status Field**: Barber updates `status` with invalid string `'hacked'`.
13. **Single-Use Token Reuse Bypass**: User creates `staffMembers/{uid}` without atomically marking a `singleUse: true` token as `active: false`.
14. **Cross-Tenant Staff Read/Write**: Staff member from `shop_a` attempts to read or modify appointments/professionals/slots of `shop_b`.
15. **Slot-less Booking / Orphaned Slot Deletion**: Client creates an appointment without reserving `bookedSlots`, or deletes `bookedSlots` while appointment remains active.
