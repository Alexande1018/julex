import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Btn, Eyebrow, Field, Rule, Wordmark, inputClases, toast } from '../components/ui';
import { haySupabase, supabase } from '../lib/supabase';

/** Poner la contraseña nueva después de abrir el enlace del correo. */
export default function NuevaClave() {
  const navegar = useNavigate();
  const [pass, setPass] = useState('');
  const [repetida, setRepetida] = useState('');
  const [sesion, setSesion] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!haySupabase || !supabase) {
      setSesion(false);
      return;
    }
    void supabase.auth.getSession().then(({ data }) => setSesion(Boolean(data.session)));
  }, []);

  const guardar = async () => {
    if (pass.length < 8) {
      toast('La contraseña necesita 8 caracteres.', 'aviso');
      return;
    }
    if (pass !== repetida) {
      toast('Las dos contraseñas no coinciden.', 'aviso');
      return;
    }
    if (!supabase) return;
    setOcupado(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pass });
      if (error) {
        toast(error.message, 'aviso');
        return;
      }
      toast('Contraseña actualizada.', 'ok');
      navegar('/barbero/cola', { replace: true });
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
          <h1 className="mt-2 font-serif text-[30px] leading-[1.1] text-ink">Nueva contraseña.</h1>

          <Rule className="my-7" />

          {sesion === false ? (
            <div className="rounded-[4px] border border-clay/40 bg-clay/8 px-4 py-3.5">
              <p className="text-[13px] font-semibold text-ink">El enlace no es válido o ha caducado.</p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-soft">
                Pide otro enlace desde <Link to="/recuperar" className="underline">recuperar la cuenta</Link>.
              </p>
            </div>
          ) : sesion === null ? (
            <p className="text-[12px] text-muted">Comprobando el enlace…</p>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void guardar();
              }}
            >
              <Field label="Contraseña nueva" requerido hint="mínimo 8 caracteres">
                <input
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  className={inputClases}
                  autoComplete="new-password"
                  autoFocus
                />
              </Field>
              <Field label="Repite la contraseña" requerido>
                <input
                  type="password"
                  value={repetida}
                  onChange={(e) => setRepetida(e.target.value)}
                  className={inputClases}
                  autoComplete="new-password"
                />
              </Field>
              <Btn t="lg" className="w-full" disabled={ocupado || pass.length < 8 || pass !== repetida}>
                {ocupado ? 'Guardando…' : 'Guardar contraseña'}
              </Btn>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
