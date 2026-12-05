import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Btn, Eyebrow, Field, Rule, Wordmark, cn, inputClases, toast } from '../components/ui';
import { TIPOS, vocabulario } from '../lib/vocabulario';
import type { TipoNegocio } from '../lib/types';
import { haySupabase, supabase } from '../lib/supabase';
import { fmtEuros, slugDe } from '../lib/format';
import { CUOTA_MENSUAL, IVA, LLAVEROS_INCLUIDOS, MINIMO_PEDIDO, PRECIO_LLAVERO } from '../lib/precios';
import { leerRef, olvidarRef, recordarRef } from '../lib/entreColegas';

const PROVINCIAS = [
  'Alicante', 'Almería', 'Asturias', 'Ávila', 'Badajoz', 'Barcelona', 'Burgos', 'Cáceres',
  'Cádiz', 'Cantabria', 'Castellón', 'Ceuta', 'Ciudad Real', 'Córdoba', 'Cuenca', 'Girona',
  'Granada', 'Guadalajara', 'Guipúzcoa', 'Huelva', 'Huesca', 'Islas Baleares', 'Jaén',
  'La Coruña', 'La Rioja', 'Las Palmas', 'León', 'Lleida', 'Lugo', 'Madrid', 'Málaga',
  'Melilla', 'Murcia', 'Navarra', 'Orense', 'Palencia', 'Pontevedra', 'Salamanca',
  'Santa Cruz de Tenerife', 'Segovia', 'Sevilla', 'Soria', 'Tarragona', 'Teruel', 'Toledo',
  'Valencia', 'Valladolid', 'Vizcaya', 'Zamora', 'Zaragoza',
];

/**
 * Alta a distancia: un negocio se crea su cuenta, deja sus datos de envío
 * y paga el alta. Los llaveros se preparan y se envían desde el panel.
 */
export default function AltaNegocio() {
  const [params] = useSearchParams();
  const [ref, setRef] = useState(() => leerRef());
  const [form, setForm] = useState({
    nombre: '',
    tipo: 'barberia' as TipoNegocio,
    email: '',
    password: '',
    domicilio: '',
    correo: '',
    direccion: '',
    cp: '',
    ciudad: '',
    provincia: 'Alicante',
    telefono: '',
    resena: '',
    nif: '',
    razonSocial: '',
    direccionFiscal: '',
    cpFiscal: '',
    ciudadFiscal: '',
    extras: 0,
  });
  const [acepta, setAcepta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [pendiente, setPendiente] = useState<string | null>(null);
  const [reenviando, setReenviando] = useState(false);

  useEffect(() => {
    const deUrl = params.get('ref');
    if (deUrl) {
      recordarRef(deUrl);
      setRef(leerRef());
    }
  }, [params]);

  const v = vocabulario(form.tipo);
  const total = LLAVEROS_INCLUIDOS + form.extras;
  const extrasCobro = total - LLAVEROS_INCLUIDOS;
  const material = extrasCobro * PRECIO_LLAVERO;
  const sinIva = CUOTA_MENSUAL + material;

  const set = (k: keyof typeof form, valor: string | number) =>
    setForm((f) => ({ ...f, [k]: valor }));

  const valido =
    form.nombre.trim().length > 1 &&
    form.email.includes('@') &&
    form.password.length >= 8 &&
    form.direccion.trim().length > 4 &&
    form.ciudad.trim().length > 1 &&
    form.cp.trim().length >= 4 &&
    form.telefono.trim().length > 5 &&
    form.nif.replace(/[^0-9A-Za-z]/g, '').length >= 8 &&
    acepta;

  const enviar = async () => {
    if (!valido || ocupado) return;
    if (!haySupabase || !supabase) {
      toast('En la demo no se puede dar de alta', 'info');
      return;
    }
    setOcupado(true);
    try {
      const { data, error } = await supabase.rpc('crear_alta_publica', {
        p_nombre: form.nombre.trim(),
        p_slug: slugDe(form.nombre) || 'mi-negocio',
        p_email: form.email.trim(),
        p_password: form.password,
        p_tipo: form.tipo,
        p_domicilio: form.domicilio.trim(),
        p_correo: form.correo.trim(),
        p_direccion: form.direccion.trim(),
        p_cp: form.cp.trim(),
        p_ciudad: form.ciudad.trim(),
        p_provincia: form.provincia,
        p_telefono: form.telefono.trim(),
        p_llaveros: total,
        p_ref: ref.trim() || null,
      });

      if (error) {
        const mapa: Record<string, string> = {
          email_en_uso: 'Ese correo ya tiene una cuenta. Entra con ella.',
          password_corta: 'La contraseña necesita 8 caracteres.',
          direccion_incompleta: 'Faltan la dirección o la ciudad de envío.',
          demasiadas_peticiones: 'Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.',
        };
        // Si la base todavía no conoce el oficio, se dice claro en vez de
        // enseñar el error de Postgres: pasa hasta que se aplica la migración.
        const aviso = error.message.startsWith('invalid input value for enum')
          ? 'Ese oficio todavía no está activo. Elige otro y cámbialo después en Ajustes.'
          : mapa[error.message] ?? error.message;
        toast(aviso, 'aviso');
        return;
      }

      const alta = data as { email: string; barberia_id: string; recomendacion?: boolean };
      if (alta.recomendacion) {
        try {
          sessionStorage.setItem('julex.colegas.bienvenida', '1');
        } catch {
          /* sin almacenamiento */
        }
      }
      olvidarRef();
      const { error: entra } = await supabase.auth.signInWithPassword({
        email: alta.email,
        password: form.password,
      });
      if (entra) {
        // El alta deja el correo sin confirmar y el local inactivo. Se manda
        // un enlace de acceso que también confirma el correo; al abrirlo, el
        // trigger activa el local. Si el SMTP de Supabase no está configurado,
        // el error se dice tal cual (no se inventa que se ha enviado).
        const { error: enlace } = await supabase.auth.signInWithOtp({
          email: alta.email,
          options: {
            shouldCreateUser: false,
            emailRedirectTo: `${window.location.origin}/barbero/ajustes`,
          },
        });
        setPendiente(alta.email);
        if (enlace) {
          toast('La cuenta se creó, pero no se pudo enviar el correo de confirmación. Revisa el SMTP de Supabase.', 'aviso');
          return;
        }
        toast('Te hemos enviado un correo para confirmar la cuenta. Al abrirlo se activa el local y entras.', 'ok');
        window.location.href = '/barbero/login?confirmar=1';
        return;
      }

      // Datos fiscales para la factura con IVA. La dirección fiscal, si no
      // se indica, cae a la de envío.
      const fiscal = await supabase
        .from('barberias')
        .update({
          nif: form.nif.trim().toUpperCase(),
          razon_social: form.razonSocial.trim() || form.nombre.trim(),
          direccion_fiscal: form.direccionFiscal.trim() || form.direccion.trim(),
          cp_fiscal: form.cpFiscal.trim() || form.cp.trim(),
          ciudad_fiscal: form.ciudadFiscal.trim() || form.ciudad.trim(),
          pais_fiscal: 'ES',
        })
        .eq('id', alta.barberia_id);
      if (fiscal.error) {
        toast('No se pudieron guardar los datos fiscales. Revísalos en Ajustes antes de pagar.', 'aviso');
        window.location.href = '/barbero/ajustes';
        return;
      }

      // El enlace de reseñas viaja con el alta: el compañero ya puede pedirlas.
      if (form.resena.trim()) {
        await supabase
          .from('barberias')
          .update({ google_resena_url: form.resena.trim() })
          .eq('id', alta.barberia_id);
      }

      const pago = await supabase.functions.invoke('stripe-checkout', {
        body: { origen: 'alta' },
      });
      if (pago.error) throw new Error(pago.error.message);
      if (pago.data?.url) {
        window.location.href = pago.data.url as string;
        return;
      }
      window.location.href = '/barbero/ajustes';
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo completar el alta', 'aviso');
    } finally {
      setOcupado(false);
    }
  };

  const reenviarEnlace = async () => {
    if (!pendiente || !supabase || reenviando) return;
    setReenviando(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: pendiente,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${window.location.origin}/barbero/ajustes`,
      },
    });
    setReenviando(false);
    if (error) {
      toast('No se pudo reenviar. Revisa el SMTP de Supabase o inténtalo más tarde.', 'aviso');
      return;
    }
    toast('Correo reenviado. Revisa tu bandeja (y spam).', 'ok');
  };

  return (
    <div className="grain min-h-dvh bg-ivory">
      <div className="mx-auto w-full max-w-2xl px-5 pb-16 pt-6">
        <div className="flex items-center justify-between">
          <Wordmark />
          <Link to="/" className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted hover:text-ink">
            Volver
          </Link>
        </div>

        {pendiente && (
          <div className="mt-5 rounded-[3px] border border-sage/40 bg-sage/10 px-3.5 py-3">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              La cuenta se creó, pero falta confirmar <strong>{pendiente}</strong>. Abre el correo
              que te hemos enviado; al confirmarlo se activa el local. Si no llega, puedes reenviarlo.
            </p>
            <button
              onClick={() => void reenviarEnlace()}
              disabled={reenviando}
              className="mt-2 rounded-[3px] border border-line bg-paper px-2.5 py-1.5 text-[11px] font-semibold text-ink disabled:opacity-60"
            >
              {reenviando ? 'Reenviando…' : 'Reenviar correo'}
            </button>
          </div>
        )}

        <header className="mt-9">
          <Eyebrow>Alta del negocio</Eyebrow>
          <h1 className="mt-2 font-serif text-[30px] leading-[1.1] text-ink">
            Tu negocio, en marcha hoy
          </h1>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
            {LLAVEROS_INCLUIDOS} llaveros incluidos. Sin alta: hoy pagas la primera mensualidad de{' '}
            {fmtEuros(CUOTA_MENSUAL)} + IVA. Envío a toda España incluido. Después,{' '}
            {fmtEuros(CUOTA_MENSUAL)}/mes + IVA.
          </p>
        </header>

        <Rule className="my-7" />

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
        >
          <Field label="Nombre del negocio" requerido>
            <input
              value={form.nombre}
              onChange={(e) => set('nombre', e.target.value)}
              className={inputClases}
              placeholder="Barbería Pablo"
            />
          </Field>

          <label className="block">
            <span className="eyebrow">Tipo de negocio</span>
            <select
              value={form.tipo}
              onChange={(e) => set('tipo', e.target.value)}
              className={cn(inputClases, 'mt-1.5')}
            >
              {TIPOS.map((t) => (
                <option key={t.tipo} value={t.tipo}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Correo" requerido>
              <input
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                className={inputClases}
                inputMode="email"
                autoComplete="email"
                placeholder="hola@tunegocio.com"
              />
            </Field>
            <Field label="Contraseña" requerido hint="mínimo 8 caracteres">
              <input
                type="password"
                value={form.password}
                onChange={(e) => set('password', e.target.value)}
                className={inputClases}
                autoComplete="new-password"
                placeholder="••••••••"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Teléfono" requerido>
              <input
                value={form.telefono}
                onChange={(e) => set('telefono', e.target.value)}
                className={inputClases}
                inputMode="tel"
                placeholder="600 000 000"
              />
            </Field>
            <Field label="Correo legal" hint="para derechos y reclamaciones">
              <input
                value={form.correo}
                onChange={(e) => set('correo', e.target.value)}
                className={inputClases}
                inputMode="email"
                placeholder="hola@tunegocio.com"
              />
            </Field>
          </div>

          <Rule className="my-2" />
          <Eyebrow>Dónde te enviamos los llaveros</Eyebrow>

          <Field label="Dirección" requerido>
            <input
              value={form.direccion}
              onChange={(e) => set('direccion', e.target.value)}
              className={inputClases}
              placeholder="Calle, número, piso"
              autoComplete="street-address"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Código postal" requerido>
              <input
                value={form.cp}
                onChange={(e) => set('cp', e.target.value)}
                className={inputClases}
                inputMode="numeric"
                placeholder="28013"
                autoComplete="postal-code"
              />
            </Field>
            <Field label="Ciudad" requerido>
              <input
                value={form.ciudad}
                onChange={(e) => set('ciudad', e.target.value)}
                className={inputClases}
                placeholder="Madrid"
                autoComplete="address-level2"
              />
            </Field>
            <label className="block">
              <span className="eyebrow">Provincia</span>
              <select
                value={form.provincia}
                onChange={(e) => set('provincia', e.target.value)}
                className={cn(inputClases, 'mt-1.5')}
              >
                {PROVINCIAS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <Field label="Domicilio legal" hint="puede ser solo la ciudad">
            <input
              value={form.domicilio}
              onChange={(e) => set('domicilio', e.target.value)}
              className={inputClases}
              placeholder="Madrid"
            />
          </Field>

          <Rule className="my-2" />
          <Eyebrow>Factura</Eyebrow>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="NIF / CIF" requerido hint="para la factura con IVA">
              <input
                value={form.nif}
                onChange={(e) => set('nif', e.target.value)}
                className={inputClases}
                placeholder="12345678Z"
                autoComplete="off"
              />
            </Field>
            <Field label="Razón social" hint="si es distinta del nombre comercial">
              <input
                value={form.razonSocial}
                onChange={(e) => set('razonSocial', e.target.value)}
                className={inputClases}
                placeholder="Tu nombre o sociedad"
                autoComplete="organization"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Dirección fiscal" hint="si es distinta de la de envío">
              <input
                value={form.direccionFiscal}
                onChange={(e) => set('direccionFiscal', e.target.value)}
                className={inputClases}
                placeholder="Calle, número"
              />
            </Field>
            <Field label="CP fiscal">
              <input
                value={form.cpFiscal}
                onChange={(e) => set('cpFiscal', e.target.value)}
                className={inputClases}
                inputMode="numeric"
                placeholder="28013"
              />
            </Field>
            <Field label="Ciudad fiscal">
              <input
                value={form.ciudadFiscal}
                onChange={(e) => set('ciudadFiscal', e.target.value)}
                className={inputClases}
                placeholder="Madrid"
              />
            </Field>
          </div>

          <Field
            label="Enlace de reseñas de Google"
            hint="opcional; con él tu compañero pedirá reseñas"
          >
            <input
              value={form.resena}
              onChange={(e) => set('resena', e.target.value)}
              className={inputClases}
              inputMode="url"
              placeholder="https://g.page/r/…/review"
            />
          </Field>

          <div className="rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <Field label="Código de invitación" hint="opcional">
              <input
                value={ref}
                onChange={(e) =>
                  setRef(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
                }
                className={inputClases}
                placeholder="JX8K42"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-faint">
              Si vienes de un colega, su código está aquí. Los buenos negocios se recomiendan entre
              colegas.
            </p>
          </div>

          <Rule className="my-2" />

          <div className="rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[12px] font-semibold text-ink">Llaveros</p>
                <p className="mt-0.5 text-[10.5px] text-muted">
                  {LLAVEROS_INCLUIDOS} incluidos, gratis · los de más, {fmtEuros(PRECIO_LLAVERO)} cada
                  uno
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => set('extras', Math.max(0, form.extras - MINIMO_PEDIDO))}
                  className="inline-flex size-7 items-center justify-center rounded-[2px] border border-line text-[15px] text-ink-soft"
                  aria-label="Quitar cinco"
                >
                  −
                </button>
                <span className="num w-8 text-center font-serif text-[18px] text-ink">{total}</span>
                <button
                  type="button"
                  onClick={() => set('extras', form.extras + MINIMO_PEDIDO)}
                  className="inline-flex size-7 items-center justify-center rounded-[2px] border border-line text-[15px] text-ink-soft"
                  aria-label="Añadir cinco"
                >
                  +
                </button>
              </div>
            </div>
            {extrasCobro > 0 && (
              <p className="mt-2 text-[10.5px] leading-relaxed text-clay">
                {extrasCobro} de más: {fmtEuros(material)} una sola vez, en este mismo pago.
              </p>
            )}
            <p className="mt-1 text-[10px] text-faint">
              También puedes pedirlos después desde tu panel, de 5 en 5.
            </p>
          </div>

          <label className="flex items-start gap-2.5 pt-1">
            <input
              type="checkbox"
              checked={acepta}
              onChange={(e) => setAcepta(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 accent-ink"
            />
            <span className="text-[11.5px] leading-relaxed text-ink-soft">
              Actúo como profesional y acepto las{' '}
              <Link to="/condiciones" className="underline decoration-line underline-offset-2">
                condiciones
              </Link>{' '}
              y el{' '}
              <Link to="/encargo-tratamiento" className="underline decoration-line underline-offset-2">
                encargo de tratamiento
              </Link>
              .
            </span>
          </label>

          <div className="rounded-[3px] border border-line bg-paper px-3.5 py-3">
            <div className="flex items-baseline justify-between">
              <span className="text-[12px] text-muted">Primera mensualidad</span>
              <span className="num text-[13px] text-ink">{fmtEuros(CUOTA_MENSUAL)}</span>
            </div>
            {extrasCobro > 0 && (
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-[12px] text-muted">{extrasCobro} llaveros de más</span>
                <span className="num text-[13px] text-ink">{fmtEuros(material)}</span>
              </div>
            )}
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-[12px] text-muted">IVA 21 %</span>
              <span className="num text-[13px] text-ink">{fmtEuros(sinIva * IVA)}</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between border-t border-line-soft pt-2">
              <span className="text-[12px] font-semibold text-ink">Total hoy</span>
              <span className="num font-serif text-[20px] text-ink">
                {fmtEuros(sinIva * (1 + IVA))}
              </span>
            </div>
            <p className="mt-1 text-[10px] text-faint">
              Sin alta. Después {fmtEuros(CUOTA_MENSUAL)}/mes + IVA. Sin permanencia.
            </p>
          </div>

          <Btn type="button" className="w-full" onClick={() => void enviar()} disabled={!valido || ocupado}>
            {ocupado ? 'Creando…' : 'Crear mi negocio y pagar'}
            {!ocupado && <ArrowRight size={14} />}
          </Btn>

          <p className="text-[10.5px] leading-relaxed text-faint">
            Al pagar se crean tu panel, tu página de reservas y tus llaveros. Te los enviamos a la
            dirección que has puesto, en toda España, sin coste añadido.
          </p>
        </form>
      </div>
    </div>
  );
}
