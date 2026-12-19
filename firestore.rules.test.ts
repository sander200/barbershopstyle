/**
 * Security Rules Verification Specification for Medicare-SaaS
 * Verifies all 12 adversarial "Dirty Dozen" payloads must result in PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
    isStaff?: boolean;
    isAdmin?: boolean;
  };
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
  blockingRule: string;
}

export const dirtyDozenSecurityCases: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Appointment Create',
    operation: 'create',
    path: '/appointments/appt_spoof_1',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'patient_B', status: 'scheduled' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().patientUid == request.auth.uid',
  },
  {
    id: 2,
    name: 'Shadow / Ghost Field Injection',
    operation: 'create',
    path: '/appointments/appt_shadow_2',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'patient_A', isVerified: true, ghostField: 'x' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'data.keys().hasOnly([...]) inside isValidAppointment()',
  },
  {
    id: 3,
    name: 'PII Cross-Patient Read',
    operation: 'get',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'patient_B', email: 'b@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'existing().patientUid == request.auth.uid || isStaff() || isAdmin()',
  },
  {
    id: 4,
    name: 'Self-Assigned Admin Privilege Escalation',
    operation: 'create',
    path: '/staffMembers/attacker_uid',
    actor: { uid: 'attacker_uid', email: 'attacker@example.com', email_verified: true },
    payload: { uid: 'attacker_uid', role: 'admin', accessKeyHash: '0000000000000000' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().role == "doctor" && exists(/accessKeys/$(accessKeyHash))',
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
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { patientUid: 'patient_A', professionalId: 'non_existent_prof' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'exists(/databases/$(database)/documents/professionals/$(incoming().professionalId))',
  },
  {
    id: 7,
    name: 'Patient Tampering with Clinical Notes',
    operation: 'update',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { clinicalNotes: 'Forged prescription note' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'Patient action affectedKeys().hasOnly(["triage", "triageCompleted", "status", "updatedAt"])',
  },
  {
    id: 8,
    name: 'Terminal State Resurrection',
    operation: 'update',
    path: '/appointments/appt_completed_8',
    actor: { uid: 'doctor_1', email: 'doc@clinic.com', email_verified: true, isStaff: true },
    payload: { status: 'scheduled' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'existing().status != "completed" && existing().status != "cancelled"',
  },
  {
    id: 9,
    name: 'Client Timestamp Forgery',
    operation: 'create',
    path: '/appointments/appt_time_9',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'incoming().createdAt == request.time && incoming().updatedAt == request.time',
  },
  {
    id: 10,
    name: 'Document ID Poisoning & Oversized Payload',
    operation: 'create',
    path: '/appointments/bad$id!payload',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    payload: { triage: { chiefComplaint: 'A'.repeat(2000) } },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isValidId(appointmentId) && data.triage.chiefComplaint.size() <= 500',
  },
  {
    id: 11,
    name: 'Access Keys Collection Enumeration',
    operation: 'list',
    path: '/accessKeys',
    actor: { uid: 'patient_A', email: 'a@example.com', email_verified: true },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'allow list: if isAdmin()',
  },
  {
    id: 12,
    name: 'Value/Type Poisoning on Whitelisted Status Field',
    operation: 'update',
    path: '/appointments/appt_owned_by_A',
    actor: { uid: 'doctor_1', email: 'doc@clinic.com', email_verified: true, isStaff: true },
    payload: { status: 'arbitrary_injected_state' },
    expected: 'PERMISSION_DENIED',
    blockingRule: 'isValidAppointment(incoming()) enforces status enum allowlist',
  },
];
