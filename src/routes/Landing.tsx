import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, KeyRound, Nfc, QrCode } from 'lucide-react';
import { useDb } from '../lib/store';
import { haySupabase } from '../lib/supabase';
import { Pill, Wordmark, btnClases } from '../components/ui';
import { Foto, PieFoto } from '../components/Foto';
import FondoAmbiental from '../components/FondoAmbiental';
import { CUOTA_MENSUAL, LLAVEROS_INCLUIDOS } from '../lib/precios';
import { recordarRef } from '../lib/entreColegas';

const ENTRADAS = [
  { titulo: 'Soy negocio', to: '/barbero/login' },
  { titulo: 'Admin', to: '/admin' },
];

const CIFRAS = [
  { dato: String(LLAVEROS_INCLUIDOS), texto: 'llaveros incluidos, grabados y listos' },
  { dato: `${CUOTA_MENSUAL} €`, texto: 'al mes, sin alta ni permanencia' },
  { dato: '60 días', texto: 'sin venir y lo ves en el panel' },
  { dato: '0', texto: 'apps que instalar tus clientes' },
];

const OFICIOS = [
  'Barbería',
  'Peluquería',
  'Salón de uñas',
  'Estudio de tatuaje',
  'Centro de estética',
  'Centro de depilación',
  'Peluquería canina',
  'Spa',
  'Lavado y estética del auto',
  'Taller mecánico',
  'Otros servicios',
];

const PASOS = [
  {
    n: '01',
    titulo: 'Das de alta a un cliente',
    texto:
      'Nombre, lo que le gusta y un llavero que se vincula con el primer toque. Menos de noventa segundos, con el cliente delante.',
  },
  {
    n: '02',
    titulo: 'Se lo lleva',
    texto:
      'Su tarjeta funciona desde ese momento: historial, sellos y pedir cita. Sin cuenta y sin instalar nada.',
  },
  {
    n: '03',
    titulo: 'Vuelve, y ya le conoces',
    texto:
      'Acerca el llavero al móvil y aparece su ficha. No vuelves a preguntar lo que ya te contó.',
  },
];

export default function Landing() {
  const [params] = useSearchParams();

  useEffect(() => {
    recordarRef(params.get('ref'));
  }, [params]);

  const db = useDb();
  const activo = db.llaveros.find((l) => l.estado === 'activo');
  const libre = db.llaveros.find((l) => l.estado === 'sin_asignar');
  const retirado = db.llaveros.find((l) => l.estado === 'retirado');
  const ejemplo = db.clientes.find((c) => c.codigo === 'P-0004');
  const tarjetaDemo = ejemplo ? `/c/${ejemplo.tokenPublico}` : '/';

  return (
    <div className="grain relative isolate min-h-dvh bg-ivory">
      <FondoAmbiental />
      <div className="relative z-10 mx-auto w-full max-w-5xl px-5 pb-16 pt-6 sm:px-8">
        <header className="flex items-center justify-between">
          <Wordmark />
          <div className="flex items-center gap-3">
            <Link
              to="/funciones"
              className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted hover:text-ink"
            >
              Funciones
            </Link>
            {!haySupabase && <Pill tono="warn">Demo</Pill>}
          </div>
        </header>

        {/* HERO */}
        <section className="mt-10 lg:mt-16 lg:grid lg:grid-cols-[1.02fr_0.98fr] lg:items-start lg:gap-12">
          <div>
            <h1 className="display max-w-[20ch] text-[38px] leading-[1.04] text-ink sm:text-[48px] lg:text-[58px]">
              El negocio que se acuerda de sus clientes.
            </h1>
            <p className="mt-6 max-w-[54ch] text-[14.5px] leading-relaxed text-ink-soft">
              JULEX reúne tus citas, los turnos de quien llega sin cita y la ficha de cada cliente.
              Al acercar su llavero al móvil ves quién es, qué pidió la última vez y cuánto lleva sin
              pasar por tu negocio.
            </p>

            <div className="mt-7 flex flex-wrap gap-2">
              {haySupabase ? (
                <>
                  <Link to="/alta" className={btnClases('primary', 'lg', 'px-6')}>
                    Crear mi negocio
                  </Link>
                  <Link to="/barbero/cola" className={btnClases('outline', 'lg')}>
                    Ya tengo cuenta
                  </Link>
                </>
              ) : (
                <>
                  <Link to="/barbero/cola" className={btnClases('primary', 'lg', 'px-6')}>
                    Entrar en la demo
                  </Link>
                  <Link to={tarjetaDemo} className={btnClases('outline', 'lg')}>
                    Ver una tarjeta
                  </Link>
                </>
              )}
            </div>
          </div>

          <figure className="mt-9 lg:mt-0">
            <div className="relative aspect-[4/5] overflow-hidden rounded-[2px] bg-paper-2 lg:aspect-[3/4]">
              <Foto
                src="/img/portada.webp"
                alt="Cuaderno de citas con un llavero JULEX, tijeras y un boceto de tatuaje"
                prioridad
              />
              <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-ink/15" />
            </div>
            <figcaption className="mt-2 flex items-baseline justify-between gap-4">
              <PieFoto>JULEX · cuaderno de citas</PieFoto>
              <span className="pie-foto shrink-0">Producto</span>
            </figcaption>
          </figure>
        </section>

        {/* DOS FORMAS DE ACOMPAÑAR EL NEGOCIO */}
        <section className="mt-14 border-y border-line py-10 lg:mt-16 lg:py-12">
          <div className="grid gap-8 lg:grid-cols-[0.85fr_1.15fr] lg:gap-14">
            <div>
              <h2 className="display max-w-[17ch] text-[30px] leading-[1.05] text-ink sm:text-[36px]">
                JULEX te acompaña a ti y también a tus clientes.
              </h2>
              <p className="mt-4 max-w-[45ch] text-[13px] leading-relaxed text-ink-soft">
                El compañero te ayuda a cuidar el día. El agente del local responde a quienes te
                escriben cuando estás atendiendo.
              </p>
            </div>

            <div className="grid gap-8 sm:grid-cols-2 sm:gap-0">
              <article className="border-t border-line pt-4 sm:pr-7">
                <h3 className="font-serif text-[22px] leading-tight text-ink">Compañero JULEX</h3>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  Mira citas y actividad, detecta a quién le toca volver y te prepara el mensaje. Tú
                  decides si lo envías.
                </p>
                <blockquote className="mt-4 border-l-2 border-olive pl-3">
                  <p className="font-serif text-[16px] italic leading-snug text-ink">
                    «Pablo, se ha liberado el hueco de las 16:30. A Laura podría venirle bien.»
                  </p>
                  <p className="mt-2 text-[10px] uppercase tracking-[0.08em] text-faint">
                    Sugerencia preparada para ti
                  </p>
                </blockquote>
              </article>

              <article className="border-t border-line pt-4 sm:border-l sm:pl-7">
                <h3 className="font-serif text-[22px] leading-tight text-ink">Agente de tu local</h3>
                <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                  Contesta en nombre del negocio y puede consultar la agenda para
                  gestionar una cita.
                </p>
                <div className="mt-4 space-y-2" aria-label="Ejemplo de conversación con el agente">
                  <p className="w-fit rounded-[2px] bg-paper px-3 py-2 text-[11.5px] leading-snug text-ink-soft">
                    ¿Tienes un hueco mañana por la tarde?
                  </p>
                  <p className="ml-auto w-fit max-w-[95%] rounded-[2px] bg-olive/10 px-3 py-2 text-[11.5px] leading-snug text-ink">
                    Sí, puedo ofrecerte las 17:30. ¿Te viene bien?
                  </p>
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-faint">
                  El local lo activa al conectar WhatsApp. Ejemplo de conversación.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ESCAPARATE */}
        <section className="mt-14 border-y border-line py-10 lg:mt-16 lg:py-12">
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:gap-14">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted">
                Nuevo · Escaparate
              </p>
              <h2 className="display mt-2 max-w-[18ch] text-[30px] leading-[1.05] text-ink sm:text-[36px]">
                Tu negocio merece algo más que estar en redes sociales.
              </h2>
              <p className="mt-4 max-w-[42ch] text-[13px] leading-relaxed text-ink-soft">
                Por 5 € más al mes, tienes tu propia página web profesional, donde puedes mostrar tus
                trabajos, recibir reservas y conseguir nuevos clientes gracias a otros comercios
                cercanos.
              </p>
            </div>
            <div className="border-t border-line pt-4 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <ul className="space-y-3 text-[12.5px] leading-relaxed text-ink-soft">
                <li className="flex gap-2">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-olive" />
                  Una página con tu logo, tus servicios, tus precios y tus trabajos. Se actualiza sola
                  con lo que ya tienes en JULEX.
                </li>
                <li className="flex gap-2">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-olive" />
                  Disponibilidad real y reserva para quien llega desde Instagram, Google o una
                  tarjeta, sin cuenta y sin llavero.
                </li>
                <li className="flex gap-2">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-olive" />
                  Una recomendación discreta entre comercios cercanos, solo si tú decides mostrarla.
                  Sin competencia directa y sin interrumpir.
                </li>
                <li className="flex gap-2">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-olive" />
                  Tu QR y tu enlace para compartir donde quieras. Al final, una referencia pequeña a
                  JULEX.
                </li>
              </ul>
              <div className="mt-5 flex flex-wrap items-center gap-4">
                <span className="font-serif text-[24px] leading-none text-ink">
                  5 € <span className="text-[13px] font-sans text-muted">/mes + IVA</span>
                </span>
                <Link
                  to="/barbero/login?next=%2Fbarbero%2Fescaparate"
                  className="inline-flex h-10 items-center gap-1.5 bg-ink px-4 text-[11px] font-bold uppercase tracking-[0.12em] text-ivory"
                >
                  Configurar mi escaparate <ArrowRight size={13} />
                </Link>
              </div>
              <p className="mt-3 text-[10.5px] leading-relaxed text-faint">
                Se suma a tu suscripción. Si lo das de baja, dejas de publicar y conservas la
                configuración; los llaveros y las citas siguen igual.
              </p>
            </div>
          </div>
        </section>

        {/* ENTRAR — un solo desplegable para las tres puertas */}
        <details className="group mt-10 border-t border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 border-b border-line px-1 py-5 [&::-webkit-details-marker]:hidden">
            <span className="font-serif text-[21px] leading-tight text-ink">Entrar</span>
            <span className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
              <span className="hidden sm:inline">Negocio · admin</span>
              <ChevronDown
                size={16}
                className="transition-transform duration-200 group-open:rotate-180"
              />
            </span>
          </summary>

          <div className="border-b border-line">
            {ENTRADAS.map((e) => (
              <Link
                key={e.to}
                to={e.to}
                className="group/fila flex items-center gap-4 px-1 py-4 transition-colors hover:bg-paper/80"
              >
                <span className="min-w-0 flex-1 font-serif text-[18px] leading-tight text-ink">
                  {e.titulo}
                </span>
                <ArrowRight
                  size={15}
                  className="shrink-0 text-faint transition-transform duration-200 group-hover/fila:translate-x-0.5 group-hover/fila:text-ink"
                />
              </Link>
            ))}
          </div>
        </details>

        {/* OFICIOS */}
        <section className="mt-12 lg:mt-16">
          <h2 className="max-w-[32ch] font-serif text-[24px] leading-tight text-ink sm:text-[27px]">
            Una herramienta para tu oficio.
          </h2>

          <ul className="mt-6 grid gap-x-8 sm:grid-cols-2">
            {OFICIOS.map((nombre) => (
              <li key={nombre} className="border-t border-line py-3">
                <span className="font-serif text-[17px] leading-tight text-ink">{nombre}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* MANIFIESTO */}
        <section className="mt-12 lg:mt-16">
          <div className="relative overflow-hidden rounded-[2px]">
            <div className="aspect-[16/11] lg:aspect-[21/9]">
              <Foto
                src="/img/manos.webp"
                alt="Manos de barbero peinando a un cliente con peine y máquina"
                posicion="center 42%"
              />
            </div>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink/90 via-ink/25 to-transparent" />
            <blockquote className="absolute inset-x-4 bottom-4 lg:inset-x-9 lg:bottom-8">
              <p className="max-w-[32ch] font-serif text-[19px] italic leading-[1.16] text-ivory sm:text-[24px] lg:max-w-[36ch] lg:text-[29px]">
                Un cliente que vuelve no se gana con una oferta. Se gana acordándose de él.
              </p>
            </blockquote>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-4">
            <PieFoto>El mismo gesto · un negocio, hoy</PieFoto>
            <Link
              to="/legal"
              className="pie-foto shrink-0 underline decoration-line underline-offset-4 hover:text-muted"
            >
              Créditos
            </Link>
          </div>
        </section>

        {/* PASOS — banda oscura */}
        <section className="mt-14 -mx-5 bg-ink px-5 py-11 text-ivory sm:-mx-8 sm:px-8 lg:mx-0 lg:mt-20 lg:rounded-[2px] lg:px-12 lg:py-14">
          <h2 className="font-serif text-[24px] leading-tight text-ivory sm:text-[27px]">
            Así se empieza.
          </h2>

          <div className="mt-8 grid gap-9 sm:grid-cols-3 sm:gap-10">
            {PASOS.map((p) => (
              <div key={p.n} className="border-t border-ivory/15 pt-5">
                <span className="num display text-[32px] text-ivory/25">{p.n}</span>
                <h3 className="mt-3 font-serif text-[20px] leading-[1.15] text-ivory">{p.titulo}</h3>
                <p className="mt-2.5 text-[12.5px] leading-relaxed text-ivory/55">{p.texto}</p>
              </div>
            ))}
          </div>
        </section>

        {/* CIFRAS */}
        <section className="mt-10 border-y border-line py-6 lg:mt-12">
          <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {CIFRAS.map((c) => (
              <div key={c.texto}>
                <p className="num font-serif text-[30px] leading-none text-ink">{c.dato}</p>
                <p className="mt-1.5 max-w-[24ch] text-[11px] leading-relaxed text-muted">
                  {c.texto}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* SIMULADOR: solo tiene sentido con los datos de ejemplo */}
        {!haySupabase && (
        <section className="mt-12 lg:mt-16">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-serif text-[24px] leading-tight text-ink sm:text-[27px]">
              Toca un llavero de prueba.
            </h2>
            <Pill tono="warn">Simulado</Pill>
          </div>
          <p className="mt-2 max-w-[52ch] text-[12.5px] leading-relaxed text-muted">
            Sin chip físico, esto es lo que ocurre cuando el cliente acerca el llavero al móvil. Se
            abre en otra pestaña, igual que lo haría el sistema operativo al leer la etiqueta.
          </p>

          <div className="mt-4 grid gap-2 sm:grid-cols-3">
            <ToqueDemo
              icono={<Nfc size={15} />}
              titulo="Llavero de Pablo"
              detalle="Ya asignado: abre su ficha."
              token={activo?.token}
            />
            <ToqueDemo
              icono={<QrCode size={15} />}
              titulo="Llavero en blanco"
              detalle="Sin cliente: pide a quién se lo das."
              token={libre?.token}
            />
            <ToqueDemo
              icono={<KeyRound size={15} />}
              titulo="Llavero retirado"
              detalle="Bloqueado: no muestra datos."
              token={retirado?.token}
            />
          </div>
        </section>
        )}

        <footer className="mt-14 border-t border-line pt-5">
          <span className="pie-foto">
            Fotografías: dominio público y CC BY 2.0 ·{' '}
            <Link to="/legal" className="underline decoration-line underline-offset-2">
              créditos
            </Link>
          </span>

          <p className="mt-3 text-[11px] leading-relaxed text-muted">
            JULEX · Alicante, España ·{' '}
            <Link to="/aviso-legal" className="underline decoration-line underline-offset-2">
              Aviso legal
            </Link>
          </p>

          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            <a href="/negocios/" className="underline decoration-line underline-offset-2">
              JULEX para negocios de cita
            </a>
          </p>

          <p
            aria-hidden
            className="mt-16 select-none text-center text-[16vw] font-extrabold uppercase leading-none tracking-[0.1em] text-ink/[0.07] sm:text-[120px]"
          >
            Julex
          </p>
        </footer>
      </div>
    </div>
  );
}

function ToqueDemo({
  icono,
  titulo,
  detalle,
  token,
}: {
  icono: React.ReactNode;
  titulo: string;
  detalle: string;
  token?: string;
}) {
  const contenido = (
    <>
      <span className="flex items-center gap-1.5 text-ink">
        {icono}
        <span className="text-[12px] font-semibold">{titulo}</span>
      </span>
      <span className="mt-1 block text-[11.5px] leading-snug text-muted">{detalle}</span>
    </>
  );

  if (!token) {
    return (
      <div className="rounded-[3px] border border-dashed border-line px-3.5 py-3 opacity-50">
        {contenido}
      </div>
    );
  }

  return (
    <a
      href={`/nfc/${token}`}
      target="_blank"
      rel="noreferrer"
      className="rounded-[3px] border border-line bg-paper px-3.5 py-3 transition-colors hover:border-ink/30 hover:bg-paper-2"
    >
      {contenido}
    </a>
  );
}
