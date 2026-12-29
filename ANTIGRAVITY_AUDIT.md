# Barbershopstyle — Solicitud de Auditoría Técnica y Plan de Evolución (Antigravity)

> **Instrucción para Antigravity:** Lee este documento completo y audita el repositorio antes de modificar cualquier archivo. Presenta primero un diagnóstico estructurado por severidad (**Crítico / Alto / Medio / Mejora**) y, una vez aprobado, ejecuta los cambios por etapas verificando `npm run lint` y `npm run build` en cada paso.

---

## 1. Resumen del Proyecto
**Barbershopstyle** es un SaaS comercial bilingüe (**Português BR en Reais `R$`** y **Español VE en Dólares `$`**) de agendamiento, control de reservas y gestión financiera para barberías, con identidad visual oficial de barbería (Azul Marino `#132B54`, Rojo `#C82333` y Blanco `#FFFFFF` / `#F6F8FC`).

### Stack Técnico Actual
- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + `lucide-react`
- **Backend / Dev & Prod Server:** Express (`server.ts`) con entrega opcional de correos vía Nodemailer (SMTP) o Resend (`/api/send-token-request`, `/api/send-appointment-reminder`)
- **Base de Datos y Autenticación:** Firebase Auth (Google + E-mail/Contraseña) y Cloud Firestore (`firestore.rules`, `firebase-blueprint.json`)
- **Exportaciones Nativas (Dynamic Import / Code-Splitting):**
  - Excel estilizado (`.xlsx`) con `exceljs` (`src/utils/excelExport.ts`)
  - Comprobantes PDF reales descargables con `jspdf` (`src/components/ClinicalDocumentModal.tsx`)

---

## 2. Reglas de Arquitectura y Seguridad Inegociables (NO ROMPER)

1. **Separación Estricta de 3 Áreas (`src/App.tsx`):**
   - **Portal de Clientes (`/`):** `src/components/PatientPortal.tsx` — reserva de servicios, adherencia a barbería, pago de confirmación 15% vía PIX, confirmación de asistencia 1h antes y descarga de comprobante PDF.
   - **Área del Operador / Barbero (`/#operador`, `/#barbero`, `/#medico`):** `src/components/ProfessionalLogin.tsx` + `src/components/ProfessionalDashboard.tsx` — acceso mediante cuenta verificada + **Token SHA-256** emitido por el ADM.
     - **PROHIBIDO:** Nunca mostrar emisión de tokens, hashes SHA-256, aprobación/revocación de staff ni accesos Master dentro de `ProfessionalDashboard.tsx`.
   - **App Administrador Aislado (`/admin`, `/#admin` y build standalone `VITE_ADMIN_APP=true`):** `src/components/AdminApp.tsx` (cargado vía `React.lazy`) — bloquea inmediatamente cualquier cuenta que no sea el correo Master verificado (`beisander2@gmail.com`) sin cargar datos administrativos. Gestiona buzón de solicitudes en tiempo real, emisión/revocación de tokens SHA-256 con `expiresAt` y `singleUse`, equipo, barberos y configuración global.
2. **Base de Producción 100% Limpia:**
   - Cero tokens/claves fijas en el frontend.
   - Cero secretos en el repositorio (solo variables de entorno en `.env`, documentadas en `.env.example`).
   - Datos de ejemplo estrictamente detrás de `VITE_DEMO_MODE=true`.
3. **Reglas de Negocio de Barbería (Preservar íntegramente):**
   - Intervalos de **30 minutos** (`09:00`–`20:00`) con bloqueo de horarios ocupados.
   - **Combos** bloquean automáticamente **2 intervalos consecutivos de 30 minutos**.
   - **Sistema 15% / 85%:** cuota de confirmación del 15% (`Pendiente de pago (15%)` → `Confirmada` tras validación del barbero) y 85% restante en local.
   - **Política de inasistencia (No-Show):** recordatorio **1 hora antes** con confirmación del cliente; la no comparecencia retiene el 15% y se contabiliza como **Valor pago de agendamiento abandonado** en `RevenueControlTab.tsx` y en el Excel.
   - **Multi-región independiente:** detección automática por ubicación (BR → PT-BR/`R$` o VE → ES-VE/`$`) con tablas de precios independientes editables por el responsable.
   - **Multi-barbería:** soporte a múltiples barberías con adherencia explícita del cliente, clave PIX por barbería y selector de barbero condicional (si la barbería solo tiene 1 barbero, no muestra selector innecesario).

---

## 3. Mapa de Archivos Clave a Auditar

| Capa | Archivo(s) | Qué revisar |
| :--- | :--- | :--- |
| Enrutamiento y aislamiento | `src/App.tsx`, `src/components/AdminApp.tsx` | Aislamiento real del bundle `/admin`, protección contra acceso no autorizado, compatibilidad con `VITE_ADMIN_APP=true` y deep links. |
| Acceso Operador | `src/components/ProfessionalLogin.tsx` | Flujo E-mail/Contraseña + Google, validación SHA-256, expiración y uso único sin fugas de información. |
| Operación Barbería | `src/components/ProfessionalDashboard.tsx`, `src/components/RevenueControlTab.tsx`, `src/components/AgendaActionModals.tsx` | Ausencia total de controles ADM, exactitud financiera (Diario/Semanal/Mensual + Abandonados), bloqueo de 2 slots en combos, modularización. |
| Portal de Clientes | `src/components/PatientPortal.tsx`, `src/components/PatientAuthModal.tsx`, `src/components/ClinicalDocumentModal.tsx` | UX móvil/desktop, adherencia multi-barbería, confirmación 1h, copia de PIX y descarga PDF en Desktop/Android WebView. |
| Datos y Servicios | `src/services/clinicService.ts`, `src/types/clinic.ts`, `src/data/defaults.ts` | Transacciones atómicas de slots (1 y 2 bloques), manejo de errores, limpieza de campos legados. |
| Utilidades y Export | `src/utils/crypto.ts`, `src/utils/excelExport.ts`, `src/utils/i18n.ts` | Normalización WhatsApp E.164 (`+55`/`+58`), protección contra formula injection (`= + - @`), redondeos 15%/85%, paridad PT-BR/ES-VE. |
| Backend y Seguridad | `server.ts`, `firestore.rules`, `firestore.rules.test.ts`, `firebase-blueprint.json`, `security_spec.md` | Rate limiting, validación de payload, XSS/HTML escaping en correos, reglas restrictivas en Firestore y pruebas de reglas. |

---

## 4. Alcance de la Auditoría Solicitada

Por favor audita y propón correcciones/mejoras en estas 6 áreas:

### A. Seguridad y Firestore Rules
- Auditar `firestore.rules` frente a `src/services/clinicService.ts` para verificar que no existan brechas de escalada de privilegios, lectura indebida entre usuarios/barberías o bypass de expiración/uso único de tokens SHA-256.
- Revisar `server.ts`: headers de seguridad, CORS, límites de payload, rate limiting persistente o reforzado, sanitización de entradas y manejo de errores sin exponer detalles internos.
- Revisar dependencias (`package.json` / `bun.lock`) por vulnerabilidades conocidas (especialmente `exceljs`, `jspdf`, `express`, `nodemailer`).

### B. Evolución Multi-Tenant Real (Separación por Barbería)
- Actualmente la separación de barberías utiliza metadatos en los perfiles de profesionales y citas. Evaluar e implementar un aislamiento nativo por `shopId` (colección `shops/{shopId}`) con:
  - Configuración independiente por barbería (nombre, dirección, horarios, clave PIX, moneda y precios BR/VE).
  - Aislamiento estricto en consultas y en `firestore.rules` para que cada barbería vea únicamente sus barberos, citas e ingresos.

### C. Empaquetado Móvil Dual (Capacitor — Android APK)
- Auditar compatibilidad con WebView Android y preparar configuración para compilar **2 APKs independientes** desde el mismo repositorio:
  1. **Barbershopstyle App** (Clientes + Operadores) — `com.barbershopstyle.app`
  2. **Barbershopstyle Admin** (Standalone con `VITE_ADMIN_APP=true`) — `com.barbershopstyle.admin`
- Detectar plataforma nativa (`Capacitor.isNativePlatform()`) para priorizar **E-mail y Contraseña** (evitando bloqueos de popup OAuth), asegurar descarga/compartición real de PDF/Excel en Android y respetar `safe-area-inset`.

### D. Automatización del Recordatorio 1 Hora Antes
- Evaluar mecanismo confiable para notificar automáticamente al cliente **1 hora antes** de su cita confirmada (ej. Cloud Function programada / Push FCM / correo / acción rápida WhatsApp) con enlace o acción directa de confirmación de asistencia.

### E. Refactorización, Rendimiento y Calidad de Código
- Descomponer componentes extensos (`PatientPortal.tsx` y `ProfessionalDashboard.tsx`) en módulos más pequeños y mantenibles sin alterar funcionalidades ni textos bilingües.
- Auditar bundle de producción (`vite.config.ts`), verificar code-splitting (`AdminApp`, `exceljs`, `jspdf`), accesibilidad móvil (tap targets >= 44px) y ausencia de fugas de suscripciones `onSnapshot`.

### F. Pruebas Automatizadas
- Actualizar/ampliar pruebas para:
  - `firestore.rules.test.ts` (aislamiento de roles, tokens expirados, tokens de uso único, protección de colecciones administrativas).
  - Pruebas unitarias para cálculo `15% / 85%`, bloqueo consecutivo de 2 slots en combos, normalización E.164 de WhatsApp y sanitización anti-fórmulas de Excel.

---

## 5. Criterios de Aceptación (Verificación Obligatoria)
Antes de dar por finalizada cualquier intervención, verificar y reportar:
1. `npm run lint` (0 errores TypeScript / ESLint).
2. `npx eslint firestore.rules` (0 errores).
3. `npm run build` en modo estándar y `VITE_ADMIN_APP=true npm run build` (ambos compilando con chunks separados para `AdminApp`, `exceljs` y `jspdf`).
4. Verificación de que **no existan secretos, tokens fijos ni datos ficticios** fuera de `.env` o `VITE_DEMO_MODE=true`.
5. Resumen claro de hallazgos, cambios realizados y pasos pendientes de despliegue.
