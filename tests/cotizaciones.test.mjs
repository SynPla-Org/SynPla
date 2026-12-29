import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {onRequest} from '../functions/api/cotizaciones.js';
import {onRequest as whatsapp} from '../functions/api/whatsapp.js';

const origin = 'https://synpla.pages.dev';
const webhook = 'https://cloud.activepieces.com/api/v1/webhooks/demo';
const ip = '192.0.2.1';
const fields = {
  nombre:'Cliente de prueba', tipo:'Sistema empresarial', presupuesto:'3000 USD',
  objetivo:'Organizar pedidos', telefono:'+51900000003', consentimiento:true, idioma:'es', web:''
};
const makeId = () => crypto.randomUUID();
const cookie = res => res.headers.get('set-cookie')?.split(';')[0];

// Ejecuta el mismo SQL de D1, incluidos los lotes transaccionales, en SQLite en memoria.
function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  function prepare(sql,args=[]) {
    return {
      bind:(...values)=>prepare(sql,values),
      first:async()=>db.prepare(sql).get(...args),
      run:async()=>db.prepare(sql).run(...args),
      execute:()=>({results:db.prepare(sql).all(...args)})
    };
  }
  const env = {
    CRM_KEY:'fake-test-secret-000', CRM_WEBHOOK:webhook,
    WA_NUMBERS:'51900000001,51900000002',
    WA_DB:{prepare, async batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map(s=>s.execute());
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }}
  };
  const mock = t.mock.method(globalThis,'fetch',async(url,init)=>{
    const {id} = JSON.parse(init.body);
    return Response.json({ok:true,id});
  });
  const route = (input={},options={})=>{
    const {method='POST',headers={},raw,chat=false} = options;
    const request = new Request(origin + (chat?'/api/whatsapp':'/api/cotizaciones'),{
      method, headers:{Origin:origin,'X-Synpla-Contact':'1','Content-Type':'application/json; charset=UTF-8',
        'CF-Connecting-IP':ip,...headers},
      body:chat || method==='GET' ? undefined : raw ?? JSON.stringify({...fields,id:makeId(),...input})
    });
    return (chat?whatsapp:onRequest)({request,env});
  };
  return {db,env,route,mock, payload:(i=0)=>JSON.parse(mock.mock.calls[i].arguments[1].body)};
}

test('Crea el esquema, envía solo datos autorizados y calcula las fechas de Lima',async t=>{
  const {db,env,route,mock,payload} = setup(t);
  t.mock.method(Date,'now',()=>Date.parse('2026-01-01T04:15:00Z'));
  const id = makeId();
  const res = await route({id,nombre:'  '+fields.nombre+' ',asesor:1,token:'dato extra'});
  assert.equal(res.status,200);
  assert.deepEqual(await res.json(),{ok:true,id});
  assert.match(res.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
  assert.match(res.headers.get('cache-control'),/no-store/);
  const [url,init] = mock.mock.calls[0].arguments;
  assert.equal(url, webhook+'/sync');
  assert.equal(init.headers['X-Synpla-Key'],env.CRM_KEY);
  assert.equal(init.redirect,'error');
  assert.ok(init.signal instanceof AbortSignal);
  const {web,...expected} = fields;
  assert.deepEqual(payload(),{...expected,id,asesor:0,fecha:'2025-12-31 23:15',seguimiento:'2026-01-03'});
  const metadata = JSON.stringify(['crm_attempts','crm_requests'].map(table=>db.prepare('SELECT * FROM '+table).all()));
  for (const value of [ip,fields.nombre,fields.telefono,fields.objetivo,fields.presupuesto,env.CRM_KEY]) {
    assert.ok(!metadata.includes(value));
  }
});

test('Mantiene el turno entre WhatsApp y CRM en ambos sentidos sin alternar sesiones existentes',async t=>{
  const {db,route,payload} = setup(t);
  db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const contact = await route({},{chat:true});
  const res = await route({},{headers:{Cookie:cookie(contact)}});
  assert.equal(payload().asesor,0);
  assert.equal(cookie(res),undefined);
  const next = await route({nombre:'Empresa',tipo:'Websites and apps',idioma:'en',presupuesto:undefined});
  assert.equal(payload(1).asesor,1);
  assert.equal(payload(1).presupuesto,'');
  const chat = await route({},{chat:true,headers:{Cookie:'other=1; '+cookie(next)}});
  assert.deepEqual(await chat.json(),{phone:'51900000002'});
  assert.deepEqual(await (await route({},{chat:true})).json(),{phone:'51900000001'});
});

test('Rechaza peticiones inválidas o sin consentimiento antes de contactar el CRM',async t=>{
  const {route,mock,db} = setup(t);
  for (const [options,status] of [
    [{method:'GET'},405], [{headers:{Origin:'https://example.org'}},403],
    [{headers:{'X-Synpla-Contact':''}},403], [{headers:{'Content-Type':'text/plain'}},415],
    [{raw:'{'},400], [{raw:'[]'},400], [{raw:'x'.repeat(8193)},413],
    [{headers:{'Content-Length':'8200'}},413]
  ]) assert.equal((await route({},options)).status,status);
  for (const input of [
    {id:'x'}, {id:'00000000-0000-0000-0000-000000000000'}, {nombre:' '}, {nombre:'x'.repeat(101)},
    {objetivo:'x'.repeat(901)}, {objetivo:''}, {objetivo:'b\u0000c'}, {presupuesto:'x'.repeat(66)},
    {nombre:2}, {idioma:'zh'}, {tipo:'inexistente'}, {telefono:'123456789'}, {telefono:'+000000000'},
    {telefono:'+1234567'}, {telefono:'+1234567890123456'}, {telefono:123}, {web:'spam'}, {web:undefined},
    {consentimiento:false}, {consentimiento:'true'}, {consentimiento:undefined}
  ]) assert.equal((await route(input)).status,400,JSON.stringify(input));
  assert.equal(mock.mock.callCount(),0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sqlite_master').get().n,0);
});

test('El servidor reconoce todas las opciones de servicio de la web en ambos idiomas',async t=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const select=html.match(/<select name="tipo">([\s\S]*?)<\/select>/)?.[1];
  assert.ok(select);
  const options=[...select.matchAll(/<option\b[^>]*data-en="([^"]+)"[^>]*>([^<]+)<\/option>/g)];
  assert.ok(options.length>0);
  assert.equal(options.length,select.match(/<option\b/g).length);
  for(const [index,idioma] of [[2,'es'],[1,'en']]){
    const {route}=setup(t);
    for(const [i,option] of options.entries()){
      const tipo=option[index];
      const res=await route({tipo,idioma},{headers:{'CF-Connecting-IP':'192.0.2.'+(i+1)}});
      assert.equal(res.status,200,tipo);
    }
  }
});

test('Protege los textos que pueden interpretarse como fórmulas sin alterar el teléfono',async t=>{
  const {route,payload} = setup(t);
  await route({nombre:'  =1+1',presupuesto:'+1',objetivo:'@ejemplo'});
  assert.equal(payload().nombre,"'=1+1");
  assert.equal(payload().presupuesto,"'+1");
  assert.equal(payload().objetivo,"'@ejemplo");
  assert.equal(payload().telefono,fields.telefono);
});

test('Exige un acuse exacto, permite reintentar y reutiliza la asignación tras fallos',async t=>{
  const {route,mock,payload} = setup(t);
  const id = makeId();
  mock.mock.mockImplementationOnce(async()=>new Response('falló',{status:503}),0);
  mock.mock.mockImplementationOnce(async()=>Response.json({ok:true,id:makeId()}),1);
  mock.mock.mockImplementationOnce(async()=>Response.json({id,ok:'true'}),2);
  mock.mock.mockImplementationOnce(async()=>{throw new Error('timeout')},3);
  const first = await route({id});
  assert.equal(first.status,503);
  assert.ok(cookie(first));
  const chat = await route({},{chat:true,headers:{Cookie:cookie(first)}});
  assert.equal((await chat.json()).phone,'51900000001');
  for(let i=1;i<4;i++)assert.equal((await route({id})).status,503);
  assert.equal((await route({id})).status,200);
  assert.equal((await route({id})).status,200);
  assert.equal((await route({id,nombre:'Cambio'})).status,409);
  assert.equal(mock.mock.callCount(),5);
  for (let i=1;i<5;i++)assert.deepEqual(payload(i),payload());
  assert.equal((await (await route({},{chat:true})).json()).phone,'51900000002');
});

test('Evita el doble envío de solicitudes simultáneas y recupera la confirmación',async t=>{
  const {route,mock} = setup(t);
  const id=makeId();
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  mock.mock.mockImplementationOnce(async()=>{
    entered.resolve();
    await gate.promise;
    return Response.json({ok:true,id});
  });
  const first=route({id});
  await entered.promise;
  assert.equal((await route({id})).status,409);
  gate.resolve();
  assert.equal((await first).status,200);
  assert.equal((await route({id})).status,200);
  assert.equal(mock.mock.callCount(),1);
});

test('Los topes por IP y globales no consumen otros turnos. Caducan los metadatos',async t=>{
  const {route,mock,db} = setup(t);
  let now=Date.now();
  t.mock.method(Date,'now',()=>now);
  for(let i=0;i<5;i++)assert.equal((await route()).status,200);
  assert.equal((await route()).status,429);
  now+=15*60000;
  assert.equal((await route()).status,200);
  for(let i=2;i<26;i++){
    assert.equal((await route({},{headers:{'CF-Connecting-IP':'192.0.2.'+i}})).status,200);
  }
  assert.equal((await route()).status,429);
  assert.equal(mock.mock.callCount(),30);
  assert.equal(db.prepare('SELECT advisor FROM rotation').get().advisor,1);
  now+=24*60*60000;
  assert.equal((await route()).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_requests').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM crm_attempts').get().n,1);
});

test('Bloquea desvíos del webhook y rechaza configuración o almacenamiento no disponibles',async t=>{
  const {env,route,mock} = setup(t);
  for (const url of ['https://example.org/api/v1/webhooks/x',webhook+'/test',webhook+'?x',undefined]) {
    env.CRM_WEBHOOK=url;
    assert.equal((await route()).status,503);
  }
  env.CRM_WEBHOOK=webhook;
  const key=env.CRM_KEY;
  env.CRM_KEY=undefined;
  assert.equal((await route()).status,503);
  env.CRM_KEY=key;
  env.WA_DB={};
  assert.equal((await route()).status,503);
  assert.equal(mock.mock.callCount(),0);
});
