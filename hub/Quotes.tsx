import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, FileText, Pencil, Plus, Printer, Search, UserPlus, X } from 'lucide-react'
import { money, today, type Client, type Quote } from './model'
import './quotes.css'

type Props = {
  clients: Client[]
  quotes: Quote[]
  save: (quote: Quote) => Promise<void>
  start: { clientId: string } | null
  onStartHandled: () => void
  onClient: (id: string) => void
}
type Status = Quote['status']
type Panel = { quote: Quote, preview: boolean }
const states: Record<Status, string> = { draft: 'Borrador', sent: 'Enviada', accepted: 'Aceptada', rejected: 'Rechazada' }
const statuses = Object.keys(states) as Status[]
const normalized = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const calendar = new Intl.DateTimeFormat('es-PE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'America/Lima' })
function formatDate(value: string) {
  const date = new Date(value.length === 10 ? value + 'T12:00:00-05:00' : value)
  return isNaN(date.getTime()) ? 'Sin fecha' : calendar.format(date)
}
function newQuote(clientId: string): Panel {
  return { preview: false, quote: {
    id: crypto.randomUUID(), clientId, number: '', title: '', description: '', currency: 'PEN',
    amount: 0, status: 'draft', validUntil: '', createdAt: '', version: 0
  } }
}

export default function Quotes({ clients, quotes, save, start, onStartHandled, onClient }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<Status | ''>('')
  const handled = useRef<Props['start']>(null)
  const customers = useMemo(() => new Map(clients.map(c => [c.id, c.name])), [clients])
  useEffect(() => {
    if (start && start !== handled.current) {
      setPanel(newQuote(start.clientId))
      onStartHandled()
    }
    handled.current = start
  }, [start, onStartHandled])

  const term = normalized(search)
  const rows = quotes.filter(q => (!status || status === q.status) &&
    (!term || normalized([q.number, q.title, customers.get(q.clientId)].join(' ')).includes(term)))
  const now = today()
  const hasClients = clients.length > 0
  return <section className="qt-board" aria-labelledby="qt-heading">
    <header className="qt-heading">
      <h1 id="qt-heading">Cotizaciones</h1>
      {hasClients ?
        <button className="qt-btn qt-primary" onClick={() => setPanel(newQuote(clients.length === 1 ? clients[0].id : ''))}>
          <Plus size={18} aria-hidden/> Nueva cotización
        </button> :
        <button className="qt-btn qt-primary" onClick={() => onClient('')}><UserPlus size={18} aria-hidden/> Crear cliente</button>}
    </header>
    <div className="qt-card">
      {quotes.length > 0 && <div className="qt-tools">
        <label className="qt-search">
          <Search size={17} aria-hidden/>
          <input type="search" aria-label="Buscar por cliente, número o título" value={search}
            placeholder="Buscar por cliente, número o título" onChange={e => setSearch(e.target.value)} />
        </label>
        <select className="qt-field" aria-label="Filtrar por estado" value={status} onChange={e => setStatus(e.target.value as Status | '')}>
          <option value="">Todos los estados</option>
          {statuses.map(s => <option key={s} value={s}>{states[s]}</option>)}
        </select>
        <span role="status">{rows.length} {rows.length === 1 ? 'cotización' : 'cotizaciones'}</span>
      </div>}
      {rows.length > 0 ? <table className="qt-table" aria-label="Cotizaciones por cliente">
        <thead><tr>
          <th scope="col">Cotización</th><th scope="col">Cliente</th><th scope="col">Estado</th>
          <th scope="col">Válida hasta</th><th scope="col">Importe</th><th scope="col" aria-label="Vista previa"/>
        </tr></thead>
        <tbody>{rows.map(q => {
          const client = customers.get(q.clientId)
          const expired = q.validUntil && q.validUntil < now && (q.status === 'draft' || q.status === 'sent')
          return <tr key={q.id}>
            <td className="qt-title">
              <button className="qt-link" onClick={() => setPanel({quote:q, preview:false})} aria-label={'Editar ' + q.number + ' · ' + q.title}>
                <strong title={q.title}>{q.title}</strong><span>{q.number}</span>
              </button>
            </td>
            <td className="qt-client">{client ?
              <button className="qt-link" onClick={() => onClient(q.clientId)} aria-label={'Ver cliente ' + client} title={client}>
                <span>{client}</span><ArrowUpRight size={14} aria-hidden/>
              </button> : 'Sin cliente'}</td>
            <td className="qt-status"><span className={'qt-badge qt-' + q.status}>{states[q.status]}</span></td>
            <td className="qt-date">{expired ? <strong>Venció el </strong> : q.validUntil && <span>Hasta </span>}{formatDate(q.validUntil)}</td>
            <td className="qt-amount">{money(q.amount, q.currency)}</td>
            <td className="qt-action">
              <button className="qt-icon" aria-label={'Vista previa e impresión de ' + q.number}
                title="Vista previa y PDF" onClick={() => setPanel({quote:q, preview:true})}><Printer size={18} aria-hidden/></button>
            </td>
          </tr>
        })}</tbody>
      </table> : <div className="qt-empty">
        <FileText size={36} strokeWidth={1.55} aria-hidden/>
        {quotes.length ? <>
          <h2>Sin coincidencias</h2>
          <button className="qt-link" onClick={() => { setSearch(''); setStatus('') }}>Limpiar filtros</button>
        </> : <>
          <h2>Aún no hay cotizaciones</h2>
          <p>{hasClients ? 'Crea tu primera cotización y guárdala como PDF.' : 'Registra un cliente para crear tu primera cotización.'}</p>
        </>}
      </div>}
    </div>
    {panel && <QuoteDialog key={panel.quote.id} {...panel} clients={clients} close={() => setPanel(null)}
      save={async quote => {
        await save(quote)
        if (!quote.version) { setSearch(''); setStatus('') }
      }}/>}
  </section>
}

function QuoteDialog({ quote, preview, clients, save, close }: Panel & Pick<Props,'clients' | 'save'> & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [reading, setReading] = useState(preview)
  const [draft, setDraft] = useState(quote)
  const [amount, setAmount] = useState(quote.amount ? quote.amount.toFixed(2) : '')
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const [error, setError] = useState('')
  const customer = clients.find(c => c.id === quote.clientId)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [reading])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const value = Number(amount.replace(',', '.'))
    const fields = event.currentTarget.elements
    const title = fields.namedItem('title') as HTMLInputElement
    const total = fields.namedItem('amount') as HTMLInputElement
    title.setCustomValidity(draft.title.trim() ? '' : 'Escribe un título para la cotización.')
    total.setCustomValidity(/^\d+(?:[.,]\d{1,2})?$/.test(amount) && value > 0 && value <= 99999999.99 ?
      '' : 'Ingresa entre 0,01 y 99999999,99, sin separadores de miles y con hasta dos decimales.')
    if (!event.currentTarget.reportValidity()) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await save({ ...draft, title: draft.title.trim(), description: draft.description.trim(), amount: value })
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar. Vuelve a intentarlo.')
      pending.current = false
      setSaving(false)
    }
  }

  const paper = <QuotePaper quote={quote} name={customer?.name || 'Sin cliente'}/>
  return <dialog className={'qt-dialog' + (reading ? ' qt-preview' : '')} ref={dialog} aria-labelledby="qt-modal-title"
    onCancel={event => { event.preventDefault(); if (!pending.current) close() }}>
    <header className="qt-dialog-head">
      <h2 id="qt-modal-title" tabIndex={-1} ref={heading}>{reading ? 'Vista previa' : quote.number ? 'Editar ' + quote.number : 'Nueva cotización'}</h2>
      <button className="qt-icon" disabled={saving} onClick={close} aria-label="Cerrar"><X size={20} aria-hidden/></button>
    </header>
    {reading ? <>
      {paper}
      <footer className="qt-buttons">
        <button className="qt-btn" onClick={() => setReading(false)}><Pencil size={16} aria-hidden/> Editar</button>
        <button className="qt-btn qt-primary" onClick={() => window.print()}><Printer size={17} aria-hidden/> Imprimir o guardar PDF</button>
      </footer>
      {createPortal(<div className="qt-print">{paper}</div>, document.body)}
    </> : <form onSubmit={submit}>
      <fieldset disabled={saving} className="qt-fields">
        <label className="qt-all">Cliente
          <select required className="qt-field" value={draft.clientId} onChange={e => setDraft({...draft, clientId:e.target.value})}>
            <option value="">Selecciona un cliente</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}{c.phone && ' · ' + c.phone}</option>)}
          </select>
        </label>
        <label className="qt-all">Título
          <input required className="qt-field" maxLength={140} name="title" value={draft.title}
            onChange={e => { e.target.setCustomValidity(''); setDraft({...draft, title:e.target.value}) }}/>
        </label>
        <label className="qt-all">Alcance y condiciones (opcional)
          <textarea className="qt-field" rows={4} maxLength={4000} value={draft.description}
            onChange={e => setDraft({...draft, description:e.target.value})}/>
        </label>
        <label>Moneda
          <select className="qt-field" value={draft.currency} onChange={e => setDraft({...draft, currency:e.target.value as Quote['currency']})}>
            <option value="PEN">PEN · Soles</option><option value="USD">USD · Dólares</option>
          </select>
        </label>
        <label>Importe total
          <input required className="qt-field" value={amount} name="amount" inputMode="decimal" placeholder="0.00"
            onChange={e => { e.target.setCustomValidity(''); setAmount(e.target.value) }}/>
        </label>
        <label>Estado
          <select className="qt-field" value={draft.status} onChange={e => setDraft({...draft, status:e.target.value as Status})}>
            {statuses.map(s => <option key={s} value={s}>{states[s]}</option>)}
          </select>
        </label>
        <label>Válida hasta (opcional)
          <input className="qt-field" type="date" min="0001-01-01" max="9999-12-31" value={draft.validUntil}
            onChange={e => setDraft({...draft, validUntil:e.target.value})}/>
        </label>
      </fieldset>
      <p className="qt-help">El envío al cliente se realiza por separado.</p>
      {error && <p className="qt-error" role="alert">{error}</p>}
      <footer className="qt-buttons">
        <button type="button" className="qt-btn" disabled={saving} onClick={close}>Cancelar</button>
        <button className="qt-btn qt-primary" type="submit" disabled={saving}>{saving ? 'Guardando…' : quote.number ? 'Guardar cambios' : 'Guardar cotización'}</button>
      </footer>
    </form>}
  </dialog>
}

function QuotePaper({quote:q, name}: {quote:Quote, name:string}) {
  return <article className="qt-paper">
    <header><img src="/assets/logo-navy.svg" width="145" height="29" alt="SYNPLA"/>
      <div>Cotización<strong>{q.number}</strong></div>
    </header>
    <dl>
      <div><dt>Cliente</dt><dd>{name}</dd></div>
      <div><dt>Emisión</dt><dd>{formatDate(q.createdAt)}</dd></div>
      {q.validUntil && <div><dt>Válida hasta</dt><dd>{formatDate(q.validUntil)}</dd></div>}
    </dl>
    <h3>{q.title}</h3>
    {q.description && <p>{q.description}</p>}
    <footer><span>Importe total</span><strong>{money(q.amount, q.currency)}</strong></footer>
  </article>
}
