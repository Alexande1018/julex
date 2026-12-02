export type ID = string;
export type Iso = string;

export interface Servicio {
  id: ID;
  barberiaId: ID;
  nombre: string;
  precio: number;
  minutos: number;
  activo: boolean;
  /** Orden en el que se ofrecen al cliente. */
  orden?: number;
}

/** Sector del local. Cambia el vocabulario de la app, no el modelo. */
export type TipoNegocio =
  | 'barberia'
  | 'peluqueria'
  | 'unas'
  | 'tatuaje'
  | 'estetica'
  | 'depilacion'
  | 'canina'
  | 'spa'
  | 'auto'
  | 'taller'
  | 'otro';

export interface Barberia {
  id: ID;
  nombre: string;
  slug: string;
  color: string;
  telefono: string;
  direccion: string;
  /** Data URL del logo (se guarda en el navegador, ya reducido). */
  logo: string | null;
  fidelidadMeta: number;
  /** Barbería, peluquería, salón de uñas, centro de estética… */
  tipo: TipoNegocio;
  /** Domicilio que se publica en su página legal. Puede ser solo la ciudad. */
  domicilioLegal: string;
  /** Correo para derechos y reclamaciones de ese local. */
  correoLegal: string;
  /** Datos fiscales para la factura con IVA. */
  nif: string;
  razonSocial: string;
  direccionFiscal: string;
  cpFiscal: string;
  ciudadFiscal: string;
  /** Zona horaria del local (IANA). */
  zona: string;
  /** al_dia · pendiente · lectura · suspendido */
  estadoCobro: EstadoCobro;
  /** Día en que vence la siguiente cuota. */
  proximoPago: string | null;
  /** Nota del administrador sobre el cobro. */
  notaCobro: string;
  /** Enlace a las reseñas del negocio en Google. */
  googleResenaUrl: string;
  /** Código permanente del programa Entre colegas. */
  codigoRecomendacion: string;
  altaEn: Iso;
}

export interface Barbero {
  id: ID;
  barberiaId: ID;
  nombre: string;
  rol: 'dueno' | 'barbero';
}

export type EstadoCobro = 'al_dia' | 'pendiente' | 'lectura' | 'suspendido';

export interface Consentimientos {
  /** Constancia de que se le entregó la información de privacidad. No es un permiso. */
  datos: boolean;
  /** Avisos operativos de su cita o su turno. Forman parte del servicio. */
  avisos: boolean;
  /** Promociones e invitaciones a volver. Opcional, desmarcado. */
  marketing: boolean;
  /** Programa de fidelización. Opcional, desmarcado. */
  fidelidad: boolean;
  /** Recordar preferencias para futuras visitas. Opcional, desmarcado. */
  preferencias: boolean;
  /** Promociones por cualquier canal. Opcional, desmarcado. */
  promociones: boolean;
}

/** Activo, bloqueado (no se puede abrir pero se conserva) o anonimizado. */
export type PrivacidadCliente = 'activo' | 'bloqueado' | 'anonimizado';

export interface Cliente {
  id: ID;
  barberiaId: ID;
  /** Código interno y legible (P-0004). No se usa en enlaces públicos. */
  codigo: string;
  /** Token aleatorio del enlace de su tarjeta. */
  tokenPublico: string;
  nombre: string;
  telefono: string;
  comoCorta: string;
  notas: string;
  preferencias: string;
  consentimientos: Consentimientos;
  privacidad: PrivacidadCliente;
  /** Cumpleaños (AAAA-MM-DD), opcional. */
  cumple?: string | null;
  creadoEn: Iso;
  /**
   * Solo demo: PIN de la tarjeta guardado en el navegador. En modo real no
   * existe aquí: vive cifrado en `clientes_pin` y no sale del servidor.
   */
  pin?: string;
}

export type EstadoLlavero = 'sin_asignar' | 'activo' | 'retirado';

export interface Llavero {
  id: ID;
  barberiaId: ID;
  token: string;
  codigoCorto: string;
  lote: string;
  estado: EstadoLlavero;
  clienteId: ID | null;
  creadoEn: Iso;
  asignadoEn: Iso | null;
  retiradoEn: Iso | null;
}

export type EstadoCita = 'pendiente' | 'confirmada' | 'atendida' | 'no_vino' | 'cancelada';
export type OrigenCita = 'qr' | 'llavero' | 'manual' | 'web' | 'asistente';

export interface Silla {
  id: ID;
  barberiaId: ID;
  nombre: string;
  orden: number;
  activa: boolean;
}

/**
 * Un día de apertura del local. Solo existen filas de los días abiertos:
 * si un día no está, el local está cerrado y no ofrece huecos.
 */
export interface Horario {
  id: ID;
  barberiaId: ID;
  /** 0 = domingo … 6 = sábado, como lo cuenta Postgres. */
  dia: number;
  /** Hora de apertura en formato HH:MM. */
  abre: string;
  /** Hora de cierre en formato HH:MM. */
  cierra: string;
  descansoDesde: string | null;
  descansoHasta: string | null;
}

export interface Cita {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  servicioId: ID;
  /** Silla que la atiende. Puede quedar vacía en citas antiguas. */
  sillaId?: ID | null;
  /** Profesional asignado. Opcional: un local de una silla no lo usa. */
  barberoId?: ID | null;
  inicio: Iso;
  estado: EstadoCita;
  origen: OrigenCita;
  nota: string;
  /** Serie de citas recurrentes a la que pertenece, si la hay. */
  serieId?: ID | null;
  /** Cada cuántas semanas se repite la serie (1–4). */
  serieCadaSemanas?: number | null;
}

export type EstadoEspera = 'esperando' | 'ofrecido' | 'resuelto' | 'caducado';
export type PreferenciaHoraria = 'manana' | 'tarde' | 'cualquiera';

/**
 * Alguien que no encontró hueco en la reserva y pide que le avisen.
 * La ventana es inclusiva; `hasta` vacío significa «cualquier día».
 */
export interface Espera {
  id: ID;
  barberiaId: ID;
  clienteId: ID | null;
  nombre: string;
  telefono: string;
  servicioId: ID | null;
  /** AAAA-MM-DD */
  desde: string;
  /** AAAA-MM-DD, o null si le vale cualquier día. */
  hasta: string | null;
  preferencia: PreferenciaHoraria;
  estado: EstadoEspera;
  creadoEn: Iso;
  resueltoEn: Iso | null;
  /** Hueco propuesto por una cancelación, si sigue vivo. */
  oferta?: OfertaHueco | null;
}

export interface OfertaHueco {
  id: ID;
  esperaId: ID;
  inicio: Iso;
  estado: 'pendiente' | 'enviada' | 'aceptada' | 'rechazada' | 'caducada';
  caduca: Iso;
}

export type EstadoCola = 'esperando' | 'sillon' | 'terminado' | 'no_vino';

export interface ColaItem {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  sillaId?: ID | null;
  servicioId: ID | null;
  estado: EstadoCola;
  llegadaEn: Iso;
  inicioEn: Iso | null;
  finEn: Iso | null;
  origen: OrigenCita | 'mostrador';
}

export interface Visita {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  servicioId: ID;
  fecha: Iso;
  precio: number;
  pagado: boolean;
  metodo: 'efectivo' | 'tarjeta' | 'bono' | null;
}

export type TipoMovimiento = 'corte' | 'recompensa_ganada' | 'recompensa_canjeada';

export interface Movimiento {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  tipo: TipoMovimiento;
  fecha: Iso;
  nota: string;
}

export interface Recompensa {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  estado: 'disponible' | 'aplicada';
  creadaEn: Iso;
  aplicadaEn: Iso | null;
}

export type TipoMensaje = 'aviso_turno' | 'reactivacion' | 'resena' | 'confirmacion';

export interface Mensaje {
  id: ID;
  barberiaId: ID;
  clienteId: ID;
  tipo: TipoMensaje;
  canal: 'whatsapp' | 'sms';
  /** En demo nunca sale de la app: queda registrado como simulado. */
  estado: 'simulado';
  fecha: Iso;
  texto: string;
  /** Qué lo motivó (recordatorio, hueco, reactivacion, resena, cumple). */
  motivo?: string | null;
  /** El hueco propuesto, si la sugerencia era un hueco. */
  inicio?: string | null;
}

export interface Evento {
  id: ID;
  barberiaId: ID;
  tipo:
    | 'cliente_identificado_nfc'
    | 'cliente_añadido_cola'
    | 'cliente_sillon'
    | 'servicio_terminado'
    | 'cita_solicitada'
    | 'cita_confirmada'
    | 'recompensa_obtenida'
    | 'llavero_activado'
    | 'llavero_retirado'
    | 'mensaje_simulado';
  clienteId?: ID;
  fecha: Iso;
  meta?: Record<string, string | number | boolean>;
}

export interface Sesion {
  barberoId: ID;
  barberiaId: ID;
}

export interface Db {
  version: number;
  barberias: Barberia[];
  barberos: Barbero[];
  sillas: Silla[];
  horarios: Horario[];
  servicios: Servicio[];
  clientes: Cliente[];
  llaveros: Llavero[];
  citas: Cita[];
  cola: ColaItem[];
  visitas: Visita[];
  movimientos: Movimiento[];
  recompensas: Recompensa[];
  mensajes: Mensaje[];
  eventos: Evento[];
  esperas: Espera[];
  sesion: Sesion | null;
}
