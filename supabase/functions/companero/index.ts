// JULEX · Compañero, la Edge Function
//
// El usuario del local escribe desde cualquier pantalla. Esta función:
//   1. comprueba quién es con su JWT (nunca con un id que mande el cliente);
//   2. carga solo el contexto necesario, no la base de datos entera;
//   3. le pasa el turno al motor con las herramientas que su perfil puede usar;
//   4. registra el turno y devuelve texto + botones.
//
// Las escrituras no se ejecutan aquí: se convierten en propuestas y solo
// `companero_confirmar` las aplica, con las mismas reglas que la agenda.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import {
  calcularCoste,
  conversar,
  LimiteDeTurnos,
  proveedorOpenAI,
  type Proveedor,
  type Mensaje,
} from '../asistente/engine.ts';
import { crearHerramientas, type AccionUI, type Contexto } from './herramientas.ts';
import { crearHerramientasAdmin, type ContextoAdmin } from './admin.ts';
import { construirSistema, requiereHistorialConversacion, saludoInicial } from './prompt.ts';
import { buscarFunciones, resolverDestino } from './catalogo.ts';
import { diaEnZona } from './fechas.ts';
import type { PeticionCompanero, PerfilCompanero, RespuestaCompanero } from './types.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(cuerpo: RespuestaCompanero | Record<string, unknown>, estado = 200) {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function numero(nombre: string, porDefecto: number): number {
  const valor = Number(Deno.env.get(nombre));
  return Number.isFinite(valor) && valor > 0 ? valor : porDefecto;
}

function proveedorDeEntorno(): Proveedor | null {
  const url = Deno.env.get('COMPANERO_LLM_URL') ?? Deno.env.get('ASISTENTE_LLM_URL');
  const clave = Deno.env.get('COMPANERO_LLM_KEY') ?? Deno.env.get('ASISTENTE_LLM_KEY');
  if (!url || !clave) return null;
  return proveedorOpenAI({
    url,
    clave,
    modelo:
      Deno.env.get('COMPANERO_LLM_MODEL') ??
      Deno.env.get('ASISTENTE_LLM_MODEL') ??
      'deepseek-flash',
    temperatura: 0.2,
    maxTokens: 700,
  });
}

interface FichaPerfil {
  rol: 'dueno' | 'empleado' | 'admin' | null;
  barbero_id: string;
  nombre: string;
  barberia_id: string | null;
  es_dueno: boolean;
  local: {
    nombre: string;
    slug: string;
    tipo: string;
    zona: string;
    estado_cobro: string;
    proximo_pago: string | null;
    telefono: string;
    direccion: string;
    google_resena_url: string;
    activo: boolean;
  } | null;
}

function perfilNormalizado(f: FichaPerfil): PerfilCompanero {
  return {
    id: f.barbero_id,
    nombre: f.nombre,
    rol: f.rol === 'admin' ? 'admin' : f.rol === 'empleado' ? 'empleado' : 'dueno',
    barberiaId: f.barberia_id,
    esDueno: Boolean(f.es_dueno),
    local: f.local
      ? {
          nombre: f.local.nombre,
          slug: f.local.slug,
          tipo: f.local.tipo,
          zona: f.local.zona || 'Europe/Madrid',
          estadoCobro: f.local.estado_cobro || 'al_dia',
          proximoPago: f.local.proximo_pago,
          telefono: f.local.telefono ?? '',
          direccion: f.local.direccion ?? '',
          googleResenaUrl: f.local.google_resena_url ?? '',
        }
      : null,
  };
}

/** Respuesta sin modelo: catálogo + botones. Sirve para no dejar la app muda. */
function respuestaSinModelo(
  mensaje: string,
  perfil: PerfilCompanero,
  acciones: AccionUI[],
): RespuestaCompanero {
  const encontradas = buscarFunciones(mensaje, 3, perfil.rol);
  if (encontradas.length) {
    const f = encontradas[0];
    return {
      respuesta: [
        `Estoy en modo prueba: todavía no hay modelo configurado, pero te puedo orientar con el catálogo.`,
        '',
        `**${f.nombre}**: ${f.paraQue}`,
        f.como.length ? `Cómo: ${f.como.join(' ')}` : '',
        f.ruta ? `Está en \`${f.ruta}\`.` : '',
        f.problemas?.length
          ? `Si falla: ${f.problemas.map((p) => `${p.sintoma} → ${p.solucion}`).join(' ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      conversacionId: null,
      estado: 'sin_servicio',
      acciones,
    };
  }

  return {
    respuesta:
      'Estoy en modo prueba: falta configurar el modelo del Compañero. Mientras tanto puedo enseñarte las pantallas y el catálogo; para el resto, usa los accesos directos.',
    conversacionId: null,
    estado: 'sin_servicio',
    acciones,
  };
}

function accionesDeResultado(
  herramienta: string,
  resultado: Record<string, unknown>,
  zona = 'Europe/Madrid',
): AccionUI[] {
  const acciones: AccionUI[] = [];
  const push = (destino: string, etiqueta: string, extra?: { clienteId?: string; fecha?: string }) => {
    const r = resolverDestino(destino, {
      perfil: 'dueno',
      barberiaId: null,
      clienteId: extra?.clienteId ?? null,
      fecha: extra?.fecha ?? null,
    });
    if (r.ok) acciones.push({ tipo: 'navegar', etiqueta, ruta: r.ruta });
  };

  if (['crear_cita', 'mover_cita', 'cancelar_cita', 'marcar_cita'].includes(herramienta)) {
    const inicio = typeof resultado.inicio === 'string' ? resultado.inicio : null;
    push('agenda', 'Ver la agenda', {
      fecha: inicio ? diaEnZona(inicio, zona) : undefined,
    });
  } else if (herramienta === 'crear_cliente') {
    const id = typeof resultado.cliente_id === 'string' ? resultado.cliente_id : null;
    if (id) push('cliente', 'Abrir la ficha', { clienteId: id });
    else push('clientes', 'Ver clientes');
  } else if (herramienta === 'anadir_cola') {
    push('cola', 'Ver la cola');
  } else if (herramienta === 'vincular_llavero') {
    push('clientes', 'Ver clientes');
  } else if (herramienta === 'aplicar_recompensa') {
    push('clientes', 'Ver clientes');
  }
  return acciones;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'metodo' } as never, 405);

  let cuerpo: PeticionCompanero;
  try {
    cuerpo = (await req.json()) as PeticionCompanero;
  } catch {
    return json({ error: 'cuerpo' } as never, 400);
  }
  const pantalla = String(cuerpo.pantalla ?? '').slice(0, 120);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'sin_sesion' } as never, 401);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const anon = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const { data: usuario, error: errorUsuario } = await anon.auth.getUser(token);
  if (errorUsuario || !usuario?.user) return json({ error: 'sesion' } as never, 401);

  // Límite por usuario. Si la función no está disponible, no bloquea.
  try {
    const { error } = await anon.rpc('limitar_peticion', {
      p_clave: `companero:${usuario.user.id}`,
      p_max: 80,
      p_minutos: 10,
    });
    if (error?.message?.includes('demasiadas_peticiones')) {
      return json({
        respuesta: 'Vas muy rápido. Espera un par de minutos y seguimos.',
        conversacionId: null,
        estado: 'tope',
        acciones: [],
      });
    }
  } catch {
    /* sin límite disponible */
  }

  // El perfil se resuelve según el área desde la que se usa el compañero.
  // Solo un administrador real puede entrar en el modo admin; el SQL valida
  // ese permiso y, en rutas locales, devuelve el perfil del negocio vinculado.
  const contextoPerfil = pantalla.startsWith('/admin') ? 'admin' : 'local';
  const { data: ficha, error: errorFicha } = await anon.rpc('companero_perfil', {
    p_context: contextoPerfil,
  });
  if (errorFicha) {
    console.error('companero_perfil', errorFicha);
    return json({ error: 'perfil' } as never, 500);
  }
  if (!ficha || !(ficha as FichaPerfil).rol) {
    return json({
      respuesta: 'No encuentro tu cuenta de local. Entra con tu correo de JULEX y vuelve a intentarlo.',
      conversacionId: null,
      estado: 'sin_local',
      acciones: [],
    });
  }

  const perfil = perfilNormalizado(ficha as FichaPerfil);

  /* ------------------------------------------------------------------ */
  /* Confirmar una propuesta                                             */
  /* ------------------------------------------------------------------ */
  if (cuerpo.confirmar) {
    const id = String(cuerpo.confirmar).slice(0, 60);
    const { data: accion } = await anon
      .from('companero_accion')
      .select('id, herramienta, resumen, estado, conversacion_id')
      .eq('id', id)
      .eq('barbero_id', usuario.user.id)
      .maybeSingle();

    if (!accion) {
      return json({
        respuesta: 'Esa propuesta ya no existe o no es tuya.',
        conversacionId: cuerpo.conversacion_id ?? null,
        estado: 'abierta',
        acciones: [],
      });
    }

    const { data, error } = await anon.rpc('companero_confirmar', { p_accion: id });
    if (error) {
      console.error('companero_confirmar', error);
      return json({
        respuesta: 'No se pudo ejecutar la acción. No ha cambiado nada.',
        conversacionId: accion.conversacion_id ?? null,
        estado: 'abierta',
        acciones: [],
      });
    }

    const r = (data ?? {}) as { ok?: boolean; resultado?: Record<string, unknown>; error?: string };
    const conversacionId = accion.conversacion_id ?? cuerpo.conversacion_id ?? null;

    if (!r.ok) {
      const motivo =
        r.error === 'ya_resuelta'
          ? 'Esa acción ya se había resuelto antes.'
          : r.error === 'propuesta_caducada'
            ? 'La propuesta caducó. Vuelve a pedírmelo y la preparo otra vez.'
            : r.error === 'solo_lectura'
              ? 'La cuenta está en solo lectura: no puedo escribir hasta que se regularice el pago.'
              : `No se pudo ejecutar (${r.error ?? 'error'}). No ha cambiado nada.`;
      return json({
        respuesta: motivo,
        conversacionId,
        estado: 'abierta',
        acciones: [],
      });
    }

    const resultado = r.resultado ?? {};
    const acciones = accionesDeResultado(
      String(accion.herramienta),
      resultado,
      perfil.local?.zona ?? 'Europe/Madrid',
    );
    const respuesta = `Hecho: ${accion.resumen}`;

    if (conversacionId) {
      await anon.from('companero_mensaje').insert({
        conversacion_id: conversacionId,
        papel: 'companero',
        texto: respuesta,
      });
    }

    return json({
      respuesta,
      conversacionId,
      estado: 'abierta',
      acciones,
      resultado,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Turno normal                                                       */
  /* ------------------------------------------------------------------ */
  const mensaje = String(cuerpo.mensaje ?? '').trim();
  if (mensaje.length < 1 || mensaje.length > 2000) {
    return json({ error: 'mensaje' } as never, 400);
  }

  let conversacionId: string | null = null;
  let historial: Mensaje[] = [];

  if (perfil.rol !== 'admin') {
    if (cuerpo.conversacion_id) {
      const { data: suya } = await anon
        .from('companero_conversacion')
        .select('id')
        .eq('id', cuerpo.conversacion_id)
        .eq('barbero_id', usuario.user.id)
        .maybeSingle();
      if (suya) conversacionId = suya.id;
    }

    if (!conversacionId) {
      const { data: creada } = await anon
        .from('companero_conversacion')
        .insert({ barberia_id: perfil.barberiaId, barbero_id: usuario.user.id })
        .select('id')
        .single();
      conversacionId = creada?.id ?? null;
    }

    if (conversacionId && requiereHistorialConversacion(mensaje)) {
      const { data: previos } = await anon
        .from('companero_mensaje')
        .select('papel, texto')
        .eq('conversacion_id', conversacionId)
        .order('creado_en', { ascending: false })
        // Como máximo el último intercambio; el modelo no necesita el resto
        // para resolver un seguimiento explícito.
        .limit(2);
      historial = ((previos ?? []) as { papel: string; texto: string }[])
        .reverse()
        .map((m) => ({
          papel: m.papel === 'companero' ? 'asistente' : 'cliente',
          texto: String(m.texto).slice(0, 1200),
        }));
    }
  }

  let resumen = null;
  if (perfil.rol !== 'admin' && perfil.barberiaId) {
    const { data } = await anon.rpc('companero_resumen', { p_barberia: perfil.barberiaId });
    resumen = data ?? null;
  }

  const sistema = construirSistema({
    perfil: perfil.rol,
    nombreUsuario: perfil.nombre,
    local:
      perfil.rol === 'admin'
        ? null
        : {
            nombre: perfil.local!.nombre,
            slug: perfil.local!.slug,
            tipo: perfil.local!.tipo,
            telefono: perfil.local!.telefono,
            direccion: perfil.local!.direccion,
            zona: perfil.local!.zona,
            estadoCobro: perfil.local!.estadoCobro,
            proximoPago: perfil.local!.proximoPago,
            googleResenaUrl: perfil.local!.googleResenaUrl,
          },
    pantalla,
    resumen,
    mensaje,
  });

  const acciones: AccionUI[] = [];
  let herramientas;

  if (perfil.rol === 'admin') {
    const contextoAdmin: ContextoAdmin = {
      perfil: 'admin',
      rpc: (funcion, argumentos) => anon.rpc(funcion, argumentos),
      acciones,
    };
    herramientas = crearHerramientasAdmin(contextoAdmin);
  } else {
    const contexto: Contexto = {
      perfil: perfil.rol,
      barberiaId: perfil.barberiaId!,
      barberoId: perfil.id,
      nombreUsuario: perfil.nombre,
      local: {
        nombre: perfil.local!.nombre,
        slug: perfil.local!.slug,
        zona: perfil.local!.zona,
        estadoCobro: perfil.local!.estadoCobro,
        telefono: perfil.local!.telefono,
        direccion: perfil.local!.direccion,
        googleResenaUrl: perfil.local!.googleResenaUrl,
      },
      rpc: (funcion, argumentos) => anon.rpc(funcion, argumentos),
      proponer: async (p) => {
        const { data, error } = await anon.rpc('companero_proponer', {
          p_herramienta: p.herramienta,
          p_argumentos: p.argumentos,
          p_resumen: p.resumen,
          p_riesgo: p.riesgo,
          p_clave: p.clave,
        });
        if (error) {
          // Si dos turnos proponen lo mismo a la vez, el índice único
          // rechaza el segundo insert: se reutiliza la propuesta viva.
          const { data: viva } = await anon
            .from('companero_accion')
            .select('id')
            .eq('barbero_id', usuario.user.id)
            .eq('clave', p.clave)
            .eq('estado', 'propuesta')
            .maybeSingle();
          if (viva?.id) return { id: viva.id };
          throw new Error(error.message);
        }
        const r = (data ?? {}) as { id?: string };
        if (!r.id) throw new Error('propuesta_sin_id');
        return { id: r.id };
      },
      acciones,
    };
    herramientas = crearHerramientas(contexto);
  }

  const proveedor = proveedorDeEntorno();
  if (!proveedor) {
    const r = respuestaSinModelo(mensaje, perfil, acciones);
    if (perfil.rol === 'admin' && !acciones.length) {
      const nav = resolverDestino('admin', { perfil: 'admin' });
      if (nav.ok) r.acciones.push({ tipo: 'navegar', etiqueta: nav.etiqueta, ruta: nav.ruta });
    }
    return json({ ...r, conversacionId });
  }

  let resultado;
  try {
    resultado = await conversar({
      proveedor,
      sistema,
      mensajes: [...historial, { papel: 'cliente', texto: mensaje }],
      herramientas,
      maxTurnos: 6,
    });
  } catch (error) {
    if (error instanceof LimiteDeTurnos) {
      return json({
        respuesta:
          'Me he quedado dando vueltas. Dime la parte que falta y lo resolvemos en un paso, o usa los botones.',
        conversacionId,
        estado: 'derivado',
        acciones,
      });
    }
    console.error('companero', error);
    return json({
      respuesta:
        'Ahora mismo no puedo pensar la respuesta. Tus datos están bien; prueba otra vez en un momento.',
      conversacionId,
      estado: 'sin_servicio',
      acciones,
    });
  }

  const uso = resultado.uso;
  const coste = calcularCoste(
    uso,
    numero('COMPANERO_PRECIO_ENTRADA', numero('ASISTENTE_PRECIO_ENTRADA', 0.3)),
    numero('COMPANERO_PRECIO_SALIDA', numero('ASISTENTE_PRECIO_SALIDA', 1.2)),
  );

  if (conversacionId) {
    try {
      await anon.from('companero_mensaje').insert([
        { conversacion_id: conversacionId, papel: 'usuario', texto: mensaje },
        { conversacion_id: conversacionId, papel: 'companero', texto: resultado.texto },
      ]);
      await anon.rpc('companero_registrar_turno', {
        p_conversacion: conversacionId,
        p_entrada: uso.entrada,
        p_salida: uso.salida,
        p_coste: coste,
      });
    } catch (error) {
      console.error('companero registro', error);
    }
  }

  return json({
    respuesta: resultado.texto,
    conversacionId,
    estado: 'abierta',
    acciones,
    uso,
    coste,
  });
});

/** Para las pruebas de humo: el saludo del panel no necesita modelo. */
export { saludoInicial };
