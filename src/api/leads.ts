import { z } from 'zod';

/**
 * Formulario de contacto / valoración.
 *
 * El esquema vive junto al cliente HTTP porque describe exactamente
 * el payload que viaja al backend: una sola definición para validar
 * en el formulario y para tipar el POST.
 */

export const LEAD_INTENTS = ['vender', 'valorar', 'comprar'] as const;
export type LeadIntent = (typeof LEAD_INTENTS)[number];

export const LEAD_INTENT_LABELS: Record<LeadIntent, string> = {
  vender: 'Quiero vender',
  valorar: 'Quiero una tasación',
  comprar: 'Busco comprar',
};

/**
 * Teléfono argentino flexible: acepta +54 9 11…, 011…, 15…, números locales
 * de 8 dígitos y cualquier mezcla de espacios, guiones, puntos o paréntesis.
 * Se valida contando dígitos, no la forma: lo importante es poder llamar.
 */
export function phoneDigits(value: string): string {
  return value.replace(/[\s().\-/]/g, '');
}

export function isValidPhone(value: string): boolean {
  return /^\+?\d{8,15}$/.test(phoneDigits(value.trim()));
}

export const PHONE_PLACEHOLDER = '+54 9 11 2345 6789';

const phoneField = z
  .string()
  .trim()
  .refine(isValidPhone, 'Revisá el teléfono: por ejemplo 11 2345 6789 o +54 9 11 2345 6789.');

const consentField = z.boolean().refine((accepted) => accepted, {
  message: 'Necesitamos tu consentimiento para poder contactarte.',
});

export const leadSchema = z.object({
  name: z.string().trim().min(2, 'Necesitamos tu nombre para poder llamarte.'),
  email: z.email('Revisá el email: no parece una dirección válida.'),
  phone: phoneField,
  intent: z.enum(LEAD_INTENTS, { message: 'Elegí qué querés hacer.' }),
  location: z.string().trim().min(3, 'Indicanos la zona, la calle o el barrio.'),
  message: z.string().trim().max(600, 'El mensaje no puede superar los 600 caracteres.').optional(),
  // `boolean().refine(...)` en vez de `literal(true)`: así el tipo de entrada
  // sigue siendo `boolean` y el checkbox puede arrancar desmarcado.
  consent: consentField,
});

/** Lo que el formulario maneja mientras se rellena (campos opcionales vacíos). */
export type LeadFormInput = z.input<typeof leadSchema>;
/** Lo que sale ya validado del resolver y viaja al backend. */
export type LeadPayload = z.output<typeof leadSchema>;

const LEADS_URL = import.meta.env.VITE_LEADS_API_URL;

export class LeadSubmitError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'LeadSubmitError';
  }
}

/**
 * Pedido de visita desde la ficha de una propiedad. Va separado del
 * formulario de tasación (auditoría 13-dic-2026): no pide zona y viaja con
 * el código, el título y el link del inmueble.
 */
export const visitSchema = z.object({
  name: z.string().trim().min(2, 'Necesitamos tu nombre para poder llamarte.'),
  email: z.email('Revisá el email: no parece una dirección válida.'),
  phone: phoneField,
  message: z.string().trim().max(600, 'El mensaje no puede superar los 600 caracteres.').optional(),
  consent: consentField,
});

export type VisitFormInput = z.input<typeof visitSchema>;
export type VisitPayload = z.output<typeof visitSchema>;

export interface VisitProperty {
  id: string;
  title: string;
  neighborhood: string;
  url: string;
}

/** Texto plano de la solicitud, para reenviarla a mano si falla el envío. */
export function leadAsText(lines: Array<[string, string | undefined]>): string {
  return lines
    .filter(([, value]) => value && value.trim())
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n');
}

/** Envía el lead como JSON a la Vercel Edge Function configurada en `VITE_LEADS_API_URL`. */
export async function submitLead(payload: LeadPayload): Promise<void> {
  return postLead({ ...payload });
}

export async function submitVisit({
  visit,
  property,
}: {
  visit: VisitPayload;
  property: VisitProperty;
}): Promise<void> {
  return postLead({
    ...visit,
    intent: 'visita',
    propertyId: property.id,
    propertyTitle: property.title,
    propertyNeighborhood: property.neighborhood,
    propertyUrl: property.url,
  });
}

async function postLead(payload: Record<string, unknown>): Promise<void> {
  if (!LEADS_URL) {
    throw new LeadSubmitError('VITE_LEADS_API_URL no está configurada.');
  }

  let response: Response;
  try {
    response = await fetch(LEADS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ...payload, source: 'landing', submittedAt: new Date().toISOString() }),
    });
  } catch (cause) {
    throw new LeadSubmitError(
      'No pudimos conectar con el servidor. Probá de nuevo o mandanos los datos por WhatsApp o mail.',
      { cause },
    );
  }

  if (!response.ok) {
    throw new LeadSubmitError(
      `No pudimos registrar tu solicitud (error ${response.status}). Mandanos los datos por WhatsApp o mail y te respondemos igual.`,
    );
  }
}
