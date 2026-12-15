import { Mail, MessageCircle, TriangleAlert } from 'lucide-react';

import { mailtoUrl, whatsappUrl } from '@/data/site';

/**
 * Se muestra cuando falla el envío de un formulario: el error no puede ser
 * un callejón sin salida. Ofrece mandar la misma solicitud por WhatsApp o
 * por mail, con los datos ya escritos, para que la consulta no se pierda.
 */
export function SendFallback({
  message,
  subject,
  text,
}: {
  message: string;
  subject: string;
  text: string;
}) {
  return (
    <div role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
      <p className="flex items-start gap-2.5">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {message}
      </p>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 pl-6.5">
        <a
          href={whatsappUrl(`${subject}\n\n${text}`)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-medium text-red-800 underline underline-offset-2"
        >
          <MessageCircle className="size-4" aria-hidden />
          Enviar por WhatsApp
        </a>
        <a
          href={mailtoUrl(subject, text)}
          className="inline-flex items-center gap-1.5 font-medium text-red-800 underline underline-offset-2"
        >
          <Mail className="size-4" aria-hidden />
          Enviar por mail
        </a>
      </div>
    </div>
  );
}
