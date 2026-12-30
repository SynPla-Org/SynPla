(() => {
  const $ = (s) => document.querySelector(s),
    all = (s) => [...document.querySelectorAll(s)],
    config = window.estudio;
  // La versión /en/ se genera en la compilación con lang="en" y los textos ya traducidos.
  let en = document.documentElement.lang === 'en';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.22,.8,.24,1)';

  // Entradas de una sola vez. El contenido siempre es visible sin JS.
  if ('IntersectionObserver' in window && !calm.matches && Element.prototype.animate) {
    const running = new Set();
    const intro = new IntersectionObserver(
      (entries) => {
        let order = 0;
        for (const {target, isIntersecting} of entries) {
          if (!isIntersecting) continue;
          intro.unobserve(target);
          if (calm.matches || target.matches(':focus-within, :active')) continue;
          const transition = target.animate(
            [
              {opacity: 0.55, translate: '0 13px'},
              {opacity: 1, translate: '0 0'},
            ],
            {duration: 570, delay: Math.min(order++, 4) * 75, easing: ease, fill: 'backwards'},
          );
          running.add(transition);
          transition.onfinish = transition.oncancel = () => running.delete(transition);
        }
      },
      {threshold: 0.08},
    );
    for (const node of all(
      '.hero h1 em, .hero-links, .try-strip button svg, .gallery .cover, #servicios h2, #equipo h2, #contacto h2',
    )) {
      intro.observe(node);
    }
    const stop = () => {
      for (const transition of running) transition.cancel();
    };
    calm.addEventListener('change', () => {
      if (calm.matches) {
        intro.disconnect();
        stop();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
    });
    document.addEventListener('focusin', stop, {capture: true});
    document.addEventListener('pointerdown', stop, {capture: true, passive: true});
  }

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
    dialog.dispatchEvent(new Event('dismiss'));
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
  const cards = all('[data-project]');
  const visibleCards = () => cards.filter((card) => !card.hidden);
  const hosted =
    /^\/(en\/)?(index\.html)?$/.test(location.pathname) && /^https?:$/.test(location.protocol);
  const currentFilter = () =>
    buttons.find(
      (b) => b.dataset.filter === new URL(location.href).searchParams.get('categoria'),
    ) || buttons[0];
  function filterBy(btn, animate = false) {
    buttons.forEach((other) => other.setAttribute('aria-pressed', String(other === btn)));
    let count = 0;
    for (const card of cards) {
      card.hidden = btn.dataset.filter !== 'all' && card.dataset.category !== btn.dataset.filter;
      if (card.hidden) continue;
      if (animate && !calm.matches && card.animate)
        card.animate(
          [
            {opacity: 0, transform: 'translateY(14px)'},
            {opacity: 1, transform: 'none'},
          ],
          {duration: 380, delay: count * 35, easing: ease, fill: 'backwards'},
        );
      count++;
    }
    $('#resultCount').textContent =
      btn.textContent + ' · ' + count + (en ? ' of ' : ' de ') + cards.length;
  }
  for (const btn of buttons) {
    btn.onclick = () => {
      if (btn.getAttribute('aria-pressed') === 'true') return;
      filterBy(btn, true);
      if (!hosted) return;
      const url = new URL(location.href);
      if (btn.dataset.filter === 'all') url.searchParams.delete('categoria');
      else url.searchParams.set('categoria', btn.dataset.filter);
      url.hash = 'proyectos';
      history.pushState(null, '', url);
    };
  }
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
  const service = $('#cotizar select');
  const goal = $('#cotizar textarea');
  let reference;
  let manualService = false;
  function suggestGoal() {
    const option = service.selectedOptions[0];
    const selected = option.dataset;
    $('#goalTitle').hidden = option.id === 'photoService';
    $('#photoGoalTitle').hidden = option.id !== 'photoService';
    goal.placeholder = en ? selected.exampleEn : selected.example;
  }
  function clearSuggestion() {
    if (!suggestedGoal) return;
    suggestedGoal = null;
    goal.value = '';
    updateLimit();
  }
  function chooseService() {
    manualService = true;
    clearSuggestion();
    suggestGoal();
  }
  service.onchange = chooseService;
  $('#photoQuote').onclick = () => {
    $('#photoService').selected = true;
    chooseService();
  };
  $('#servicios .service-head .link').onclick = () => {
    $('#other').selected = true;
    chooseService();
  };
  const referenceLine = () =>
    reference
      ? (en ? 'Reference: ' : 'Referencia: ') + reference.querySelector('h3').textContent
      : '';
  // El Hub recibe la referencia dentro del objetivo. Nunca recortar un borrador ya escrito.
  function updateLimit() {
    const used = reference ? referenceLine().length + 2 : 0;
    const limit = goal.maxLength - used;
    const length = goal.value.trim().length;
    const error =
      length > limit
        ? en
          ? 'Shorten the goal or remove the reference.'
          : 'Acorta el objetivo o quita la referencia.'
        : '';
    goal.setCustomValidity(error);
    $('#goalHint span').textContent = error;
    $('#remaining').textContent = length + ' / ' + limit;
  }
  let suggestedGoal = null;
  goal.oninput = () => {
    suggestedGoal = null;
    updateLimit();
  };
  function showReference(card) {
    suggestGoal();
    reference = card;
    $('#reference').hidden = !card;
    if (card) {
      $('#reference strong').textContent = card.querySelector('h3').textContent;
      const thumb = card.querySelector('.cover img').cloneNode();
      thumb.removeAttribute('class');
      thumb.loading = 'eager';
      $('.reference-image').replaceChildren(thumb);
    }
    updateLimit();
  }
  $('#removeReference').onclick = () => {
    showReference(null);
    service.focus({preventScroll: true});
  };
  function translate() {
    const index = service.selectedIndex;
    document.documentElement.lang = en ? 'en' : 'es';
    $('#lang').textContent = en ? 'ES' : 'EN';
    $('#lang').ariaLabel = en ? 'Cambiar a español' : 'Switch to English';
    document.title =
      config.marca + (en ? ' — Custom software in Peru' : ' — Software a medida en Perú');
    all('[data-en]').forEach((el) => {
      if (!el.dataset.es) el.dataset.es = el.textContent;
      el.textContent = el.dataset[en ? 'en' : 'es'];
    });
    service.selectedIndex = index;
    if (suggestedGoal && goal.value !== suggestedGoal.textContent)
      goal.value = suggestedGoal.textContent;
    showReference(reference);
    document.dispatchEvent(new Event('languagechange'));
  }
  function restoreView() {
    if (hosted) en = location.pathname.startsWith('/en/');
    translate();
    filterBy(hosted ? currentFilter() : $('[data-filter][aria-pressed="true"]'));
    if (photoViewer.open) showPhoto(photoIndex);
    if (viewer.open && currentProject.hidden) dismiss(viewer);
    else if (viewer.open) prepareScreens(currentProject);
  }
  $('#lang').onclick = () => {
    en = !en;
    if (hosted)
      history.replaceState(null, '', (en ? '/en/' : '/') + location.search + location.hash);
    restoreView();
  };
  window.addEventListener('popstate', restoreView);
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
  const photoViewer = $('#photoViewer');
  const photos = all('.photo-gallery button');
  let photoIndex = 0;
  function showPhoto(index) {
    photoIndex = (index + photos.length) % photos.length;
    const photo = photos[photoIndex];
    const image = photo.querySelector('img').cloneNode();
    image.loading = 'eager';
    image.alt = photo.querySelector('.photo-description').textContent;
    $('#photoStage').replaceChildren(image);
    const category = photo.querySelector('.photo-tag').textContent;
    $('#photoStatus').textContent = `${photoIndex + 1} / ${photos.length} · ${category}`;
  }
  photos.forEach((button, i) => {
    button.onclick = () => {
      showPhoto(i);
      photoViewer.showModal();
    };
  });
  $('#prevPhoto').onclick = () => showPhoto(photoIndex - 1);
  $('#nextPhoto').onclick = () => showPhoto(photoIndex + 1);
  photoViewer.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      showPhoto(photoIndex + (event.key === 'ArrowLeft' ? -1 : 1));
    }
  });
  const viewer = $('#screens');
  const stage = $('#screens .screen-stage');
  let currentProject;
  function zoomScreen(zoom) {
    stage.setAttribute('aria-pressed', String(zoom));
    $('#screenHint span:first-of-type').hidden = zoom;
    $('#screenHint span:last-of-type').hidden = !zoom;
    stage.scrollTop = stage.scrollLeft = 0;
  }
  $('#screenHint').onclick = stage.onclick = () =>
    zoomScreen(stage.getAttribute('aria-pressed') !== 'true');
  function prepareScreens(card) {
    currentProject = card;
    const projects = visibleCards();
    const index = projects.indexOf(card);
    const shots = [...card.querySelectorAll('.cover img')];
    const title = card.querySelector('h3').textContent;
    const options = $('#screenOptions');
    const id = card.dataset.project;
    $('#projectNumber').textContent = [index + 1, projects.length]
      .map((n) => String(n).padStart(2, '0'))
      .join(' / ');
    $('#previousProject').disabled = $('#nextProject').disabled = projects.length < 2;
    $('#screenTitle').textContent = title;
    $('#projectTag').textContent = card.querySelector('.badge').textContent;
    $('#projectDescription').textContent = card.querySelector('p').textContent;
    all('[data-info]').forEach((info) => {
      info.hidden = info.dataset.info !== id;
    });
    $('#sampleNote').hidden = card.dataset.kind !== 'public' || id === 'pilecola';
    $('#visitProject').hidden = id !== 'diseno';
    $('#projectLinks').replaceChildren(
      ...[...card.querySelectorAll('a.link')].map((link) => link.cloneNode(true)),
    );
    viewer.scrollTop = $('.viewer-copy').scrollTop = 0;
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
    options.hidden = controls.length < 2;
    options.replaceChildren(...controls);
    const first = matchMedia('(max-width: 640px)').matches
      ? shots.findIndex((shot) => shot.classList.contains('project-mobile'))
      : 0;
    controls[Math.max(0, first)].click();
  }
  function moveProject(delta) {
    const projects = visibleCards();
    prepareScreens(
      projects[(projects.indexOf(currentProject) + delta + projects.length) % projects.length],
    );
  }
  $('#previousProject').onclick = () => moveProject(-1);
  $('#nextProject').onclick = () => moveProject(1);
  viewer.addEventListener('keydown', (event) => {
    if (
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.target.closest('input, .screen-stage, #screenOptions')
    )
      return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      moveProject(event.key === 'ArrowLeft' ? -1 : 1);
    }
  });
  all('[data-modal="screens"]').forEach((b) => {
    b.onclick = () => {
      prepareScreens(b.closest('article'));
      viewer.showModal();
      viewer.scrollTop = 0;
    };
  });
  $('#screens a[href="#cotizar"]').onclick = (event) => {
    event.preventDefault();
    if (viewer.classList.contains('closing')) return;
    clearSuggestion();
    if (!manualService)
      service.selectedIndex = {system: 0, store: 1, web: 2, mobile: 2}[
        currentProject.dataset.category
      ];
    showReference(currentProject);
    goToQuote(viewer);
  };
  function goToQuote(dialog) {
    dialog.addEventListener(
      'close',
      () => {
        if (location.hash !== '#cotizar') location.hash = 'cotizar';
        $('#cotizar').scrollIntoView({block: 'start'});
        service.focus({preventScroll: true});
      },
      {once: true},
    );
    dismiss(dialog);
  }
  $('#applyDemo').onclick = (event) => {
    event.preventDefault();
    const lab = $('#lab');
    if (lab.classList.contains('closing')) return;
    const panel = $('#lab [data-panel]:not([hidden])');
    const index = Number(panel.dataset.service);
    const drafted = goal.value.trim() && !suggestedGoal;
    if (!manualService && !drafted) service.selectedIndex = index;
    if (!drafted && service.selectedIndex === index) {
      suggestedGoal = document.getElementById(
        'goal-' + (panel.dataset.goal || panel.dataset.panel),
      );
      goal.value = suggestedGoal.textContent;
      showReference(null);
    }
    goToQuote(lab);
  };
  $('#editRequest').onclick = () => {
    const brief = $('#brief');
    if (brief.classList.contains('closing')) return;
    brief.addEventListener(
      'close',
      () => {
        goal.focus({preventScroll: true});
        goal.scrollIntoView({block: 'center'});
      },
      {once: true},
    );
    dismiss(brief);
  };
  restoreView();
  all('dialog').forEach((d) => {
    d.querySelector('button.close').onclick = () => dismiss(d);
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
    const claveRevision = JSON.stringify([
      nombre,
      service.selectedIndex,
      presupuesto,
      suggestedGoal ? ['demo', suggestedGoal.id] : objetivo,
      reference?.dataset.project,
    ]);
    const objetivoCompleto = [referenceLine(), objetivo].filter(Boolean).join('\n\n');
    const msg = (
      en
        ? [
            'Hi SYNPLA! I’d like a quote.\nService: ' + tipo,
            'Name or company: ' + nombre,
            referenceLine(),
            presupuesto && 'Estimated budget: ' + presupuesto,
            'Goal: ' + objetivo,
          ]
        : [
            '¡Hola, SYNPLA! Quisiera una cotización.\nServicio: ' + tipo,
            'Nombre o empresa: ' + nombre,
            referenceLine(),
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
        detail: {
          nombre,
          tipo,
          presupuesto,
          objetivo: objetivoCompleto,
          claveRevision,
          idioma: en ? 'en' : 'es',
        },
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
