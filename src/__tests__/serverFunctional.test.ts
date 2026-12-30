import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../server';
import {
  ASAAS_MIN_PIX_VALUE_BRL,
  createAsaasPixDeposit,
  isValidBrazilianCpf,
  sanitizeCpfCnpj,
  verifyAsaasWebhookToken,
} from '../../server/asaas';

let server: Server;
let baseUrl = '';
const TEST_CRON_SECRET = 'test_cron_secret_barbershopstyle_2026';
const TEST_WEBHOOK_TOKEN = 'test_asaas_webhook_token_2026';
let prevCronSecret: string | undefined;
let prevWebhookToken: string | undefined;

beforeAll(async () => {
  prevCronSecret = process.env.CRON_SECRET;
  prevWebhookToken = process.env.ASAAS_WEBHOOK_TOKEN;
  process.env.CRON_SECRET = TEST_CRON_SECRET;
  process.env.ASAAS_WEBHOOK_TOKEN = TEST_WEBHOOK_TOKEN;

  const app = await createApp({ skipStatic: true });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (prevCronSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = prevCronSecret;
  if (prevWebhookToken === undefined) delete process.env.ASAAS_WEBHOOK_TOKEN;
  else process.env.ASAAS_WEBHOOK_TOKEN = prevWebhookToken;

  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe('Functional API Tests — Security Headers, CORS & Health', () => {
  it('GET /api/health returns security headers, no X-Powered-By, and subsystem flags', async () => {
    const resp = await fetch(`${baseUrl}/api/health`);
    expect(resp.status).toBe(200);
    expect(resp.headers.get('x-content-type-options')).toBe('nosniff');
    expect(resp.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(resp.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(resp.headers.get('permissions-policy')).toContain('camera=()');
    expect(resp.headers.get('x-powered-by')).toBeNull();

    const body = (await resp.json()) as {
      ok: boolean;
      cronConfigured: boolean;
      asaasConfigured: boolean;
      asaasEnv: string;
    };
    expect(body.ok).toBe(true);
    expect(body.cronConfigured).toBe(true);
    expect(['sandbox', 'production', 'none']).toContain(body.asaasEnv);
  });

  it('OPTIONS preflight allows Capacitor Android origin https://localhost', async () => {
    const resp = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://localhost' },
    });
    expect(resp.status).toBe(204);
    expect(resp.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(resp.headers.get('access-control-allow-headers')).toContain('Authorization');
    expect(resp.headers.get('access-control-allow-headers')).toContain('asaas-access-token');
  });
});

describe('Functional API Tests — Auth Enforcement & Anti-Phishing Relay', () => {
  it('POST /api/send-appointment-reminder rejects unauthenticated requests with 401', async () => {
    const resp = await fetch(`${baseUrl}/api/send-appointment-reminder`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        patientName: 'Victim',
        patientEmail: 'victim@example.com',
        confirmUrl: 'https://evil.example/phish',
      }),
    });
    expect(resp.status).toBe(401);
    const body = (await resp.json()) as { delivered: boolean };
    expect(body.delivered).toBe(false);
  });

  it('POST /api/send-token-request validates payload and never leaks admin email', async () => {
    const badResp = await fetch(`${baseUrl}/api/send-token-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requesterName: 'A', requesterEmail: 'invalid' }),
    });
    expect(badResp.status).toBe(400);

    const okResp = await fetch(`${baseUrl}/api/send-token-request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requesterName: 'Lucas Barbeiro',
        requesterEmail: 'lucas@barber.test',
        purpose: 'access',
        note: 'Cadeira 2',
      }),
    });
    expect(okResp.status).toBe(200);
    const body = (await okResp.json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty('targetAdminEmail');
    expect(JSON.stringify(body)).not.toContain('beisander2@gmail.com');
  });

  it('POST /api/cron/send-1h-reminders enforces X-Cron-Secret', async () => {
    const unauthorized = await fetch(`${baseUrl}/api/cron/send-1h-reminders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cron-Secret': 'wrong_secret' },
      body: JSON.stringify({ reminders: [] }),
    });
    expect(unauthorized.status).toBe(401);

    const authorized = await fetch(`${baseUrl}/api/cron/send-1h-reminders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cron-Secret': TEST_CRON_SECRET },
      body: JSON.stringify({
        reminders: [
          {
            appointmentId: 'appt_cron_1',
            patientName: 'Gabriel Silva',
            patientEmail: 'gabriel@example.com',
            professionalName: 'Mateo',
            serviceName: 'Combo Corte + Barba',
            dateLabel: '30/12/2026',
            time: '15:00 – 16:00',
            protocol: 'BRB-2026-12345',
            lang: 'pt-BR',
          },
        ],
      }),
    });
    expect(authorized.status).toBe(200);
    const body = (await authorized.json()) as { ok: boolean; processed: number };
    expect(body.ok).toBe(true);
    expect(body.processed).toBe(1);
  });
});

describe('Functional API & Unit Tests — Asaas PIX 15% Billing & Webhook', () => {
  it('validates Brazilian CPF/CNPJ formatting and check digits', () => {
    expect(isValidBrazilianCpf('52998224725')).toBe(true);
    expect(isValidBrazilianCpf('11111111111')).toBe(false);
    expect(isValidBrazilianCpf('12345678900')).toBe(false);
    expect(sanitizeCpfCnpj('529.982.247-25')).toBe('52998224725');
    expect(sanitizeCpfCnpj('12.345.678/0001-95')).toBe('12345678000195');
    expect(sanitizeCpfCnpj('123')).toBe('');
  });

  it('rejects Asaas deposits below R$ 5,00 minimum and invalid CPFs without hitting network', async () => {
    const lowRes = await createAsaasPixDeposit({
      appointmentId: 'appt_low',
      protocol: 'BRB-2026-LOW01',
      shopName: 'Barbershopstyle',
      serviceName: 'Sobrancelha',
      customerName: 'Cliente Teste',
      customerEmail: 'cliente@example.com',
      customerCpfCnpj: '52998224725',
      deposit15Brl: ASAAS_MIN_PIX_VALUE_BRL - 1.25,
    });
    expect(lowRes.ok).toBe(false);
    expect(['ASAAS_MIN_VALUE', 'ASAAS_NOT_CONFIGURED']).toContain(lowRes.code);

    const badCpfRes = await createAsaasPixDeposit({
      appointmentId: 'appt_badcpf',
      protocol: 'BRB-2026-CPF01',
      shopName: 'Barbershopstyle',
      serviceName: 'Combo Corte + Barba',
      customerName: 'Cliente Teste',
      customerEmail: 'cliente@example.com',
      customerCpfCnpj: '11111111111',
      deposit15Brl: 12.75,
    });
    expect(badCpfRes.ok).toBe(false);
    expect(['ASAAS_INVALID_CPF', 'ASAAS_NOT_CONFIGURED']).toContain(badCpfRes.code);
  });

  it('verifies timing-safe Asaas webhook token and enforces auth on Asaas routes', async () => {
    expect(verifyAsaasWebhookToken(TEST_WEBHOOK_TOKEN)).toBe(true);
    expect(verifyAsaasWebhookToken('wrong_token')).toBe(false);
    expect(verifyAsaasWebhookToken('')).toBe(false);

    const unauthCreate = await fetch(`${baseUrl}/api/payments/asaas/create-deposit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId: 'appt_1', protocol: 'BRB-1', deposit15Brl: 12.75 }),
    });
    expect(unauthCreate.status).toBe(401);

    const unauthStatus = await fetch(`${baseUrl}/api/payments/asaas/status/pay_abc12345`);
    expect(unauthStatus.status).toBe(401);

    const badWebhook = await fetch(`${baseUrl}/api/webhooks/asaas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'asaas-access-token': 'invalid' },
      body: JSON.stringify({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_123' } }),
    });
    expect(badWebhook.status).toBe(401);

    const okWebhook = await fetch(`${baseUrl}/api/webhooks/asaas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'asaas-access-token': TEST_WEBHOOK_TOKEN,
      },
      body: JSON.stringify({
        event: 'PAYMENT_RECEIVED',
        payment: {
          id: 'pay_functional_001',
          status: 'RECEIVED',
          externalReference: 'appt_functional_001',
        },
      }),
    });
    expect(okWebhook.status).toBe(200);
    const webhookBody = (await okWebhook.json()) as {
      received: boolean;
      paid: boolean;
      paymentId: string;
      externalReference: string;
    };
    expect(webhookBody).toEqual({
      received: true,
      event: 'PAYMENT_RECEIVED',
      paymentId: 'pay_functional_001',
      externalReference: 'appt_functional_001',
      paid: true,
    });
  });
});
