import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {parseVisit} from '../functions/_analytics.js';

const script = readFileSync(new URL('../analitica.js', import.meta.url), 'utf8');
function store() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, val) => items.set(key, val),
    removeItem: (key) => items.delete(key),
    items,
  };
}
function fixture() {
  const localStorage = store(),
    sessionStorage = store(),
    sent = [];
  let time = 1700000000000;
  function init(cookie = '') {
    const elements = {};
    const el = (id) =>
      (elements[id] ??= Object.assign(new EventTarget(), {
        focus() {},
        scrollIntoView() {},
        setAttribute(name, value) {
          this[name] = value;
        },
        hidden: id === 'excludedMeasure',
        textContent: 'ok',
      }));
    let target;
    const document = Object.assign(new EventTarget(), {
      getElementById: el,
      closest: () => target,
      cookie,
    });
    const window = new EventTarget();
    runInNewContext(script, {
      window,
      document,
      crypto,
      Date: {now: () => time},
      localStorage,
      sessionStorage,
      location: {protocol: 'https:', pathname: '/'},
      fetch: async (url, options) => {
        sent.push({url, options, body: JSON.parse(options.body)});
        return {ok: true};
      },
    });
    return {
      el,
      document,
      window,
      click: (id, dataset = {}, href = '') => {
        target = {id, dataset, getAttribute: () => href};
        document.dispatchEvent(new Event('click'));
      },
      header: () => window.synplaMetrics.header()['X-Synpla-Visit'],
    };
  }
  return {
    localStorage,
    sessionStorage,
    sent,
    init,
    step: (ms) => {
      time += ms;
    },
  };
}

test('Sin permiso no mide ni incluye identificador en las solicitudes, incluso al revocar desde otra pestaña', () => {
  const {init, sent, sessionStorage, localStorage} = fixture();
  const {el, window, header, click} = init();
  click('reserve');
  el('brief').dispatchEvent(new Event('review'));
  assert.equal(header(), undefined);
  el('denyMeasure').onclick();
  window.synplaMetrics.whatsapp();
  assert.equal(sessionStorage.items.size, 0);
  assert.equal(sent.length, 0);
  el('allowMeasure').onclick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.tried, 0);
  assert.equal(sent[0].body.reviewed, 0);
  localStorage.setItem('synpla:measurement:v1', 'no');
  assert.equal(header(), undefined);
  window.dispatchEvent(Object.assign(new Event('storage'), {key: 'synpla:measurement:v1'}));
  click('reserve');
  assert.equal(sent.length, 1);
  assert.equal(sessionStorage.items.size, 0);
});

test('Atribuye la última prueba antes del inicio, deduplica y no lee campos de la cotización', () => {
  const {init, sent} = fixture();
  const {el, document, click, window, header} = init();
  el('allowMeasure').onclick();
  click('', {play: 'stock'});
  assert.equal(sent.at(-1).body.tried, 0);
  click('reserve');
  click('reserve');
  document.dispatchEvent(new Event('languagechange'));
  assert.equal(sent.length, 3);
  click('', {show: 'store'});
  click('addCart');
  click('applyDemo', {}, '#cotizar');
  click('startFlow');
  el('cotizar').dispatchEvent(new Event('input'));
  el('brief').dispatchEvent(new CustomEvent('review', {detail: {nombre: 'Privado'}}));
  window.synplaMetrics.whatsapp();
  const before = sent.at(-1).body;
  assert.deepEqual(before, {
    sid: sent[0].body.sid,
    opened: 7,
    tried: 7,
    demo: 2,
    started: 1,
    reviewed: 1,
    whatsapp: 1,
  });
  assert.deepEqual(JSON.parse(header()), before);
  for (const {url, options, body} of sent) {
    assert.equal(url, '/api/analitica');
    assert.equal(options.credentials, 'same-origin');
    assert.deepEqual(parseVisit(body), body);
  }
  const again = init();
  assert.deepEqual(JSON.parse(again.header()), before);
  again.el('denyMeasure').onclick();
  assert.equal(again.header(), undefined);
});

test('Una solicitud sin demo y una tras expirar la sesión se contabilizan como directas', () => {
  const {init, step, sent} = fixture();
  const {el, click, header} = init();
  el('allowMeasure').onclick();
  el('cotizar').dispatchEvent(new Event('input'));
  click('reserve');
  const direct = JSON.parse(header());
  assert.equal(direct.demo, 0);
  step(30 * 60 * 1000);
  const next = JSON.parse(header());
  assert.notEqual(next.sid, direct.sid);
  assert.equal(next.tried, 0);
  assert.equal(next.demo, 0);
  click('addCart');
  assert.equal(sent.at(-1).body.sid, next.sid);
  assert.deepEqual(JSON.parse(init().header()), sent.at(-1).body);
});

test('Si el navegador rechaza guardar la negativa, prevalece al recargar la misma pestaña', () => {
  const {init, sent, localStorage} = fixture();
  const first = init();
  first.el('allowMeasure').onclick();
  localStorage.setItem = localStorage.removeItem = () => {
    throw Error('Solo lectura');
  };
  first.el('denyMeasure').onclick();
  assert.equal(first.el('measureMemory').hidden, false);
  const next = init();
  next.click('reserve');
  assert.equal(next.header(), undefined);
  assert.equal(sent.length, 1);
});

const teamKey = 'synpla:team:v1';
const sessionKey = 'synpla:tab:v1';
const consentKey = 'synpla:measurement:v1';

test('Una marca del equipo basta para excluir una visita completa sin cambiar el consentimiento', () => {
  for (const useCookie of [true, false]) {
    const {init, localStorage, sessionStorage, sent} = fixture();
    localStorage.setItem(consentKey, 'yes');
    if (!useCookie) localStorage.setItem(teamKey, '1');
    sessionStorage.setItem(sessionKey, 'sesión anterior');
    const {el, window, click, header} = init(useCookie ? 'a=1; __Host-synpla-team=1; b=2' : '');
    assert.equal(el('measure').hidden, true);
    assert.equal(sessionStorage.getItem(sessionKey), null);
    assert.equal(el('manageMeasure')['aria-controls'], 'excludedMeasure');
    el('manageMeasure').onclick();
    assert.equal(el('excludedMeasure').hidden, false);
    el('manageMeasure').onclick();
    assert.equal(el('excludedMeasure').hidden, true);
    click('', {play: 'store'});
    click('addCart');
    el('cotizar').dispatchEvent(new Event('input'));
    el('brief').dispatchEvent(new Event('review'));
    window.synplaMetrics.whatsapp();
    assert.equal(header(), undefined);
    assert.equal(sessionStorage.getItem(sessionKey), null);
    assert.equal(localStorage.getItem(consentKey), 'yes');
    assert.equal(sent.length, 0);
  }
});

test('Un acceso en otra pestaña o al volver del historial descarta la sesión sin revivirla', () => {
  for (const event of ['storage', 'pageshow', 'visibilitychange', 'registration']) {
    const {init, localStorage, sessionStorage, sent} = fixture();
    const {el, window, document, click, header} = init();
    el('allowMeasure').onclick();
    click('reserve');
    assert.ok(sessionStorage.getItem(sessionKey));
    assert.equal(sent.length, 2);
    if (event === 'storage') {
      localStorage.setItem(teamKey, '1');
      window.dispatchEvent(Object.assign(new Event('storage'), {key: teamKey}));
    } else {
      document.cookie = '__Host-synpla-team=1';
      if (event === 'pageshow')
        window.dispatchEvent(Object.assign(new Event('pageshow'), {persisted: true}));
      if (event === 'visibilitychange') document.dispatchEvent(new Event('visibilitychange'));
      if (event === 'registration') assert.equal(header(), undefined);
    }
    assert.equal(sessionStorage.getItem(sessionKey), null);
    document.cookie = '';
    window.dispatchEvent(Object.assign(new Event('pageshow'), {persisted: true}));
    click('startFlow');
    assert.equal(header(), undefined);
    assert.equal(sent.length, 2);
  }
});

test('La cookie del equipo funciona aunque localStorage esté bloqueado y solo cuenta una coincidencia exacta', () => {
  const blocked = fixture();
  blocked.localStorage.getItem = () => {
    throw new Error('Bloqueado');
  };
  const {el, header} = blocked.init('__Host-synpla-team=1');
  assert.equal(el('measure').hidden, true);
  assert.equal(header(), undefined);
  assert.equal(blocked.sent.length, 0);
  const external = fixture();
  external.localStorage.setItem(consentKey, 'yes');
  external.init('other__Host-synpla-team=1; __Host-synpla-team=10; __Host-synpla-team=0');
  assert.equal(external.sent.length, 1);
});
