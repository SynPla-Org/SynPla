import {useRef, useState, type FormEvent} from 'react';
import {FilePlus2, MessageCircle, Save} from 'lucide-react';
import {Dialog} from './Access';
import {readable} from './api';
import {keys, stages, team, afterDays, today, openClient, type Stage, type Client} from './model';

type Props = {
  initial: Client;
  save: (c: Client) => Promise<void>;
  close: () => void;
  quote: (id: string) => void;
};
export function ClientDialog({initial, save, close, quote}: Props) {
  const [item, set] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const phone = item.phone.replace(/[\s().-]/g, '');
  const valid = /^\+[1-9]\d{7,14}$/.test(phone);
  const value = (
    k: 'name' | 'service' | 'detail' | 'budget' | 'phone' | 'nextAction' | 'followUp',
  ) => ({
    value: item[k],
    onChange: (e: {target: {value: string}}) => set({...item, [k]: e.target.value}),
  });
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (locked.current) return;
    if (!item.name.trim()) {
      setError('Indica el nombre del cliente o de su empresa.');
      return;
    }
    if (item.phone.trim() && !valid) {
      setError(
        'Escribe el número con + y el código de país, por ejemplo +51 seguido de 9 dígitos.',
      );
      return;
    }
    const next = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'quote';
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      if (!initial.version || JSON.stringify(initial) !== JSON.stringify(item))
        await save({...item, phone});
      close();
      if (next) quote(item.id);
    } catch (ex) {
      setError(readable(ex));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      heading={item.version ? 'Ficha del cliente' : 'Nuevo cliente'}
      close={close}
      busy={busy}
    >
      <form onSubmit={submit} className="client-form">
        <fieldset disabled={busy}>
          <label>
            Nombre o empresa
            <input autoFocus required maxLength={100} {...value('name')} />
          </label>
          <label>
            WhatsApp{' '}
            <span className="phone">
              <input type="tel" placeholder="+51 9XX XXX XXX" maxLength={32} {...value('phone')} />
              {valid && (
                <a
                  className="icon"
                  href={'https://wa.me/' + phone.slice(1)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Abrir WhatsApp"
                >
                  <MessageCircle size={19} />
                </a>
              )}
            </span>
          </label>
          <label>
            Servicio
            <input maxLength={120} placeholder="Ej. Sistema empresarial" {...value('service')} />
          </label>
          <label>
            Presupuesto estimado
            <input maxLength={65} placeholder="S/ o USD" {...value('budget')} />
          </label>
          <label className="full">
            Proyecto y notas
            <textarea maxLength={2000} rows={3} {...value('detail')} />
          </label>
          <label>
            Asesor
            <select
              value={item.advisor}
              onChange={(e) => set({...item, advisor: e.target.value === '0' ? 0 : 1})}
            >
              {team.map((v, i) => (
                <option value={i} key={i}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Etapa
            <select
              value={item.stage}
              onChange={(e) => set({...item, stage: e.target.value as Stage})}
            >
              {keys.map((s) => (
                <option key={s} value={s}>
                  {stages[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Próxima acción
            <input maxLength={300} {...value('nextAction')} placeholder="Ej. Coordinar llamada" />
          </label>
          <label>
            Fecha de seguimiento
            <input type="date" min="2000-01-01" max="9999-12-31" {...value('followUp')} />
          </label>
          {openClient(item) && (
            <div className="full follow-options">
              <span>Próximo contacto</span>
              {[0, 1, 3, 7].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-pressed={item.followUp === afterDays(today(), n)}
                  onClick={() => set({...item, followUp: afterDays(today(), n)})}
                >
                  {n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : 'En ' + n + ' días'}
                </button>
              ))}
              <small>
                Un aviso diario hasta que cambies la fecha, la borres o cierres la oportunidad.
              </small>
            </div>
          )}
        </fieldset>
        {error && (
          <div role="alert" className="err">
            {error}
          </div>
        )}
        <div className="sheet-end">
          <button className="btn primary" type="submit" value="save" disabled={busy}>
            <Save />
            {busy ? 'Guardando…' : 'Guardar cliente'}
          </button>
          <button className="btn" type="submit" value="quote" disabled={busy}>
            <FilePlus2 />
            Guardar y cotizar
          </button>
        </div>
      </form>
    </Dialog>
  );
}
