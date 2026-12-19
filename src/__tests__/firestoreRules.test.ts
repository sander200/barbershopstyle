import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dirtyDozenSecurityCases } from '../../firestore.rules.test';

const rulesPath = path.resolve(__dirname, '../../firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');

describe('Firestore Security Rules — Invariantes y Aislamiento Multi-Tenant (shopId)', () => {
  it('mantiene Default Deny global y validación estricta de email_verified y Master Admin', () => {
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
    expect(rulesText).toContain("request.auth.token.email == 'beisander2@gmail.com'");
  });

  it('mantiene aislamiento real multi-barbería (shopId) en barbershops, professionals, appointments y bookedSlots', () => {
    expect(rulesText).toContain('match /barbershops/{shopId}');
    expect(rulesText).toContain('function isStaffForShop(shopId)');
    expect(rulesText).toContain('function isAdminForShop(shopId)');
    expect(rulesText).toContain('isStaffForShop(existing().shopId)');
    expect(rulesText).toContain('professionalShopId(incoming().professionalId)');
    expect(rulesText).toContain('accessKeyShopId(incoming().accessKeyHash)');
  });

  it('protege tokens SHA-256 con expiración, uso único y solo emisión por Master Admin', () => {
    expect(rulesText).toContain('match /accessKeys/{keyHash}');
    expect(rulesText).toContain('request.time < keyData.expiresAt');
    expect(rulesText).toContain('existing().singleUse == true');
    expect(rulesText).toContain('incoming().usedByUid == request.auth.uid');
    expect(rulesText).toContain('allow list: if isMasterAdmin();');
  });

  it('protege estados terminales, confirmación 1h del cliente y aislamiento de clientProfiles', () => {
    expect(rulesText).toContain("existing().status != 'completed'");
    expect(rulesText).toContain("existing().status != 'cancelled'");
    expect(rulesText).toContain("affectedKeys().hasOnly(['whatsappSessionStartedAt', 'updatedAt'])");
    expect(rulesText).toContain('match /clientProfiles/{uid}');
    expect(rulesText).toContain('request.auth.uid == uid');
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

  it('cubre los 12 casos adversariales "Dirty Dozen" documentados en firestore.rules.test.ts', () => {
    expect(dirtyDozenSecurityCases).toHaveLength(12);
    for (const c of dirtyDozenSecurityCases) {
      expect(c.expected).toBe('PERMISSION_DENIED');
      expect(c.blockingRule.length).toBeGreaterThan(5);
    }
  });
});
