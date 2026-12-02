/**
 * Pruebas del Compañero: catálogo, permisos, cálculos y herramientas.
 *
 *   node tests/companero.mjs
 *
 * Sin Deno, sin Supabase y sin clave. Lo que se prueba es la lógica que
 * decide qué puede hacer el agente y qué datos devuelve; el navegador y
 * la Edge Function se prueban aparte.
 */
import {
  FUNCIONES,
  DESTINOS,
  CUOTA,
  PLAN,
  buscarFunciones,
  permisosDe,
  resolverDestino,
  indiceParaPrompt,
} from '../supabase/functions/companero/catalogo.ts';
import {
  resumenNegocio,
  clientesQueDeberianVolver,
  clientesSinVenir,
  agendaEntre,
  conclusiones,
} from '../supabase/functions/companero/consultas.ts';
import { crearHerramientas, ESQUEMAS } from '../supabase/functions/companero/herramientas.ts';
import {
  construirSistema,
  requiereHistorialConversacion,
  saludoInicial,
} from '../supabase/functions/companero/prompt.ts';
import { validarArgumentos, ErrorDeArgumentos } from '../supabase/functions/asistente/engine.ts';

let fallos = 0;
let total = 0;
function ok(condicion, titulo, detalle = '') {
  total++;
  if (!condicion) fallos++;
  console.log(`${condicion ? '  ok  ' : ' FALLO'} ${titulo}${detalle ? ` — ${detalle}` : ''}`);
}

/* 1. El catálogo no inventa rutas ni destinos. */
{
  const ids = new Set();
  let duplicados = 0;
  for (const f of FUNCIONES) {
    if (ids.has(f.id)) duplicados++;
    ids.add(f.id);
    ok(f.ruta === undefined || f.ruta.startsWith('/'), `Ruta real: ${f.id}`, f.ruta ?? 'sin ruta');
    ok(f.palabras.length > 0 && f.paraQue.length > 20, `Ficha completa: ${f.id}`);
  }
  ok(duplicados === 0, 'No hay funciones duplicadas');

  const destinos = new Set(DESTINOS.map((d) => d.id));
  for (const f of FUNCIONES) {
    if (f.destino) ok(destinos.has(f.destino), `El destino ${f.destino} existe (${f.id})`);
  }
  for (const d of DESTINOS) {
    ok(d.ruta.startsWith('/'), `Destino con ruta real: ${d.id}`, d.ruta);
  }
  ok(FUNCIONES.length >= 25, 'El catálogo cubre la app', `${FUNCIONES.length} funciones`);
}

/* 2. Permisos por perfil y por estado de cobro. */
{
  const dueno = permisosDe('dueno');
  const empleado = permisosDe('empleado');
  const lectura = permisosDe('dueno', 'lectura');
  ok(dueno.editarServicios && dueno.gestionarEquipo && dueno.verEscaparate, 'El dueño puede configurar');
  ok(!empleado.editarServicios && !empleado.verAjustes && empleado.crearCitas, 'El empleado atiende, no configura');
  ok(!lectura.escribir && !lectura.crearCitas && lectura.verPanel, 'La cuenta en lectura consulta pero no escribe');
  ok(permisosDe('admin').verAdmin, 'El admin tiene su propia puerta');
}

/* 3. Navegación validada: nada de rutas inventadas. */
{
  const dueno = resolverDestino('clientes_inactivos', { perfil: 'dueno' });
  ok(dueno.ok && dueno.ruta === '/barbero/clientes?filtro=inactivos', 'Filtro de inactivos resuelto', dueno.ruta);

  const cliente = resolverDestino('cliente', { perfil: 'dueno', clienteId: 'c-1' });
  ok(cliente.ok && cliente.ruta === '/barbero/clientes/c-1', 'Ficha de un cliente resuelta');

  const sinId = resolverDestino('cliente', { perfil: 'dueno' });
  ok(!sinId.ok && sinId.error === 'falta_cliente', 'Sin cliente no se inventa la ficha');

  const empleado = resolverDestino('ajustes_servicios', { perfil: 'empleado' });
  ok(!empleado.ok && empleado.error === 'sin_permiso', 'El empleado no puede ir a ajustes');

  const admin = resolverDestino('admin_local', { perfil: 'admin', barberiaId: 'b-1' });
  ok(admin.ok && admin.ruta === '/admin/local/b-1', 'El admin llega a la ficha del local');

  const desconocido = resolverDestino('no_existe', { perfil: 'dueno' });
  ok(!desconocido.ok && desconocido.error === 'destino_desconocido', 'Un destino inventado se rechaza');
}

/* 4. El índice del prompt no es un muro: solo nombre y resumen. */
{
  const indice = indiceParaPrompt('empleado');
  ok(indice.includes('Agenda') && !indice.includes('Ajustes del local'), 'El índice se adapta al perfil');
  ok(indice.length < 6000, 'El índice es compacto', `${indice.length} caracteres`);
  ok(CUOTA.mensual === 25 && PLAN.complementos.length >= 3, 'Los precios reales están en el catálogo');
}

/* 5. Cálculos del negocio con datos reales. */
{
  const ahora = new Date('2026-12-02T10:00:00Z');
  const datos = {
    ahora,
    zona: 'Europe/Madrid',
    clientes: [
      { id: 'c1', nombre: 'Marco Ruiz', telefono: '611', creadoEn: '2026-11-01T10:00:00Z', consentimientos: { marketing: true } },
      { id: 'c2', nombre: 'Luis Ferrer', telefono: '622', creadoEn: '2026-01-01T10:00:00Z', consentimientos: { marketing: false } },
      { id: 'c3', nombre: 'Ana Gil', telefono: '633', creadoEn: '2026-11-15T10:00:00Z', consentimientos: { promociones: true } },
    ],
    citas: [
      { id: 'a1', clienteId: 'c1', servicioId: 's1', inicio: '2026-12-02T09:00:00Z', estado: 'confirmada', barberoId: 'b1' },
      { id: 'a2', clienteId: 'c3', servicioId: 's2', inicio: '2026-12-03T09:00:00Z', estado: 'pendiente', barberoId: 'b1' },
    ],
    servicios: [
      { id: 's1', nombre: 'Corte', precio: 18, minutos: 30 },
      { id: 's2', nombre: 'Corte + barba', precio: 25, minutos: 45 },
    ],
    visitas: [
      { id: 'v1', clienteId: 'c1', servicioId: 's1', fecha: '2026-12-01T10:00:00Z', precio: 18 },
      { id: 'v2', clienteId: 'c2', servicioId: 's1', fecha: '2026-08-01T10:00:00Z', precio: 18 },
    ],
    llaveros: [
      { id: 'l1', estado: 'activo' },
      { id: 'l2', estado: 'sin_asignar' },
    ],
    cola: [{ id: 'q1', clienteId: 'c1', estado: 'esperando', llegadaEn: '2026-12-02T09:30:00Z' }],
    esperas: [{ id: 'e1', nombre: 'Pablo', estado: 'esperando' }],
    barberos: [{ id: 'b1', nombre: 'Pablo' }],
  };

  const r = resumenNegocio(datos);
  ok(r.hoy.citas === 1 && r.manana.citas === 1, 'Cuenta las citas de hoy y mañana', JSON.stringify(r.hoy));
  ok(r.mes.ingresos === 18, 'Los ingresos salen de las visitas', String(r.mes.ingresos));
  ok(r.clientes.total === 3 && r.clientes.inactivos60 === 1, 'Distingue activos e inactivos', JSON.stringify(r.clientes));
  ok(r.topServicio?.nombre === 'Corte', 'Sabe el servicio más pedido', r.topServicio?.nombre);
  ok(r.llaveros.activos === 1 && r.llaveros.sinAsignar === 1, 'Cuenta los llaveros');

  const vuelven = clientesQueDeberianVolver(datos, 21, 10);
  ok(vuelven.length >= 1 && vuelven[0].id === 'c2', 'Detecta a quién ya toca volver', JSON.stringify(vuelven.map((x) => x.id)));
  ok(vuelven[0].dias > 90, 'Los días se calculan desde la última visita', String(vuelven[0].dias));

  const perdidos = clientesSinVenir(datos, 60, 10);
  ok(perdidos.some((x) => x.id === 'c2') && !perdidos.some((x) => x.id === 'c1'), 'El filtro de 60 días no muerde a los activos');

  const agenda = agendaEntre(datos, '2026-12-02', '2026-12-02');
  ok(agenda.length === 1 && agenda[0].cliente === 'Marco Ruiz', 'La agenda del día trae al cliente');
  ok(conclusiones(datos).some((x) => x.includes('esperando')), 'Las conclusiones salen de los datos');
}

/* 6. Herramientas: consultar sí, escribir solo con propuesta. */
{
  const llamadas = [];
  let propuesta = null;
  const contexto = {
    perfil: 'dueno',
    barberiaId: 'b1',
    barberoId: 'u1',
    nombreUsuario: 'Pablo',
    local: { nombre: 'Barbería Pablo', slug: 'barberia-pablo', zona: 'Europe/Madrid', estadoCobro: 'al_dia' },
    acciones: [],
    rpc: async (funcion, argumentos) => {
      llamadas.push({ funcion, argumentos });
      if (funcion === 'companero_resumen') return { data: { hoy: { citas: 2 } }, error: null };
      if (funcion === 'companero_clientes') return { data: [{ id: 'c1', nombre: 'Marco Ruiz', telefono: '611 224 883' }], error: null };
      if (funcion === 'companero_servicios') return { data: [{ id: 's1', nombre: 'Corte', minutos: 30, precio: 18 }], error: null };
      if (funcion === 'companero_huecos') return { data: ['2026-12-03T16:00:00.000Z'], error: null };
      if (funcion === 'companero_agenda') return { data: [{ id: 'a1', inicio: '2026-12-04T16:00:00.000Z', estado: 'confirmada', cliente: 'Marco Ruiz', cliente_id: 'c1', servicio: 'Corte', servicio_id: 's1', minutos: 30, precio: 18 }], error: null };
      return { data: null, error: null };
    },
    proponer: async (p) => {
      propuesta = p;
      return { id: 'prop-1' };
    },
  };

  const herramientas = crearHerramientas(contexto);
  const porNombre = (n) => herramientas.find((h) => h.nombre === n);
  ok(porNombre('crear_cita'), 'El dueño tiene la herramienta de crear cita');
  ok(porNombre('navegar') && porNombre('buscar_funcion'), 'Y las de navegar y explicar');

  const resumen = await porNombre('resumen_negocio').ejecutar({});
  ok(resumen.hoy.citas === 2, 'Consulta el resumen real');
  ok(contexto.acciones.some((a) => a.tipo === 'navegar' && a.ruta === '/barbero/panel'), 'El resumen trae botón al panel');

  const creada = await porNombre('crear_cita').ejecutar({
    cliente: 'Marco',
    servicio: 'Corte',
    inicio: '2026-12-03T17:00',
  });
  ok(creada.propuesta === true && creada.requiere_confirmacion === true, 'Crear cita devuelve una propuesta, no una cita');
  ok(propuesta?.herramienta === 'crear_cita', 'La propuesta guarda la herramienta');
  ok(propuesta?.argumentos?.cliente_id === 'c1' && propuesta?.argumentos?.servicio_id === 's1', 'La propuesta guarda los ids resueltos');
  ok(propuesta?.argumentos?.inicio === '2026-12-03T16:00:00.000Z', 'La hora local se convierte al instante correcto', propuesta?.argumentos?.inicio);
  ok(contexto.acciones.some((a) => a.tipo === 'confirmar' && a.propuestaId === 'prop-1'), 'La propuesta trae botón de confirmar');

  const mala = await porNombre('crear_cita').ejecutar({
    cliente: 'Marco',
    servicio: 'Corte',
    inicio: '2026-12-03T18:00',
  });
  ok(mala.error === 'hueco_no_disponible' && Array.isArray(mala.horas), 'No propone una hora que no está libre');

  let falta = false;
  try {
    validarArgumentos(ESQUEMAS.crear_cita, { cliente: 'Marco', servicio: 'Corte' });
  } catch (e) {
    falta = e instanceof ErrorDeArgumentos && e.message === 'falta_inicio';
  }
  ok(falta, 'La validación del servidor exige la hora');

  const nav = await porNombre('navegar').ejecutar({ destino: 'clientes_inactivos' });
  ok(nav.navegado && nav.ruta === '/barbero/clientes?filtro=inactivos', 'Navegar devuelve una ruta real', nav.ruta);
  const navMala = await porNombre('navegar').ejecutar({ destino: 'sitio_inventado' });
  ok(navMala.error === 'destino_desconocido', 'Un destino inventado no produce botón');

  const mensaje = await porNombre('preparar_mensaje').ejecutar({ cliente: 'Marco', motivo: 'reactivacion' });
  ok(mensaje.preparado && mensaje.texto.includes('Marco'), 'Prepara el mensaje sin enviarlo');
  ok(contexto.acciones.some((a) => a.tipo === 'whatsapp'), 'Ofrece abrir WhatsApp');
}

/* 7. El empleado no recibe herramientas de configuración ni de escritura sensible. */
{
  const contexto = {
    perfil: 'empleado',
    barberiaId: 'b1',
    barberoId: 'u2',
    nombreUsuario: 'Ana',
    local: { nombre: 'Barbería Pablo', slug: 'barberia-pablo', zona: 'Europe/Madrid', estadoCobro: 'al_dia' },
    acciones: [],
    rpc: async () => ({ data: null, error: null }),
    proponer: async () => ({ id: 'p' }),
  };
  const nombres = crearHerramientas(contexto).map((h) => h.nombre);
  ok(nombres.includes('crear_cita') && nombres.includes('cola'), 'El empleado puede atender');
  ok(!nombres.includes('suscripcion'), 'El empleado no gestiona la cuota');
  ok(!nombres.includes('escaparate_estado'), 'El empleado no ve el escaparate');

  const bloqueado = crearHerramientas({ ...contexto, local: { ...contexto.local, estadoCobro: 'lectura' } }).map((h) => h.nombre);
  ok(!bloqueado.includes('crear_cita') && bloqueado.includes('resumen_negocio'), 'En solo lectura no hay herramientas de escritura');
}

/* 8. El historial solo se usa si el usuario hace un seguimiento explícito. */
{
  ok(!requiereHistorialConversacion('¿Qué barbería soy?'), 'Una pregunta nueva no hereda la respuesta anterior');
  ok(!requiereHistorialConversacion('¿Cuántas citas tengo hoy?'), 'Una consulta de agenda independiente empieza limpia');
  ok(!requiereHistorialConversacion('Dime los datos de Barbería Centro'), 'Una petición sobre otro local no hereda contexto previo');
  ok(requiereHistorialConversacion('¿Y mañana?'), 'Una pregunta breve de continuación conserva el intercambio anterior');
  ok(requiereHistorialConversacion('¿Puedes abrir eso?'), 'Una referencia explícita conserva el intercambio anterior');
  ok(requiereHistorialConversacion('¿Y el precio de ese servicio?'), 'Una pregunta sobre un dato anterior conserva el intercambio anterior');
}

/* 9. El prompt lleva datos, perfil y reglas; no es un muro. */
{
  const sistema = construirSistema({
    perfil: 'dueno',
    nombreUsuario: 'Pablo',
    local: { nombre: 'Barbería Pablo', slug: 'barberia-pablo', zona: 'Europe/Madrid', estadoCobro: 'al_dia' },
    pantalla: '/barbero/panel',
    resumen: { hoy: { citas: 3, atendidas: 1, pendientes: 2, noVino: 0 }, manana: { citas: 2 }, semana: { citas: 9, ingresos: 180 }, mes: { citas: 30, ingresos: 540, nuevosClientes: 4 }, clientes: { total: 20, activos30: 12, inactivos60: 3, deberianVolver: 4 }, llaveros: { total: 15, activos: 12, sinAsignar: 3 }, cola: { esperando: 1, enSillon: 1 }, esperas: 0, resenasPendientes: 2, topServicio: { nombre: 'Corte', veces: 18 }, topDia: null, topEmpleado: null },
    mensaje: '¿dónde cambio los precios?',
  });
  ok(sistema.includes('Compañero JULEX') && sistema.includes('Barbería Pablo'), 'Sabe quién es y dónde trabaja');
  ok(sistema.includes('540') && sistema.includes('3 citas'), 'Lleva las cifras reales');
  ok(sistema.includes('Servicios y precios') && sistema.toLowerCase().includes('no inventes'), 'Encuentra la ficha y lleva la regla de no inventar');
  ok(sistema.includes('Responde solo a la petición actual'), 'Evita arrastrar respuestas de temas anteriores');
  ok(!sistema.toLowerCase().includes('gastado'), 'No habla de dinero que no existe');
  ok(sistema.length < 20000, 'El prompt está acotado', `${sistema.length} caracteres`);

  const saludo = saludoInicial('Pablo', { hoy: { citas: 3, atendidas: 0, pendientes: 3, noVino: 0 }, manana: { citas: 0 }, semana: { citas: 0, ingresos: 0 }, mes: { citas: 0, ingresos: 0, nuevosClientes: 0 }, clientes: { total: 0, activos30: 0, inactivos60: 0, deberianVolver: 2 }, llaveros: { total: 0, activos: 0, sinAsignar: 0 }, cola: { esperando: 1, enSillon: 0 }, esperas: 0, resenasPendientes: 0, topServicio: null, topDia: null, topEmpleado: null }, 'dueno');
  ok(saludo.includes('Pablo') && saludo.includes('3 citas'), 'El saludo usa el resumen real', saludo);
}

console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
if (fallos) process.exitCode = 1;
