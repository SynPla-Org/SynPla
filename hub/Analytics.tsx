import {useEffect, useState} from 'react';
import {
  Activity,
  Box,
  ChartSpline,
  ChevronDown,
  CirclePlay,
  ClipboardList,
  Lightbulb,
  MessageCircle,
  Percent,
  RefreshCw,
  ShoppingBag,
  Workflow,
} from 'lucide-react';
import {api, ApiError, readable} from './api';
import {day} from './model';
import {
  type Counts,
  type Metric,
  type Period,
  type Report,
  type Row,
  checkReport,
  comparison,
  demos,
  format,
  metricText,
  metricValue,
  nextCheck,
  percentage,
  ratio,
  totals,
} from './metrics';
import './analytics.css';

const indicators = {
  visits: {label: 'Visitas', icon: Activity, title: 'Visitas por día'},
  tried: {label: 'Probaron una demo', icon: CirclePlay, title: 'Visitas que probaron una demo'},
  confirmed: {label: 'Solicitudes', icon: ClipboardList, title: 'Visitas con solicitud registrada'},
  rate: {label: 'Conversión', icon: Percent, title: 'Conversión por día'},
};
const products = {
  stock: {label: 'Inventario', icon: Box},
  store: {label: 'Tienda online', icon: ShoppingBag},
  flow: {label: 'Automatización', icon: Workflow},
};
const stages = [
  ['visits', 'Entraron al sitio'],
  ['started', 'Iniciaron la solicitud'],
  ['reviewed', 'Revisaron el resumen'],
  ['confirmed', 'Registraron la solicitud'],
] as const;
const periods = [7, 30] as const;
const clock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const range = (rows: Row[]) => day(rows[0].date) + ' – ' + day(rows[rows.length - 1].date);

function Trend({rows, metric}: {rows: Row[]; metric: Metric}) {
  const end = rows.length - 1;
  const [index, setIndex] = useState(end);
  const active = rows[index];
  const values = rows.map((row) => metricValue(row, metric));
  const top = Math.max(1, ...values.map((value) => value ?? 0));
  // Un día sin visitas no tiene tasa de conversión. Dejamos una interrupción en la línea.
  const points = values.map((value, i) =>
    value === null ? null : {x: (i / end) * 100, y: 100 - (value / top) * 87},
  );
  const line = points
    .map((point, i) => (point ? (points[i - 1] ? 'L' : 'M') + point.x + ' ' + point.y : ''))
    .join('');
  const activeValue = metricText(active, metric);
  const display = activeValue === '—' ? 'Sin visitas' : activeValue;
  return (
    <section className="surface web-trend">
      <header>
        <h2 aria-live="polite">{indicators[metric].title}</h2>
        <span>
          {day(active.date)} <strong>{display}</strong>
        </span>
      </header>
      <p>Elige otro indicador arriba o desliza sobre el gráfico.</p>
      <div className="web-plot">
        <div className="web-grid" aria-hidden="true">
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
            <defs>
              <linearGradient id="web-tint" x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".18" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".012" />
              </linearGradient>
            </defs>
            {points.every(Boolean) && <path fill="url(#web-tint)" d={line + 'L100 100H0Z'} />}
            <path
              fill="none"
              d={line}
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <i className="web-mark" style={{left: (index / end) * 100 + '%'}} />
          {points.map(
            (point, i) =>
              point && (
                <span
                  className="web-point"
                  key={rows[i].date}
                  data-active={index === i}
                  style={{left: point.x + '%', top: point.y + '%'}}
                >
                  {rows.length === 7 && <b>{metricText(rows[i], metric)}</b>}
                </span>
              ),
          )}
        </div>
        <div className="web-dates" aria-hidden="true">
          {rows.map((row, i) => (
            <span
              key={row.date}
              style={{left: (i / end) * 100 + '%'}}
              className={
                i === 0 || i === end || i === Math.round(end / 2)
                  ? 'main-tick'
                  : i === 7 || i === 22 || rows.length === 7
                    ? 'wide-tick'
                    : 'hidden-tick'
              }
            >
              {day(row.date)}
            </span>
          ))}
        </div>
        <input
          type="range"
          aria-label={indicators[metric].title + ' por fecha'}
          min={0}
          max={end}
          step={1}
          value={index}
          aria-valuetext={day(active.date) + ', ' + display}
          onChange={(e) => setIndex(+e.currentTarget.value)}
        />
      </div>
    </section>
  );
}

function Funnel({current}: {current: Counts}) {
  return (
    <section className="surface web-funnel">
      <h2>De visita a solicitud</h2>
      <p>Porcentaje sobre el total de visitas</p>
      {stages.map(([key, label]) => {
        const share = ratio(current[key], current.visits);
        return (
          <div key={key}>
            <div>
              {label}
              <strong>
                {format(current[key])} <small>{percentage(share)}</small>
              </strong>
            </div>
            <div className="track">
              <span style={{width: (share ?? 0) + '%'}} />
            </div>
          </div>
        );
      })}
    </section>
  );
}

function DemoTable({current}: {current: Counts}) {
  const direct =
    current.confirmed - demos.reduce((sum, key) => sum + current.demos[key].confirmed, 0);
  return (
    <section className="surface web-demos">
      <h2 id="web-demo-title">Rendimiento de las demos</h2>
      <p>
        Una visita puede probar varias demos. El registro se atribuye a la última que usó antes de
        iniciar la solicitud.
      </p>
      <table aria-labelledby="web-demo-title">
        <thead>
          <tr>
            <th>Demo interactiva</th>
            <th>Abrieron</th>
            <th>Probaron</th>
            <th>Solicitaron</th>
            <th>Conversión</th>
          </tr>
        </thead>
        <tbody>
          {demos.map((key) => {
            const {icon: Icon, label} = products[key];
            const item = current.demos[key];
            return (
              <tr key={key}>
                <th scope="row">
                  <div className={'web-demo ' + key}>
                    <Icon aria-hidden size={16} />
                    {label}
                    <div className="track" aria-hidden="true">
                      <span style={{width: (ratio(item.tried, item.opened) ?? 0) + '%'}} />
                    </div>
                  </div>
                </th>
                <td data-name="Abrieron">{format(item.opened)}</td>
                <td data-name="Probaron">{format(item.tried)}</td>
                <td data-name="Solicitaron">{format(item.confirmed)}</td>
                <td data-name="Conversión">{percentage(ratio(item.confirmed, item.tried))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="web-direct">
        <span>
          <ClipboardList size={17} aria-hidden />
          Solicitudes sin demo previa registrada <b>{format(direct)}</b>
        </span>
        <span>
          <MessageCircle size={17} aria-hidden />
          Visitas con clic en WhatsApp <b>{format(current.whatsapp)}</b>
        </span>
      </div>
    </section>
  );
}

function Method() {
  return (
    <details className="web-method">
      <summary>
        Cómo se calculan las métricas <ChevronDown size={16} aria-hidden />
      </summary>
      <p>
        <b>Visitas.</b> Solo medimos las acciones posteriores a aceptar la medición en el
        portafolio. Cada pestaña inicia su propia sesión. Tras 30 minutos sin actividad medida
        empieza otra. Una misma persona puede generar varias visitas.
      </p>
      <p>
        <b>Equipo.</b> Entra al Hub con tu cuenta aprobada en cada navegador o perfil antes de
        visitar el portafolio. Ese perfil queda fuera de las métricas incluso al cerrar sesión. Si
        borras los datos del sitio o usas otra ventana privada, vuelve a entrar primero.
      </p>
      <p>
        <b>Fechas.</b> Cada visita se agrupa por su fecha de inicio en Lima. El periodo incluye hoy
        y se compara con los días inmediatamente anteriores. El día actual y las visitas en curso
        aún pueden cambiar. Los días previos a la medición carecen de historial.
      </p>
      <p>
        <b>Pruebas.</b> Una demo se considera probada al reservar existencias, añadir al carrito o
        ejecutar una automatización. La misma visita cuenta una vez por demo y una sola vez en el
        indicador general.
      </p>
      <p>
        <b>Solicitudes.</b> Contamos las visitas con al menos una solicitud guardada y confirmada
        por el servidor. Un clic en WhatsApp se mide aparte y no confirma el envío de un mensaje.
        Las solicitudes sin medición pueden aparecer en Clientes sin figurar aquí.
      </p>
      <p>
        <b>Conversión.</b> Es el porcentaje de visitas con registro. Para cada demo dividimos las
        visitas con registro atribuido a esa demo entre las que la probaron. Un guion indica que
        falta una base para calcular el porcentaje. La diferencia entre tasas se expresa en puntos
        porcentuales (pp).
      </p>
    </details>
  );
}

function Dashboard({
  report,
  metric,
  select,
}: {
  report: Report;
  metric: Metric;
  select: (key: Metric) => void;
}) {
  const current = totals(report.current);
  const previous = totals(report.previous);
  return (
    <>
      <div className="web-cards" role="group" aria-label="Indicador del gráfico">
        {(Object.keys(indicators) as Metric[]).map((key) => {
          const {icon: Icon, label} = indicators[key];
          return (
            <button
              className="surface"
              key={key}
              disabled={!current.visits}
              aria-pressed={key === metric}
              onClick={() => select(key)}
            >
              <span>
                <Icon aria-hidden size={18} />
                {label}
              </span>
              <b>{metricText(current, key)}</b>
              <small>{comparison(current, previous, key)}</small>
            </button>
          );
        })}
      </div>
      {current.visits ? (
        <>
          <div className="web-panels">
            <Trend key={report.days} metric={metric} rows={report.current} />
            <Funnel current={current} />
          </div>
          <DemoTable current={current} />
          <div className="web-advice">
            <Lightbulb aria-hidden size={21} />
            <div>
              <h3>Qué revisar</h3>
              <p>{nextCheck(current)} El día actual aún está en curso.</p>
            </div>
          </div>
        </>
      ) : (
        <section className="surface web-empty">
          <ChartSpline className="cal" aria-hidden />
          <h2>Aún no hay visitas medidas en este periodo</h2>
          <p>
            Verás el recorrido cuando alguien acepte la medición en el portafolio. También puedes
            consultar otro periodo.
          </p>
        </section>
      )}
      <Method />
    </>
  );
}

export default function Analytics({refresh}: {refresh: number}) {
  const [days, setDays] = useState<Period>(7);
  const [metric, select] = useState<Metric>('visits');
  const [result, setResult] = useState<{report: Report; time: string} | null>(null);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api<Report>(`analitica?days=${days}`)
      .then((report) => {
        if (cancelled) return;
        checkReport(report, days);
        setResult({report, time: clock.format(new Date())});
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          setResult(null);
          if (e.status === 401) location.reload();
        }
        setError(readable(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [days, refresh, retry]);
  const visible = result?.report.days === days ? result : null;
  return (
    <div className="web-analytics">
      <div className="page-title">
        <div>
          <h1>Analítica web</h1>
          <p className="date">
            Solo visitas con permiso ·{' '}
            {visible ? 'Actualizado ' + visible.time + ' (Lima)' : 'Hora de Lima'}
          </p>
        </div>
        <div className="web-period" role="group" aria-label="Periodo de análisis">
          {periods.map((period) => (
            <button key={period} aria-pressed={days === period} onClick={() => setDays(period)}>
              {period} días
            </button>
          ))}
        </div>
      </div>
      {error && (
        <div className="err" role="alert">
          {error} {visible && 'Se conservan los datos de la última consulta.'}
          <button className="text-link" onClick={() => setRetry((n) => n + 1)}>
            Reintentar
          </button>
        </div>
      )}
      <div className="web-status" role="status">
        {loading ? (
          <>
            <RefreshCw className="spinning" size={15} aria-hidden />
            {visible ? 'Actualizando…' : 'Cargando analítica…'}
          </>
        ) : (
          visible && (
            <>
              <strong>{range(visible.report.current)}</strong> en comparación con{' '}
              {range(visible.report.previous)}
            </>
          )
        )}
      </div>
      {visible && <Dashboard report={visible.report} metric={metric} select={select} />}
    </div>
  );
}
