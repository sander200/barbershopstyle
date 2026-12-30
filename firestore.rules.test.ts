/**
 * Security Rules Verification Specification for Barbershopstyle Multi-Tenant SaaS
 * Verifies all 15 adversarial payloads (Dirty Dozen + Multi-Tenant, Single-Use Token & Slot Guards)
 * must result in PERMISSION_DENIED.
 */

export interface AdversarialSecurityCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
    shopId?: string;
    isStaff?: boolean;
    isAdmin?: boolean;
  };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  blockingRule: string;
}

export const dirtyDozenSecurityCases: AdversarialSecurityCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Appointment Create',
    operation: 'create',
    path: '/appointments/appt_spoof_1',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'client_B', status: 'scheduled' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().patientUid == request.auth.uid',
  },
  {
    id: 2,
    name: 'Shadow / Ghost Field Injection',
    operation: 'create',
    path: '/appointments/appt_shadow_2',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'client_A', isVerified: true, ghostField: 'x' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'data.keys().hasOnly([...]) inside isValidAppointment()',
  },
  {
    id: 3,
    name: 'PII Cross-Client Read',
    operation: 'get',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'client_B', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'existing().patientUid == request.auth.uid || isMasterAdmin() || isStaffForShop(existing().shopId)',
  },
  {
    id: 4,
    name: 'Self-Assigned Admin Privilege Escalation',
    operation: 'create',
    path: '/staffMembers/attacker_uid',
    actor: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker_uid', role: 'admin', accessKeyHash: '0000000000000000' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isValidStaffFromAccessKey(incoming()) enforces data.role == keyData.role',
  },
  {
    id: 5,
    name: 'Unverified Email Admin Spoofing',
    operation: 'list',
    path: '/accessKeys',
    actor: { uid: 'spoof_admin', email: 'beisander2@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isVerifiedUser() mandates request.auth.token.email_verified == true',
  },
  {
    id: 6,
    name: 'Orphaned Professional Reference',
    operation: 'create',
    path: '/appointments/appt_orphan_6',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'client_A', professionalId: 'non_existent_barber' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'exists(/databases/$(database)/documents/professionals/$(incoming().professionalId))',
  },
  {
    id: 7,
    name: 'Client Tampering with Barber Notes or Service Price (15%/85%)',
    operation: 'update',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { clinicalNotes: 'Forged note', triage: { allergies: 'SVC|vip|VIP|1.00|30|USD|1|Shop' } },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().triage.allergies == existing().triage.allergies && affectedKeys().hasOnly(...)',
  },
  {
    id: 8,
    name: 'Terminal State Resurrection',
    operation: 'update',
    path: '/appointments/appt_completed_8',
    actor: { uid: 'barber_1', email: 'barber@shop.com', email_verified: true, shopId: 'default', isStaff: true },
    payload: { status: 'scheduled' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'existing().status != "completed" && existing().status != "cancelled"',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/appointments/appt_time_9',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Document ID Poisoning & Oversized Payload',
    operation: 'create',
    path: '/appointments/bad$id!payload',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { triage: { chiefComplaint: 'A'.repeat(2000) } },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isValidId(appointmentId) && data.triage.chiefComplaint.size() <= 500',
  },
  {
    id: 11,
    name: 'Access Keys Collection Enumeration',
    operation: 'list',
    path: '/accessKeys',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'allow list: if isMasterAdmin()',
  },
  {
    id: 12,
    name: 'Value/Type Poisoning on Whitelisted Status Field',
    operation: 'update',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'barber_1', email: 'barber@shop.com', email_verified: true, shopId: 'default', isStaff: true },
    payload: { status: 'arbitrary_injected_state' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isValidAppointment(incoming()) enforces status enum allowlist',
  },
  {
    id: 13,
    name: 'Single-Use SHA-256 Token Reuse Bypass',
    operation: 'create',
    path: '/staffMembers/barber_2',
    actor: { uid: 'barber_2', email: 'b2@shop.com', email_verified: true },
    payload: { uid: 'barber_2', role: 'doctor', shopId: 'default', accessKeyHash: 'single_use_hash' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isSingleUseKeyConsumed() requires atomic getAfter(accessKeys).data.active == false',
  },
  {
    id: 14,
    name: 'Cross-Tenant Staff Access Across Barbershops',
    operation: 'get',
    path: '/appointments/appt_in_shop_b',
    actor: { uid: 'barber_shop_a', email: 'a@shopa.com', email_verified: true, shopId: 'shop_a', isStaff: true },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isStaffForShop(existing().shopId) enforces staffShopId() == shopId',
  },
  {
    id: 15,
    name: 'Slot-less Appointment Creation or Active Slot Deletion',
    operation: 'create',
    path: '/appointments/appt_no_slot_15',
    actor: { uid: 'client_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'client_A', professionalId: 'prof_1', date: '2026-12-30', time: '10:00' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'existsAfter(/databases/$(database)/documents/bookedSlots/$(primarySlotIdFor(incoming())))',
  },
];
