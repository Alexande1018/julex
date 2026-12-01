import { Link } from 'react-router-dom';
import { Lista, MarcoLegal, Seccion, Tabla } from '../../components/MarcoLegal';
import { CUOTA_MENSUAL, LLAVEROS_INCLUIDOS, MINIMO_PEDIDO, PRECIO_LLAVERO } from '../../lib/precios';

const CONTACTO = 'gestionjulex@gmail.com';

export function Condiciones() {
  return (
    <MarcoLegal
      ceja="Condiciones profesionales"
      titulo="Lo que contratas y lo que cuesta"
      intro={
        <p>
          Estas condiciones son entre JULEX y el negocio, no entre el negocio y su cliente. Al
          contratar declaras que actúas en el ámbito de tu actividad profesional. Versión 2 · 1 de
          diciembre de 2026.
        </p>
      }
    >
      <Seccion titulo="Partes y objeto">
        <p>
          Prestador: Alexander Acero, NIF 18508170R, Alicante, España, {CONTACTO}. Cliente: el negocio
          que acepta estas condiciones y su orden de servicio.
        </p>
        <p>
          JULEX presta una herramienta para gestionar citas, turnos, fichas de clientes, visitas,
          fidelización y llaveros. No presta el servicio de barbería, peluquería, manicura ni tatuaje:
          eso lo hace el establecimiento con sus propios medios y responsabilidad.
        </p>
      </Seccion>

      <Seccion titulo="Precio y cuota">
        <p className="font-serif text-[15px] leading-snug text-ink">
          Sin alta. {CUOTA_MENSUAL} €/mes + IVA, con {LLAVEROS_INCLUIDOS} llaveros incluidos. La cuota
          no cambia con los llaveros: cada llavero de más cuesta {PRECIO_LLAVERO} € + IVA una sola vez.
        </p>
        <Tabla
          cabecera={['Concepto', 'Importe', 'Cuándo']}
          filas={[
            ['Alta', '0 €', 'No se cobra'],
            [
              'Primera mensualidad',
              `${CUOTA_MENSUAL} € + IVA, con ${LLAVEROS_INCLUIDOS} llaveros incluidos`,
              'Al contratar',
            ],
            ['Cuota mensual', `${CUOTA_MENSUAL} €/mes + IVA, plana`, 'Cada mes'],
            [
              'Llavero adicional',
              `${PRECIO_LLAVERO} € + IVA, una sola vez por llavero, desde el undécimo`,
              'Al pedirlo; no se repite',
            ],
          ]}
        />
        <p>
          Ejemplos: con los {LLAVEROS_INCLUIDOS} del alta se pagan {CUOTA_MENSUAL} €/mes. Con 30
          llaveros, {CUOTA_MENSUAL} €/mes y {(30 - LLAVEROS_INCLUIDOS) * PRECIO_LLAVERO} € una sola vez
          por los que no venían incluidos. Con 60, {CUOTA_MENSUAL} €/mes y{' '}
          {(60 - LLAVEROS_INCLUIDOS) * PRECIO_LLAVERO} € una sola vez.
        </p>
        <p>
          Los importes se facturan con el IVA que corresponda. Para emitir la factura, el negocio
          facilita su NIF/CIF y su dirección fiscal. La cuota se devenga por periodos de 30 días desde
          el alta y no se prorratea por días. La primera mensualidad se paga al contratar y cubre el
          primer periodo: la siguiente factura de cuota es la del periodo siguiente.
        </p>
        <p>
          Un llavero retirado no se recicla y no descuenta de la cuota. Un llavero extra se cobra una
          sola vez, aunque después se desvincule y se vuelva a usar.
        </p>
      </Seccion>

      <Seccion titulo="Escaparate (complemento opcional)">
        <p>
          Escaparate es un complemento opcional de 5 €/mes + IVA que se suma a la misma
          suscripción. Incluye una página pública del establecimiento y una red de recomendaciones
          discretas entre comercios cercanos. No tiene comisiones por reserva, publicidad por clic ni
          cargos aparte.
        </p>
        <p>
          El negocio decide si publica su escaparate y si muestra recomendaciones de otros comercios.
          La competencia directa queda excluida por defecto; puede permitirla expresamente y bloquear
          establecimientos concretos. La red se basa en la ubicación del local y su categoría, nunca en
          datos personales de los clientes.
        </p>
        <p>
          Si el complemento se da de baja o deja de pagarse, la página deja de publicarse y el
          establecimiento deja de aparecer en recomendaciones, pero se conserva su configuración para
          una reactivación. Los llaveros, citas, fichas y demás funciones de la suscripción principal
          siguen funcionando con normalidad.
        </p>
        <p>
          El negocio responde de la veracidad de los datos, precios, promociones y fotografías que
          publique, y declara tener derecho a usarlas. JULEX puede retirar contenido ilícito o que
          vulnere derechos de terceros.
        </p>
      </Seccion>

      <Seccion titulo="Duración, renovación y baja">
        <p>
          El contrato dura mientras el servicio esté activo y se renueva cada 30 días. No hay
          permanencia. Puedes darte de baja escribiendo a {CONTACTO} o desde el portal de suscripción;
          la baja surte efecto al final del periodo ya pagado, salvo que pidas el cierre inmediato.
        </p>
        <p>
          JULEX puede suspender el servicio por impago, avisando antes, y resolver el contrato por
          incumplimiento grave. En ambos casos se conservan los datos el tiempo necesario para
          atender responsabilidades y luego se borran o se devuelven.
        </p>
        <p>
          Si la cuota no se paga, el panel muestra el aviso desde el vencimiento y todo sigue; entre
          el octavo y el decimoquinto día el local queda en solo lectura (puede consultar, no crear
          ni editar), aunque sus clientes pueden seguir reservando y usando su tarjeta; a partir del
          decimoquinto día se suspende la escritura, se ocultan sus páginas públicas y sus llaveros
          dejan de abrir. El negocio puede seguir entrando para regularizar el pago. Al pagar se
          reactiva todo, llaveros incluidos, sin volver a grabarlos.
        </p>
      </Seccion>

      <Seccion titulo="Llaveros">
        <p>
          Los {LLAVEROS_INCLUIDOS} llaveros del alta se entregan grabados con una dirección única y su
          material no se cobra. Son del negocio y no se reasignan: un llavero retirado queda muerto
          para siempre. Los defectos de fabricación se sustituyen avisando en el plazo de un mes desde
          la entrega.
        </p>
        <p>
          Los pedidos adicionales van de <strong>{MINIMO_PEDIDO} en {MINIMO_PEDIDO} llaveros como
          mínimo</strong>. Cada llavero por encima de los {LLAVEROS_INCLUIDOS} incluidos se cobra a{' '}
          {PRECIO_LLAVERO} € + IVA una sola vez. El material no aumenta la cuota mensual.
        </p>
        <p>
          El grabado se hace con el dominio que JULEX indique en ese momento. Cambiar de dominio
          obliga a grabar llaveros nuevos, y eso no está incluido en la cuota.
        </p>
      </Seccion>

      <Seccion titulo="Obligaciones del negocio">
        <Lista
          items={[
            'Usar la herramienta conforme a la ley y a estas condiciones.',
            'Informar a sus clientes del tratamiento de sus datos y de sus derechos, con la información que JULEX pone a su disposición.',
            'No introducir datos de salud ni otras categorías especiales en las notas.',
            'Mantener la confidencialidad de sus accesos y avisar de cualquier uso no autorizado.',
            'Responder de las citas, precios y servicios que publique en su página.',
          ]}
        />
      </Seccion>

      <Seccion titulo="Soporte, disponibilidad y cambios">
        <p>
          El soporte se atiende por correo en días laborables. JULEX procura la máxima disponibilidad,
          pero no garantiza un servicio ininterrumpido: hay mantenimientos, incidencias y causas
          externas. Los cambios importantes se avisan con antelación razonable.
        </p>
      </Seccion>

      <Seccion titulo="Datos, salida y exportación">
        <p>
          El negocio es el responsable de los datos de sus clientes y JULEX los trata como encargado,
          según el{' '}
          <Link to="/encargo-tratamiento" className="underline decoration-line underline-offset-2">
            acuerdo de encargo
          </Link>
          . El negocio puede descargar una copia completa de sus datos desde Ajustes → Datos en
          formato JSON, o pedírsela a JULEX en cualquier momento. Al terminar, se devuelven o se
          borran en el plazo acordado, salvo lo que la ley obligue a conservar.
        </p>
      </Seccion>

      <Seccion titulo="Responsabilidad">
        <p>
          JULEX responde de los daños directos que cause su servicio, con el límite de las cuotas
          abonadas en los doce meses anteriores, salvo dolo o negligencia grave. No responde del lucro
          cesante ni de los daños que vengan del uso que el negocio haga de la herramienta.
        </p>
        <p>
          El negocio responde frente a sus clientes del servicio presencial y del uso que haga de los
          datos.
        </p>
      </Seccion>

      <Seccion titulo="Ley aplicable y reclamaciones">
        <p>
          Se aplica la ley española. Cualquier reclamación se dirige primero a {CONTACTO}; las partes
          intentarán resolverlo de buena fe y, si no, acudirán a los juzgados de Alicante.
        </p>
      </Seccion>
    </MarcoLegal>
  );
}

export function Encargo() {
  return (
    <MarcoLegal
      ceja="Encargo de tratamiento"
      titulo="Acuerdo entre el negocio y JULEX"
      intro={
        <p>
          Este acuerdo forma parte de las condiciones profesionales. El negocio es responsable del
          tratamiento y JULEX, encargado. Versión 1 · 11 de noviembre de 2026.
        </p>
      }
    >
      <Seccion titulo="Partes y objeto">
        <p>
          Responsable: el negocio que contrata JULEX. Encargado: Alexander Acero, NIF 18508170R,
          Alicante, España, {CONTACTO}. El objeto es el tratamiento de los datos de los clientes del
          negocio necesarios para prestar el servicio: fichas, visitas, citas, fidelización y
          llaveros.
        </p>
      </Seccion>

      <Seccion titulo="Duración y alcance">
        <p>
          El acuerdo dura mientras el servicio esté activo y cubre el tiempo necesario para devolver o
          borrar los datos al terminar. JULEX solo trata los datos siguiendo las instrucciones del
          negocio, que quedan documentadas en estas condiciones y en el uso normal del producto.
        </p>
      </Seccion>

      <Seccion titulo="Instrucciones y obligaciones del negocio">
        <Lista
          items={[
            'El negocio decide qué datos guarda y para qué; JULEX no los usa para fines propios.',
            'El negocio responde de la licitud de los datos que introduce y de informar a sus clientes.',
            'El negocio se compromete a no introducir datos de salud ni otras categorías especiales.',
            'El negocio debe mantener sus accesos protegidos y comunicar cualquier incidente que detecte.',
          ]}
        />
      </Seccion>

      <Seccion titulo="Confidencialidad y personal">
        <p>
          JULEX mantiene la confidencialidad de los datos y limita el acceso a quien lo necesita para
          prestar el servicio. El personal con acceso está sujeto a deber de confidencialidad.
        </p>
      </Seccion>

      <Seccion titulo="Seguridad">
        <p>Medidas técnicas y organizativas aplicadas:</p>
        <Lista
          items={[
            'Aislamiento por local en la base de datos (RLS): cada negocio solo ve lo suyo.',
            'Acceso con cuenta y contraseña; las claves se guardan cifradas.',
            'Cifrado en tránsito (HTTPS) y copias de seguridad del proveedor.',
            'PIN opcional en la tarjeta del cliente y retirada inmediata del llavero si se pierde.',
            'Registro de accesos del proveedor y revisión de dependencias.',
          ]}
        />
      </Seccion>

      <Seccion titulo="Subencargados y transferencias">
        <p>
          Subencargados actuales: <strong>Supabase</strong> (base de datos y autenticación, región de
          Fráncfort), <strong>Cloudflare</strong> (alojamiento y red de distribución),
          <strong>Stripe</strong> (pagos y facturación), <strong>Meta</strong> (WhatsApp, solo si se
          activa) y <strong>DeepSeek</strong> (modelo del asistente, solo si se usa). Se avisará de
          cualquier cambio con antelación. Algunos tratamientos pueden implicar accesos fuera del
          Espacio Económico Europeo, amparados en las garantías de sus contratos.
        </p>
      </Seccion>

      <Seccion titulo="Asistencia en derechos e incidentes">
        <p>
          JULEX ayuda al negocio a atender los derechos de sus clientes: la tarjeta permite descargar
          los datos y solicitar la baja, y el panel del local permite anonimizar o bloquear la ficha.
        </p>
        <p>
          Si se produce una brecha de seguridad que afecte a los datos, JULEX avisará al negocio sin
          demora indebida y, en todo caso, en las 72 horas siguientes a tener conocimiento, con la
          información disponible para que el negocio pueda cumplir sus obligaciones.
        </p>
      </Seccion>

      <Seccion titulo="Fin del servicio">
        <p>
          Al terminar, JULEX devuelve los datos en un formato exportable y los borra en el plazo de
          treinta días, salvo los que deba conservar por obligación legal. Las copias de seguridad se
          van sustituyendo en su ciclo de treinta días.
        </p>
      </Seccion>

      <Seccion titulo="Aceptación">
        <p>
          La aceptación de las condiciones profesionales al contratar incluye este acuerdo. El negocio
          puede conservar una copia desde su panel o pidiéndola a {CONTACTO}.
        </p>
      </Seccion>
    </MarcoLegal>
  );
}
