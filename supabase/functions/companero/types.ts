// JULEX · tipos compartidos del Compañero
//
// Los usan la Edge Function, el navegador y las pruebas. Todo lo que
// viaja por el canal es JSON plano y con campos estables.

export type EstadoCompanero = 'abierta' | 'tope' | 'derivado' | 'sin_servicio' | 'sin_local';

export type AccionUI =
  | { tipo: 'navegar'; etiqueta: string; ruta: string; icono?: string }
  | {
      tipo: 'confirmar';
      etiqueta: string;
      propuestaId: string;
      resumen: string;
      riesgo: 'bajo' | 'medio' | 'alto';
    }
  | { tipo: 'whatsapp'; etiqueta: string; telefono: string; url: string; texto: string }
  | { tipo: 'copiar'; etiqueta: string; texto: string }
  | { tipo: 'sugerencia'; etiqueta: string; mensaje: string };

export interface RespuestaCompanero {
  respuesta: string;
  conversacionId: string | null;
  estado: EstadoCompanero;
  acciones: AccionUI[];
  /** Solo tras confirmar una propuesta. */
  resultado?: Record<string, unknown> | null;
  uso?: { entrada: number; salida: number };
  coste?: number;
}

export interface PeticionCompanero {
  mensaje?: string;
  conversacion_id?: string | null;
  pantalla?: string;
  /** Para confirmar una propuesta sin volver a llamar al modelo. */
  confirmar?: string;
}

export interface PerfilCompanero {
  id: string;
  nombre: string;
  rol: 'dueno' | 'empleado' | 'admin';
  barberiaId: string | null;
  local: {
    nombre: string;
    slug: string;
    tipo: string;
    zona: string;
    estadoCobro: string;
    proximoPago: string | null;
    telefono: string;
    direccion: string;
    googleResenaUrl: string;
  } | null;
  esDueno: boolean;
}
