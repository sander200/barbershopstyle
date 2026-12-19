import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_TOKEN_EMAIL = (process.env.ADMIN_TOKEN_EMAIL || 'beisander2@gmail.com').trim();

// Simple in-memory rate limiter for /api/send-token-request (max 8 requests per 10 min per IP)
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const existing = rateBucket.get(ip);
  if (!existing || now > existing.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (existing.count >= 8) {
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
  return value.trim().slice(0, maxLen);
}

interface TokenEmailPayload {
  requesterName: string;
  requesterEmail: string;
  purpose: 'access' | 'recovery';
  note: string;
  clinicName: string;
}

async function dispatchAdminEmail(
  payload: TokenEmailPayload,
): Promise<{ delivered: boolean; provider: 'smtp' | 'resend' | 'none'; detail?: string }> {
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
        from: `"Barbershopstyle" <${smtpUser}>`,
        to: ADMIN_TOKEN_EMAIL,
        replyTo: payload.requesterEmail,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return { delivered: true, provider: 'smtp' };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'SMTP error';
      return { delivered: false, provider: 'smtp', detail };
    }
  }

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const fromAddress = (
        process.env.RESEND_FROM || 'Barbershopstyle <onboarding@resend.dev>'
      ).trim();
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [ADMIN_TOKEN_EMAIL],
          reply_to: payload.requesterEmail,
          subject,
          text: textBody,
          html: htmlBody,
        }),
      });
      if (res.ok) {
        return { delivered: true, provider: 'resend' };
      }
      const errText = await res.text().catch(() => '');
      return { delivered: false, provider: 'resend', detail: errText.slice(0, 200) };
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Resend error';
      return { delivered: false, provider: 'resend', detail };
    }
  }

  return { delivered: false, provider: 'none', detail: 'EMAIL_PROVIDER_NOT_CONFIGURED' };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      emailConfigured: Boolean(
        (process.env.SMTP_USER && process.env.SMTP_PASS) || process.env.RESEND_API_KEY,
      ),
    });
  });

  app.post('/api/send-token-request', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({
        delivered: false,
        error: 'Demasiadas solicitudes recientes. Espera unos minutos e inténtalo nuevamente.',
      });
      return;
    }

    const requesterName = cleanString(req.body?.requesterName, 100);
    const requesterEmail = cleanString(req.body?.requesterEmail, 120).toLowerCase();
    const purpose = req.body?.purpose === 'access' ? 'access' : 'recovery';
    const note = cleanString(req.body?.note, 300);
    const clinicName = cleanString(req.body?.clinicName, 100) || 'Barbershopstyle';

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
      targetAdminEmail: ADMIN_TOKEN_EMAIL,
      reason: result.delivered ? undefined : result.detail,
    });
  });

  app.post('/api/send-appointment-reminder', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(ip)) {
      res.status(429).json({
        delivered: false,
        error: 'Demasiados envíos recientes. Espera unos minutos e inténtalo nuevamente.',
      });
      return;
    }

    const patientName = cleanString(req.body?.patientName, 100);
    const patientEmail = cleanString(req.body?.patientEmail, 120).toLowerCase();
    const professionalName = cleanString(req.body?.professionalName, 100);
    const serviceName = cleanString(req.body?.serviceName, 100) || 'Servicio de barbería';
    const totalPrice = cleanString(req.body?.totalPrice, 24);
    const deposit15 = cleanString(req.body?.deposit15, 24);
    const balance85 = cleanString(req.body?.balance85, 24);
    const dateLabel = cleanString(req.body?.dateLabel, 40);
    const time = cleanString(req.body?.time, 10);
    const protocol = cleanString(req.body?.protocol, 30);
    const clinicName = cleanString(req.body?.clinicName, 100) || 'Barbershopstyle';
    const customNote = cleanString(req.body?.customNote, 400);

    if (patientName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patientEmail)) {
      res.status(400).json({
        delivered: false,
        error: 'El cliente no tiene un correo electrónico válido registrado.',
      });
      return;
    }

    const subject = `[${clinicName}] Recordatorio de reserva · ${dateLabel} ${time}`;
    const textBody = [
      `Hola ${patientName},`,
      '',
      `Te recordamos tu cita en ${clinicName}:`,
      `• Servicio: ${serviceName}`,
      `• Barbero: ${professionalName}`,
      `• Fecha y horario: ${dateLabel} a las ${time}`,
      `• Código: ${protocol}`,
      totalPrice ? `• Valor total: ${totalPrice}` : '',
      deposit15 ? `• Cuota de confirmación (15%): ${deposit15}` : '',
      balance85 ? `• Saldo restante en local (85%): ${balance85}` : '',
      customNote ? `\nNotas adicionales:\n${customNote}` : '',
      '',
      '¡Te esperamos 5 minutos antes en la barbería!',
    ]
      .filter(Boolean)
      .join('\n');

    const htmlBody = `
      <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
        <div style="background:#132B54;color:#ffffff;padding:20px 24px;border-bottom:4px solid #C82333;">
          <h2 style="margin:0;font-size:18px;">${escapeHtml(clinicName)} · Recordatorio de Reserva</h2>
        </div>
        <div style="padding:20px 24px;color:#0F1D3A;font-size:14px;line-height:1.6;">
          <p style="margin-top:0;">Hola <strong>${escapeHtml(patientName)}</strong>, te recordamos tu próxima cita en barbería:</p>
          <table style="width:100%;border-collapse:collapse;margin:14px 0;">
            <tr><td style="padding:6px 0;color:#475569;width:150px;">Servicio:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(serviceName)}</td></tr>
            <tr><td style="padding:6px 0;color:#475569;">Barbero:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(professionalName)}</td></tr>
            <tr><td style="padding:6px 0;color:#475569;">Fecha y horario:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(dateLabel)} · ${escapeHtml(time)}</td></tr>
            <tr><td style="padding:6px 0;color:#475569;">Código:</td><td style="padding:6px 0;font-family:monospace;">${escapeHtml(protocol)}</td></tr>
            ${deposit15 ? `<tr><td style="padding:6px 0;color:#475569;">Reserva (15%):</td><td style="padding:6px 0;font-family:monospace;font-weight:bold;color:#C82333;">${escapeHtml(deposit15)}</td></tr>` : ''}
            ${balance85 ? `<tr><td style="padding:6px 0;color:#475569;">Restante en local (85%):</td><td style="padding:6px 0;font-family:monospace;font-weight:bold;">${escapeHtml(balance85)}</td></tr>` : ''}
          </table>
          ${customNote ? `<p style="padding:12px;background:#F6F8FC;border-radius:8px;color:#334155;font-size:13px;">${escapeHtml(customNote)}</p>` : ''}
          <p style="margin-bottom:0;color:#64748B;font-size:12px;">Confirma tu asistencia 1 hora antes. La no comparecencia implica la pérdida del 15% abonado.</p>
        </div>
      </div>
    `;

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
          from: `"${clinicName}" <${smtpUser}>`,
          to: patientEmail,
          subject,
          text: textBody,
          html: htmlBody,
        });
        res.json({ delivered: true, provider: 'smtp' });
        return;
      } catch (err) {
        res.json({
          delivered: false,
          provider: 'smtp',
          reason: err instanceof Error ? err.message : 'SMTP error',
        });
        return;
      }
    }

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) {
      try {
        const fromAddress = (
          process.env.RESEND_FROM || `${clinicName} <onboarding@resend.dev>`
        ).trim();
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [patientEmail],
            subject,
            text: textBody,
            html: htmlBody,
          }),
        });
        if (response.ok) {
          res.json({ delivered: true, provider: 'resend' });
          return;
        }
        const errText = await response.text().catch(() => '');
        res.json({ delivered: false, provider: 'resend', reason: errText.slice(0, 200) });
        return;
      } catch (err) {
        res.json({
          delivered: false,
          provider: 'resend',
          reason: err instanceof Error ? err.message : 'Resend error',
        });
        return;
      }
    }

    res.json({
      delivered: false,
      provider: 'none',
      reason: 'EMAIL_PROVIDER_NOT_CONFIGURED',
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Barbershopstyle server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
