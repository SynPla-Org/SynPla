import {useRef, useState, type FormEvent} from 'react';
import {CircleAlert, ReceiptText, Save} from 'lucide-react';
import {Dialog} from './Access';
import {ApiError, readable} from './api';
import {today, type Project, type Quote} from './model';
import {
  decimal,
  format,
  kindLabels,
  parseUnits,
  partners,
  partyLabels,
  settlement,
  type Currency,
  type Entry,
  type EntryKind,
  type FinanceRequest,
  type Member,
  type Party,
  type Plan,
} from './ledger';

export type ProjectAccount = {project: Project; plan: Plan; client: string; source?: Quote};
export type FinanceModal =
  | {type: 'plan'; account: ProjectAccount}
  | {type: 'entry'; scope: string; kind: EntryKind; member?: Member}
  | {type: 'void'; entry: Entry};

type Props = {
  modal: FinanceModal;
  accounts: ProjectAccount[];
  entries: Entry[];
  currency: Currency;
  close: () => void;
  save: (request: FinanceRequest) => Promise<void>;
};
const info: Record<EntryKind, string> = {
  advance:
    'Registra solo el adelanto recibido. Se suma a lo cobrado y reduce el saldo del cliente.',
  income: 'Ingresa únicamente el cobro nuevo. Si hubo adelantos, descuéntalos del pago final.',
  expense:
    'Registra el costo una vez. Si lo pagó un socio, se sumará a lo que le corresponde recibir.',
  payout:
    'Registra dinero ya entregado al socio, incluido el reembolso de gastos. No se realiza una transferencia.',
  refund:
    'Importe que ya devolviste al cliente. Reduce el total cobrado y aumenta el saldo por cobrar.',
};
const placeholders: Record<EntryKind, string> = {
  advance: 'Adelanto de inicio',
  income: 'Pago por entrega',
  expense: 'Hosting, licencias o servicios',
  payout: 'Reparto o reembolso',
  refund: 'Devolución parcial',
};
function message(error: unknown) {
  if (error instanceof ApiError) {
    const texts: Record<string, string> = {
      stale: 'Hay cambios recientes. Cierra el formulario y actualiza antes de continuar.',
      duplicate:
        'Este registro ya está guardado con otros datos. Verifica el historial antes de repetirlo.',
      already_void: 'El movimiento ya fue anulado. Actualiza el historial.',
      missing_plan: 'Primero configura la moneda y el reparto del proyecto.',
      currency:
        'La moneda no coincide con la del proyecto. Revisa los movimientos y actualiza los datos.',
    };
    if (texts[error.body.error]) return texts[error.body.error];
  }
  return readable(error);
}
function currencies() {
  return (
    <>
      <option value="PEN">PEN · Soles</option>
      <option value="USD">USD · Dólares</option>
    </>
  );
}

export function FinanceDialog({modal, accounts, entries, currency, close, save}: Props) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [accountId, selectAccount] = useState(
    modal.type === 'entry'
      ? modal.scope
      : modal.type === 'plan'
        ? modal.account.project.id
        : modal.entry.projectId,
  );
  const [configuring, configure] = useState(modal.type === 'plan');
  const account =
    modal.type === 'plan' ? modal.account : accounts.find((a) => a.project.id === accountId);
  const initial = account?.plan;
  const [kind, setKind] = useState<EntryKind>(modal.type === 'entry' ? modal.kind : 'income');
  const [general, setGeneral] = useState(currency);
  const unit = initial?.currency ?? general;
  const [party, setParty] = useState<Party>(
    modal.type === 'entry' && modal.member ? modal.member : 'company',
  );
  const [date, setDate] = useState(today);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [id] = useState(() => crypto.randomUUID());
  const voiding = modal.type === 'void' ? modal.entry : null;
  const calc = initial ? settlement(entries, initial) : null;
  const needsPlan = modal.type === 'entry' && initial?.version === 0;
  const savingPlan = !!account && (configuring || needsPlan);
  const [setup, setSetup] = useState<Plan | null>(null);
  const plan = setup?.projectId === accountId ? setup : initial;
  const [budget, setBudget] = useState(decimal(initial?.budget ?? null));
  const [split, setSplit] = useState(decimal(initial?.darioBps ?? null));
  const [company, setCompany] = useState(decimal(initial?.companyBps ?? null));
  const share = parseUnits(split);
  const reserve = parseUnits(company);
  const unassigned = !split.trim() && !company.trim();
  const valid = share !== null && reserve !== null && share + reserve <= 10000;
  const value = parseUnits(amount);
  const due = calc && party !== 'company' ? calc[party].due : null;
  const lockedCurrency =
    !!accountId && entries.some((e) => !e.voidedAt && e.projectId === accountId);
  const fromPlan = modal.type === 'entry' && needsPlan;
  const changeAccount = (next: string) => {
    const p = accounts.find((a) => a.project.id === next)?.plan;
    selectAccount(next);
    setSetup(null);
    setParty('company');
    setError('');
    setBudget(decimal(p?.budget ?? null));
    setSplit(decimal(p?.darioBps ?? null));
    setCompany(decimal(p?.companyBps ?? null));
    if (!next && kind !== 'expense') setKind('income');
    if ((p?.currency ?? general) !== unit) setAmount('');
  };
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lock.current) return;
    setError('');
    let request: FinanceRequest;
    if (voiding) request = {kind: 'void', id: voiding.id};
    else if (savingPlan && plan) {
      const total = parseUnits(budget);
      if (budget.trim() && total === null)
        return setError('Revisa el importe acordado. Admite hasta dos decimales.');
      if (!valid && !unassigned)
        return setError(
          'Completa ambos porcentajes con hasta dos decimales. Juntos deben sumar como máximo 100 %.',
        );
      request = {
        kind: 'plan',
        item: {...plan, budget: total, darioBps: share, companyBps: reserve},
      };
    } else {
      if (accountId === '*' || (accountId && !account))
        return setError('Selecciona un proyecto o elige General de SYNPLA.');
      if (!value)
        return setError(
          'Escribe un importe positivo con hasta dos decimales, sin separadores de miles.',
        );
      if (!note.trim()) return setError('Describe el movimiento para poder identificarlo.');
      if (kind === 'payout' && party === 'company')
        return setError('Selecciona al socio que recibió el pago.');
      request = {
        kind: 'entry',
        item: {
          id,
          projectId: accountId,
          currency: unit,
          kind,
          cents: value,
          date,
          note: note.trim(),
          party,
        },
      };
    }
    lock.current = true;
    setBusy(true);
    try {
      await save(request);
      if (fromPlan) {
        configure(false);
        setSetup(null);
      } else close();
    } catch (err) {
      setError(message(err));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const warning =
    calc && value
      ? kind === 'payout' && ((due !== null && value > due) || value > calc.cash)
        ? 'Este pago supera la caja disponible o el saldo del socio. Verifica el importe antes de registrarlo.'
        : kind === 'refund' && value > calc.net
          ? 'Esta devolución supera lo que has cobrado.'
          : (kind === 'advance' || kind === 'income') &&
              calc.receivable !== null &&
              value > calc.receivable
            ? 'Este cobro supera el importe acordado. El exceso quedará visible en el proyecto.'
            : ''
      : '';
  const title = voiding
    ? 'Anular movimiento'
    : configuring
      ? 'Presupuesto y reparto'
      : 'Registrar movimiento';
  return (
    <Dialog heading={title} close={close} busy={busy} small={!!voiding}>
      <form onSubmit={submit} className="client-form fin-form">
        <fieldset disabled={busy}>
          {voiding ? (
            <div className="full fin-void">
              <strong>
                {kindLabels[voiding.kind]} · {format(voiding.cents, voiding.currency)}
              </strong>
              <p>{voiding.note}</p>
              <p>
                {account?.project.title || 'General de SYNPLA'} ·{' '}
                {voiding.date.split('-').reverse().join('/')}
              </p>
              <p>
                Se excluirá del saldo y del reparto. El historial conservará el movimiento y quién
                lo anuló. Para corregirlo, registra uno nuevo.
              </p>
            </div>
          ) : (
            <>
              {configuring ? (
                <div className="full fin-caption">
                  <strong>{account?.project.title}</strong>
                  <span>{account?.client}</span>
                </div>
              ) : (
                <label className="full">
                  Proyecto
                  <select value={accountId} onChange={(e) => changeAccount(e.target.value)}>
                    <option value="*" disabled>
                      Selecciona un proyecto
                    </option>
                    <option value="">General de SYNPLA</option>
                    {accounts.map((a) => (
                      <option value={a.project.id} key={a.project.id}>
                        {a.project.title} · {a.client}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {savingPlan && plan ? (
                <>
                  {needsPlan && (
                    <p className="full fin-info">
                      Primero confirma los datos del proyecto. Después podrás registrar el
                      movimiento.
                    </p>
                  )}
                  <label>
                    Moneda
                    <select
                      disabled={lockedCurrency}
                      value={plan.currency}
                      onChange={(e) => {
                        setSetup({...plan, currency: e.target.value as Currency});
                        setBudget('');
                        setAmount('');
                      }}
                    >
                      {currencies()}
                    </select>
                  </label>
                  <label>
                    Importe acordado (opcional)
                    <input
                      inputMode="decimal"
                      value={budget}
                      maxLength={11}
                      placeholder="Sin definir"
                      onChange={(e) => setBudget(e.target.value)}
                    />
                  </label>
                  {account?.source && (
                    <p className="full fin-note">
                      <ReceiptText size={15} />
                      {account.source.number} ·{' '}
                      {format(Math.round(account.source.amount * 100), account.source.currency)}. El
                      importe se puede ajustar sin cambiar la cotización.
                    </p>
                  )}
                  {lockedCurrency && (
                    <p className="full fin-note">
                      La moneda se conserva mientras haya movimientos activos.
                    </p>
                  )}
                  <div className="full fin-split-title">
                    <h3>Reparto del resultado</h3>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => {
                        setSplit('40');
                        setCompany('20');
                        setError('');
                      }}
                    >
                      Usar 40 / 40 / 20
                    </button>
                  </div>
                  <div className="full fin-percentages">
                    <label>
                      Darío (%)
                      <input
                        inputMode="decimal"
                        maxLength={6}
                        value={split}
                        placeholder="Pendiente"
                        onChange={(e) => setSplit(e.target.value)}
                      />
                    </label>
                    <label>
                      Ian (%)
                      <input
                        readOnly
                        value={valid ? decimal(10000 - share - reserve) : ''}
                        placeholder="Automático"
                      />
                    </label>
                    <label>
                      SYNPLA (%)
                      <input
                        inputMode="decimal"
                        maxLength={6}
                        value={company}
                        placeholder="Pendiente"
                        onChange={(e) => setCompany(e.target.value)}
                      />
                    </label>
                  </div>
                  {valid && (
                    <div className="full fin-split-bar" aria-hidden>
                      <span style={{width: share / 100 + '%'}} />
                      <span style={{width: reserve / 100 + '%'}} />
                    </div>
                  )}
                  <div className="full fin-split-title">
                    <button
                      type="button"
                      className="text-link"
                      disabled={reserve === null || reserve > 10000}
                      onClick={() => {
                        if (reserve !== null) setSplit(decimal(Math.round((10000 - reserve) / 2)));
                        setError('');
                      }}
                    >
                      Igualar a los socios
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => {
                        setSplit('');
                        setCompany('');
                        setError('');
                      }}
                    >
                      Dejar pendiente
                    </button>
                  </div>
                  <p className="full fin-info">
                    Los gastos se descuentan antes del reparto. SYNPLA reserva su parte para activos
                    y herramientas. Ian recibe el porcentaje restante.
                    {plan.version > 0
                      ? ' Cambiar los porcentajes recalculará todo el proyecto sin modificar los pagos registrados.'
                      : ''}
                  </p>
                </>
              ) : (
                accountId !== '*' && (
                  <>
                    <label>
                      Tipo de movimiento
                      <select
                        value={kind}
                        onChange={(e) => {
                          setKind(e.target.value as EntryKind);
                          setParty('company');
                          setAmount('');
                          setError('');
                        }}
                      >
                        {(Object.keys(kindLabels) as EntryKind[])
                          .filter((k) => accountId || k === 'income' || k === 'expense')
                          .map((k) => (
                            <option value={k} key={k}>
                              {kindLabels[k]}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Fecha
                      <input
                        required
                        type="date"
                        value={date}
                        max={today()}
                        onChange={(e) => setDate(e.target.value)}
                      />
                    </label>
                    {accountId && (kind === 'expense' || kind === 'payout') && (
                      <label className="full">
                        {kind === 'expense' ? 'Pagado por' : 'Socio que recibió el pago'}
                        <select value={party} onChange={(e) => setParty(e.target.value as Party)}>
                          <option value="company" disabled={kind === 'payout'}>
                            {kind === 'expense' ? 'SYNPLA' : 'Selecciona un socio'}
                          </option>
                          {partners.map((p) => (
                            <option value={p} key={p}>
                              {partyLabels[p]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    {!accountId && (
                      <label>
                        Moneda
                        <select
                          value={general}
                          onChange={(e) => {
                            setGeneral(e.target.value as Currency);
                            setAmount('');
                          }}
                        >
                          {currencies()}
                        </select>
                      </label>
                    )}
                    <label className={accountId ? 'full' : ''}>
                      Importe ({unit})
                      <input
                        inputMode="decimal"
                        required
                        maxLength={11}
                        placeholder="0.00"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                      />
                    </label>
                    {kind === 'advance' && !!initial?.budget && (
                      <div className="full fin-quick">
                        {[30, 50, 100].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() =>
                              setAmount(decimal(Math.round((initial.budget! * n) / 100)))
                            }
                          >
                            {n} % del acuerdo
                          </button>
                        ))}
                      </div>
                    )}
                    {kind === 'income' && calc?.receivable != null && calc.receivable > 0 && (
                      <button
                        type="button"
                        className="text-link full"
                        onClick={() => setAmount(decimal(calc.receivable))}
                      >
                        Usar saldo por cobrar · {format(calc.receivable, unit)}
                      </button>
                    )}
                    {kind === 'payout' && party !== 'company' && due !== null && (
                      <button
                        type="button"
                        disabled={due <= 0}
                        className="text-link full"
                        onClick={() => setAmount(decimal(due))}
                      >
                        Saldo de {partyLabels[party]} · {format(due, unit)}
                      </button>
                    )}
                    <label className="full">
                      Concepto
                      <input
                        required
                        maxLength={180}
                        placeholder={placeholders[kind]}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                      />
                    </label>
                    <p className="full fin-info">
                      {accountId
                        ? info[kind]
                        : kind === 'expense'
                          ? 'Este gasto se descontará del fondo de SYNPLA. Úsalo para activos y herramientas compartidas. Evita repetir un gasto ya registrado en un proyecto.'
                          : 'Este ingreso aumentará el fondo de SYNPLA sin afectar el reparto de los proyectos.'}
                    </p>
                    {warning && (
                      <p className="full fin-warning">
                        <CircleAlert size={17} />
                        {warning}
                      </p>
                    )}
                  </>
                )
              )}
            </>
          )}
        </fieldset>
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
        <div className="sheet-end">
          <button type="button" disabled={busy} className="btn" onClick={close}>
            Cancelar
          </button>
          <button
            className={'btn primary' + (voiding ? ' fin-danger' : '')}
            disabled={busy || accountId === '*'}
            type="submit"
          >
            <Save />
            {busy
              ? 'Guardando…'
              : voiding
                ? 'Confirmar anulación'
                : fromPlan
                  ? 'Guardar y continuar'
                  : savingPlan
                    ? 'Guardar acuerdo'
                    : 'Guardar movimiento'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
