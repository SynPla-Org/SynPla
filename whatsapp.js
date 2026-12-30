(() => {
  const buttons = [...document.querySelectorAll('[data-whatsapp]')];
  const en = () => document.documentElement.lang === 'en';
  const draft = document.getElementById('briefDraft');
  // Las copias locales tienen el generador de resúmenes, pero no el servicio de turnos.
  if (location.protocol === 'file:') {
    document.querySelector('.advisor-note').hidden = true;
    const note = document.querySelector('#contacto .note');
    note.dataset.es =
      'Puedes copiar o descargar el resumen. Para contactar a SYNPLA, abre la web en línea.';
    note.dataset.en = 'You can copy or download the summary. Open the website to contact SYNPLA.';
    const link = document.getElementById('orgContact');
    link.dataset.es = 'Contactar en línea ↗';
    link.dataset.en = 'Contact us online ↗';
    draft.dataset.es =
      'Esta copia local no envía solicitudes. Puedes copiar o descargar el mensaje.';
    draft.dataset.en =
      'This local copy can’t submit requests. You can copy or download the message.';
    function updateContact() {
      const lang = en() ? 'en' : 'es';
      note.textContent = note.dataset[lang];
      link.textContent = link.dataset[lang];
      draft.textContent = draft.dataset[lang];
      link.href = en()
        ? 'https://synpla.pages.dev/en/#contacto'
        : 'https://synpla.pages.dev/#contacto';
    }
    updateContact();
    document.addEventListener('languagechange', updateContact);
    return;
  }
  const dialog = document.getElementById('brief');
  const callback = document.getElementById('callback');
  const form = document.getElementById('callbackForm');
  const phone = form.elements.telefono;
  const consent = form.elements.consentimiento;
  const submit = form.querySelector('button');
  const result = document.getElementById('callbackStatus');
  // Mantener los identificadores solo en esta página, sin escribir datos personales en almacenamiento local.
  const requests = new Map();
  const attempted = new Set();
  let review;
  let busy = false;
  // Un canal externo o una respuesta perdida dejan el envío sin verificar.
  function hideDraft() {
    if (review) attempted.add(review.key);
    draft.hidden = true;
  }
  document.getElementById('share').addEventListener('click', hideDraft);
  document.getElementById('send').addEventListener('click', hideDraft);
  function lock(active) {
    busy = !!active;
    for (const b of [...buttons, submit, phone, consent]) b.disabled = busy;
    if (active) active.setAttribute('aria-busy', 'true');
    else for (const b of [...buttons, submit]) b.removeAttribute('aria-busy');
  }
  window.addEventListener('pageshow', () => {
    if (!busy) lock(null);
  });
  function translateNotice() {
    result.textContent = (en() ? result.dataset.en : result.dataset.es) || '';
  }
  document.addEventListener('languagechange', translateNotice);
  function notice(state, es = '', english = '') {
    result.dataset.es = es;
    result.dataset.en = english;
    result.dataset.state = state;
    translateNotice();
    if (state && dialog.open && callback.open) {
      if (state !== 'sending') result.focus({preventScroll: true});
      result.scrollIntoView({block: 'nearest'});
    }
  }
  function confirmed() {
    form.hidden = true;
    callback.hidden = true;
    notice(
      'success',
      'Solicitud registrada. Te contactaremos por WhatsApp.',
      'Request received. We’ll contact you on WhatsApp.',
    );
  }
  callback.hidden = false;
  callback.addEventListener('toggle', () => {
    if (callback.open && dialog.open) callback.scrollIntoView({block: 'nearest'});
  });
  dialog.addEventListener('review', ({detail}) => {
    const {claveRevision, ...data} = detail;
    const key = claveRevision ?? JSON.stringify(data);
    if (review?.key === key) {
      review.data = data;
      return;
    }
    review = {key, data};
    draft.hidden = attempted.has(key);
    form.reset();
    consent.checked = false;
    phone.setCustomValidity('');
    form.hidden = false;
    callback.hidden = false;
    callback.open = false;
    notice('');
  });
  phone.addEventListener('input', () => phone.setCustomValidity(''));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || !review || form.hidden || !consent.checked || !dialog.open) return;
    const telefono = phone.value.replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(telefono)) {
      phone.setCustomValidity(
        en()
          ? 'Start with + and your country code, followed by your phone number.'
          : 'Escribe +, el código de país y tu número de WhatsApp.',
      );
      phone.reportValidity();
      return;
    }
    const web = form.elements.web.value;
    const key = JSON.stringify([review.key, telefono, web]);
    const current = review;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);
    lock(submit);
    hideDraft();
    notice('sending', 'Registrando tu solicitud…', 'Submitting your request…');
    try {
      // El servidor exige los mismos datos para el mismo id, aun si se tradujo la vista.
      if (!requests.has(key)) {
        const id = crypto.randomUUID();
        const body = JSON.stringify({...review.data, telefono, consentimiento: true, web, id});
        requests.set(key, {id, body});
      }
      const request = requests.get(key);
      if (request.confirmed) return confirmed();
      const response = await fetch('/api/cotizaciones', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          'X-Synpla-Contact': '1',
          ...window.synplaMetrics?.header(),
        },
        body: request.body,
        signal: controller.signal,
      });
      if (response.status === 429) {
        if (current === review)
          notice(
            'error',
            'Se alcanzó el límite de intentos. Inténtalo más tarde o abre WhatsApp.',
            'Too many attempts. Please try again later or open WhatsApp.',
          );
        return;
      }
      if (response.status !== 200) throw Error('Unavailable');
      const saved = await response.json();
      if (saved.ok !== true || saved.id !== request.id) throw Error('Unconfirmed');
      request.confirmed = true;
      if (current === review) confirmed();
    } catch {
      if (current === review)
        notice(
          'error',
          'No pudimos confirmar el registro. Vuelve a intentarlo o abre WhatsApp.',
          'We couldn’t confirm your request. Retry or open WhatsApp.',
        );
    } finally {
      clearTimeout(timeout);
      lock(null);
    }
  });
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      const withQuote = button.dataset.whatsapp === 'quote';
      let dismissed = false;
      const cancelled = () =>
        withQuote && (dismissed || !dialog.open || dialog.classList.contains('closing'));
      if (busy || cancelled()) return;
      window.synplaMetrics?.whatsapp();
      lock(button);
      const status = document.getElementById(withQuote ? 'quoteStatus' : 'chatStatus');
      const message = withQuote
        ? dialog.querySelector('textarea').value
        : en()
          ? 'Hi SYNPLA! I’d like to discuss a software project.'
          : '¡Hola, SYNPLA! Me gustaría conversar sobre un proyecto de software.';
      status.textContent = en() ? 'Opening WhatsApp…' : 'Abriendo WhatsApp…';
      const controller = new AbortController();
      const cancel = () => {
        dismissed = true;
        status.textContent = '';
        controller.abort();
      };
      if (withQuote) {
        dialog.addEventListener('dismiss', cancel, {once: true});
        dialog.addEventListener('close', cancel, {once: true});
      }
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch('/api/whatsapp', {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
          headers: {'X-Synpla-Contact': '1'},
          signal: controller.signal,
        });
        if (!res.ok) throw Error('Contact unavailable');
        const {phone} = await res.json();
        if (!/^519[0-9]{8}$/.test(phone)) throw Error('Invalid phone');
        if (cancelled()) return;
        const destination = new URL('https://wa.me/' + phone);
        destination.searchParams.set('text', message);
        status.textContent = '';
        if (withQuote) hideDraft();
        window.location.assign(destination.href);
      } catch {
        if (cancelled()) return;
        status.textContent = en()
          ? 'Could not open WhatsApp. Please try again or copy your brief.'
          : 'No se pudo abrir WhatsApp. Vuelve a intentarlo o copia el resumen.';
      } finally {
        clearTimeout(timeout);
        dialog.removeEventListener('dismiss', cancel);
        dialog.removeEventListener('close', cancel);
        lock(null);
      }
    });
  }
})();
