/**
 * Monitorización mínima: los errores del navegador quedan en la tabla
 * `errores` y el administrador los ve en el panel. No sustituye a un
 * servicio de alertas, pero evita que un fallo pase totalmente invisible.
 */
import { haySupabase, supabase } from './supabase';

let instalado = false;

export function instalarCapturaErrores(): void {
  if (instalado || !haySupabase || !supabase || typeof window === 'undefined') return;
  instalado = true;

  const enviar = (origen: string, mensaje: string, contexto: Record<string, unknown> = {}) => {
    if (!supabase) return;
    void supabase
      .rpc('registrar_error', {
        p_origen: origen,
        p_mensaje: mensaje.slice(0, 500),
        p_contexto: contexto,
        p_url: window.location.pathname,
        p_ua: navigator.userAgent,
      })
      .then(
        () => undefined,
        () => undefined,
      );
  };

  window.addEventListener('error', (evento) => {
    enviar('window', evento.message || 'Error de ventana', {
      archivo: evento.filename,
      linea: evento.lineno,
    });
  });

  window.addEventListener('unhandledrejection', (evento) => {
    const razon = evento.reason;
    enviar('promise', razon instanceof Error ? razon.message : String(razon));
  });
}
