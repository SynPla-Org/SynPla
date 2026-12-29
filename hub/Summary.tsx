import {ArrowRight,ArrowUpRight,CalendarCheck2,CalendarClock,FileText,Plus,UserRoundPlus,UsersRound,CheckCheck,ChevronRight} from 'lucide-react'
import {type Data,type Stage,team,stages,keys,openClient,day,money,today} from './model'
type SummaryProps=Data&{open:(id:string)=>void,change:(i:number)=>void,addQuote:()=>void}
export function Summary({clients,quotes,open,change,addQuote}:SummaryProps){
  const now=today()
  const active=clients.filter(openClient)
  const due=active.filter(c=>c.followUp).sort((a,b)=>a.followUp.localeCompare(b.followUp))
  const overdue=due.filter(c=>c.followUp<now).length
  const tasks=due.filter(c=>c.followUp===now).length
  const accepted=quotes.filter(q=>q.status==='accepted')
  const proposed=quotes.filter(q=>q.status==='sent')
  const total=(currency:string)=>accepted.filter(q=>q.currency===currency).reduce((acc,q)=>acc+Math.round(q.amount*100),0)/100
  const amounts=['PEN','USD'].filter(cur=>total(cur)>0)
  const counts=Object.fromEntries(keys.map(k=>[k,clients.filter(c=>c.stage===k).length])) as Record<Stage,number>
  const colors=['#415ee9','#28b4b2','#8871ef','#eb9c36','#139d78','#bf6477']
  const date=new Intl.DateTimeFormat('es-PE',{weekday:'long',day:'numeric',month:'long',timeZone:'America/Lima'}).format(new Date())
  const soon=due.slice(0,6)
  return <>
    <div className="page-title"><div><h1>Resumen</h1><p className="date">{date}</p></div>
      <div className="actions">
      {!!clients.length&&<button className="btn offer" onClick={addQuote}><FileText/>Nueva cotización</button>}
      <button className="btn primary" onClick={()=>open('')}><Plus/>Nuevo cliente</button>
      </div>
    </div>
    <div className="stats">
      <button className="stat" onClick={()=>change(1)}><span><UsersRound/>Clientes activos<ArrowUpRight/></span>
        <b>{active.length}</b><small>{clients.length} en total</small></button>
      <a className="stat" href="#seguimientos"><span><CalendarClock/>Seguimientos<ArrowUpRight/></span>
        <b>{tasks+overdue}</b><small className={overdue?'bad':''}>{overdue} {overdue===1?'vencido':'vencidos'} · {tasks} para hoy</small></a>
      <button className="stat" onClick={()=>change(2)}><span><FileText/>Enviadas<ArrowUpRight/></span><b>{proposed.length}</b><small>Cotizaciones por resolver</small></button>
      <button className="stat value" onClick={()=>change(2)}><span><CheckCheck/>Importe aceptado<ArrowUpRight/></span>
        <b className={amounts.length>1?'double':''}>{(amounts.length?amounts:['PEN']).map(cur=><span key={cur}>{money(total(cur),cur)}</span>)}</b>
        <small>{accepted.length} {accepted.length===1?'cotización aceptada':'cotizaciones aceptadas'}</small></button>
    </div>
    <section className="overview">
      <div className="surface" id="seguimientos">
        <div className="panel-heading"><h2>Próximos seguimientos</h2><button className="text-link" onClick={()=>change(1)}>Ver clientes <ArrowRight size={15}/></button></div>
        {!soon.length?<div className="empty-agenda">
          <div className="cal"><CalendarCheck2 strokeWidth={1.6} size={36}/></div>
          <h3>{clients.length?'Agenda al día':'Registra tu primer cliente'}</h3>
          <p>{clients.length?'Asigna una fecha en la ficha del cliente para ver aquí tu próximo contacto.':'Las solicitudes del portafolio aparecerán aquí. También puedes añadir un cliente directamente.'}</p>
          <button className="btn" onClick={()=>clients.length?change(1):open('')}><UserRoundPlus/>{clients.length?'Ir al tablero':'Añadir cliente'}</button>
        </div>:
        <div className="agenda">{soon.map(c=><button key={c.id} onClick={()=>open(c.id)}>
          <span className={'due '+(c.followUp<now?'late':c.followUp===now?'now':'')}>{c.followUp===now?'Hoy':day(c.followUp)}{c.followUp<now&&<small>Vencido</small>}</span>
          <span className="task"><strong>{c.name}</strong><small>{c.nextAction||c.service||'Revisar solicitud'}</small></span>
          <span className="agent">{team[c.advisor]}</span><ChevronRight size={17}/></button>)}</div>}
      </div>
      <div className="surface funnel">
        <div className="panel-heading"><h2>Clientes por etapa</h2><button className="icon" aria-label="Abrir tablero de clientes" onClick={()=>change(1)}><ArrowUpRight size={19}/></button></div>
        <div className="bars">{keys.map((k,i)=><div key={k}><div><span>{stages[k]}</span><strong>{counts[k]}</strong></div>
          <div className="track"><span style={{backgroundColor:colors[i],width:counts[k]*100/Math.max(1,clients.length)+'%'}}/></div></div>)}</div>
      </div>
    </section>
  </>
}
