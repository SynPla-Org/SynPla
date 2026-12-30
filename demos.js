// Ninguna simulación envía pedidos. La medición opcional de uso se gestiona en analitica.js.
(() => {
  const dialog = document.querySelector('#lab');
  const $ = (selector) => dialog.querySelector(selector);
  const all = (selector) => [...dialog.querySelectorAll(selector)];
  const inEnglish = () => document.documentElement.lang === 'en';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  function appear(el) {
    if (!calm.matches)
      el.animate?.(
        [
          {transform: 'translateY(6px)', opacity: 0.48},
          {transform: 'none', opacity: 1},
        ],
        {duration: 270, easing: 'ease-out'},
      );
  }
  // Una caja representa una unidad del inventario de ejemplo.
  const parcels = Array.from({length: 16}, (_, i) => {
    const box = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    const row = Math.floor(i / 4),
      col = i % 4;
    box.setAttribute('href', '#parcel');
    box.setAttribute('x', String(97 + (row - col) * 31));
    box.setAttribute('y', String(16 + (row + col) * 15));
    return box;
  });
  $('#parcels').append(...parcels);
  let held = 4,
    quantity = 3;
  function renderStock() {
    const left = parcels.length - held;
    quantity = Math.min(left, Math.max(1, quantity));
    parcels.forEach((parcel, i) => parcel.classList.toggle('held', i < held));
    $('#stockLeft').textContent = left;
    $('#stockHeld').textContent = held;
    $('#stockQty').textContent = quantity;
    $('#lessStock').disabled = quantity <= 1;
    $('#moreStock').disabled = quantity >= left;
    $('#reserve').disabled = !left;
    $('#reserve span:first-child').hidden = !left;
    $('#reserve span:last-child').hidden = !!left;
  }
  $('#moreStock').onclick = () => {
    quantity++;
    renderStock();
  };
  $('#lessStock').onclick = () => {
    quantity--;
    renderStock();
  };
  $('#reserve').onclick = () => {
    held += quantity;
    renderStock();
    appear($('.stock-count'));
    if (held === parcels.length) $('#restartLab').focus({preventScroll: true});
  };
  // El pedido de la tienda dura solo durante esta demostración.
  const colors = {blue: ['Cobalto', 'Cobalt'], clay: ['Arcilla', 'Clay'], jade: ['Jade', 'Jade']};
  let tone = 'blue',
    cart = [];
  function renderStore() {
    $('.mug-scene').dataset.tone = tone;
    $('#toneName').textContent = colors[tone][Number(inEnglish())];
    all('.swatches button').forEach((btn) =>
      btn.setAttribute('aria-pressed', String(btn.dataset.tone === tone)),
    );
    $('#undoCart').disabled = cart.length === 0;
    $('#cartCount').textContent = cart.length;
    $('#cartTotal').textContent = 'S/ ' + cart.length * 48;
    $('#cartTones').replaceChildren(
      ...[...new Set(cart)].map((color) => {
        const dot = document.createElement('i');
        dot.dataset.tone = color;
        dot.title = colors[color][Number(inEnglish())];
        return dot;
      }),
    );
  }
  all('.swatches button').forEach((btn) => {
    btn.onclick = () => {
      tone = btn.dataset.tone;
      renderStore();
      appear($('.mug-art'));
    };
  });
  $('#undoCart').onclick = () => {
    cart.pop();
    renderStore();
    if (!cart.length) $('#addCart').focus({preventScroll: true});
  };
  $('#addCart').onclick = () => {
    cart.push(tone);
    renderStore();
    appear($('.bag-summary'));
  };
  const steps = all('[data-node]');
  const choices = all('[data-node] input');
  const button = $('#startFlow');
  const caption = $('.flow-caption');
  let timer;
  function flowState(state) {
    button.disabled = state === 1;
    choices.forEach((input) => {
      input.disabled = state === 1;
    });
    all('#startFlow span').forEach((span, i) => {
      span.hidden = i !== state;
    });
  }
  function resetFlow() {
    const [stock, notify] = choices.map((el) => el.checked);
    $('[data-panel="flow"]').dataset.goal = stock
      ? notify
        ? 'flowBoth'
        : 'flowStock'
      : notify
        ? 'flowNotify'
        : 'flowOrder';
    clearTimeout(timer);
    flowState(0);
    steps.forEach((node, i) => {
      node.classList.remove('done');
      node.querySelector('b').textContent = i + 1;
    });
    caption.textContent = inEnglish()
      ? 'Simulation only. No messages will be sent.'
      : 'La simulación no envía mensajes.';
  }
  choices.forEach((input) => {
    input.onchange = resetFlow;
  });
  button.onclick = () => {
    resetFlow();
    flowState(1);
    const enabled = steps.filter((step) => step.querySelector('input')?.checked !== false);
    let i = 0;
    const advance = () => {
      const node = enabled[i++];
      node.classList.add('done');
      node.querySelector('b').textContent = '✓';
      if (i < enabled.length) {
        if (calm.matches) advance();
        else timer = setTimeout(advance, 480);
      } else {
        flowState(2);
        caption.textContent = inEnglish()
          ? i + ' of ' + i + ' steps completed.'
          : i + ' de ' + i + ' pasos completados.';
      }
    };
    advance();
  };
  function resetAll() {
    held = 4;
    quantity = 3;
    renderStock();
    cart = [];
    tone = 'blue';
    renderStore();
    choices.forEach((input) => {
      input.checked = true;
    });
    resetFlow();
  }
  let active;
  function selectDemo(id) {
    active = id;
    resetFlow();
    all('[data-show]').forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.show === id)),
    );
    const panel = all('[data-panel]').find((p) => p.dataset.panel === id);
    all('[data-panel]').forEach((p) => {
      p.hidden = p !== panel;
    });
    $('#labTitle').textContent = panel.querySelector('.solution').textContent;
    $('#labText').textContent = panel.querySelector('.benefit').textContent;
    dialog.scrollTop = 0;
    appear(panel);
  }
  document.querySelectorAll('[data-play]').forEach((btn) => {
    btn.onclick = () => {
      resetAll();
      selectDemo(btn.dataset.play);
      dialog.showModal();
      dialog.scrollTop = 0;
    };
  });
  all('[data-show]').forEach((btn) => {
    btn.onclick = () => {
      if (active !== btn.dataset.show) selectDemo(btn.dataset.show);
    };
  });
  $('#restartLab').onclick = () => {
    if (active === 'stock') {
      held = 4;
      quantity = 3;
      renderStock();
    }
    if (active === 'store') {
      cart = [];
      tone = 'blue';
      renderStore();
    }
    if (active === 'flow') {
      choices.forEach((input) => {
        input.checked = true;
      });
      resetFlow();
    }
    appear($('[data-panel]:not([hidden])'));
  };
  dialog.addEventListener('close', () => clearTimeout(timer));
  document.addEventListener('languagechange', () => {
    if (dialog.open) {
      renderStore();
      selectDemo(active);
    }
  });
})();
