import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Btn, Eyebrow, Field, Rule, Wordmark, inputClases, toast } from '../components/ui';
import { haySupabase, supabase } from '../lib/supabase';

/** Recuperar la contraseña por correo. */
export default function Recuperar() {
  const [email, setEmail] = useState('');
  const [enviado, setEnviado] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const enviar = async () => {
    if (!email.includes('@') || ocupado) return;
    if (!haySupabase || !supabase) {
      toast('En la demo no hay correo: entra con el botón de la portada.', 'info');
      return;
    }
    setOcupado(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/nueva-clave`,
      });
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
      setEnviado(true);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="grain flex min-h-dvh items-center justify-center bg-ivory px-5 py-10">
      <div className="w-full max-w-md">
        <Wordmark />
        <div className="mt-10">
          <Eyebrow>Acceso del negocio</Eyebrow>
          <h1 className="mt-2 font-serif text-[30px] leading-[1.1] text-ink">Recupera tu cuenta.</h1>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
            Escribe el correo con el que diste de alta el negocio. Te enviamos un enlace para poner
            una contraseña nueva.
          </p>

          <Rule className="my-7" />

          {enviado ? (
            <div className="rounded-[4px] border border-sage/40 bg-sage/10 px-4 py-3.5">
              <p className="text-[13px] font-semibold text-ink">Revisa tu correo.</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
                Si hay una cuenta con {email.trim()}, recibirás un enlace en unos minutos. Mira
                también la carpeta de spam.
              </p>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void enviar();
              }}
            >
              <Field label="Correo" requerido>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClases}
                  placeholder="tu@correo.com"
                  autoComplete="email"
                  autoFocus
                />
              </Field>
              <Btn t="lg" className="w-full" disabled={!email.includes('@') || ocupado}>
                {ocupado ? 'Enviando…' : 'Enviar enlace'}
              </Btn>
            </form>
          )}

          <p className="mt-5 text-[11px] leading-relaxed text-faint">
            <Link to="/barbero/login" className="underline decoration-line underline-offset-4 hover:text-ink-soft">
              Volver a entrar
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
