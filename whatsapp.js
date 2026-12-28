(() => {
  const buttons = [...document.querySelectorAll('[data-whatsapp]')];
  // Las copias locales tienen el generador de resúmenes, pero no el servicio de turnos.
  if (location.protocol === 'file:') {
    document.querySelector('.advisor-note').hidden = true;
    const link = document.getElementById('orgContact');
    link.href='https://synpla.pages.dev/#contacto';
    link.textContent='Contactar en línea ↗';
    link.dataset.en='Contact us online ↗';
    return;
  }
  const en = () => document.documentElement.lang === 'en';
  let busy = false;
  function unlock() {
    busy = false;
    for (const b of buttons) {
      b.disabled = false;
      b.removeAttribute('aria-busy');
    }
  }
  window.addEventListener('pageshow', unlock);
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      const withQuote = button.dataset.whatsapp === 'quote';
      const dialog = document.getElementById('brief');
      const status = document.getElementById(withQuote ? 'quoteStatus' : 'chatStatus');
      const message = withQuote ? dialog.querySelector('textarea').value :
        (en() ? 'Hi SYNPLA! I’d like to discuss a software project.' :
          '¡Hola, SYNPLA! Me gustaría conversar sobre un proyecto de software.');
      buttons.forEach(b => {b.disabled = true;});
      button.setAttribute('aria-busy','true');
      status.textContent = en() ? 'Opening WhatsApp…' : 'Abriendo WhatsApp…';
      const controller = new AbortController();
      const stop = () => controller.abort();
      if (withQuote) dialog.addEventListener('close', stop, {once:true});
      const timeout = setTimeout(stop, 10000);
      try {
        const res = await fetch('/api/whatsapp', {
          method:'POST', credentials:'same-origin', cache:'no-store',
          headers:{'X-Synpla-Contact':'1'}, signal:controller.signal
        });
        if (!res.ok) throw Error('Contact unavailable');
        const {phone} = await res.json();
        if (!/^519[0-9]{8}$/.test(phone)) throw Error('Invalid phone');
        if (withQuote && !dialog.open) return;
        const destination = new URL('https://wa.me/'+phone);
        destination.searchParams.set('text',message);
        status.textContent = '';
        window.location.assign(destination.href);
      } catch {
        status.textContent = en() ? 'Could not open WhatsApp. Please try again or copy your brief.' :
          'No se pudo abrir WhatsApp. Vuelve a intentarlo o copia el resumen.';
      } finally {
        clearTimeout(timeout);
        dialog.removeEventListener('close',stop);
        unlock();
      }
    });
  }
})();
