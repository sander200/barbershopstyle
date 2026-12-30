import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dirtyDozenSecurityCases } from '../../firestore.rules.test';

const rootDir = path.resolve(__dirname, '../..');
const rulesText = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
const indexesJson = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'firestore.indexes.json'), 'utf8'),
) as { indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string }> }> };
const firebaseJson = JSON.parse(
  fs.readFileSync(path.join(rootDir, 'firebase.json'), 'utf8'),
) as { firestore?: { rules?: string; indexes?: string } };

describe('Firestore Security Rules — Invariantes, Tokens SHA-256 y Aislamiento Multi-Tenant (shopId)', () => {
  it('mantiene Default Deny global y validación estricta case-insensitive de Master Admin', () => {
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain("request.auth.token.email.lower() == 'beisander2@gmail.com'");
  });

  it('mantiene aislamiento real multi-barbería (shopId) en barbershops, professionals, appointments y bookedSlots', () => {
    expect(rulesText).toContain('match /barbershops/{shopId}');
    expect(rulesText).toContain('function isStaffForShop(shopId)');
    expect(rulesText).toContain('function isAdminForShop(shopId)');
    expect(rulesText).toContain('isStaffForShop(existing().shopId)');
    expect(rulesText).toContain('professionalShopId(incoming().professionalId)');
    expect(rulesText).toContain('isValidStaffFromAccessKey(incoming())');
    expect(rulesText).toContain('isValidStaffRecoveryFromKey(incoming(), existing())');
  });

  it('protege tokens SHA-256 con expiración, uso único atómico, binding de rol/professionalId y solo emisión Master', () => {
    expect(rulesText).toContain('match /accessKeys/{keyHash}');
    expect(rulesText).toContain('request.time < keyData.expiresAt');
    expect(rulesText).toContain('keyData.allowedEmail.lower() == request.auth.token.email.lower()');
    expect(rulesText).toContain('existing().singleUse == true');
    expect(rulesText).toContain('isSingleUseKeyConsumed(');
    expect(rulesText).toContain('data.role == keyData.role');
    expect(rulesText).toContain('data.professionalId == keyData.professionalId');
    expect(rulesText).toContain('existsAfter(/databases/$(database)/documents/staffMembers/$(request.auth.uid))');
    expect(rulesText).toContain('allow list: if isMasterAdmin();');
  });

  it('impide adulteración financiera (15%/85%), reservas sin slot atómico, borrado de slot activo y spoofing en tokenRequests', () => {
    expect(rulesText).toContain("existing().status != 'completed'");
    expect(rulesText).toContain("existing().status != 'cancelled'");
    expect(rulesText).toContain('incoming().triage.allergies == existing().triage.allergies');
    expect(rulesText).toContain('incoming().triage.bloodPressure == existing().triage.bloodPressure');
    expect(rulesText).toContain('incoming().triage.temperature == existing().triage.temperature');
    expect(rulesText).toContain('incoming().triage.painLevel == existing().triage.painLevel');
    expect(rulesText).toContain('existsAfter(/databases/$(database)/documents/bookedSlots/$(primarySlotIdFor(incoming())))');
    expect(rulesText).toContain("getAfter(/databases/$(database)/documents/appointments/$(existing().appointmentId)).data.status == 'cancelled'");
    expect(rulesText).toContain("incoming().whatsappSessionStartedAt.matches('^CONFIRMED\\\\|.{10,30}$')");
    expect(rulesText).toContain('incoming().requesterEmail.lower() == request.auth.token.email.lower()');
    expect(rulesText).toContain('match /clientProfiles/{uid}');
    expect(rulesText).toContain('request.auth.uid == uid');
  });

  it('declara los índices compuestos requeridos por las consultas multi-tenant en firestore.indexes.json y firebase.json', () => {
    expect(firebaseJson.firestore?.indexes).toBe('firestore.indexes.json');
    const collections = indexesJson.indexes.map((idx) => idx.collectionGroup);
    expect(collections).toContain('professionals');
    expect(collections).toContain('bookedSlots');
    expect(collections).toContain('appointments');
  });

  it('tiene paréntesis, llaves y corchetes completamente balanceados', () => {
    let braces = 0;
    let parens = 0;
    let brackets = 0;
    for (const ch of rulesText) {
      if (ch === '{') braces += 1;
      if (ch === '}') braces -= 1;
      if (ch === '(') parens += 1;
      if (ch === ')') parens -= 1;
      if (ch === '[') brackets += 1;
      if (ch === ']') brackets -= 1;
    }
    expect(braces).toBe(0);
    expect(parens).toBe(0);
    expect(brackets).toBe(0);
  });

  it('cubre los 15 casos adversariales documentados en firestore.rules.test.ts', () => {
    expect(dirtyDozenSecurityCases).toHaveLength(15);
    const ids = new Set(dirtyDozenSecurityCases.map((c) => c.id));
    expect(ids.size).toBe(15);
    for (const c of dirtyDozenSecurityCases) {
      expect(c.expected).toBe('PERMISSION_DENIED');
      expect(c.blockingRule.length).toBeGreaterThan(5);
    }
  });
});
