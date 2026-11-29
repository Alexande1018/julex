// Meta entrega el código OAuth y los identificadores por canales distintos.
// Se conservan solo durante el alta; nunca en la URL ni en almacenamiento local.
export interface ConfigMetaWhatsApp {
  appId: string;
  configId: string;
  version: string;
}

interface SdkMeta {
  init(options: Record<string, unknown>): void;
  login(callback: (response: { authResponse?: { code?: string } }) => void,
    options: Record<string, unknown>): void;
}

declare global {
  interface Window { FB?: SdkMeta; }
}

let carga: Promise<void> | undefined;
let appInicializada = '';

export function prepararSdkMeta(config: ConfigMetaWhatsApp): Promise<void> {
  if (!carga) {
    carga = new Promise<void>((resolve, reject) => {
      if (window.FB) { resolve(); return; }
      const script = document.createElement('script');
      script.src = 'https://connect.facebook.net/es_ES/sdk.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      const timer = window.setTimeout(() => fallo(), 20000);
      const fallo = () => {
        window.clearTimeout(timer);
        script.remove();
        carga = undefined;
        reject(new Error('No se pudo cargar Meta. Revisa tu conexión y vuelve a intentarlo.'));
      };
      script.onerror = fallo;
      script.onload = () => {
        window.clearTimeout(timer);
        if (!window.FB) { fallo(); return; }
        resolve();
      };
      document.head.appendChild(script);
    });
  }
  return carga.then(() => {
    if (appInicializada !== config.appId) {
      window.FB!.init({ appId: config.appId, version: config.version,
        autoLogAppEvents: false, xfbml: false });
      appInicializada = config.appId;
    }
  });
}

export function origenMetaPermitido(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === 'https:' &&
      (url.hostname === 'facebook.com' || url.hostname.endsWith('.facebook.com'));
  } catch { return false; }
}

// Llamar directamente desde el clic, con el SDK ya preparado: no hay await
// antes de FB.login, para que el navegador permita abrir la ventana de Meta.
export function iniciarAltaMeta(config: ConfigMetaWhatsApp, signal?: AbortSignal):
  Promise<{ code: string; wabaId: string; phoneNumberId: string }> {
  return new Promise((resolve, reject) => {
    if (!window.FB || signal?.aborted) {
      reject(new Error('La conexión con Meta no está preparada.')); return;
    }
    let code = '';
    let wabaId = '';
    let phoneNumberId = '';
    let terminada = false;
    let esperaDatos: number | undefined;
    const limpiar = () => {
      terminada = true;
      window.clearTimeout(limite);
      window.clearTimeout(esperaDatos);
      window.removeEventListener('message', recibir);
      signal?.removeEventListener('abort', abortar);
    };
    const fallar = (mensaje: string) => {
      if (terminada) return;
      limpiar(); reject(new Error(mensaje));
    };
    const completar = () => {
      if (!terminada && code && wabaId && phoneNumberId) {
        limpiar(); resolve({ code, wabaId, phoneNumberId });
      }
    };
    const abortar = () => fallar('Conexión cancelada.');
    const recibir = (event: MessageEvent) => {
      if (!origenMetaPermitido(event.origin)) return;
      let value;
      try { value = typeof event.data === 'string' ? JSON.parse(event.data) : event.data; }
      catch { return; }
      if (!value || value.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (value.event === 'CANCEL') { fallar('Has cancelado la conexión con WhatsApp.'); return; }
      if (value.event === 'ERROR') { fallar('Meta no pudo completar el alta. Revisa el aviso en su ventana.'); return; }
      if (value.event !== 'FINISH' && value.event !== 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') return;
      const data = value.data;
      if (!data || typeof data.waba_id !== 'string' || typeof data.phone_number_id !== 'string'
          || !/^\d+$/.test(data.waba_id) || !/^\d+$/.test(data.phone_number_id)) {
        fallar('Meta no ha devuelto un número verificado. Completa la selección del número y vuelve a intentarlo.');
        return;
      }
      wabaId = data.waba_id;
      phoneNumberId = data.phone_number_id;
      completar();
    };
    const limite = window.setTimeout(() => fallar('La conexión ha caducado. Vuelve a intentarlo.'), 10 * 60 * 1000);
    window.addEventListener('message', recibir);
    signal?.addEventListener('abort', abortar, { once: true });
    try {
      window.FB.login(response => {
        if (terminada) return;
        code = response.authResponse?.code ?? '';
        if (!code) { fallar('No se ha autorizado la conexión con WhatsApp.'); return; }
        completar();
        if (!terminada) esperaDatos = window.setTimeout(() =>
          fallar('Meta no devolvió los datos del número. Vuelve a completar la conexión.'), 10000);
      }, { config_id: config.configId, response_type: 'code',
        override_default_response_type: true, extras: { setup: {} } });
    } catch { fallar('No se pudo abrir Meta. Permite las ventanas emergentes y vuelve a intentarlo.'); }
  });
}
