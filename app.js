(() => {
  const $ = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)],
    config = window.estudio;
  // La versión /en/ se genera en la compilación con lang="en" y los textos ya traducidos.
  let en = document.documentElement.lang === 'en';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.22,.8,.24,1)';

  // Acordeones con altura animada. Sin animación disponible, el details nativo sigue funcionando.
  function smooth(details) {
    const summary = details.querySelector('summary');
    let motion = null;
    summary.addEventListener('click', (event) => {
      if (calm.matches || !details.animate) return;
      event.preventDefault();
      const opening = !details.open || details.classList.contains('closing');
      const start = details.offsetHeight,
        edge = start - details.clientHeight;
      motion?.cancel();
      details.style.overflow = 'hidden';
      details.classList.toggle('closing', !opening);
      if (opening) details.open = true;
      const end = opening ? details.scrollHeight + edge : summary.offsetHeight + edge;
      motion = details.animate(
        {height: [start + 'px', end + 'px']},
        {duration: opening ? 480 : 360, easing: ease},
      );
      if (opening)
        for (const child of details.children)
          if (child !== summary)
            child.animate(
              [
                {opacity: 0, transform: 'translateY(-8px)'},
                {opacity: 1, transform: 'none'},
              ],
              {duration: 420, delay: 80, easing: ease, fill: 'backwards'},
            );
      motion.onfinish = () => {
        motion = null;
        if (!opening) details.open = false;
        details.classList.remove('closing');
        details.style.overflow = '';
      };
    });
  }
  all('.catalog details,#callback').forEach(smooth);

  // Las ventanas salen con una animación breve antes de cerrarse de verdad.
  function dismiss(dialog) {
    if (!dialog.open || dialog.classList.contains('closing')) return;
    if (calm.matches) return dialog.close();
    dialog.classList.add('closing');
    const done = () => {
      clearTimeout(timer);
      dialog.removeEventListener('animationend', finish);
      dialog.classList.remove('closing');
      dialog.close();
    };
    const finish = (e) => {
      if (e.target === dialog) done();
    };
    const timer = setTimeout(done, 400);
    dialog.addEventListener('animationend', finish);
  }

  function social(el, kind, user) {
    const id = (user || '').trim();
    if (!/^[\w-]+$/.test(id)) return;
    const a = document.createElement('a');
    a.textContent = kind + ' ↗';
    a.className = 'link';
    a.href = (kind === 'GitHub' ? 'https://github.com/' : 'https://www.linkedin.com/in/') + id;
    a.rel = 'noopener noreferrer';
    a.target = '_blank';
    el.append(a);
    return a;
  }
  all('.team article').forEach((el, i) => {
    const person = config.equipo[i];
    if (!person) return;
    if (person.nombre.trim()) el.querySelector('.symbol').textContent = person.nombre;
    const profile = social(el, 'GitHub', person.github);
    if (profile) profile.textContent = 'GitHub · @' + person.github + ' ↗';
    social(el, 'LinkedIn', person.linkedin);
  });
  if (/^[\w-]+$/.test(config.githubOrganizacion)) {
    $('.org').href = 'https://github.com/' + config.githubOrganizacion;
  }
  const buttons = all('[data-filter]');
  buttons.forEach(
    (btn) =>
      (btn.onclick = () => {
        buttons.forEach((other) => other.setAttribute('aria-pressed', String(other === btn)));
        let order = 0;
        all('[data-kind]').forEach((card) => {
          card.hidden = btn.dataset.filter !== 'all' && card.dataset.kind !== btn.dataset.filter;
          if (!card.hidden && !calm.matches && card.animate)
            card.animate(
              [
                {opacity: 0, transform: 'translateY(14px)'},
                {opacity: 1, transform: 'none'},
              ],
              {duration: 480, delay: order++ * 45, easing: ease, fill: 'backwards'},
            );
        });
      }),
  );
  const delivered = $('#delivered');
  function simulate() {
    $('#done').textContent = delivered.value;
    $('#left').textContent = 100 - delivered.valueAsNumber;
  }
  delivered.oninput = simulate;
  simulate();
  const email = config.correo.trim();
  if (/^[^\s@?#]+@[^\s@?#]+\.[^\s@?#]+$/.test(email)) {
    $('#orgContact').hidden = true;
    $('#email').hidden = false;
    $('#email').textContent = email;
    $('#email').href = 'mailto:' + email;
    $('#send').hidden = false;
  }
  $('#servicios .link').onclick = () => {
    $('#other').selected = true;
  };
  function translate() {
    document.documentElement.lang = en ? 'en' : 'es';
    $('#lang').textContent = en ? 'ES' : 'EN';
    $('#lang').ariaLabel = en ? 'Cambiar a español' : 'Switch to English';
    document.title =
      config.marca + (en ? ' — Custom software in Peru' : ' — Software a medida en Perú');
    all('[data-en]').forEach((el) => {
      if (!el.dataset.es) el.dataset.es = el.textContent;
      el.textContent = el.dataset[en ? 'en' : 'es'];
    });
  }
  translate();
  $('#lang').onclick = () => {
    const index = $('select').selectedIndex;
    en = !en;
    translate();
    $('select').selectedIndex = index;
    if (/^\/(en\/)?(index\.html)?$/.test(location.pathname) && location.protocol === 'https:')
      history.replaceState(null, '', (en ? '/en/' : '/') + location.hash);
  };
  function menu(open) {
    $('#menu').classList.toggle('open', open);
    $('#toggle').setAttribute('aria-expanded', String(open));
    $('#toggle').textContent = open ? '×' : '☰';
  }
  $('#toggle').onclick = () => {
    const open = !$('#menu').classList.contains('open');
    menu(open);
    if (open) $('#menu a').focus();
  };
  window.matchMedia('(max-width:820px)').addEventListener('change', () => menu(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('#menu').classList.contains('open')) {
      menu(false);
      $('#toggle').focus();
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#toggle')) menu(false);
  });
  const stage = $('#screens .screen-stage');
  function zoomScreen(zoom) {
    stage.setAttribute('aria-pressed', String(zoom));
    stage.scrollTop = stage.scrollLeft = 0;
  }
  stage.onclick = () => zoomScreen(stage.getAttribute('aria-pressed') !== 'true');
  function prepareScreens(card) {
    const shots = [...card.querySelectorAll('.project-screens img')];
    const title = card.querySelector('h3').textContent;
    const options = $('#screenOptions');
    $('#screenTitle').textContent = title;
    const controls = shots.map((shot) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = en ? shot.dataset.viewEn : shot.dataset.viewEs;
      button.onclick = () => {
        for (const control of controls)
          control.setAttribute('aria-pressed', String(control === button));
        const image = shot.cloneNode();
        image.removeAttribute('class');
        image.loading = 'eager';
        image.alt = title + ' · ' + button.textContent;
        zoomScreen(false);
        stage.replaceChildren(image);
      };
      return button;
    });
    options.replaceChildren(...controls);
    // En pantallas estrechas se distingue mejor la captura vertical.
    const first = matchMedia('(max-width: 640px)').matches
      ? shots.findIndex((shot) => shot.classList.contains('project-mobile'))
      : 0;
    controls[Math.max(0, first)].click();
  }
  all('[data-modal]').forEach(
    (b) =>
      (b.onclick = () => {
        const modal = $('#' + b.dataset.modal);
        if (modal.id === 'screens') prepareScreens(b.closest('article'));
        modal.showModal();
        modal.scrollTop = 0;
      }),
  );
  all('dialog').forEach((d) => {
    d.querySelectorAll('button.close,a[href="#contacto"]').forEach(
      (el) =>
        (el.onclick = () => {
          if (el.matches('a'))
            $('select').selectedIndex = d.id === 'case1' ? 0 : d.id === 'folio' ? 2 : 1;
          dismiss(d);
        }),
    );
    d.addEventListener('cancel', (e) => {
      e.preventDefault();
      dismiss(d);
    });
    d.onclick = (e) => {
      if (e.target === d) {
        const r = d.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
          dismiss(d);
      }
    };
  });
  let url = '';
  $('#contacto form').onsubmit = (e) => {
    e.preventDefault();
    const form = e.target;
    for (const field of form.querySelectorAll('input,textarea')) {
      field.value = field.value.trim();
      if (!field.reportValidity()) return;
    }
    const {nombre, tipo, objetivo, presupuesto} = Object.fromEntries(new FormData(form));
    const msg = (
      en
        ? [
            'Hi SYNPLA! I’d like a quote.\nService: ' + tipo,
            'Name or company: ' + nombre,
            presupuesto && 'Estimated budget: ' + presupuesto,
            'Goal: ' + objetivo,
          ]
        : [
            '¡Hola, SYNPLA! Quisiera una cotización.\nServicio: ' + tipo,
            'Nombre o empresa: ' + nombre,
            presupuesto && 'Presupuesto estimado: ' + presupuesto,
            'Objetivo: ' + objetivo,
          ]
    )
      .filter(Boolean)
      .join('\n\n');
    $('#brief textarea').value = msg;
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([msg], {type: 'text/plain;charset=utf-8'}));
    $('#download').href = url;
    if (!$('#send').hidden)
      $('#send').href =
        'mailto:' +
        email +
        '?subject=' +
        encodeURIComponent(tipo) +
        '&body=' +
        encodeURIComponent(msg);
    $('#quoteStatus').textContent = '';
    const dialog = $('#brief');
    dialog.dispatchEvent(
      new CustomEvent('review', {
        detail: {nombre, tipo, presupuesto, objetivo, idioma: en ? 'en' : 'es'},
      }),
    );
    dialog.showModal();
    dialog.scrollTop = 0;
  };
  $('#contacto form button[type="submit"]').disabled = false;
  if (navigator.share) {
    $('#share').hidden = false;
    $('#share').onclick = async () => {
      try {
        await navigator.share({title: config.marca, text: $('#brief textarea').value});
      } catch (error) {
        if (error.name !== 'AbortError')
          $('#quoteStatus').textContent = en
            ? 'Copy or download your brief.'
            : 'Copia o descarga tu resumen.';
      }
    };
  }
  $('#copy').onclick = async () => {
    const box = $('#brief textarea');
    try {
      await navigator.clipboard.writeText(box.value);
      $('#quoteStatus').textContent = en ? 'Copied.' : 'Resumen copiado.';
    } catch {
      box.focus();
      box.select();
      $('#quoteStatus').textContent = en
        ? 'Use the copy command on your device.'
        : 'Usa la opción de copiar de tu dispositivo.';
    }
  };
})();
