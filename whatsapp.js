(() => {
  const buttons = [...document.querySelectorAll('[data-whatsapp]')];
  // Las copias locales tienen el generador de resúmenes, pero no el servicio de turnos.
  if (location.protocol === 'file:') {
    document.querySelector('.advisor-note').hidden = true;
    const note = document.querySelector('#contacto .note');
    note.textContent = note.dataset.es =
      'Puedes copiar o descargar el resumen. Para contactar a SYNPLA, abre la web en línea.';
    note.dataset.en = 'You can copy or download the summary. Open the website to contact SYNPLA.';
    const link = document.getElementById('orgContact');
    link.href = 'https://synpla.pages.dev/#contacto';
    link.textContent = link.dataset.es = 'Contactar en línea ↗';
    link.dataset.en = 'Contact us online ↗';
    return;
  }
  const en = () => document.documentElement.lang === 'en';
  const dialog = document.getElementById('brief');
  const callback = document.getElementById('callback');
  const form = document.getElementById('callbackForm');
  const phone = form.elements.telefono;
  const consent = form.elements.consentimiento;
  const submit = form.querySelector('button');
  const result = document.getElementById('callbackStatus');
  // Mantener los identificadores solo en esta página, sin escribir datos personales en almacenamiento local.
  const requests = new Map();
  let review;
  let busy = false;
  function lock(active) {
    busy = !!active;
    for (const b of [...buttons, submit, phone, consent]) b.disabled = busy;
    if (active) active.setAttribute('aria-busy', 'true');
    else for (const b of [...buttons, submit]) b.removeAttribute('aria-busy');
  }
  window.addEventListener('pageshow', () => {
    if (!busy) lock(null);
  });
  function notice(text, state) {
    result.textContent = text;
    result.dataset.state = state;
    if (text && dialog.open && callback.open) {
      if (state !== 'sending') result.focus({preventScroll: true});
      result.scrollIntoView({block: 'nearest'});
    }
  }
  function confirmed() {
    form.hidden = true;
    notice(
      en()
        ? 'Request received. We’ll contact you on WhatsApp.'
        : 'Solicitud registrada. Te contactaremos por WhatsApp.',
      'success',
    );
  }
  callback.hidden = false;
  callback.addEventListener('toggle', () => {
    if (callback.open && dialog.open) callback.scrollIntoView({block: 'nearest'});
  });
  dialog.addEventListener('review', ({detail}) => {
    if (JSON.stringify(review) === JSON.stringify(detail)) return;
    review = detail;
    form.reset();
    consent.checked = false;
    phone.setCustomValidity('');
    form.hidden = false;
    callback.open = false;
    notice('', '');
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
    const data = {...review, telefono, consentimiento: true, web: form.elements.web.value};
    const key = JSON.stringify(data);
    const current = review;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);
    lock(submit);
    notice(en() ? 'Submitting your request…' : 'Registrando tu solicitud…', 'sending');
    try {
      if (!requests.has(key)) requests.set(key, {id: crypto.randomUUID()});
      const request = requests.get(key);
      if (request.confirmed) return confirmed();
      const response = await fetch('/api/cotizaciones', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: {'Content-Type': 'application/json', 'X-Synpla-Contact': '1'},
        body: JSON.stringify({...data, id: request.id}),
        signal: controller.signal,
      });
      if (response.status === 429) {
        if (current === review)
          notice(
            en()
              ? 'Too many attempts. Please try again later or open WhatsApp.'
              : 'Se alcanzó el límite de intentos. Inténtalo más tarde o abre WhatsApp.',
            'error',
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
          en()
            ? 'We couldn’t confirm your request. Retry or open WhatsApp.'
            : 'No pudimos confirmar el registro. Vuelve a intentarlo o abre WhatsApp.',
          'error',
        );
    } finally {
      clearTimeout(timeout);
      lock(null);
    }
  });
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      if (busy) return;
      lock(button);
      const withQuote = button.dataset.whatsapp === 'quote';
      const status = document.getElementById(withQuote ? 'quoteStatus' : 'chatStatus');
      const message = withQuote
        ? dialog.querySelector('textarea').value
        : en()
          ? 'Hi SYNPLA! I’d like to discuss a software project.'
          : '¡Hola, SYNPLA! Me gustaría conversar sobre un proyecto de software.';
      status.textContent = en() ? 'Opening WhatsApp…' : 'Abriendo WhatsApp…';
      const controller = new AbortController();
      const stop = () => controller.abort();
      if (withQuote) dialog.addEventListener('close', stop, {once: true});
      const timeout = setTimeout(stop, 10000);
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
        if (withQuote && !dialog.open) return;
        const destination = new URL('https://wa.me/' + phone);
        destination.searchParams.set('text', message);
        status.textContent = '';
        window.location.assign(destination.href);
      } catch {
        status.textContent = en()
          ? 'Could not open WhatsApp. Please try again or copy your brief.'
          : 'No se pudo abrir WhatsApp. Vuelve a intentarlo o copia el resumen.';
      } finally {
        clearTimeout(timeout);
        dialog.removeEventListener('close', stop);
        lock(null);
      }
    });
  }
})();
