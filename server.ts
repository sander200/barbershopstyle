import 'dotenv/config';
import express, { type Express, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import {
  createAsaasPixDeposit,
  fetchAsaasPaymentStatus,
  getAsaasConfig,
  verifyAsaasWebhookToken,
} from './server/asaas';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_TOKEN_EMAIL = (process.env.ADMIN_TOKEN_EMAIL || 'beisander2@gmail.com')
  .trim()
  .toLowerCase();

interface AsaasWebhookCacheEntry {
  event: string;
  status: string;
  paid: boolean;
  externalReference: string;
  receivedAt: string;
}

const asaasWebhookCache = new Map<string, AsaasWebhookCacheEntry>();
const ASAAS_CACHE_MAX_ENTRIES = 1000;

function recordAsaasWebhookStatus(paymentId: string, entry: AsaasWebhookCacheEntry): void {
  if (asaasWebhookCache.size >= ASAAS_CACHE_MAX_ENTRIES) {
    const oldest = asaasWebhookCache.keys().next().value;
    if (oldest) asaasWebhookCache.delete(oldest);
  }
  asaasWebhookCache.set(paymentId, entry);
}

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
    if (parsed.projectId && parsed.apiKey) {
      return {
        projectId: parsed.projectId,
        apiKey: parsed.apiKey,
        firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
      };
    }
    return null;
  } catch {
    return null;
  }
}

const FIREBASE_CONFIG = loadFirebaseAppletConfig();

// Per-bucket in-memory rate limiter with periodic stale-entry pruning (prevents unbounded growth)
interface RateBucketEntry {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucketEntry>();
const RATE_BUCKET_MAX_ENTRIES = 5000;

function pruneExpiredRateBuckets(now: number): void {
  if (rateBuckets.size < 200) return;
  for (const [k, entry] of rateBuckets.entries()) {
    if (now > entry.resetAt) {
      rateBuckets.delete(k);
    }
  }
  if (rateBuckets.size > RATE_BUCKET_MAX_ENTRIES) {
    const overflow = rateBuckets.size - RATE_BUCKET_MAX_ENTRIES;
    let removed = 0;
    for (const k of rateBuckets.keys()) {
      rateBuckets.delete(k);
      removed += 1;
      if (removed >= overflow) break;
    }
  }
}

function checkRateLimit(bucket: string, ip: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  pruneExpiredRateBuckets(now);
  const key = `${bucket}:${ip}`;
  const existing = rateBuckets.get(key);
  if (!existing || now > existing.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\0/g, '').trim().slice(0, maxLen);
}

/**
 * Strips CR, LF, quotes, and angle brackets to prevent SMTP/email header injection.
 */
function cleanHeaderString(value: unknown, maxLen: number): string {
  return cleanString(value, maxLen)
    .replace(/[\r\n"<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAllowedOrigins(): Set<string> {
  const set = new Set<string>([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
  ]);

  const rawList = [
    process.env.ALLOWED_ORIGINS || '',
    process.env.APP_URL || '',
    process.env.VITE_PUBLIC_APP_URL || '',
  ]
    .join(',')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const item of rawList) {
    try {
      const u = new URL(item);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        set.add(u.origin);
      }
    } catch {
      // Ignore invalid origin entries
    }
  }
  return set;
}

function sanitizeConfirmUrl(rawUrl: string, req: Request): string {
  if (!rawUrl) return '';
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    const allowedHosts = new Set<string>();
    for (const candidate of [process.env.VITE_PUBLIC_APP_URL, process.env.APP_URL]) {
      if (!candidate) continue;
      try {
        allowedHosts.add(new URL(candidate).host.toLowerCase());
      } catch {
        // Ignore invalid env URL
      }
    }
    const reqHost = (req.get('host') || '').trim().toLowerCase();
    if (reqHost && !reqHost.startsWith('localhost') && !reqHost.startsWith('127.0.0.1')) {
      allowedHosts.add(reqHost);
    }
    if (!IS_PROD && reqHost) {
      allowedHosts.add(reqHost);
    }

    // Never allow localhost phishing/broken URLs in production emails
    if (
      IS_PROD &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return '';
    }

    // Strictly enforce trusted host allowlist when configured or derivable from request
    if (allowedHosts.size > 0 && !allowedHosts.has(parsed.host.toLowerCase())) {
      return '';
    }

    // Only allow confirmation deep-link path (`/` with `confirm` query param)
    const confirmParam = parsed.searchParams.get('confirm') || '';
    if (!/^[a-zA-Z0-9_-]{4,128}$/.test(confirmParam)) {
      return '';
    }

    const safe = new URL('/', parsed.origin);
    safe.searchParams.set('confirm', confirmParam);
    const protocolParam = parsed.searchParams.get('protocol') || '';
    if (/^[A-Z0-9-]{4,24}$/.test(protocolParam)) {
      safe.searchParams.set('protocol', protocolParam);
    }
    return safe.toString();
  } catch {
    return '';
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

async function verifyFirebaseIdToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_CONFIG?.apiKey) return null;
  const authHeader = req.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.email) return null;
    return {
      uid: user.localId,
      email: user.email.trim().toLowerCase(),
      emailVerified: Boolean(user.emailVerified),
      idToken,
    };
  } catch {
    return null;
  }
}

async function verifyActiveStaffMember(verifiedUser: VerifiedFirebaseUser): Promise<boolean> {
  if (!verifiedUser.emailVerified) return false;
  if (verifiedUser.email === ADMIN_TOKEN_EMAIL) return true;
  if (!FIREBASE_CONFIG?.projectId) return false;

  const dbId = FIREBASE_CONFIG.firestoreDatabaseId || '(default)';
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CONFIG.projectId,
  )}/databases/${encodeURIComponent(dbId)}/documents/staffMembers/${encodeURIComponent(
    verifiedUser.uid,
  )}`;

  try {
    const resp = await fetch(docUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${verifiedUser.idToken}`,
      },
    });
    if (!resp.ok) return false;
    const doc = (await resp.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        role?: { stringValue?: string };
      };
    };
    const isActive = doc.fields?.active?.booleanValue === true;
    const role = doc.fields?.role?.stringValue || '';
    return isActive && (role === 'doctor' || role === 'admin');
  } catch {
    return false;
  }
}

async function sendEmailViaConfiguredProvider(params: {
  fromDisplayName: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ delivered: boolean; provider: 'smtp' | 'resend' | 'none'; code?: string }> {
  const safeFromName = cleanHeaderString(params.fromDisplayName, 80) || 'Barbershopstyle';
  const safeSubject = cleanHeaderString(params.subject, 180) || 'Barbershopstyle';

  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  if (smtpUser && smtpPass) {
    try {
      const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
      const smtpPort = Number(process.env.SMTP_PORT) || 465;
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      await transporter.sendMail({
        from: `"${safeFromName}" <${smtpUser}>`,
        to: params.to,
        ...(params.replyTo ? { replyTo: params.replyTo } : {}),
        subject: safeSubject,
        text: params.text,
        html: params.html,
      });
      return { delivered: true, provider: 'smtp' };
    } catch (err) {
      console.error(
        '[Barbershopstyle] SMTP delivery error:',
        err instanceof Error ? err.message : 'Unknown error',
      );
      return { delivered: false, provider: 'smtp', code: 'SMTP_DELIVERY_FAILED' };
    }
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const fromAddress = (
        process.env.RESEND_FROM || `${safeFromName} <onboarding@resend.dev>`
      ).trim();
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [params.to],
          ...(params.replyTo ? { reply_to: params.replyTo } : {}),
          subject: safeSubject,
          text: params.text,
          html: params.html,
        }),
      });
      if (res.ok) {
        return { delivered: true, provider: 'resend' };
      }
      console.error('[Barbershopstyle] Resend delivery HTTP error:', res.status);
      return { delivered: false, provider: 'resend', code: 'RESEND_DELIVERY_FAILED' };
    } catch (err) {
      console.error(
        '[Barbershopstyle] Resend delivery error:',
        err instanceof Error ? err.message : 'Unknown error',
      );
      return { delivered: false, provider: 'resend', code: 'RESEND_DELIVERY_FAILED' };
    }
  }

  return { delivered: false, provider: 'none', code: 'EMAIL_PROVIDER_NOT_CONFIGURED' };
}

interface TokenEmailPayload {
  requesterName: string;
  requesterEmail: string;
  purpose: 'access' | 'recovery';
  note: string;
  clinicName: string;
}

async function dispatchAdminEmail(payload: TokenEmailPayload) {
  const tipoLabel =
    payload.purpose === 'recovery'
      ? 'Restablecimiento de acceso (Token SHA-256)'
      : 'Acceso inicial de barbero / administrador (Token SHA-256)';

  const subject = `[Barbershopstyle] Solicitud de Token SHA-256 — ${payload.requesterEmail}`;
  const textBody = [
    `Nueva solicitud de Clave Token en ${payload.clinicName}`,
    '',
    `Tipo: ${tipoLabel}`,
    `Barbero / Staff: ${payload.requesterName}`,
    `Correo: ${payload.requesterEmail}`,
    payload.note ? `Detalle / Estación: ${payload.note}` : '',
    `Fecha: ${new Date().toLocaleString('es-ES')}`,
    '',
    'Ingresa al App Administrador (/admin) en Barbershopstyle para emitir la clave SHA-256 con un clic.',
  ]
    .filter(Boolean)
    .join('\n');

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
      <div style="background:#132B54;color:#ffffff;padding:20px 24px;border-bottom:4px solid #C82333;">
        <h2 style="margin:0;font-size:18px;">Barbershopstyle · Solicitud de Token SHA-256</h2>
      </div>
      <div style="padding:20px 24px;color:#0F1D3A;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">Se recibió una nueva solicitud de clave token para el equipo de barbería:</p>
        <table style="width:100%;border-collapse:collapse;margin:14px 0;">
          <tr><td style="padding:6px 0;color:#475569;width:140px;">Tipo:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(tipoLabel)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Barbero / Staff:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(payload.requesterName)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">Correo:</td><td style="padding:6px 0;font-family:monospace;">${escapeHtml(payload.requesterEmail)}</td></tr>
          ${payload.note ? `<tr><td style="padding:6px 0;color:#475569;">Detalle:</td><td style="padding:6px 0;">${escapeHtml(payload.note)}</td></tr>` : ''}
        </table>
        <p style="margin-bottom:0;color:#475569;font-size:12px;">Puedes emitir el token directamente desde el App Administrador aislado en <strong>/admin</strong>.</p>
      </div>
    </div>
  `;

  return sendEmailViaConfiguredProvider({
    fromDisplayName: 'Barbershopstyle',
    to: ADMIN_TOKEN_EMAIL,
    replyTo: payload.requesterEmail,
    subject,
    text: textBody,
    html: htmlBody,
  });
}

function buildReminderEmailContent(params: {
  patientName: string;
  professionalName: string;
  serviceName: string;
  totalPrice: string;
  deposit15: string;
  balance85: string;
  dateLabel: string;
  time: string;
  protocol: string;
  clinicName: string;
  customNote: string;
  confirmUrl: string;
  lang: 'pt-BR' | 'es-VE';
}): { subject: string; textBody: string; htmlBody: string } {
  const isPt = params.lang === 'pt-BR';
  const subject = isPt
    ? `[${params.clinicName}] Lembrete 1h antes · Confirme sua presença (${params.dateLabel} ${params.time})`
    : `[${params.clinicName}] Recordatorio 1h antes · Confirma tu asistencia (${params.dateLabel} ${params.time})`;

  const textBody = isPt
    ? [
        `Olá ${params.patientName},`,
        '',
        `Falta cerca de 1 hora para o seu atendimento na ${params.clinicName}:`,
        `• Serviço: ${params.serviceName}`,
        `• Barbeiro: ${params.professionalName}`,
        `• Data e horário: ${params.dateLabel} às ${params.time}`,
        `• Código: ${params.protocol}`,
        params.totalPrice ? `• Valor total: ${params.totalPrice}` : '',
        params.deposit15 ? `• Reserva de 15% (paga): ${params.deposit15}` : '',
        params.balance85 ? `• Saldo restante no local (85%): ${params.balance85}` : '',
        params.confirmUrl ? `\nConfirme sua presença com 1 clique:\n${params.confirmUrl}` : '',
        params.customNote ? `\nObservações:\n${params.customNote}` : '',
        '',
        'Atenção: o não comparecimento ao horário marcado implica a perda do valor de 15% pago pela reserva (agendamento abandonado).',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `Hola ${params.patientName},`,
        '',
        `Falta aproximadamente 1 hora para tu cita en ${params.clinicName}:`,
        `• Servicio: ${params.serviceName}`,
        `• Barbero: ${params.professionalName}`,
        `• Fecha y horario: ${params.dateLabel} a las ${params.time}`,
        `• Código: ${params.protocol}`,
        params.totalPrice ? `• Valor total: ${params.totalPrice}` : '',
        params.deposit15 ? `• Cuota de confirmación (15%): ${params.deposit15}` : '',
        params.balance85 ? `• Saldo restante en local (85%): ${params.balance85}` : '',
        params.confirmUrl ? `\nConfirma tu asistencia con 1 clic:\n${params.confirmUrl}` : '',
        params.customNote ? `\nNotas adicionales:\n${params.customNote}` : '',
        '',
        'Importante: la no comparecencia al horario marcado implica la pérdida del 15% abonado por la reserva (agendamiento abandonado).',
      ]
        .filter(Boolean)
        .join('\n');

  const ctaHtml = params.confirmUrl
    ? `<div style="margin:20px 0;text-align:center;">
         <a href="${escapeHtml(params.confirmUrl)}" style="display:inline-block;background:#C82333;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 24px;border-radius:10px;font-size:14px;">
           ${isPt ? 'Confirmar presença agora' : 'Confirmar asistencia ahora'}
         </a>
       </div>`
    : '';

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
      <div style="background:#132B54;color:#ffffff;padding:20px 24px;border-bottom:4px solid #C82333;">
        <h2 style="margin:0;font-size:18px;">${escapeHtml(params.clinicName)} · ${isPt ? 'Lembrete 1h Antes' : 'Recordatorio 1h Antes'}</h2>
      </div>
      <div style="padding:20px 24px;color:#0F1D3A;font-size:14px;line-height:1.6;">
        <p style="margin-top:0;">${isPt ? `Olá <strong>${escapeHtml(params.patientName)}</strong>, falta cerca de 1 hora para o seu horário na barbearia:` : `Hola <strong>${escapeHtml(params.patientName)}</strong>, falta aproximadamente 1 hora para tu cita en la barbería:`}</p>
        <table style="width:100%;border-collapse:collapse;margin:14px 0;">
          <tr><td style="padding:6px 0;color:#475569;width:165px;">${isPt ? 'Serviço:' : 'Servicio:'}</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(params.serviceName)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">${isPt ? 'Barbeiro:' : 'Barbero:'}</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(params.professionalName)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">${isPt ? 'Data e horário:' : 'Fecha y horario:'}</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(params.dateLabel)} · ${escapeHtml(params.time)}</td></tr>
          <tr><td style="padding:6px 0;color:#475569;">${isPt ? 'Código:' : 'Código:'}</td><td style="padding:6px 0;font-family:monospace;">${escapeHtml(params.protocol)}</td></tr>
          ${params.deposit15 ? `<tr><td style="padding:6px 0;color:#475569;">Reserva (15%):</td><td style="padding:6px 0;font-family:monospace;font-weight:bold;color:#C82333;">${escapeHtml(params.deposit15)}</td></tr>` : ''}
          ${params.balance85 ? `<tr><td style="padding:6px 0;color:#475569;">${isPt ? 'Restante no local (85%):' : 'Restante en local (85%):'}</td><td style="padding:6px 0;font-family:monospace;font-weight:bold;">${escapeHtml(params.balance85)}</td></tr>` : ''}
        </table>
        ${ctaHtml}
        ${params.customNote ? `<p style="padding:12px;background:#F6F8FC;border-radius:8px;color:#334155;font-size:13px;">${escapeHtml(params.customNote)}</p>` : ''}
        <div style="margin-top:14px;padding:12px;background:#FEF2F2;border:1px solid #FECACA;border-radius:8px;color:#991B1B;font-size:12px;">
          ${isPt ? '<strong>Atenção:</strong> confirme sua presença 1 hora antes. O não comparecimento ao horário marcado implica a <strong>perda do valor de 15% pago</strong> (agendamento abandonado).' : '<strong>Importante:</strong> confirma tu asistencia 1 hora antes. La no comparecencia implica la <strong>pérdida del 15% abonado</strong> (agendamiento abandonado).'}
        </div>
      </div>
    </div>
  `;

  return { subject, textBody, htmlBody };
}

export async function createApp(options?: { skipStatic?: boolean }): Promise<Express> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = parseAllowedOrigins();

  // Global security headers & CORS applied BEFORE all /api/* and static routes
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (IS_PROD) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const origin = req.get('origin');
    if (origin) {
      const sameHostOrigin = `${req.protocol}://${req.get('host')}`;
      if (origin === sameHostOrigin || allowedOrigins.has(origin) || !IS_PROD) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Cron-Secret, asaas-access-token',
        );
        res.setHeader('Access-Control-Max-Age', '600');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }

    next();
  });

  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    const asaas = getAsaasConfig();
    res.json({
      ok: true,
      emailConfigured: Boolean(
        (process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.RESEND_API_KEY,
      ),
      cronConfigured: Boolean((process.env.CRON_SECRET || '').trim()),
      asaasConfigured: asaas.env !== 'none',
      asaasEnv: asaas.env,
    });
  });

  app.post('/api/send-token-request', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('token-request', ip, 6, 10 * 60 * 1000)) {
      res.status(429).json({
        delivered: false,
        error: 'Demasiadas solicitudes recientes. Espera unos minutos e inténtalo nuevamente.',
      });
      return;
    }

    const requesterName = cleanHeaderString(req.body?.requesterName, 100);
    let requesterEmail = cleanHeaderString(req.body?.requesterEmail, 120).toLowerCase();
    const purpose = req.body?.purpose === 'access' ? 'access' : 'recovery';
    const note = cleanString(req.body?.note, 300);
    const clinicName = cleanHeaderString(req.body?.clinicName, 100) || 'Barbershopstyle';

    // If caller supplied a Firebase ID token, bind requesterEmail to the authenticated user
    const verifiedUser = await verifyFirebaseIdToken(req);
    if (verifiedUser) {
      requesterEmail = verifiedUser.email;
    }

    if (requesterName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)) {
      res.status(400).json({
        delivered: false,
        error: 'Ingresa un nombre y correo electrónico válidos.',
      });
      return;
    }

    const result = await dispatchAdminEmail({
      requesterName,
      requesterEmail,
      purpose,
      note,
      clinicName,
    });

    res.json({
      delivered: result.delivered,
      provider: result.provider,
      reason: result.delivered ? undefined : result.code,
    });
  });

  app.post('/api/send-appointment-reminder', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('appointment-reminder', ip, 20, 10 * 60 * 1000)) {
      res.status(429).json({
        delivered: false,
        error: 'Demasiados envíos recientes. Espera unos minutos e inténtalo nuevamente.',
      });
      return;
    }

    // Strict authentication: only verified active staff or Master Admin (or authorized cron) can send reminder emails
    const cronHeader = (req.get('x-cron-secret') || '').trim();
    const configuredCronSecret = (process.env.CRON_SECRET || '').trim();
    const isCronAuthorized =
      Boolean(configuredCronSecret) &&
      cronHeader.length > 0 &&
      cronHeader === configuredCronSecret;

    if (!isCronAuthorized) {
      const verifiedUser = await verifyFirebaseIdToken(req);
      if (!verifiedUser) {
        res.status(401).json({
          delivered: false,
          error: 'Autenticación requerida para enviar recordatorios.',
        });
        return;
      }
      const isStaff = await verifyActiveStaffMember(verifiedUser);
      if (!isStaff) {
        res.status(403).json({
          delivered: false,
          error: 'Permisos insuficientes. Solo operadores activos pueden enviar recordatorios.',
        });
        return;
      }
    }

    const patientName = cleanHeaderString(req.body?.patientName, 100);
    const patientEmail = cleanHeaderString(req.body?.patientEmail, 120).toLowerCase();
    const professionalName = cleanHeaderString(req.body?.professionalName, 100);
    const serviceName = cleanHeaderString(req.body?.serviceName, 100) || 'Servicio de barbería';
    const totalPrice = cleanHeaderString(req.body?.totalPrice, 24);
    const deposit15 = cleanHeaderString(req.body?.deposit15, 24);
    const balance85 = cleanHeaderString(req.body?.balance85, 24);
    const dateLabel = cleanHeaderString(req.body?.dateLabel, 40);
    const time = cleanHeaderString(req.body?.time, 20);
    const protocol = cleanHeaderString(req.body?.protocol, 30);
    const clinicName = cleanHeaderString(req.body?.clinicName, 100) || 'Barbershopstyle';
    const customNote = cleanString(req.body?.customNote, 400);
    const lang: 'pt-BR' | 'es-VE' = req.body?.lang === 'pt-BR' ? 'pt-BR' : 'es-VE';
    const isPt = lang === 'pt-BR';

    const confirmUrl = sanitizeConfirmUrl(cleanString(req.body?.confirmUrl, 400), req);

    if (patientName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)) {
      res.status(400).json({
        delivered: false,
        error: isPt
          ? 'O cliente não possui um e-mail válido cadastrado.'
          : 'El cliente no tiene un correo electrónico válido registrado.',
      });
      return;
    }

    const { subject, textBody, htmlBody } = buildReminderEmailContent({
      patientName,
      professionalName,
      serviceName,
      totalPrice,
      deposit15,
      balance85,
      dateLabel,
      time,
      protocol,
      clinicName,
      customNote,
      confirmUrl,
      lang,
    });

    const result = await sendEmailViaConfiguredProvider({
      fromDisplayName: clinicName,
      to: patientEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

    res.json({
      delivered: result.delivered,
      provider: result.provider,
      reason: result.delivered ? undefined : result.code,
    });
  });

  // Batch 1-hour reminder webhook for external schedulers (Cloud Scheduler / Render Cron / GitHub Actions)
  app.post('/api/cron/send-1h-reminders', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('cron-reminders', ip, 12, 10 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'Rate limit exceeded.' });
      return;
    }

    const configuredSecret = (process.env.CRON_SECRET || '').trim();
    const providedSecret = (req.get('x-cron-secret') || '').trim();
    if (!configuredSecret || providedSecret !== configuredSecret) {
      res.status(401).json({ ok: false, error: 'Unauthorized cron trigger.' });
      return;
    }

    const items = Array.isArray(req.body?.reminders) ? req.body.reminders.slice(0, 50) : [];
    const results: Array<{ appointmentId: string; delivered: boolean; provider: string }> = [];

    for (const raw of items) {
      const appointmentId = cleanHeaderString(raw?.appointmentId, 128);
      const patientName = cleanHeaderString(raw?.patientName, 100);
      const patientEmail = cleanHeaderString(raw?.patientEmail, 120).toLowerCase();
      if (!appointmentId || patientName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)) {
        continue;
      }

      const clinicName = cleanHeaderString(raw?.clinicName, 100) || 'Barbershopstyle';
      const lang: 'pt-BR' | 'es-VE' = raw?.lang === 'pt-BR' ? 'pt-BR' : 'es-VE';
      const confirmUrl = sanitizeConfirmUrl(cleanString(raw?.confirmUrl, 400), req);
      const { subject, textBody, htmlBody } = buildReminderEmailContent({
        patientName,
        professionalName: cleanHeaderString(raw?.professionalName, 100),
        serviceName: cleanHeaderString(raw?.serviceName, 100) || 'Servicio de barbería',
        totalPrice: cleanHeaderString(raw?.totalPrice, 24),
        deposit15: cleanHeaderString(raw?.deposit15, 24),
        balance85: cleanHeaderString(raw?.balance85, 24),
        dateLabel: cleanHeaderString(raw?.dateLabel, 40),
        time: cleanHeaderString(raw?.time, 20),
        protocol: cleanHeaderString(raw?.protocol, 30),
        clinicName,
        customNote: cleanString(raw?.customNote, 400),
        confirmUrl,
        lang,
      });

      const sent = await sendEmailViaConfiguredProvider({
        fromDisplayName: clinicName,
        to: patientEmail,
        subject,
        text: textBody,
        html: htmlBody,
      });
      results.push({ appointmentId, delivered: sent.delivered, provider: sent.provider });
    }

    res.json({
      ok: true,
      processed: results.length,
      deliveredCount: results.filter((r) => r.delivered).length,
      results,
    });
  });

  // Asaas PIX 15% Deposit Billing (Brasil / BRL) — Authenticated client endpoint
  app.post('/api/payments/asaas/create-deposit', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('asaas-create', ip, 10, 10 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: 'Muitas tentativas recentes. Aguarde alguns minutos e tente novamente.',
      });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(req);
    if (!verifiedUser) {
      res.status(401).json({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária para gerar cobrança PIX no Asaas.',
      });
      return;
    }

    const appointmentId = cleanHeaderString(req.body?.appointmentId, 128);
    const protocol = cleanHeaderString(req.body?.protocol, 32);
    const shopName = cleanHeaderString(req.body?.shopName, 100) || 'Barbershopstyle';
    const serviceName = cleanHeaderString(req.body?.serviceName, 100) || 'Serviço de Barbearia';
    const customerName = cleanHeaderString(req.body?.customerName, 100);
    const customerPhone = cleanHeaderString(req.body?.customerPhone, 24);
    const customerCpfCnpj = cleanString(req.body?.customerCpfCnpj, 24);
    const deposit15Brl = Number(req.body?.deposit15Brl);
    const dueDate = cleanHeaderString(req.body?.dueDate, 10);

    if (!appointmentId || !protocol || customerName.length < 2 || !Number.isFinite(deposit15Brl)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_PAYLOAD',
        error: 'Dados incompletos para gerar a cobrança PIX de 15%.',
      });
      return;
    }

    const result = await createAsaasPixDeposit({
      appointmentId,
      protocol,
      shopName,
      serviceName,
      customerName,
      customerEmail: verifiedUser.email,
      customerPhone,
      customerCpfCnpj,
      deposit15Brl,
      dueDate,
    });

    if (!result.ok) {
      const status =
        result.code === 'ASAAS_NOT_CONFIGURED'
          ? 503
          : result.code === 'ASAAS_MIN_VALUE' ||
              result.code === 'ASAAS_CPF_REQUIRED' ||
              result.code === 'ASAAS_INVALID_CPF'
            ? 400
            : 502;
      res.status(status).json(result);
      return;
    }

    res.json(result);
  });

  // Asaas PIX Payment Status Check — Authenticated endpoint
  app.get('/api/payments/asaas/status/:paymentId', async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit('asaas-status', ip, 30, 10 * 60 * 1000)) {
      res.status(429).json({ ok: false, code: 'RATE_LIMITED' });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, code: 'UNAUTHORIZED' });
      return;
    }

    const rawParam = req.params.paymentId;
    const paymentId = cleanHeaderString(Array.isArray(rawParam) ? rawParam[0] : rawParam, 64);
    const cached = asaasWebhookCache.get(paymentId);
    if (cached && cached.paid) {
      res.json({
        ok: true,
        paymentId,
        status: cached.status,
        paid: true,
        externalReference: cached.externalReference,
        source: 'webhook-cache',
      });
      return;
    }

    const live = await fetchAsaasPaymentStatus(paymentId);
    res.status(live.ok ? 200 : 400).json(live);
  });

  // Asaas Webhook Receiver — Strictly verified via timing-safe asaas-access-token header
  app.post('/api/webhooks/asaas', (req: Request, res: Response) => {
    const token = (req.get('asaas-access-token') || '').trim();
    if (!verifyAsaasWebhookToken(token)) {
      res.status(401).json({ received: false, error: 'Invalid Asaas webhook token.' });
      return;
    }

    const event = cleanHeaderString(req.body?.event, 64);
    const payment = req.body?.payment || {};
    const paymentId = cleanHeaderString(payment?.id, 64);
    const paymentStatus = cleanHeaderString(payment?.status, 32) || event;
    const externalReference = cleanHeaderString(payment?.externalReference, 128);

    if (!event || !paymentId) {
      res.status(400).json({ received: false, error: 'Missing event or payment id.' });
      return;
    }

    const paid =
      event === 'PAYMENT_RECEIVED' ||
      event === 'PAYMENT_CONFIRMED' ||
      paymentStatus === 'RECEIVED' ||
      paymentStatus === 'CONFIRMED';

    recordAsaasWebhookStatus(paymentId, {
      event,
      status: paymentStatus,
      paid,
      externalReference,
      receivedAt: new Date().toISOString(),
    });

    res.json({
      received: true,
      event,
      paymentId,
      externalReference,
      paid,
    });
  });

  if (!options?.skipStatic) {
    if (!IS_PROD) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '365d',
          immutable: true,
        }),
      );
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.sendFile(indexFile);
        } else {
          res.status(404).send('Not found');
        }
      });
    }
  }

  return app;
}

async function startServer() {
  const app = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Barbershopstyle server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectEntry =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectEntry) {
  void startServer();
}
