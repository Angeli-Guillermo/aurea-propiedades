/**
 * Recibe los leads del formulario de tasación (ValuationForm.tsx) y los manda
 * por email vía Resend.
 *
 * Reemplaza a Netlify Forms (lib/netlifyForms.ts): ese mecanismo dependía de
 * que Netlify sirviera el sitio y parseara un <form> estático en index.html —
 * desde la migración a Vercel, el POST a "/" que hacía devolvía 405 siempre,
 * así que el 100% de los envíos fallaban en silencio para el usuario (veía
 * el mensaje de error, pero nadie del lado de CINI se enteraba de que había
 * un lead esperando). Ver auditoría 02-sep-2026.
 *
 * Función serverless "plana" (sin @vercel/node) — Vercel detecta cualquier
 * archivo bajo /api como función Node y parsea el body JSON solo si el
 * Content-Type es application/json, que es lo que manda leads.ts del front.
 */

// Runtime Edge explícito: usa la firma Request/Response estándar de fetch.
// El runtime Node "clásico" de Vercel espera (req, res) al estilo Express, y
// mezclar las dos convenciones es un error común en proyectos que no son
// Next.js (donde Next decide esto por vos).
export const config = { runtime: 'edge' };

interface LeadRequestBody {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  intent?: unknown;
  location?: unknown;
  message?: unknown;
  consent?: unknown;
  source?: unknown;
  propertyId?: unknown;
  propertyTitle?: unknown;
  propertyNeighborhood?: unknown;
  propertyUrl?: unknown;
  submittedAt?: unknown;
}

const INTENT_LABELS: Record<string, string> = {
  vender: 'Quiero vender',
  valorar: 'Quiero una tasación',
  comprar: 'Busco comprar',
  visita: 'Pedido de visita',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
  }

  // Auditoría adversarial 25-sep-2026 (Codex, P1): sin esto, cualquier script
  // (no solo un browser en el sitio) podía pegarle directo a este endpoint
  // sin límite, gastando cuota de Resend y saturando la casilla receptora.
  // Un rate-limit real (por IP/email) necesitaría un store durable (Upstash
  // Redis u otro) -- no existe hoy en este proyecto, así que esto es una
  // mitigación de costo cero: exige que el POST venga del propio sitio, lo
  // que corta el vector de abuso más común (bots pegándole directo a la
  // URL de la función) sin bloquear el formulario real.
  // Auditoría Codex 26-sep-2026: la regex original solo aceptaba
  // cini.com.ar y bloqueaba cualquier preview de Vercel (*.vercel.app) sin
  // querer -- se amplía para no romper el testing de deploys de preview.
  // Sigue siendo una mitigación de costo cero, no un rate-limit real: un
  // atacante que fuerza el header Origin la elude igual (documentado desde
  // el commit original).
  const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? '';
  if (!/^https:\/\/([a-z0-9-]+\.)*?(cini\.com\.ar|vercel\.app)(\/|$)/i.test(origin)) {
    return new Response(JSON.stringify({ error: 'Origen no permitido' }), { status: 403 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const notifyEmail = process.env.LEADS_NOTIFY_EMAIL;
  if (!apiKey || !notifyEmail) {
    console.error('[api/leads] Falta RESEND_API_KEY o LEADS_NOTIFY_EMAIL en las env vars de Vercel');
    return new Response(JSON.stringify({ error: 'Servidor no configurado' }), { status: 500 });
  }

  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Body inválido' }), { status: 400 });
  }
  // Auditoría Codex 26-sep-2026: `req.json()` resuelve a `null` para el JSON
  // literal "null" (no tira excepción) -- sin este chequeo, body.name más
  // abajo explotaba con un TypeError sin capturar, devolviendo un 500 crudo
  // en vez de un 400 limpio.
  if (typeof parsed !== 'object' || parsed === null) {
    return new Response(JSON.stringify({ error: 'Body inválido' }), { status: 400 });
  }
  const body = parsed as LeadRequestBody;

  const name = asString(body.name);
  const email = asString(body.email);
  const phone = asString(body.phone);
  const intentRaw = asString(body.intent);
  const location = asString(body.location);
  const message = asString(body.message);
  const isNewsletter = intentRaw === 'newsletter';
  // Pedido de visita desde una ficha (auditoría 13-dic-2026): no trae zona,
  // trae el inmueble. Se valida y se arma el mail aparte de la tasación.
  const isVisit = intentRaw === 'visita';
  const propertyId = asString(body.propertyId);
  const propertyTitle = asString(body.propertyTitle);
  const propertyNeighborhood = asString(body.propertyNeighborhood);
  const propertyUrlRaw = asString(body.propertyUrl);
  // Sólo links al propio sitio: el mail interno no debe llevar URLs arbitrarias.
  const propertyUrl = /^https:\/\/cini\.com\.ar\/propiedades\/[a-z0-9-]+\/$/i.test(propertyUrlRaw)
    ? propertyUrlRaw
    : '';

  // Validación mínima defensiva: el formulario real ya valida con Zod/regex
  // del lado del cliente (ValuationForm o NewsletterSignup), esto es solo
  // para no mandar un mail vacío si alguien pega un POST directo. El
  // newsletter manda un payload mucho más chico (solo email) que el
  // formulario de tasación — no exigirle los mismos campos.
  if (
    !email ||
    (!isNewsletter && (!name || !phone)) ||
    (isVisit ? !propertyId || !propertyTitle : !isNewsletter && !location)
  ) {
    return new Response(JSON.stringify({ error: 'Faltan campos obligatorios' }), { status: 400 });
  }

  // Auditoría Codex 26-sep-2026: INTENT_LABELS es un objeto plano -- con
  // intentRaw='constructor' (u otra prop heredada de Object.prototype),
  // INTENT_LABELS[intentRaw] devolvía la función heredada en vez de
  // undefined, y escapeHtml() más abajo explotaba al llamarle .replace().
  // Object.hasOwn exige que sea una propiedad propia del objeto.
  const intentLabel = isNewsletter
    ? 'Alta newsletter'
    : (Object.hasOwn(INTENT_LABELS, intentRaw) ? INTENT_LABELS[intentRaw] : intentRaw) || '(no especificado)';

  const sentAt = new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

  const html = isVisit
    ? `
      <h2>Pedido de visita — Consultora Internacional</h2>
      <p><strong>Propiedad:</strong> ${escapeHtml(propertyTitle)}${propertyNeighborhood ? ` (${escapeHtml(propertyNeighborhood)})` : ''}</p>
      <p><strong>Código:</strong> ${escapeHtml(propertyId)}</p>
      ${propertyUrl ? `<p><strong>Ficha:</strong> <a href="${escapeHtml(propertyUrl)}">${escapeHtml(propertyUrl)}</a></p>` : ''}
      <p><strong>Nombre:</strong> ${escapeHtml(name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      <p><strong>Teléfono:</strong> ${escapeHtml(phone)}</p>
      ${message ? `<p><strong>Días y horarios:</strong> ${escapeHtml(message)}</p>` : ''}
      <hr />
      <p style="color:#888;font-size:12px">Enviado desde cini.com.ar el ${sentAt}</p>
    `
    : isNewsletter
    ? `
      <h2>Nueva alta de newsletter — Consultora Internacional</h2>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      <hr />
      <p style="color:#888;font-size:12px">Enviado desde cini.com.ar el ${new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}</p>
    `
    : `
      <h2>Nuevo lead — Consultora Internacional</h2>
      <p><strong>Intención:</strong> ${escapeHtml(intentLabel)}</p>
      <p><strong>Nombre:</strong> ${escapeHtml(name)}</p>
      <p><strong>Email:</strong> ${escapeHtml(email)}</p>
      <p><strong>Teléfono:</strong> ${escapeHtml(phone)}</p>
      <p><strong>Zona/dirección:</strong> ${escapeHtml(location)}</p>
      ${message ? `<p><strong>Mensaje:</strong> ${escapeHtml(message)}</p>` : ''}
      <hr />
      <p style="color:#888;font-size:12px">Enviado desde cini.com.ar el ${new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })}</p>
    `;

  const resendRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: 'Consultora Internacional <notificaciones@cini.com.ar>',
      to: [notifyEmail],
      reply_to: email,
      subject: isVisit
        ? `Pedido de visita: ${propertyTitle} (${propertyId}) — ${name}`
        : isNewsletter
          ? `Nueva alta de newsletter — ${email}`
          : `Nuevo lead: ${intentLabel} — ${name}`,
      html,
    }),
  });

  if (!resendRes.ok) {
    const errText = await resendRes.text().catch(() => '');
    console.error('[api/leads] Resend devolvió error:', resendRes.status, errText);
    // Respaldo: si el mail no sale, el lead queda en los logs de Vercel para
    // poder recuperarlo a mano (el usuario además ve la opción de mandarlo
    // por WhatsApp o mail desde el formulario).
    console.error(
      '[api/leads] Lead no entregado:',
      JSON.stringify({ intent: intentRaw, name, email, phone, location, message, propertyId, propertyTitle, sentAt }),
    );
    return new Response(JSON.stringify({ error: 'No se pudo enviar el email' }), { status: 502 });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
