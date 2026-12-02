// JULEX · catálogo de conocimiento del Compañero
//
// Una sola fuente de verdad para lo que la app sabe hacer. La usan el
// servidor (prompt, herramientas, permisos) y el navegador (modo demo,
// botones de navegación). Si mañana se añade una pantalla, se añade aquí
// y el Compañero la conoce sin tocar el resto.
//
// Regla: nada de lo que hay aquí es inventado. Cada entrada corresponde a
// una ruta real de src/App.tsx y a una capacidad que existe en la app.

export type Perfil = 'dueno' | 'empleado' | 'admin' | 'cliente' | 'visitante';

export type Categoria =
  | 'operacion'
  | 'agenda'
  | 'clientes'
  | 'crecimiento'
  | 'configuracion'
  | 'cuenta'
  | 'administracion';

export interface Problema {
  sintoma: string;
  causa: string;
  solucion: string;
}

export interface Funcion {
  id: string;
  nombre: string;
  categoria: Categoria;
  resumen: string;
  paraQue: string;
  como: string[];
  /** Ruta de la app, con :marcadores cuando haga falta. */
  ruta?: string;
  /** Destino del registro de navegación, si tiene uno. */
  destino?: string;
  requisitos?: string[];
  ventajas?: string[];
  problemas?: Problema[];
  perfiles: Perfil[];
  palabras: string[];
  /** true si va incluida en la cuota de 25 €/mes. */
  incluida: boolean;
  complemento?: string;
}

export interface Destino {
  id: string;
  etiqueta: string;
  descripcion: string;
  /** Plantilla con :barberia, :cliente, :slug… */
  ruta: string;
  perfiles: Perfil[];
  /** Parámetros obligatorios para poder resolverla. */
  requiere?: ('barberia' | 'cliente' | 'slug')[];
  /** Campo de la ruta que se puede sustituir desde una herramienta. */
  icono?: 'cola' | 'agenda' | 'clientes' | 'panel' | 'ajustes' | 'escaparate' | 'equipo' | 'admin';
}

/* ------------------------------------------------------------------ */
/* Precios y condiciones reales                                        */
/* ------------------------------------------------------------------ */

export const CUOTA = {
  mensual: 25,
  iva: 21,
  llaverosIncluidos: 10,
  precioLlaveroExtra: 2,
  pedidoMinimoLlaveros: 5,
  recepcion: 10,
  escaparate: 5,
  moneda: 'EUR',
} as const;

export const PLAN = {
  nombre: 'JULEX Local',
  incluye: [
    'Agenda, cola y mostrador sin límite de citas',
    'Ficha de clientes, historial y preferencias',
    '10 llaveros NFC incluidos (material sin coste)',
    'Tarjeta pública del cliente con reserva',
    'Panel de negocio, reseñas y clientes perdidos',
    'Recordatorios y mensajes preparados desde tu WhatsApp o SMS',
    'Programa Entre Colegas y página pública del local',
  ],
  complementos: [
    'Recepción por WhatsApp: 10 €/mes (opcional)',
    'Escaparate: 5 €/mes (opcional)',
    'Llaveros adicionales: 2 € por llavero, una sola vez, en pedidos de 5 en 5',
  ],
  notas: [
    'La cuota es plana: no sube por tener más llaveros ni más clientes.',
    'Los 10 primeros llaveros van incluidos en el alta; su material no se cobra.',
    'El IVA (21 %) se suma en la factura.',
  ],
} as const;

/* ------------------------------------------------------------------ */
/* Funciones                                                           */
/* ------------------------------------------------------------------ */

export const FUNCIONES: Funcion[] = [
  {
    id: 'cola',
    nombre: 'Cola y mostrador',
    categoria: 'operacion',
    resumen: 'El día en directo: quién espera, quién está en el sillón y qué toca cerrar.',
    paraQue:
      'Organiza la atención sin cita: añade clientes a la cola, asígnalos a una silla, cronometra el servicio y ciérralo como visita.',
    como: [
      'Entra en Cola desde la navegación inferior o superior.',
      'Busca al cliente y pulsa «Añadir a la cola»; puedes elegir servicio.',
      'Cuando pase, pulsa «Pasar al sillón»: se asigna la primera silla libre.',
      'Al terminar, pulsa «Atendido»: se registra la visita, el precio y el sello de fidelidad.',
    ],
    ruta: '/barbero/cola',
    destino: 'cola',
    ventajas: [
      'El tiempo de espera se ve en vivo.',
      'El cierre genera la visita y el sello sin teclear nada más.',
      'Puedes cambiar a un cliente de silla si se libera otra.',
    ],
    problemas: [
      {
        sintoma: 'No aparece el botón de pasar al sillón',
        causa: 'Todas las sillas están ocupadas o el cliente ya no está esperando.',
        solucion: 'Libera una silla cerrando un servicio o cambia el cliente de silla desde su ficha.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['cola', 'mostrador', 'espera', 'turno', 'sillon', 'sillón', 'atender', 'siguiente'],
    incluida: true,
  },
  {
    id: 'agenda',
    nombre: 'Agenda',
    categoria: 'agenda',
    resumen: 'Las citas del día por silla y por profesional, con su estado.',
    paraQue:
      'Ver qué hay hoy y en los próximos días, filtrar por silla, confirmar, cancelar o marcar quién no vino.',
    como: [
      'Entra en Agenda y muévete con las flechas de día.',
      'Pulsa una silla para filtrar solo sus citas.',
      'Toca una cita para confirmarla, cancelarla o marcarla como no vino.',
      'El enlace público de reservas se copia desde la propia agenda.',
    ],
    ruta: '/barbero/agenda',
    destino: 'agenda',
    ventajas: [
      'Una cita cancelada libera el hueco y puede ofrecerse a la lista de espera.',
      'El estado de cada cita se ve de un vistazo.',
      'Puedes mover una cita sin salir del calendario.',
    ],
    problemas: [
      {
        sintoma: 'No se puede crear una cita a una hora',
        causa: 'El local está cerrado, es un descanso, la hora ya pasó o no queda silla libre.',
        solucion: 'Revisa Horario y Servicios en Ajustes, o elige otra hora o silla.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['agenda', 'cita', 'citas', 'calendario', 'dia', 'día', 'hueco', 'reserva'],
    incluida: true,
  },
  {
    id: 'cita-nueva',
    nombre: 'Crear una cita',
    categoria: 'agenda',
    resumen: 'Meter una cita a mano, con cliente, servicio, silla y profesional.',
    paraQue:
      'Apuntar una cita que llega por teléfono, por WhatsApp o en el mostrador, sin pasar por la reserva pública.',
    como: [
      'En Agenda, pulsa «Nueva cita» (o pídeselo al Compañero).',
      'Elige cliente, servicio, día y hora.',
      'El sistema asigna la primera silla libre; puedes cambiarla.',
      'Guarda: la cita queda confirmada y ocupa su hueco al instante.',
    ],
    ruta: '/barbero/agenda?nueva=1',
    destino: 'agenda_nueva',
    requisitos: ['El cliente debe existir en el local.', 'El servicio debe estar activo.'],
    ventajas: ['No hay dobles reservas: el hueco se valida en el servidor.'],
    problemas: [
      {
        sintoma: 'Dice que el hueco no está disponible',
        causa: 'Otra cita o un bloqueo ocupa ese rato.',
        solucion: 'Consulta los huecos reales y elige otro; el Compañero puede mirarlos por ti.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['crear cita', 'nueva cita', 'apuntar', 'meter', 'reservar', 'pedir cita'],
    incluida: true,
  },
  {
    id: 'cita-editar',
    nombre: 'Mover o editar una cita',
    categoria: 'agenda',
    resumen: 'Cambiar hora, servicio, silla o profesional de una cita abierta.',
    paraQue:
      'Resolver un imprevisto sin cancelar y volver a crear: el cliente conserva su cita y el hueco se recoloca.',
    como: [
      'Abre la cita en Agenda.',
      'Pulsa «Editar» y cambia la hora, el servicio o el puesto.',
      'Guarda: se valida que el nuevo hueco esté libre.',
    ],
    ruta: '/barbero/agenda',
    destino: 'agenda',
    requisitos: ['La cita debe estar pendiente o confirmada.'],
    ventajas: ['No se pierde el historial ni el origen de la cita.'],
    perfiles: ['dueno', 'empleado'],
    palabras: ['mover cita', 'cambiar hora', 'editar cita', 'reprogramar'],
    incluida: true,
  },
  {
    id: 'series',
    nombre: 'Citas recurrentes',
    categoria: 'agenda',
    resumen: 'Una cita que se repite cada 1, 2, 3 o 4 semanas.',
    paraQue:
      'Clientes que vienen siempre el mismo día y a la misma hora: se crean todas las citas de golpe.',
    como: [
      'Crea una cita normal y marca «Repetir».',
      'Elige cada cuántas semanas y cuántas veces (hasta 12).',
      'Las fechas ocupadas se saltan y se avisa; no se pisa ninguna cita.',
    ],
    ruta: '/barbero/agenda',
    destino: 'agenda',
    ventajas: ['Ahorra crear cita a cita y evita olvidos.'],
    problemas: [
      {
        sintoma: 'Alguna fecha no se ha creado',
        causa: 'Ese día ya estaba ocupado; la serie lo salta a propósito.',
        solucion: 'Crea esa fecha a mano en otro hueco o cambia la silla.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['serie', 'recurrente', 'repetir', 'cada semana', 'cada dos semanas'],
    incluida: true,
  },
  {
    id: 'espera',
    nombre: 'Lista de espera',
    categoria: 'agenda',
    resumen: 'Clientes que quieren hueco y reciben el que se libera.',
    paraQue:
      'No perder la venta cuando no hay hueco: el cliente queda apuntado y, al cancelarse una cita, se le ofrece.',
    como: [
      'El cliente se apunta desde la página pública o desde el Compañero.',
      'Al cancelarse una cita compatible, el primero de la lista recibe la oferta.',
      'En Agenda se ve quién espera y se puede avisar por WhatsApp.',
    ],
    ruta: '/barbero/agenda',
    destino: 'agenda',
    ventajas: ['Recupera huecos que antes se quedaban vacíos.'],
    requisitos: ['El local debe tener la lista de espera disponible.'],
    perfiles: ['dueno', 'empleado'],
    palabras: ['lista de espera', 'espera', 'hueco libre', 'cancelacion', 'cancelación'],
    incluida: true,
  },
  {
    id: 'clientes',
    nombre: 'Clientes',
    categoria: 'clientes',
    resumen: 'El directorio privado del local, con búsqueda y filtros.',
    paraQue:
      'Encontrar a un cliente por nombre o teléfono, ver quién lleva tiempo sin venir y entrar en su ficha.',
    como: [
      'Entra en Clientes.',
      'Busca por nombre, código o teléfono.',
      'Filtra por activos o por «Sin venir +30 d».',
      'Toca un cliente para abrir su ficha.',
    ],
    ruta: '/barbero/clientes',
    destino: 'clientes',
    ventajas: [
      'El filtro de inactivos sirve para recuperar clientes.',
      'Se ve si tiene llavero activo y cuántos servicios lleva.',
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['clientes', 'directorio', 'buscar cliente', 'perdidos', 'inactivos', 'sin venir'],
    incluida: true,
  },
  {
    id: 'ficha',
    nombre: 'Ficha del cliente',
    categoria: 'clientes',
    resumen: 'Todo lo que el local sabe de una persona, en una pantalla.',
    paraQue:
      'Ver historial, cómo le gusta el corte, notas, preferencias, llavero, sellos, tarjeta y próximas citas.',
    como: [
      'Desde Clientes o desde una cita, abre la ficha.',
      'Edita «Cómo atiende» o «Notas» con el lápiz.',
      'Desde aquí puedes añadirlo a la cola, pasarle al sillón o aplicar un premio.',
    ],
    ruta: '/barbero/clientes/:cliente',
    destino: 'cliente',
    requisitos: ['El cliente debe ser del local.'],
    ventajas: [
      'Las preferencias se ven antes de que se siente.',
      'El historial no se borra nunca.',
    ],
    problemas: [
      {
        sintoma: 'No veo el PIN de la tarjeta',
        causa: 'El PIN se guarda cifrado y no se puede leer; solo se puede cambiar o quitar.',
        solucion: 'Pide al cliente que lo cambie desde su tarjeta, o quítalo desde la ficha.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['ficha', 'historial', 'preferencias', 'como corta', 'cómo corta', 'notas', 'cliente'],
    incluida: true,
  },
  {
    id: 'alta-cliente',
    nombre: 'Alta de cliente',
    categoria: 'clientes',
    resumen: 'Crear una ficha nueva con nombre, teléfono y consentimientos.',
    paraQue:
      'Dar de alta a alguien que llega por primera vez, con la información de privacidad y los permisos.',
    como: [
      'En Clientes, pulsa «Nuevo cliente».',
      'Rellena nombre y teléfono; el código se genera solo.',
      'Marca los consentimientos que correspondan.',
      'Guarda: ya puedes crearle una cita o añadirlo a la cola.',
    ],
    ruta: '/barbero/alta',
    destino: 'alta_cliente',
    requisitos: ['Nombre de al menos 2 caracteres.'],
    ventajas: ['Los consentimientos quedan registrados desde el primer día.'],
    perfiles: ['dueno', 'empleado'],
    palabras: ['nuevo cliente', 'alta cliente', 'crear cliente', 'registrar cliente'],
    incluida: true,
  },
  {
    id: 'llaveros',
    nombre: 'Llaveros NFC',
    categoria: 'crecimiento',
    resumen: 'El objeto que abre la tarjeta del cliente al acercarlo al móvil.',
    paraQue:
      'Identificar al cliente sin que diga su nombre, que vea su tarjeta y que el local cobre el servicio en un toque.',
    como: [
      'Cada llavero tiene un código corto y un token único.',
      'Al acercarlo, si está en blanco, la app pide a qué cliente se lo das.',
      'El llavero se vincula para siempre: retirarlo es definitivo.',
      'En la ficha del cliente ves su llavero y puedes retirarlo.',
    ],
    ruta: '/barbero/clientes',
    destino: 'clientes',
    requisitos: ['El llavero debe estar sin asignar.'],
    ventajas: [
      'El cliente no tiene que buscar su ficha ni decir su teléfono.',
      'El llavero no se puede reutilizar: si se pierde, se retira y se da otro.',
    ],
    problemas: [
      {
        sintoma: 'Al acercar el llavero no pasa nada',
        causa: 'El móvil no tiene NFC activo, el llavero está retirado o el navegador no lo lee.',
        solucion: 'Activa NFC y acerca el chip; si sigue igual, abre su enlace `/nfc/…` o usa el código corto.',
      },
      {
        sintoma: 'No puedo vincularlo',
        causa: 'Ya está activo o retirado.',
        solucion: 'Un llavero activo no se reasigna. Retíralo y entrega uno nuevo.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['llavero', 'llaveros', 'nfc', 'chip', 'sin asignar', 'vincular'],
    incluida: true,
  },
  {
    id: 'tarjeta-cliente',
    nombre: 'Tarjeta pública del cliente',
    categoria: 'clientes',
    resumen: 'La página personal del cliente, sin cuenta ni contraseña.',
    paraQue:
      'Que el cliente vea sus sellos, su próxima cita, pida otra, cancele o cuente cómo quiere el corte.',
    como: [
      'El cliente abre el enlace de su llavero o el que le da el local.',
      'Puede pedir cita, cancelar o mover con su PIN si lo tiene.',
      'Lo que cuenta queda como propuesta para que el local lo acepte.',
    ],
    ruta: '/c/:token',
    requisitos: ['El enlace lleva un token único; no se debe compartir.'],
    ventajas: ['Cero fricción: no hay registro ni app que instalar.'],
    problemas: [
      {
        sintoma: 'La tarjeta pide un PIN que el cliente no recuerda',
        causa: 'El cliente puso un PIN y no lo recuerda.',
        solucion: 'El local puede quitar el PIN desde la ficha; después el cliente puede poner otro.',
      },
    ],
    perfiles: ['dueno', 'empleado', 'cliente'],
    palabras: ['tarjeta', 'enlace cliente', 'pin', 'sellos', 'reservar', 'cancelar'],
    incluida: true,
  },
  {
    id: 'fidelidad',
    nombre: 'Fidelización y premios',
    categoria: 'crecimiento',
    resumen: 'Un sello por servicio y un premio al llegar a la meta.',
    paraQue:
      'Que el cliente vuelva: cada visita suma; al completar la tarjeta, gana un premio.',
    como: [
      'La meta se configura en Ajustes (por defecto, 10 servicios).',
      'Al cerrar un servicio con «Atendido», el sello se suma solo.',
      'Cuando se completa, el premio queda disponible en la ficha.',
      'Se aplica desde la ficha con «Aplicar premio».',
    ],
    ruta: '/barbero/ajustes#local',
    destino: 'ajustes_local',
    ventajas: ['No hay tarjeta de papel que se pierda.', 'El cliente ve sus sellos en su tarjeta.'],
    requisitos: ['El cliente debe haber aceptado el programa de fidelización.'],
    problemas: [
      {
        sintoma: 'No se suma el sello',
        causa: 'El servicio no se cerró con «Atendido» o el cliente no tiene consentimiento de fidelidad.',
        solucion: 'Cierra la visita desde la cola y revisa los consentimientos en su ficha.',
      },
    ],
    perfiles: ['dueno', 'empleado', 'cliente'],
    palabras: ['sello', 'sellos', 'premio', 'fidelidad', 'tarjeta', 'gratis'],
    incluida: true,
  },
  {
    id: 'resenas',
    nombre: 'Reseñas',
    categoria: 'crecimiento',
    resumen: 'Pedir una reseña en Google una hora después de la visita.',
    paraQue:
      'Convertir una buena visita en una reseña, sin perseguir al cliente ni mandar mensajes a destiempo.',
    como: [
      'Guarda el enlace de reseñas de Google en Ajustes.',
      'Cuando cierras una visita, JULEX programa la petición una hora después.',
      'En el Panel aparece la reseña pendiente con el texto listo.',
      'Se envía desde tu WhatsApp o SMS; queda registrado para medir si funciona.',
    ],
    ruta: '/barbero/panel#resenas',
    destino: 'panel_resenas',
    requisitos: ['Tener el enlace de Google guardado.', 'El cliente debe aceptar avisos.'],
    ventajas: ['Se pide en el momento en que la visita está fresca.'],
    problemas: [
      {
        sintoma: 'No aparecen reseñas pendientes',
        causa: 'Falta el enlace de Google o no se ha cerrado ninguna visita.',
        solucion: 'Pon el enlace en Ajustes y cierra un servicio con «Atendido».',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['reseña', 'reseñas', 'google', 'opinion', 'opinión', 'valoracion'],
    incluida: true,
  },
  {
    id: 'panel',
    nombre: 'Panel del negocio',
    categoria: 'operacion',
    resumen: 'Los números del local, sin estimaciones a ojo.',
    paraQue:
      'Saber cómo va el mes, cuántos clientes hay, qué origina las citas y qué clientes se están perdiendo.',
    como: [
      'Entra en Panel.',
      'Arriba está el resumen del Compañero y lo que toca hoy.',
      'Debajo: clientes, llaveros, citas, ingresos, actividad y origen de las citas.',
    ],
    ruta: '/barbero/panel',
    destino: 'panel',
    ventajas: ['Todo sale de visitas y citas registradas; nada inventado.'],
    problemas: [
      {
        sintoma: 'Los ingresos no cuadran con la caja',
        causa: 'JULEX calcula a precio de tarifa; la caja real (efectivo, tarjeta, bonos) no está construida.',
        solucion: 'Úsalo como referencia de tarifa, no como cierre de caja.',
      },
    ],
    perfiles: ['dueno', 'empleado'],
    palabras: ['panel', 'numeros', 'números', 'estadisticas', 'estadísticas', 'ingresos', 'como va', 'cómo va'],
    incluida: true,
  },
  {
    id: 'companero',
    nombre: 'Compañero JULEX',
    categoria: 'operacion',
    resumen: 'La forma conversacional de usar toda la app.',
    paraQue:
      'Preguntar por el negocio, pedir una acción o llegar a cualquier pantalla hablando, sin saberse el menú.',
    como: [
      'Pulsa la burbuja del Compañero en cualquier pantalla del local.',
      'Escribe como le hablarías a un compañero: «¿cómo tengo el día?», «llévame a precios».',
      'Si la acción es sensible, te enseña un resumen y espera tu confirmación.',
      'Los botones de la respuesta abren la pantalla exacta.',
    ],
    ventajas: ['Consulta datos reales, respeta permisos y no inventa.'],
    problemas: [
      {
        sintoma: 'No entiende una petición',
        causa: 'Falta contexto o la función no existe.',
        solucion: 'Reformula o pide «qué puedes hacer»; si no existe, te lo dirá.',
      },
    ],
    perfiles: ['dueno', 'empleado', 'admin'],
    palabras: ['compañero', 'asistente', 'ayuda', 'que puedes hacer', 'qué puedes hacer'],
    incluida: true,
  },
  {
    id: 'escaparate',
    nombre: 'Escaparate',
    categoria: 'crecimiento',
    resumen: 'Una página pública del local con fotos, promociones y contacto.',
    paraQue:
      'Enseñar el trabajo fuera de la app y aparecer en la red de comercios cercanos.',
    como: [
      'Entra en Escaparate desde la navegación del dueño.',
      'Publica portada, textos, galería (hasta 12 fotos), promociones y recomendaciones.',
      'Comparte el enlace y el QR.',
      'Se contrata por 5 €/mes; sin contratar, puedes prepararlo pero no publicarlo.',
    ],
    ruta: '/barbero/escaparate',
    destino: 'escaparate',
    requisitos: ['Ser dueño.', 'Complemento de Escaparate activo para publicar.'],
    ventajas: ['Da visibilidad sin depender de redes sociales.', 'Se conecta con otros comercios cercanos.'],
    problemas: [
      {
        sintoma: 'No puedo publicar',
        causa: 'El complemento no está activo o falta el precio en Stripe.',
        solucion: 'Actívalo desde la propia pantalla; si falta configuración, avisa al administrador.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['escaparate', 'vitrina', 'galeria', 'galería', 'publicar', 'fotos', 'promocion'],
    incluida: false,
    complemento: '5 €/mes',
  },
  {
    id: 'entre-colegas',
    nombre: 'Entre Colegas',
    categoria: 'crecimiento',
    resumen: 'Recomendar JULEX a otro negocio y ganar llaveros.',
    paraQue:
      'Que un local recomiende JULEX y reciba 5 llaveros para sus clientes cuando el recomendado se activa.',
    como: [
      'Entra en Entre Colegas y copia tu enlace o código.',
      'Compártelo con otro negocio.',
      'Cuando el otro local se da de alta y paga, la recomendación madura.',
      'Solicita tus llaveros desde la misma pantalla.',
    ],
    ruta: '/barbero/entre-colegas',
    destino: 'entre_colegas',
    requisitos: ['El local recomendado debe contratar y pagar.'],
    ventajas: ['Los llaveros ganados no caducan mientras el programa esté activo.'],
    problemas: [
      {
        sintoma: 'La recomendación sigue pendiente',
        causa: 'El otro local aún no ha pagado o la revisión está en curso.',
        solucion: 'Revisa el estado en la lista; si tarda, avisa al administrador.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['entre colegas', 'recomendar', 'referido', 'invitacion', 'invitación', 'ganar llaveros'],
    incluida: true,
  },
  {
    id: 'recepcion',
    nombre: 'Recepción por WhatsApp',
    categoria: 'crecimiento',
    resumen: 'Un recepcionista virtual que contesta y reserva por WhatsApp.',
    paraQue:
      'Atender mientras trabajas: pide citas, mueve, cancela, apunta en espera y avisa al dueño cuando hace falta.',
    como: [
      'Entra en Recepción y conecta el número con Meta.',
      'Ponle cara, nombre y personalidad.',
      'Empieza en modo prueba: solo te contesta a ti.',
      'Cuando esté listo, pásalo a modo real.',
    ],
    ruta: '/panel/recepcion',
    destino: 'recepcion',
    requisitos: [
      'Ser dueño.',
      'Complemento de 10 €/mes activo.',
      'Mínimo de llaveros activos que pide la configuración.',
      'Número de WhatsApp Business conectado con Meta.',
    ],
    ventajas: [
      'La cita cae en la misma agenda y en la misma ficha.',
      'Nunca hay dobles reservas: el hueco se bloquea al instante.',
      'Puedes apagar funciones concretas sin apagar todo.',
    ],
    problemas: [
      {
        sintoma: 'No puedo conectar WhatsApp',
        causa: 'Falta el complemento, los llaveros mínimos o la configuración de Meta.',
        solucion: 'Revisa los tres requisitos en la propia pantalla; el primero que falte se indica ahí.',
      },
      {
        sintoma: 'El cliente no recibe respuesta',
        causa: 'La línea está en modo prueba o desconectada.',
        solucion: 'Pásala a modo real y comprueba el estado de la conexión.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['whatsapp', 'recepcion', 'recepción', 'meta', 'linea', 'línea', 'chat'],
    incluida: false,
    complemento: '10 €/mes',
  },
  {
    id: 'asistente-llavero',
    nombre: 'Asistente del llavero',
    categoria: 'crecimiento',
    resumen: 'El chat que abre el cliente al tocar su llavero.',
    paraQue:
      'Que el cliente reserve, cancele o cuente cómo quiere el corte sin llamar ni esperar.',
    como: [
      'Se configura en Ajustes → Asistente del llavero.',
      'Ponle nombre y elige si atiende a los clientes.',
      'El cliente lo abre desde su tarjeta; el formulario sigue debajo.',
    ],
    ruta: '/barbero/ajustes#avisos',
    destino: 'ajustes_avisos',
    requisitos: ['El asistente debe estar activo.'],
    ventajas: ['El cliente habla en su idioma y el local no pierde la reserva.'],
    problemas: [
      {
        sintoma: 'El asistente no aparece en la tarjeta',
        causa: 'Está apagado en Ajustes o el cliente ya lo cerró en esa sesión.',
        solucion: 'Actívalo en Ajustes y recarga la tarjeta; el cierre es por sesión del navegador.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['asistente', 'llavero', 'chat cliente', 'recepcionista virtual'],
    incluida: true,
  },
  {
    id: 'ajustes-local',
    nombre: 'Ajustes del local',
    categoria: 'configuracion',
    resumen: 'Nombre, dirección, teléfono, color, logo y datos fiscales.',
    paraQue:
      'Que la app y la página pública digan lo mismo que el local.',
    como: [
      'Entra en Ajustes (solo el dueño).',
      'Cambia los datos y guarda.',
      'El color de marca tiñe los botones y la tarjeta.',
    ],
    ruta: '/barbero/ajustes#local',
    destino: 'ajustes_local',
    requisitos: ['Ser dueño.'],
    perfiles: ['dueno'],
    palabras: ['ajustes', 'configuracion', 'configuración', 'local', 'nombre', 'direccion', 'color', 'logo'],
    incluida: true,
  },
  {
    id: 'ajustes-horario',
    nombre: 'Horario',
    categoria: 'configuracion',
    resumen: 'Los días y horas en que el local acepta citas.',
    paraQue:
      'Que la reserva pública y el Compañero solo ofrezcan horas reales.',
    como: [
      'Ajustes → Horario.',
      'Abre los días que trabajas y marca el descanso si lo hay.',
      'Guarda: la semana entera se valida de una vez.',
    ],
    ruta: '/barbero/ajustes#horario',
    destino: 'ajustes_horario',
    requisitos: ['Ser dueño.'],
    ventajas: ['Un día cerrado no ofrece huecos aunque tenga citas antiguas.'],
    problemas: [
      {
        sintoma: 'No aparecen huecos un día que sí abres',
        causa: 'Ese día está cerrado o el descanso tapa la franja.',
        solucion: 'Revisa Horario y el descanso.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['horario', 'abrir', 'cerrar', 'descanso', 'dias', 'días'],
    incluida: true,
  },
  {
    id: 'ajustes-servicios',
    nombre: 'Servicios y precios',
    categoria: 'configuracion',
    resumen: 'El catálogo que ve el cliente y que usa la agenda.',
    paraQue:
      'Cambiar nombres, precios y duración; desactivar un servicio sin borrar el historial.',
    como: [
      'Ajustes → Servicios.',
      'Crea uno nuevo, cambia precio o minutos.',
      'Desactiva el que ya no ofreces: deja de aparecer sin romper citas pasadas.',
    ],
    ruta: '/barbero/ajustes#servicios',
    destino: 'ajustes_servicios',
    requisitos: ['Ser dueño.'],
    ventajas: ['La duración manda en la agenda y en los huecos.'],
    problemas: [
      {
        sintoma: 'Un servicio no aparece en la reserva',
        causa: 'Está desactivado.',
        solucion: 'Actívalo de nuevo en Servicios.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['precios', 'precio', 'servicios', 'tarifa', 'cambiar precio', 'duracion'],
    incluida: true,
  },
  {
    id: 'ajustes-puestos',
    nombre: 'Sillas y puestos',
    categoria: 'configuracion',
    resumen: 'Los puestos de trabajo que se pueden ocupar a la vez.',
    paraQue:
      'Que la agenda y la cola sepan cuántos clientes caben en paralelo.',
    como: [
      'Ajustes → Sillas.',
      'Añade, renombra o desactiva puestos.',
      'Deja siempre al menos uno activo.',
    ],
    ruta: '/barbero/ajustes#puestos',
    destino: 'ajustes_puestos',
    requisitos: ['Ser dueño.'],
    ventajas: ['Cada silla evita dobles reservas en el mismo puesto.'],
    perfiles: ['dueno'],
    palabras: ['silla', 'sillas', 'puesto', 'puestos', 'capacidad'],
    incluida: true,
  },
  {
    id: 'ajustes-equipo',
    nombre: 'Equipo',
    categoria: 'configuracion',
    resumen: 'Invitar empleados y quitar su acceso.',
    paraQue:
      'Que cada profesional entre con su cuenta y vea la agenda y la cola del local.',
    como: [
      'Ajustes → Equipo.',
      'Invita por correo y nombre.',
      'El empleado recibe una contraseña temporal; puede cambiarla al entrar.',
    ],
    ruta: '/barbero/ajustes#equipo',
    destino: 'ajustes_equipo',
    requisitos: ['Ser dueño.'],
    ventajas: ['El empleado no puede tocar precios, horarios ni ajustes del local.'],
    problemas: [
      {
        sintoma: 'No puedo invitar a alguien',
        causa: 'El correo ya tiene una cuenta o ya es de otro local.',
        solucion: 'Usa otro correo o pide al administrador que lo revise.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['equipo', 'empleado', 'barbero', 'invitar', 'trabajador'],
    incluida: true,
  },
  {
    id: 'ajustes-cuota',
    nombre: 'Cuota y pagos',
    categoria: 'cuenta',
    resumen: 'La suscripción de 25 €/mes, el método de pago y las facturas.',
    paraQue:
      'Ver qué incluye, actualizar la tarjeta y descargar facturas sin llamar a nadie.',
    como: [
      'Ajustes → Tu cuota JULEX.',
      'Consulta el estado y el próximo pago.',
      'Abre el portal de Stripe para cambiar la tarjeta o las facturas.',
    ],
    ruta: '/barbero/ajustes#cuota',
    destino: 'ajustes_cuota',
    requisitos: ['Ser dueño.'],
    ventajas: ['La cuota es plana y no sube con los llaveros.'],
    problemas: [
      {
        sintoma: 'La cuenta está en solo lectura',
        causa: 'La cuota lleva más de 8 días vencida.',
        solucion: 'Regulariza el pago desde el portal; al pagar vuelve el acceso completo.',
      },
      {
        sintoma: 'Está suspendida',
        causa: 'La cuota lleva más de 15 días vencida.',
        solucion: 'Paga desde el portal o contacta con el administrador; la suspensión manual no se revierte sola.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['cuota', 'pago', 'factura', 'suscripcion', 'suscripción', 'stripe', '25'],
    incluida: true,
  },
  {
    id: 'ajustes-avisos',
    nombre: 'Avisos y asistente',
    categoria: 'configuracion',
    resumen: 'El enlace de reseñas y el asistente del llavero.',
    paraQue:
      'Que las peticiones de reseña y el chat del cliente funcionen con la voz del local.',
    como: [
      'Ajustes → Avisos y mensajes.',
      'Guarda el enlace de Google.',
      'Configura el nombre del asistente y si atiende a clientes.',
    ],
    ruta: '/barbero/ajustes#avisos',
    destino: 'ajustes_avisos',
    requisitos: ['Ser dueño.'],
    perfiles: ['dueno'],
    palabras: ['avisos', 'reseñas', 'asistente', 'google', 'mensajes'],
    incluida: true,
  },
  {
    id: 'cumplimiento',
    nombre: 'Privacidad y cumplimiento',
    categoria: 'cuenta',
    resumen: 'Consentimientos, solicitudes de baja y textos legales.',
    paraQue:
      'Cumplir con la protección de datos sin tener que entender la ley: el cliente da su consentimiento y puede pedir su baja.',
    como: [
      'Los consentimientos se marcan en la ficha del cliente.',
      'Las solicitudes de baja llegan a Ajustes → Cumplimiento.',
      'Los textos legales están en /legal y en la página de cada local.',
    ],
    ruta: '/barbero/ajustes#cumplimiento',
    destino: 'ajustes_privacidad',
    ventajas: ['Cada consentimiento queda con fecha y no se puede inventar.'],
    problemas: [
      {
        sintoma: 'Un cliente pide borrar sus datos',
        causa: 'Quiere ejercer su derecho de supresión.',
        solucion: 'No borres a mano: usa la solicitud de baja y el flujo de cumplimiento.',
      },
    ],
    perfiles: ['dueno'],
    palabras: ['privacidad', 'rgpd', 'consentimiento', 'baja', 'borrar datos', 'legal'],
    incluida: true,
  },
  {
    id: 'admin',
    nombre: 'Administración de JULEX',
    categoria: 'administracion',
    resumen: 'Locales, cuentas, llaveros y cobros de toda la plataforma.',
    paraQue:
      'El administrador crea locales, revisa cobros, envía llaveros y atiende incidencias.',
    como: [
      'Entra en /admin con una cuenta de administrador.',
      'Crea un local con su barbero y su primera silla.',
      'Revisa cobros, pedidos y bajas.',
      'Abre la ficha de un local para cambiar su cuenta o sus llaveros.',
    ],
    ruta: '/admin',
    destino: 'admin',
    requisitos: ['Cuenta en la tabla de administradores.'],
    perfiles: ['admin'],
    palabras: ['admin', 'administrador', 'locales', 'plataforma', 'cobros'],
    incluida: true,
  },
  {
    id: 'admin-local',
    nombre: 'Ficha de un local (admin)',
    categoria: 'administracion',
    resumen: 'Cuenta, cobro, envío y llaveros de un local concreto.',
    paraQue:
      'Resolver una incidencia de un local sin tocar su día a día.',
    como: [
      'Desde /admin, abre el local.',
      'Cambia tipo de negocio, cuenta, cobro o llaveros.',
      'Marca un mes pagado o suspende con una nota.',
    ],
    ruta: '/admin/local/:barberia',
    destino: 'admin_local',
    requisitos: ['Ser administrador.', 'Tener el identificador del local.'],
    perfiles: ['admin'],
    palabras: ['local', 'ficha local', 'admin local', 'suspender', 'cobro'],
    incluida: true,
  },
  {
    id: 'alta-negocio',
    nombre: 'Alta de negocio',
    categoria: 'cuenta',
    resumen: 'Contratar JULEX desde la web, con pago incluido.',
    paraQue:
      'Que un negocio nuevo se dé de alta solo, pague la primera mensualidad y reciba sus llaveros.',
    como: [
      'Rellena /alta con los datos del negocio y la dirección de envío.',
      'Elige los llaveros (10 incluidos; más, de 5 en 5).',
      'Paga con Stripe: se crea la cuenta, los servicios y el horario.',
    ],
    ruta: '/alta',
    destino: 'alta_negocio',
    ventajas: ['No hace falta que el administrador cree el local a mano.'],
    perfiles: ['visitante', 'dueno'],
    palabras: ['alta', 'contratar', 'darme de alta', 'empezar', 'precio'],
    incluida: true,
  },
  {
    id: 'funciones',
    nombre: 'Página de funciones',
    categoria: 'cuenta',
    resumen: 'Qué hace JULEX, contado para quien aún no lo usa.',
    paraQue:
      'Entender el producto antes de contratarlo o enseñárselo a otro negocio.',
    como: ['Abre /funciones desde la portada o compártela.'],
    ruta: '/funciones',
    destino: 'funciones',
    perfiles: ['dueno', 'empleado', 'visitante'],
    palabras: ['funciones', 'que hace julex', 'qué hace julex', 'producto'],
    incluida: true,
  },
  {
    id: 'legal',
    nombre: 'Textos legales',
    categoria: 'cuenta',
    resumen: 'Aviso legal, privacidad, cookies, condiciones y encargo de tratamiento.',
    paraQue:
      'Consultar o compartir las condiciones reales del servicio.',
    como: ['Abre /legal y elige el documento.', 'Cada local tiene además sus páginas legales propias.'],
    ruta: '/legal',
    destino: 'legal',
    perfiles: ['dueno', 'empleado', 'visitante', 'cliente'],
    palabras: ['legal', 'aviso legal', 'privacidad', 'cookies', 'condiciones', 'contrato'],
    incluida: true,
  },
];

/* ------------------------------------------------------------------ */
/* Destinos de navegación                                              */
/* ------------------------------------------------------------------ */

export const DESTINOS: Destino[] = [
  {
    id: 'cola',
    etiqueta: 'Ir a la cola',
    descripcion: 'El mostrador y la cola de hoy.',
    ruta: '/barbero/cola',
    perfiles: ['dueno', 'empleado'],
    icono: 'cola',
  },
  {
    id: 'agenda',
    etiqueta: 'Abrir la agenda',
    descripcion: 'La agenda del día.',
    ruta: '/barbero/agenda',
    perfiles: ['dueno', 'empleado'],
    icono: 'agenda',
  },
  {
    id: 'agenda_nueva',
    etiqueta: 'Nueva cita',
    descripcion: 'Abrir la agenda con el formulario de cita.',
    ruta: '/barbero/agenda?nueva=1',
    perfiles: ['dueno', 'empleado'],
    icono: 'agenda',
  },
  {
    id: 'agenda_manana',
    etiqueta: 'Ver mañana',
    descripcion: 'La agenda de mañana.',
    ruta: '/barbero/agenda?fecha=:fecha',
    perfiles: ['dueno', 'empleado'],
    icono: 'agenda',
  },
  {
    id: 'clientes',
    etiqueta: 'Ver clientes',
    descripcion: 'El directorio completo.',
    ruta: '/barbero/clientes',
    perfiles: ['dueno', 'empleado'],
    icono: 'clientes',
  },
  {
    id: 'clientes_inactivos',
    etiqueta: 'Ver clientes sin venir',
    descripcion: 'El directorio filtrado por inactivos.',
    ruta: '/barbero/clientes?filtro=inactivos',
    perfiles: ['dueno', 'empleado'],
    icono: 'clientes',
  },
  {
    id: 'clientes_activos',
    etiqueta: 'Ver clientes activos',
    descripcion: 'El directorio filtrado por activos.',
    ruta: '/barbero/clientes?filtro=activos',
    perfiles: ['dueno', 'empleado'],
    icono: 'clientes',
  },
  {
    id: 'cliente',
    etiqueta: 'Abrir ficha',
    descripcion: 'La ficha de un cliente concreto.',
    ruta: '/barbero/clientes/:cliente',
    perfiles: ['dueno', 'empleado'],
    requiere: ['cliente'],
    icono: 'clientes',
  },
  {
    id: 'cliente_editar',
    etiqueta: 'Editar ficha',
    descripcion: 'La ficha de un cliente, con la edición abierta.',
    ruta: '/barbero/clientes/:cliente?editar=1',
    perfiles: ['dueno', 'empleado'],
    requiere: ['cliente'],
    icono: 'clientes',
  },
  {
    id: 'alta_cliente',
    etiqueta: 'Nuevo cliente',
    descripcion: 'El formulario de alta de cliente.',
    ruta: '/barbero/alta',
    perfiles: ['dueno', 'empleado'],
    icono: 'clientes',
  },
  {
    id: 'panel',
    etiqueta: 'Abrir el panel',
    descripcion: 'Los números y el resumen del negocio.',
    ruta: '/barbero/panel',
    perfiles: ['dueno', 'empleado'],
    icono: 'panel',
  },
  {
    id: 'panel_resenas',
    etiqueta: 'Ver reseñas pendientes',
    descripcion: 'Las reseñas que toca pedir.',
    ruta: '/barbero/panel#resenas',
    perfiles: ['dueno', 'empleado'],
    icono: 'panel',
  },
  {
    id: 'panel_inactivos',
    etiqueta: 'Ver clientes perdidos',
    descripcion: 'Los clientes que llevan más de 60 días sin venir.',
    ruta: '/barbero/panel#sin-venir',
    perfiles: ['dueno', 'empleado'],
    icono: 'panel',
  },
  {
    id: 'escaparate',
    etiqueta: 'Abrir Escaparate',
    descripcion: 'La página pública y su galería.',
    ruta: '/barbero/escaparate',
    perfiles: ['dueno'],
    icono: 'escaparate',
  },
  {
    id: 'entre_colegas',
    etiqueta: 'Abrir Entre Colegas',
    descripcion: 'Recomendar JULEX y ganar llaveros.',
    ruta: '/barbero/entre-colegas',
    perfiles: ['dueno'],
    icono: 'equipo',
  },
  {
    id: 'recepcion',
    etiqueta: 'Abrir Recepción',
    descripcion: 'WhatsApp, modo prueba y actividad.',
    ruta: '/panel/recepcion',
    perfiles: ['dueno'],
    icono: 'equipo',
  },
  {
    id: 'ajustes',
    etiqueta: 'Abrir ajustes',
    descripcion: 'La configuración del local.',
    ruta: '/barbero/ajustes',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_local',
    etiqueta: 'Datos del local',
    descripcion: 'Nombre, dirección, color y datos fiscales.',
    ruta: '/barbero/ajustes#local',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_horario',
    etiqueta: 'Horario',
    descripcion: 'Los días y horas de apertura.',
    ruta: '/barbero/ajustes#horario',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_servicios',
    etiqueta: 'Servicios y precios',
    descripcion: 'El catálogo y sus tarifas.',
    ruta: '/barbero/ajustes#servicios',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_puestos',
    etiqueta: 'Sillas y puestos',
    descripcion: 'Los puestos de trabajo.',
    ruta: '/barbero/ajustes#puestos',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_equipo',
    etiqueta: 'Equipo',
    descripcion: 'Invitar o quitar empleados.',
    ruta: '/barbero/ajustes#equipo',
    perfiles: ['dueno'],
    icono: 'equipo',
  },
  {
    id: 'ajustes_cuota',
    etiqueta: 'Cuota y pagos',
    descripcion: 'La suscripción y las facturas.',
    ruta: '/barbero/ajustes#cuota',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_avisos',
    etiqueta: 'Avisos y asistente',
    descripcion: 'Reseñas y asistente del llavero.',
    ruta: '/barbero/ajustes#avisos',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'ajustes_privacidad',
    etiqueta: 'Privacidad',
    descripcion: 'Consentimientos, bajas y textos legales.',
    ruta: '/barbero/ajustes#cumplimiento',
    perfiles: ['dueno'],
    icono: 'ajustes',
  },
  {
    id: 'admin',
    etiqueta: 'Ir al panel de administración',
    descripcion: 'Locales, cobros y llaveros.',
    ruta: '/admin',
    perfiles: ['admin'],
    icono: 'admin',
  },
  {
    id: 'admin_local',
    etiqueta: 'Abrir ficha del local',
    descripcion: 'Cuenta, cobro y llaveros de un local.',
    ruta: '/admin/local/:barberia',
    perfiles: ['admin'],
    requiere: ['barberia'],
    icono: 'admin',
  },
  {
    id: 'funciones',
    etiqueta: 'Ver funciones',
    descripcion: 'Qué hace JULEX.',
    ruta: '/funciones',
    perfiles: ['dueno', 'empleado', 'admin', 'cliente', 'visitante'],
  },
  {
    id: 'alta_negocio',
    etiqueta: 'Darme de alta',
    descripcion: 'Contratar JULEX.',
    ruta: '/alta',
    perfiles: ['dueno', 'empleado', 'admin', 'visitante'],
  },
  {
    id: 'legal',
    etiqueta: 'Ver textos legales',
    descripcion: 'Aviso legal y privacidad.',
    ruta: '/legal',
    perfiles: ['dueno', 'empleado', 'admin', 'cliente', 'visitante'],
  },
];

/* ------------------------------------------------------------------ */
/* Permisos                                                            */
/* ------------------------------------------------------------------ */

export interface Permisos {
  verPanel: boolean;
  verClientes: boolean;
  editarClientes: boolean;
  verAgenda: boolean;
  crearCitas: boolean;
  editarCitas: boolean;
  cancelarCitas: boolean;
  gestionarCola: boolean;
  verAjustes: boolean;
  editarLocal: boolean;
  editarServicios: boolean;
  editarHorario: boolean;
  editarSillas: boolean;
  gestionarEquipo: boolean;
  verCuota: boolean;
  verEscaparate: boolean;
  verRecepcion: boolean;
  verEntreColegas: boolean;
  verAdmin: boolean;
  escribir: boolean;
}

export function permisosDe(perfil: Perfil, estadoCobro = 'al_dia'): Permisos {
  const bloqueado = estadoCobro === 'lectura' || estadoCobro === 'suspendido';
  const dueno = perfil === 'dueno';
  const equipo = perfil === 'dueno' || perfil === 'empleado';
  const admin = perfil === 'admin';

  return {
    verPanel: equipo,
    verClientes: equipo,
    editarClientes: equipo && !bloqueado,
    verAgenda: equipo,
    crearCitas: equipo && !bloqueado,
    editarCitas: equipo && !bloqueado,
    cancelarCitas: equipo && !bloqueado,
    gestionarCola: equipo && !bloqueado,
    verAjustes: dueno,
    editarLocal: dueno && !bloqueado,
    editarServicios: dueno && !bloqueado,
    editarHorario: dueno && !bloqueado,
    editarSillas: dueno && !bloqueado,
    gestionarEquipo: dueno && !bloqueado,
    verCuota: dueno,
    verEscaparate: dueno,
    verRecepcion: dueno,
    verEntreColegas: dueno,
    verAdmin: admin,
    escribir: (equipo && !bloqueado) || admin,
  };
}

/** Motivo legible cuando algo no está disponible. */
export function motivoNoDisponible(
  funcion: Funcion,
  perfil: Perfil,
  estadoCobro = 'al_dia',
): string | null {
  if (!funcion.perfiles.includes(perfil)) {
    if (perfil === 'empleado') {
      return 'Esa parte solo la puede abrir el dueño del local.';
    }
    if (perfil === 'cliente') {
      return 'Esa parte es interna del negocio; el cliente no tiene acceso.';
    }
    return 'Tu perfil no tiene acceso a esa función.';
  }
  if (
    (estadoCobro === 'lectura' || estadoCobro === 'suspendido') &&
    !['panel', 'clientes', 'ficha', 'ajustes-cuota', 'cumplimiento', 'legal'].includes(funcion.id)
  ) {
    return 'La cuenta está en solo lectura o suspendida: puedes consultar, pero no crear ni editar.';
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Búsqueda y navegación                                               */
/* ------------------------------------------------------------------ */

export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PALABRAS_VACIAS = new Set([
  'de', 'la', 'el', 'los', 'las', 'un', 'una', 'unos', 'unas', 'que', 'como',
  'donde', 'cuando', 'cuanto', 'para', 'por', 'con', 'sin', 'mi', 'me', 'te',
  'se', 'lo', 'le', 'al', 'del', 'en', 'y', 'o', 'a', 'es', 'son', 'esta',
  'este', 'esto', 'eso', 'tengo', 'puedo', 'hacer', 'quiero', 'necesito',
  'hay', 'mas', 'muy', 'ya', 'si', 'no', 'the', 'of', 'to',
]);

/** Busca funciones por nombre, descripción y palabras clave. */
export function buscarFunciones(consulta: string, limite = 6, perfil?: Perfil): Funcion[] {
  const q = normalizar(consulta);
  const disponibles = perfil ? FUNCIONES.filter((f) => f.perfiles.includes(perfil)) : FUNCIONES;
  if (!q) return disponibles.slice(0, limite);

  const palabras = q.split(' ').filter((p) => p.length > 2 && !PALABRAS_VACIAS.has(p));
  if (!palabras.length) return disponibles.slice(0, limite);

  return disponibles
    .map((f) => {
      const nombre = normalizar(f.nombre);
      const claves = normalizar(f.palabras.join(' '));
      const texto = normalizar(`${f.nombre} ${f.resumen} ${f.paraQue} ${f.como.join(' ')} ${f.palabras.join(' ')}`);
      let puntos = 0;
      if (nombre === q) puntos += 40;
      if (nombre.includes(q)) puntos += 20;
      if (claves.includes(q)) puntos += 12;
      if (texto.includes(q)) puntos += 8;
      for (const p of palabras) {
        if (nombre.includes(p)) puntos += 8;
        else if (claves.includes(p)) puntos += 5;
        else if (texto.includes(p)) puntos += 2;
      }
      return { f, puntos };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, limite)
    .map((x) => x.f);
}

export function funcionPorId(id: string): Funcion | undefined {
  return FUNCIONES.find((f) => f.id === id);
}

export function destinoPorId(id: string): Destino | undefined {
  return DESTINOS.find((d) => d.id === id);
}

export interface ContextoNavegacion {
  perfil: Perfil;
  barberiaId?: string | null;
  slug?: string | null;
  clienteId?: string | null;
  fecha?: string | null;
}

/**
 * Resuelve un destino a una ruta real. Devuelve error si el perfil no
 * puede, si falta un parámetro o si el id no existe. Es la misma
 * validación que usa el servidor antes de enseñar un botón.
 */
export function resolverDestino(
  id: string,
  contexto: ContextoNavegacion,
): { ok: true; ruta: string; etiqueta: string } | { ok: false; error: string } {
  const destino = destinoPorId(id);
  if (!destino) return { ok: false, error: 'destino_desconocido' };
  if (!destino.perfiles.includes(contexto.perfil)) {
    return { ok: false, error: 'sin_permiso' };
  }

  let ruta = destino.ruta;
  if (ruta.includes(':cliente')) {
    if (!contexto.clienteId) return { ok: false, error: 'falta_cliente' };
    ruta = ruta.replace(':cliente', encodeURIComponent(contexto.clienteId));
  }
  if (ruta.includes(':barberia')) {
    if (!contexto.barberiaId) return { ok: false, error: 'falta_barberia' };
    ruta = ruta.replace(':barberia', encodeURIComponent(contexto.barberiaId));
  }
  if (ruta.includes(':slug')) {
    if (!contexto.slug) return { ok: false, error: 'falta_slug' };
    ruta = ruta.replace(':slug', encodeURIComponent(contexto.slug));
  }
  if (ruta.includes(':fecha')) {
    if (!contexto.fecha) return { ok: false, error: 'falta_fecha' };
    ruta = ruta.replace(':fecha', encodeURIComponent(contexto.fecha));
  }
  return { ok: true, ruta, etiqueta: destino.etiqueta };
}

/** Índice compacto para el prompt: nombre y destino, sin párrafos. */
export function indiceParaPrompt(perfil: Perfil): string {
  return FUNCIONES.filter((f) => f.perfiles.includes(perfil))
    .map((f) => {
      const donde = f.destino ? ` → ${f.destino}` : f.ruta ? ` → ${f.ruta}` : '';
      return `- ${f.nombre}: ${f.resumen}${donde}`;
    })
    .join('\n');
}
