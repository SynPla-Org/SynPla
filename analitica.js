// Métricas voluntarias del portafolio. La decisión se recuerda en el navegador.
// El identificador aleatorio de esta pestaña solo existe después de aceptar.
(() => {
  if (!/^https?:$/.test(location.protocol) || !/^\/(en\/)?(index\.html)?$/.test(location.pathname))
    return;
  const byId = (id) => document.getElementById(id);
  const choiceKey = 'synpla:measurement:v1';
  const declinedKey = choiceKey + ':declined';
  const sessionKey = 'synpla:tab:v1';
  const teamKey = 'synpla:team:v1';
  const idle = 30 * 60 * 1000;
  const bits = {stock: 1, store: 2, flow: 4};
  const panel = byId('measure');
  const manage = byId('manageMeasure');
  const status = byId('measureStatus');
  let permission,
    visit,
    lastTry = 0,
    lastSent = '',
    lastAt = 0;
  let saved = false;
  function preference() {
    try {
      if (sessionStorage.getItem(declinedKey)) return 'no';
      return localStorage.getItem(choiceKey);
    } catch {
      return permission;
    }
  }
  function forget() {
    visit = undefined;
    lastSent = '';
    lastTry = lastAt = 0;
    try {
      sessionStorage.removeItem(sessionKey);
    } catch {
      /* El navegador bloqueó el almacenamiento. */
    }
  }
  // Solo impide medir. La preferencia del visitante y los permisos del Hub
  // son independientes de estas marcas. Una pestaña ya excluida no revive su ID.
  let excluded = false;
  function excludeTeam() {
    if (excluded) return true;
    try {
      excluded = localStorage.getItem(teamKey) === '1';
    } catch {
      // La cookie puede seguir disponible.
    }
    if (!excluded) {
      try {
        excluded = /(?:^|;\s*)__Host-synpla-team=1(?:;|$)/.test(document.cookie);
      } catch {
        // El navegador bloqueó el acceso a las cookies.
      }
    }
    if (!excluded) return false;
    forget();
    panel.hidden = true;
    manage.hidden = false;
    manage.setAttribute('aria-expanded', 'false');
    manage.setAttribute('aria-controls', 'excludedMeasure');
    return true;
  }
  function resume() {
    try {
      const s = JSON.parse(sessionStorage.getItem(sessionKey));
      if (
        !s ||
        !Number.isFinite(s.at) ||
        s.at > Date.now() ||
        Date.now() - s.at >= idle ||
        !/^[0-9a-f-]{36}$/.test(s.sid) ||
        ![s.opened, s.tried].every((n) => Number.isInteger(n) && n >= 0 && n <= 7) ||
        ![s.whatsapp, s.started, s.reviewed].every((n) => n === 0 || n === 1) ||
        ![s.demo, s.last].every((n) => [0, 1, 2, 4].includes(n))
      )
        return;
      // Solo se recuperan los campos autorizados, nunca el texto de un formulario.
      visit = {
        sid: s.sid,
        opened: s.opened,
        tried: s.tried,
        started: s.started,
        reviewed: s.reviewed,
        demo: s.demo,
        whatsapp: s.whatsapp,
      };
      lastAt = s.at;
      lastTry = s.last;
    } catch {
      /* Una pestaña sin almacenamiento mantiene el estado en memoria. */
    }
  }
  function notify(kind, bit = 0) {
    if (excludeTeam() || permission !== 'yes' || (saved && preference() !== 'yes')) return;
    try {
      const now = Date.now();
      if (!visit || now < lastAt || now - lastAt >= idle) {
        lastTry = 0;
        visit = {
          sid: crypto.randomUUID(),
          opened: 0,
          tried: 0,
          started: 0,
          reviewed: 0,
          demo: 0,
          whatsapp: 0,
        };
      }
      if (kind === 'open' || kind === 'try') visit.opened |= bit;
      if (kind === 'try') {
        visit.tried |= bit;
        lastTry = bit;
      }
      if (['start', 'review', 'registration'].includes(kind)) {
        if (!visit.started) visit.demo = lastTry;
        visit.started = 1;
        if (kind !== 'start') visit.reviewed = 1;
      }
      if (kind === 'whatsapp') visit.whatsapp = 1;
      const body = JSON.stringify(visit);
      if (kind === 'registration') {
        lastAt = now;
        remember();
        return body;
      }
      // Un reintento o un cambio de idioma no añaden filas. Solo se extiende
      // la sesión cuando el cliente vuelve a notificar actividad al servidor.
      if (body === lastSent && now - lastAt < 60000) {
        if (kind === 'try') remember();
        return;
      }
      lastAt = now;
      remember();
      lastSent = body;
      const retry = () => {
        if (lastSent === body) lastSent = '';
      };
      fetch('/api/analitica', {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'same-origin',
        referrerPolicy: 'origin',
        redirect: 'error',
        cache: 'no-store',
        keepalive: true,
        headers: {'Content-Type': 'application/json', 'X-Synpla-Contact': '1'},
        body,
      })
        .then((r) => {
          if (!r.ok) retry();
        })
        .catch(retry);
    } catch {
      lastSent = '';
    }
  }
  function remember() {
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({...visit, at: lastAt, last: lastTry}));
    } catch {
      /* La falta de espacio no impide el contacto. */
    }
  }
  function choice(value, fromStorage = false) {
    if (excludeTeam()) return;
    const old = permission;
    permission = value;
    if (!fromStorage) {
      try {
        localStorage.setItem(choiceKey, value);
        sessionStorage.removeItem(declinedKey);
        saved = true;
      } catch {
        // Al rechazar prevalece la decisión nueva, aun si no cabe otra escritura.
        saved = false;
        if (value === 'no') {
          try {
            localStorage.removeItem(choiceKey);
          } catch {
            /* Solo lectura. */
          }
          try {
            sessionStorage.setItem(declinedKey, '1');
          } catch {
            /* Solo en memoria. */
          }
        }
      }
    } else saved = true;
    if (value === 'yes') {
      if (old !== value) {
        resume();
        notify('visit');
      }
    } else forget();
    panel.hidden = saved && (value === 'yes' || value === 'no');
    byId('measureMemory').hidden = saved;
    byId('measureOn').hidden = value !== 'yes';
    byId('measureOff').hidden = value !== 'no';
    manage.hidden = false;
    manage.setAttribute('aria-expanded', String(!panel.hidden));
    if (!fromStorage) {
      const msg = value === 'yes' ? byId('measureOn') : byId('measureOff');
      status.textContent = msg.textContent;
      if (!saved) panel.focus({preventScroll: true});
      else if (returnToFooter) manage.focus();
      else byId('proyectos').focus({preventScroll: true});
    }
    returnToFooter = false;
  }
  let returnToFooter = false;
  choice(preference(), true);
  // Una cuenta puede entrar en otra pestaña mientras se prueba una demo o se
  // prepara una solicitud. Revalidar también al volver desde el historial.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) excludeTeam();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === teamKey) excludeTeam();
    if (e.key === choiceKey || e.key === null) choice(preference(), true);
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) {
      choice(preference(), true);
      notify('visit');
    }
  });
  manage.onclick = () => {
    if (excludeTeam()) {
      const note = byId('excludedMeasure');
      note.hidden = !note.hidden;
      manage.setAttribute('aria-expanded', String(!note.hidden));
      if (!note.hidden) note.scrollIntoView({block: 'nearest'});
      return;
    }
    returnToFooter = true;
    panel.hidden = false;
    manage.setAttribute('aria-expanded', 'true');
    panel.focus({preventScroll: true});
    panel.scrollIntoView({block: 'center'});
  };
  byId('allowMeasure').onclick = () => choice('yes');
  byId('denyMeasure').onclick = () => choice('no');
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button,a');
    if (!el) return;
    const demo = el.dataset.play || el.dataset.show;
    if (bits[demo]) notify('open', bits[demo]);
    const tried = {reserve: 1, addCart: 2, startFlow: 4}[el.id];
    if (tried) notify('try', tried);
    if (el.getAttribute('href') === '#cotizar') notify('start');
  });
  byId('cotizar').addEventListener('input', () => notify('start'));
  byId('brief').addEventListener('review', () => notify('review'));
  // El consentimiento puede variar mientras el visitante prepara la solicitud.
  window.synplaMetrics = Object.freeze({
    whatsapp: () => notify('whatsapp'),
    header: () => {
      const value = notify('registration');
      return value ? {'X-Synpla-Visit': value} : {};
    },
  });
})();
