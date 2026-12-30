import crypto from 'node:crypto';

export type AsaasEnvironment = 'sandbox' | 'production' | 'none';

export interface AsaasRuntimeConfig {
  env: AsaasEnvironment;
  apiKey: string;
  baseUrl: string;
  webhookToken: string;
}

export const ASAAS_MIN_PIX_VALUE_BRL = 5.0;

export function getAsaasConfig(): AsaasRuntimeConfig {
  const requestedEnv = (process.env.ASAAS_ENV || '').trim().toLowerCase();
  const prodKey = (process.env.ASAAS_API_KEY || '').trim();
  const sandboxKey = (process.env.ASAAS_SANDBOX_API_KEY || '').trim();
  const webhookToken = (process.env.ASAAS_WEBHOOK_TOKEN || '').trim();

  if (requestedEnv === 'production' && prodKey) {
    return {
      env: 'production',
      apiKey: prodKey,
      baseUrl: 'https://api.asaas.com/api/v3',
      webhookToken,
    };
  }

  const effectiveSandboxKey = sandboxKey || prodKey;
  if (effectiveSandboxKey) {
    return {
      env: 'sandbox',
      apiKey: effectiveSandboxKey,
      baseUrl: 'https://sandbox.asaas.com/api/v3',
      webhookToken,
    };
  }

  return {
    env: 'none',
    apiKey: '',
    baseUrl: '',
    webhookToken,
  };
}

export function isAsaasConfigured(): boolean {
  return getAsaasConfig().env !== 'none';
}

export function verifyAsaasWebhookToken(receivedToken: string): boolean {
  const expected = getAsaasConfig().webhookToken;
  if (!expected || !receivedToken) return false;
  const a = Buffer.from(receivedToken.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function sanitizeCpfCnpj(raw: string | undefined): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.length === 11 || digits.length === 14) {
    return digits;
  }
  return '';
}

export function isValidBrazilianCpf(cpf: string): boolean {
  const digits = cpf.replace(/\D/g, '');
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits[i]) * (10 - i);
  }
  let check = (sum * 10) % 11;
  if (check === 10) check = 0;
  if (check !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(digits[i]) * (11 - i);
  }
  check = (sum * 10) % 11;
  if (check === 10) check = 0;
  return check === Number(digits[10]);
}

function getTodayBrazilIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function asaasFetch<T>(
  cfg: AsaasRuntimeConfig,
  endpoint: string,
  init: RequestInit = {},
): Promise<{ ok: boolean; status: number; data: T | null; errorText?: string }> {
  const resp = await fetch(`${cfg.baseUrl}${endpoint}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      access_token: cfg.apiKey,
      ...(init.headers || {}),
    },
  });
  const text = await resp.text().catch(() => '');
  let parsed: T | null = null;
  try {
    parsed = text ? (JSON.parse(text) as T) : null;
  } catch {
    parsed = null;
  }
  if (!resp.ok) {
    return {
      ok: false,
      status: resp.status,
      data: parsed,
      errorText: text.slice(0, 300),
    };
  }
  return { ok: true, status: resp.status, data: parsed };
}

export interface CreateAsaasDepositInput {
  appointmentId: string;
  protocol: string;
  shopName: string;
  serviceName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  customerCpfCnpj?: string;
  deposit15Brl: number;
  dueDate?: string;
}

export interface AsaasPixDepositResult {
  ok: boolean;
  code?: string;
  error?: string;
  environment?: AsaasEnvironment;
  paymentId?: string;
  status?: string;
  value?: number;
  dueDate?: string;
  invoiceUrl?: string;
  pixCopyPaste?: string;
  pixQrCodeBase64?: string;
  pixExpirationDate?: string;
}

export async function createAsaasPixDeposit(
  input: CreateAsaasDepositInput,
): Promise<AsaasPixDepositResult> {
  const cfg = getAsaasConfig();
  if (cfg.env === 'none') {
    return {
      ok: false,
      code: 'ASAAS_NOT_CONFIGURED',
      error: 'Asaas não está configurado neste ambiente.',
      environment: 'none',
    };
  }

  const value = Math.round(Number(input.deposit15Brl) * 100) / 100;
  if (!Number.isFinite(value) || value < ASAAS_MIN_PIX_VALUE_BRL) {
    return {
      ok: false,
      code: 'ASAAS_MIN_VALUE',
      error: `O valor mínimo para cobrança PIX automática no Asaas é R$ ${ASAAS_MIN_PIX_VALUE_BRL.toFixed(2).replace('.', ',')}. Utilize a chave PIX direta da barbearia.`,
      environment: cfg.env,
    };
  }

  const cleanCpfCnpj = sanitizeCpfCnpj(input.customerCpfCnpj);
  if (!cleanCpfCnpj) {
    return {
      ok: false,
      code: 'ASAAS_CPF_REQUIRED',
      error: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para gerar o QR Code PIX no Asaas.',
      environment: cfg.env,
    };
  }
  if (cleanCpfCnpj.length === 11 && !isValidBrazilianCpf(cleanCpfCnpj)) {
    return {
      ok: false,
      code: 'ASAAS_INVALID_CPF',
      error: 'O CPF informado é inválido. Verifique os dígitos e tente novamente.',
      environment: cfg.env,
    };
  }

  const cleanEmail = input.customerEmail.trim().toLowerCase();
  const cleanPhone = (input.customerPhone || '').replace(/\D/g, '').slice(-11);

  // 1. Find existing customer by email + cpfCnpj or create a new one
  let customerId = '';
  const listRes = await asaasFetch<{ data?: Array<{ id?: string; cpfCnpj?: string }> }>(
    cfg,
    `/customers?email=${encodeURIComponent(cleanEmail)}&limit=5`,
    { method: 'GET' },
  );

  if (listRes.ok && listRes.data?.data?.length) {
    const exact =
      listRes.data.data.find((c) => c.cpfCnpj === cleanCpfCnpj) || listRes.data.data[0];
    if (exact?.id) {
      customerId = exact.id;
      if (!exact.cpfCnpj) {
        await asaasFetch(cfg, `/customers/${encodeURIComponent(customerId)}`, {
          method: 'PUT',
          body: JSON.stringify({ cpfCnpj: cleanCpfCnpj }),
        });
      }
    }
  }

  if (!customerId) {
    const createCustRes = await asaasFetch<{ id?: string; errors?: Array<{ description?: string }> }>(
      cfg,
      '/customers',
      {
        method: 'POST',
        body: JSON.stringify({
          name: input.customerName.trim().slice(0, 100),
          email: cleanEmail,
          cpfCnpj: cleanCpfCnpj,
          ...(cleanPhone.length >= 10 ? { mobilePhone: cleanPhone } : {}),
          notificationDisabled: true,
        }),
      },
    );

    if (!createCustRes.ok || !createCustRes.data?.id) {
      const apiErr = createCustRes.data?.errors?.[0]?.description;
      console.error('[Barbershopstyle][Asaas] Customer creation failed:', createCustRes.status);
      return {
        ok: false,
        code: 'ASAAS_CUSTOMER_ERROR',
        error: apiErr || 'Não foi possível registrar o cliente no gateway Asaas.',
        environment: cfg.env,
      };
    }
    customerId = createCustRes.data.id;
  }

  // 2. Create PIX deposit charge (15%)
  const dueDate =
    input.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)
      ? input.dueDate
      : getTodayBrazilIso();
  const description = `${input.shopName} · Reserva 15% (${input.protocol}) — ${input.serviceName}`.slice(
    0,
    240,
  );

  const payRes = await asaasFetch<{
    id?: string;
    status?: string;
    value?: number;
    dueDate?: string;
    invoiceUrl?: string;
    errors?: Array<{ description?: string }>;
  }>(cfg, '/payments', {
    method: 'POST',
    body: JSON.stringify({
      customer: customerId,
      billingType: 'PIX',
      value,
      dueDate,
      description,
      externalReference: input.appointmentId.slice(0, 100),
    }),
  });

  if (!payRes.ok || !payRes.data?.id) {
    const apiErr = payRes.data?.errors?.[0]?.description;
    console.error('[Barbershopstyle][Asaas] Payment creation failed:', payRes.status);
    return {
      ok: false,
      code: 'ASAAS_PAYMENT_ERROR',
      error: apiErr || 'Não foi possível gerar a cobrança PIX no Asaas.',
      environment: cfg.env,
    };
  }

  const paymentId = payRes.data.id;

  // 3. Retrieve dynamic PIX QR Code & Copia e Cola payload
  const qrRes = await asaasFetch<{
    encodedImage?: string;
    payload?: string;
    expirationDate?: string;
  }>(cfg, `/payments/${encodeURIComponent(paymentId)}/pixQrCode`, {
    method: 'GET',
  });

  return {
    ok: true,
    environment: cfg.env,
    paymentId,
    status: payRes.data.status || 'PENDING',
    value: payRes.data.value ?? value,
    dueDate: payRes.data.dueDate || dueDate,
    invoiceUrl: payRes.data.invoiceUrl || '',
    pixCopyPaste: qrRes.ok ? qrRes.data?.payload || '' : '',
    pixQrCodeBase64: qrRes.ok ? qrRes.data?.encodedImage || '' : '',
    pixExpirationDate: qrRes.ok ? qrRes.data?.expirationDate || '' : '',
  };
}

export interface AsaasPaymentStatusResult {
  ok: boolean;
  code?: string;
  environment?: AsaasEnvironment;
  paymentId?: string;
  status?: string;
  paid?: boolean;
  value?: number;
  invoiceUrl?: string;
  externalReference?: string;
}

export async function fetchAsaasPaymentStatus(paymentId: string): Promise<AsaasPaymentStatusResult> {
  const cfg = getAsaasConfig();
  if (cfg.env === 'none') {
    return { ok: false, code: 'ASAAS_NOT_CONFIGURED', environment: 'none' };
  }
  const cleanId = paymentId.trim();
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(cleanId)) {
    return { ok: false, code: 'INVALID_PAYMENT_ID', environment: cfg.env };
  }

  const res = await asaasFetch<{
    id?: string;
    status?: string;
    value?: number;
    invoiceUrl?: string;
    externalReference?: string;
  }>(cfg, `/payments/${encodeURIComponent(cleanId)}`, { method: 'GET' });

  if (!res.ok || !res.data?.id) {
    return { ok: false, code: 'ASAAS_STATUS_ERROR', environment: cfg.env };
  }

  const status = res.data.status || 'PENDING';
  return {
    ok: true,
    environment: cfg.env,
    paymentId: res.data.id,
    status,
    paid: status === 'RECEIVED' || status === 'CONFIRMED',
    value: res.data.value,
    invoiceUrl: res.data.invoiceUrl || '',
    externalReference: res.data.externalReference || '',
  };
}
