import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import {runInNewContext} from 'node:vm';

const script = readFileSync(new URL('../whatsapp.js', import.meta.url), 'utf8');
const response = {ok: true, json: async () => ({phone: '51900000001'})};

function preview() {
  const button = (whatsapp) =>
    Object.assign(new EventTarget(), {
      dataset: {whatsapp},
      setAttribute() {},
      removeAttribute() {},
    });
  const quote = button('quote');
  const direct = button('direct');
  const brief = Object.assign(new EventTarget(), {
    open: true,
    classList: {contains: (name) => name === 'closing' && !!brief.closing},
    querySelector: () => ({value: 'Proyecto de prueba'}),
  });
  const callbackForm = Object.assign(new EventTarget(), {
    elements: {
      telefono: Object.assign(new EventTarget(), {setCustomValidity() {}}),
      consentimiento: {},
      web: {value: ''},
    },
    querySelector: () => button(),
    reset() {
      this.elements.telefono.value = '';
      this.elements.web.value = '';
    },
  });
  const quoteStatus = {};
  const callbackStatus = {dataset: {}};
  const briefDraft = {hidden: false};
  const callback = new EventTarget();
  const share = new EventTarget();
  const send = new EventTarget();
  const elements = {
    brief,
    briefDraft,
    share,
    send,
    quoteStatus,
    chatStatus: {},
    callback,
    callbackForm,
    callbackStatus,
  };
  const links = [];
  const requests = [];
  const document = Object.assign(new EventTarget(), {
    documentElement: {lang: 'es'},
    querySelectorAll: () => [quote, direct],
    getElementById: (id) => elements[id],
  });
  runInNewContext(script, {
    document,
    window: Object.assign(new EventTarget(), {location: {assign: (href) => links.push(href)}}),
    location: {protocol: 'https:'},
    crypto,
    fetch: (url, {signal, body}) => {
      const request = Promise.withResolvers();
      requests.push({...request, url, signal, body});
      return request.promise;
    },
    AbortController,
    URL,
    setTimeout,
    clearTimeout,
  });
  function review(idioma, project = 'demo') {
    document.documentElement.lang = idioma;
    document.dispatchEvent(new Event('languagechange'));
    const detail = {
      nombre: 'Prueba',
      tipo: idioma === 'en' ? 'Business software' : 'Sistema empresarial',
      presupuesto: '',
      objetivo: (idioma === 'en' ? 'Reference ' : 'Referencia ') + project,
      idioma,
      claveRevision: JSON.stringify(['Prueba', 0, '', '', project]),
    };
    brief.dispatchEvent(new CustomEvent('review', {detail}));
  }
  function submit(phone = '+51 900 000 003', web = '') {
    callbackForm.elements.telefono.value = phone;
    callbackForm.elements.consentimiento.checked = true;
    callbackForm.elements.web.value = web;
    callbackForm.dispatchEvent(new Event('submit'));
  }
  return {
    brief,
    briefDraft,
    callback,
    share,
    send,
    quote,
    direct,
    quoteStatus,
    links,
    requests,
    review,
    submit,
    callbackForm,
    callbackStatus,
  };
}

test('Al iniciar el cierre ignora la respuesta tardía aunque el diálogo siga abierto', async () => {
  const {brief, quote, quoteStatus, links, requests} = preview();
  quote.dispatchEvent(new Event('click'));
  brief.dispatchEvent(new Event('dismiss'));
  brief.closing = true;
  assert.equal(quoteStatus.textContent, '');
  requests[0].resolve(response);
  await setImmediate();
  assert.deepEqual(links, []);
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(quoteStatus.textContent, '');
  assert.equal(quote.disabled, false);
  quote.dispatchEvent(new Event('click'));
  assert.equal(requests.length, 1);
});

test('El cierre nativo cancela sin error y permite volver a abrir la cotización', async () => {
  const {brief, quote, quoteStatus, links, requests} = preview();
  quote.dispatchEvent(new Event('click'));
  brief.open = false;
  brief.dispatchEvent(new Event('close'));
  assert.equal(requests[0].signal.aborted, true);
  requests[0].reject(requests[0].signal.reason);
  await setImmediate();
  assert.equal(quoteStatus.textContent, '');
  assert.equal(quote.disabled, false);
  brief.open = true;
  quote.dispatchEvent(new Event('click'));
  requests[1].resolve(response);
  await setImmediate();
  assert.equal(links.length, 1);
  assert.equal(new URL(links[0]).searchParams.get('text'), 'Proyecto de prueba');
});

test('Un fallo de red con la vista abierta sí muestra el error', async () => {
  const {quote, quoteStatus, requests, review, briefDraft} = preview();
  review('es');
  quote.dispatchEvent(new Event('click'));
  requests[0].reject(new Error('offline'));
  await setImmediate();
  assert.match(quoteStatus.textContent, /No se pudo abrir WhatsApp/);
  assert.equal(quote.disabled, false);
  assert.equal(briefDraft.hidden, false);
});

test('Cerrar la cotización no cancela el contacto directo', async () => {
  const {brief, direct, links, requests} = preview();
  direct.dispatchEvent(new Event('click'));
  brief.dispatchEvent(new Event('dismiss'));
  brief.open = false;
  brief.dispatchEvent(new Event('close'));
  requests[0].resolve(response);
  await setImmediate();
  assert.equal(requests[0].signal.aborted, false);
  assert.equal(links.length, 1);
});

function confirm(request) {
  const {id} = JSON.parse(request.body);
  request.resolve({status: 200, json: async () => ({ok: true, id})});
}

test('La vista previa por sí sola no envía nada ni deja de ser un borrador', () => {
  const {briefDraft, review, requests, links} = preview();
  review('es');
  review('en');
  assert.equal(briefDraft.hidden, false);
  assert.equal(requests.length, 0);
  assert.equal(links.length, 0);
});

test('Tras abrir un canal externo ya no asegura que la solicitud esté sin enviar', async () => {
  const {review, quote, requests, briefDraft, callbackStatus, share, send} = preview();
  review('es');
  quote.dispatchEvent(new Event('click'));
  requests[0].resolve(response);
  await setImmediate();
  assert.equal(briefDraft.hidden, true);
  assert.equal(callbackStatus.textContent, '');
  review('en', 'otro');
  assert.equal(briefDraft.hidden, false);
  share.dispatchEvent(new Event('click'));
  assert.equal(briefDraft.hidden, true);
  review('es', 'tercero');
  send.dispatchEvent(new Event('click'));
  assert.equal(briefDraft.hidden, true);
  review('en');
  assert.equal(briefDraft.hidden, true);
});

test('Traducir una cotización confirmada conserva el acuse sin enviar otra solicitud', async () => {
  const {review, submit, requests, callbackForm, callbackStatus, briefDraft, callback} = preview();
  review('es');
  submit();
  confirm(requests[0]);
  await setImmediate();
  assert.match(callbackStatus.textContent, /Solicitud registrada/);
  assert.equal(briefDraft.hidden, true);
  assert.equal(callback.hidden, true);
  review('en');
  assert.equal(callbackForm.hidden, true);
  assert.match(callbackStatus.textContent, /Request received/);
  submit();
  assert.equal(requests.length, 1);
  review('en', 'otro');
  assert.equal(briefDraft.hidden, false);
  assert.equal(callback.hidden, false);
  assert.equal(callbackForm.hidden, false);
  assert.equal(callbackForm.elements.consentimiento.checked, false);
  assert.equal(callbackStatus.textContent, '');
  review('en');
  assert.equal(briefDraft.hidden, true);
  submit();
  assert.equal(requests.length, 1);
  assert.match(callbackStatus.textContent, /Request received/);
});

test('Traducir durante el envío conserva la respuesta solo para la misma cotización', async () => {
  const {review, submit, requests, callbackForm, callbackStatus} = preview();
  review('es');
  submit();
  review('en');
  assert.match(callbackStatus.textContent, /Submitting/);
  confirm(requests[0]);
  await setImmediate();
  assert.match(callbackStatus.textContent, /Request received/);
  review('en', 'otro');
  submit();
  review('es', 'tercero');
  confirm(requests[1]);
  await setImmediate();
  assert.equal(callbackForm.hidden, false);
  assert.equal(callbackStatus.textContent, '');
});

test('Tras perder el acuse reutiliza el envío original aunque cambie el idioma', async () => {
  const {review, submit, requests, callbackStatus, briefDraft} = preview();
  review('es');
  submit();
  requests[0].reject(new Error('offline'));
  await setImmediate();
  assert.equal(briefDraft.hidden, true);
  review('en');
  assert.equal(briefDraft.hidden, true);
  assert.match(callbackStatus.textContent, /We couldn’t confirm/);
  submit('+51900000003');
  confirm(requests[1]);
  await setImmediate();
  assert.equal(requests[0].url, '/api/cotizaciones');
  assert.equal(requests[0].body, requests[1].body);
  const data = JSON.parse(requests[1].body);
  assert.ok(data.id);
  assert.equal(data.idioma, 'es');
  assert.equal('claveRevision' in data, false);
  assert.match(callbackStatus.textContent, /Request received/);
});

test('Un teléfono, web o proyecto diferente genera una solicitud nueva', async () => {
  const {review, submit, requests} = preview();
  review('es');
  submit();
  requests[0].reject(new Error('offline'));
  await setImmediate();
  review('en');
  submit('+51900000004');
  requests[1].reject(new Error('offline'));
  await setImmediate();
  submit('+51900000004', 'ejemplo');
  requests[2].resolve({status: 400});
  await setImmediate();
  review('en', 'otro');
  submit('+51900000004');
  confirm(requests[3]);
  await setImmediate();
  const data = requests.map(({body}) => JSON.parse(body));
  assert.equal(new Set(data.map(({id}) => id)).size, 4);
  assert.equal(data[1].idioma, 'en');
  assert.equal(data[1].tipo, 'Business software');
});

test('La copia local enlaza al idioma inicial y al elegido tras cambiarlo', () => {
  const note = {dataset: {}};
  const link = {dataset: {}};
  const draft = {dataset: {}};
  const document = Object.assign(new EventTarget(), {
    documentElement: {lang: 'en'},
    querySelectorAll: () => [],
    querySelector: (selector) => (selector === '#contacto .note' ? note : {}),
    getElementById: (id) => ({orgContact: link, briefDraft: draft})[id],
  });
  runInNewContext(script, {document, location: {protocol: 'file:'}});
  assert.equal(link.href, 'https://synpla.pages.dev/en/#contacto');
  assert.equal(link.textContent, 'Contact us online ↗');
  assert.match(note.textContent, /You can copy/);
  assert.match(draft.textContent, /local copy/);
  document.documentElement.lang = 'es';
  document.dispatchEvent(new Event('languagechange'));
  assert.equal(link.href, 'https://synpla.pages.dev/#contacto');
  assert.equal(link.textContent, 'Contactar en línea ↗');
  assert.match(note.textContent, /Puedes copiar/);
  assert.match(draft.textContent, /copia local/);
  document.documentElement.lang = 'en';
  document.dispatchEvent(new Event('languagechange'));
  assert.equal(link.href, 'https://synpla.pages.dev/en/#contacto');
});
