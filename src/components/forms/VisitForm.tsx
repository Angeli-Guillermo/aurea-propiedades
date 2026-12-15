import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Loader2 } from 'lucide-react';

import {
  PHONE_PLACEHOLDER,
  leadAsText,
  submitVisit,
  visitSchema,
  type VisitFormInput,
  type VisitPayload,
  type VisitProperty,
} from '@/api/leads';
import { SendFallback } from '@/components/forms/SendFallback';
import { Button } from '@/components/ui/Button';
import { marcarEvento } from '@/lib/clarity';
import { cn } from '@/lib/cn';

const FIELD_BASE =
  'w-full rounded-xl border bg-white px-4 py-3 text-[0.9375rem] text-ink-900 placeholder:text-ink-400 ' +
  'transition-colors duration-300 outline-none focus:border-gold-500';

const DEFAULT_VALUES: VisitFormInput = {
  name: '',
  email: '',
  phone: '',
  message: '',
  consent: false,
};

/**
 * Pedido de visita de una propiedad puntual (auditoría 13-dic-2026, punto 1).
 * Separado del formulario de tasación: dice para qué inmueble es y viaja con
 * su código y su link, así la consulta llega asociada a la propiedad correcta.
 */
export function VisitForm({ property }: { property: VisitProperty }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<VisitFormInput, unknown, VisitPayload>({
    resolver: zodResolver(visitSchema),
    defaultValues: DEFAULT_VALUES,
    mode: 'onBlur',
  });

  const mutation = useMutation({
    mutationFn: submitVisit,
    onSuccess: () => marcarEvento('contacto_formulario_visita'),
    onError: () => marcarEvento('contacto_formulario_error'),
  });

  if (mutation.isSuccess) {
    return (
      <div
        role="status"
        className="flex flex-col items-center rounded-2xl border border-ink-900/10 bg-white px-6 py-10 text-center"
      >
        <span className="grid size-12 place-items-center rounded-full bg-gold-100 text-gold-600">
          <CheckCircle2 className="size-6" aria-hidden />
        </span>
        <h4 className="mt-5 font-display text-xl font-light text-ink-900">Pedido de visita recibido</h4>
        <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-600">
          Te contactamos en menos de 24 horas laborables para coordinar la visita a «{property.title}».
        </p>
      </div>
    );
  }

  const id = (field: string) => `visita-${field}`;

  return (
    <form
      noValidate
      aria-labelledby={id('titulo')}
      onSubmit={handleSubmit((visit) => mutation.mutate({ visit, property }))}
      className="rounded-2xl border border-ink-900/10 bg-white p-5 sm:p-7"
    >
      <p id={id('titulo')} className="text-[0.6875rem] uppercase tracking-[0.2em] text-ink-500">
        Visita para
      </p>
      <p className="mt-1 font-display text-lg text-ink-900">
        {property.title}
        <span className="text-ink-500"> · {property.neighborhood}</span>
      </p>
      <p className="mt-0.5 text-xs text-ink-500">Código {property.id}</p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <Field label="Nombre y apellido" htmlFor={id('nombre')} error={errors.name?.message}>
          <input
            id={id('nombre')}
            type="text"
            autoComplete="name"
            aria-invalid={Boolean(errors.name)}
            className={cn(FIELD_BASE, errors.name ? 'border-red-400' : 'border-ink-900/12')}
            {...register('name')}
          />
        </Field>
        <Field label="Teléfono" htmlFor={id('telefono')} error={errors.phone?.message}>
          <input
            id={id('telefono')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder={PHONE_PLACEHOLDER}
            aria-invalid={Boolean(errors.phone)}
            className={cn(FIELD_BASE, errors.phone ? 'border-red-400' : 'border-ink-900/12')}
            {...register('phone')}
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Email" htmlFor={id('email')} error={errors.email?.message}>
            <input
              id={id('email')}
              type="email"
              autoComplete="email"
              aria-invalid={Boolean(errors.email)}
              className={cn(FIELD_BASE, errors.email ? 'border-red-400' : 'border-ink-900/12')}
              {...register('email')}
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field
            label="¿Qué días y horarios te quedan bien?"
            htmlFor={id('mensaje')}
            optional
            error={errors.message?.message}
          >
            <textarea
              id={id('mensaje')}
              rows={3}
              placeholder="Por ejemplo: martes o jueves por la tarde"
              aria-invalid={Boolean(errors.message)}
              className={cn(FIELD_BASE, 'resize-y', errors.message ? 'border-red-400' : 'border-ink-900/12')}
              {...register('message')}
            />
          </Field>
        </div>
      </div>

      <label className="mt-5 flex cursor-pointer items-start gap-3 text-[0.8125rem] leading-relaxed text-ink-600">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 rounded border-ink-900/25 accent-ink-900"
          aria-invalid={Boolean(errors.consent)}
          {...register('consent')}
        />
        <span>
          Acepto que se traten mis datos para coordinar esta visita y he leído la{' '}
          <a
            href="/privacidad.html"
            target="_blank"
            rel="noopener noreferrer"
            className="text-gold-600 underline underline-offset-2"
          >
            política de privacidad
          </a>
          .
        </span>
      </label>
      <FieldError message={errors.consent?.message} />

      {mutation.isError ? (
        <SendFallback
          message={mutation.error.message}
          subject={`Pedido de visita: ${property.title} (código ${property.id})`}
          text={leadAsText([
            ['Propiedad', `${property.title} · ${property.neighborhood}`],
            ['Link', property.url],
            ['Nombre', mutation.variables.visit.name],
            ['Teléfono', mutation.variables.visit.phone],
            ['Email', mutation.variables.visit.email],
            ['Días y horarios', mutation.variables.visit.message],
          ])}
        />
      ) : null}

      <Button type="submit" size="lg" disabled={mutation.isPending} className="mt-6 w-full sm:w-auto">
        {mutation.isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Enviando…
          </>
        ) : (
          <>
            <CalendarDays className="size-4" aria-hidden />
            Enviar solicitud de visita
          </>
        )}
      </Button>
    </form>
  );
}

function Field({
  label,
  htmlFor,
  error,
  optional = false,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-1.5 flex items-baseline justify-between text-[0.8125rem] font-medium text-ink-700"
      >
        {label}
        {optional ? <span className="text-xs font-normal text-ink-500">Opcional</span> : null}
      </label>
      {children}
      <FieldError message={error} />
    </div>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="mt-1.5 text-[0.8125rem] text-red-600">
      {message}
    </p>
  );
}
