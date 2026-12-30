// El símbolo de SYNPLA se ensambla una sola vez al entrar en pantalla.
(() => {
  const c = document.querySelector('.hero canvas');
  if (!c) return;
  const shapes = [
    [
      [48, 124],
      [292, 0],
      [482, 98],
      [262, 208],
      [476, 321],
      [476, 446],
      [248, 570],
      [142, 512],
      [142, 478],
      [411, 337],
      [48, 139],
    ],
    [
      [0, 144],
      [360, 340],
      [269, 389],
      [116, 307],
      [116, 494],
      [0, 429],
    ],
  ];
  // Si el navegador no puede crear el lienzo, conservar la silueta y retirar la instrucción de giro.
  function staticMark() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '-194 -75 870 720');
    svg.setAttribute('width', '100%');
    svg.setAttribute('aria-label', 'SYNPLA');
    svg.setAttribute('role', 'img');
    for (const points of shapes) {
      const face = document.createElementNS(ns, 'polygon');
      face.setAttribute('points', points.join(' '));
      face.setAttribute('fill', '#c9eaff');
      svg.append(face);
    }
    c.closest('figure').replaceChildren(svg);
  }
  const g = c.getContext('2d');
  if (!g) return staticMark();

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(any-hover: hover) and (any-pointer: fine)');
  const clamp = (v, limit = 0.84) => Math.min(limit, Math.max(-limit, v));
  const home = {turn: -0.52, tilt: 0.28};
  const introMs = 1600;
  let turn = home.turn,
    tilt = home.tilt;
  let hold = null,
    frame = null,
    previous = 0;
  let inView = !('IntersectionObserver' in window),
    firstView = true;
  let phase = 1,
    start = null;
  let pointer = null,
    x = 0,
    y = 0,
    aimX = 0,
    aimY = 0;
  const visible = () => inView && !document.hidden && c.isConnected;
  const smooth = (v) => v * v * (3 - 2 * v);
  function rotation() {
    const angle = (1 - phase) ** 2.4;
    return [clamp(turn - 0.26 * angle + x * 0.088), clamp(tilt - 0.14 * angle - y * 0.064)];
  }
  function polygon(points, fill, edge, width = 1) {
    g.beginPath();
    for (const [x, y] of points) g.lineTo(x, y);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = width;
    g.strokeStyle = edge;
    g.stroke();
  }
  function ramp(x, y, u, v, colors) {
    const fill = g.createLinearGradient(x, y, u, v);
    colors.forEach(([at, color]) => fill.addColorStop(at, color));
    return fill;
  }
  function draw() {
    const [yaw, pitch] = rotation();
    const st = Math.sin(yaw),
      ct = Math.cos(yaw),
      sp = Math.sin(pitch),
      cp = Math.cos(pitch);
    const spread = 1 - smooth(Math.min(phase / 0.89, 1));
    const project = ([u, v], z) => {
      const x = u - 241,
        y = v - 285;
      const depth = ct * z - st * x,
        k = 1700 / (1700 - depth * cp - y * sp);
      return [k * (ct * x + st * z), k * (cp * y - depth * sp)];
    };
    g.clearRect(0, 0, c.width, c.height);
    g.save();
    g.translate(c.width / 2, c.height / 2);
    g.scale(1.35, 1.35);
    g.lineJoin = 'round';
    // Órbitas de construcción. Las marcas permanecen fijas mientras gira la pieza.
    for (const radius of [315, 350, 397]) {
      g.beginPath();
      g.arc(0, 0, radius, 0, Math.PI * 2);
      g.strokeStyle = radius === 350 ? '#94c8ff59' : '#89adff28';
      g.lineWidth = 0.9;
      g.stroke();
    }
    for (let n = 0; n < 120; n++) {
      g.rotate(Math.PI / 60);
      g.fillStyle = n % 10 ? '#d5ebff52' : '#ecffffa6';
      g.fillRect(-0.7, 350, 1.4, n % 10 ? 3 : 9);
    }
    for (const [x, y] of [
      [-311, -161],
      [311, 161],
      [254, -238],
      [-221, 271],
    ]) {
      g.save();
      g.shadowColor = '#3ea7ff';
      g.shadowBlur = 11;
      g.fillStyle = '#c7eeff';
      g.beginPath();
      g.arc(x, y, 3, 0, 2 * Math.PI);
      g.fill();
      g.restore();
    }
    const front = ramp(-180 + st * 42, -280, 136 + st * 28, 278, [
      [0, '#61abff'],
      [0.13, '#effdff'],
      [0.26, '#acdfff'],
      [0.43, '#4f87ff'],
      [0.61, '#2444ee'],
      [0.74, '#1940eb'],
      [0.88, '#58a6ff'],
      [1, '#d2fbff'],
    ]);
    const light = x * 36 - y * 25;
    const polish = ramp(-221 + light, 150, 145 + light, -270, [
      [0, '#1432c039'],
      [0.3, '#49bfff25'],
      [0.52, '#ffffff4d'],
      [0.524, '#afffff0a'],
      [1, '#bef3ff42'],
    ]);
    const rim = ramp(40, -300, 50, 300, [
      [0, 'white'],
      [0.35, '#dffaff'],
      [0.65, '#72c7ff'],
      [1, 'white'],
    ]);
    // Una franja de luz suave cruza las caras frontales mientras encajan las piezas.
    let glint;
    if (phase > 0 && phase < 1) {
      const center = -510 + 1020 * smooth(phase);
      glint = ramp(center - 82, 60, center + 82, -60, [
        [0, '#d9fcff00'],
        [0.52, '#f2ffff52'],
        [1, '#d9fcff00'],
      ]);
    }
    const size = 1 - 0.075 * spread;
    g.scale(size, size);
    const plates = 5;
    for (let layer = 0; layer < plates; layer++) {
      const near = layer === plates - 1,
        mid = (layer - 2) * (45 + 48 * spread),
        a = mid - (near ? 24 : 15),
        b = mid + (near ? 24 : 15);
      g.save();
      const back = near ? '#031454' : '#062a95';
      for (const loop of shapes) {
        polygon(
          loop.map((q) => project(q, a)),
          back,
          '#5ca9ffb3',
          1.5,
        );
      }
      for (const loop of shapes) {
        loop.forEach((q, i) => {
          const next = loop[(i + 1) % loop.length],
            start = project(q, a),
            end = project(q, b);
          const tint = next[0] - q[0] > 0 ? '#548fff' : '#112685';
          const side = ramp(...start, ...end, [
            [0, '#0a1757'],
            [0.37, tint],
            [0.84, '#184de1'],
            [1, '#9feaff'],
          ]);
          polygon([start, project(next, a), project(next, b), end], side, '#8ebcff77', 1);
        });
      }
      for (const loop of shapes) {
        const face = loop.map((q) => project(q, b));
        polygon(face, near ? front : '#0829a5', near ? rim : '#79d9ff', near ? 3.2 : 1.6);
        if (near) {
          if (glint) polygon(face, glint, 'transparent', 1);
          polygon(face, polish, '#c8f6ff', 1);
        }
      }
      g.restore();
    }
    g.restore();
  }
  // El gesto y la entrada comparten un solo fotograma pendiente.
  function queue() {
    if (frame === null && visible()) frame = requestAnimationFrame(step);
  }
  function step(now) {
    frame = null;
    if (!visible()) return;
    if (phase < 1) {
      start ??= now;
      phase = Math.min(1, (now - start) / introMs);
    }
    if (pointer) {
      const rect = c.getBoundingClientRect();
      if (rect.width && rect.height) {
        aimX = clamp((2 * (pointer.clientX - rect.left)) / rect.width - 1, 1);
        aimY = clamp((2 * (pointer.clientY - rect.top)) / rect.height - 1, 1);
      }
      pointer = null;
    }
    const dt = previous ? Math.min(80, now - previous) : 16;
    const blend = 1 - Math.exp(-dt / 83);
    const ease = (v, target) => (Math.abs(v - target) < 0.002 ? target : v + blend * (target - v));
    x = ease(x, aimX);
    y = ease(y, aimY);
    draw();
    if (phase < 1 || x !== aimX || y !== aimY) {
      previous = now;
      queue();
    } else previous = 0;
  }
  function rest() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = pointer = hold = start = null;
    previous = x = y = aimX = aimY = 0;
    phase = 1;
  }
  function sync() {
    rest();
    if (!visible()) return;
    if (firstView && !reduced.matches) phase = 0;
    firstView = false;
    queue();
  }
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      inView = entry.isIntersecting;
      sync();
    });
    observer.observe(c);
  } else sync();
  reduced.addEventListener('change', sync);
  document.addEventListener('visibilitychange', sync);
  c.addEventListener(
    'contextlost',
    () => {
      rest();
      staticMark();
    },
    {once: true},
  );

  function leave() {
    pointer = null;
    if (aimX === 0 && aimY === 0) return;
    aimX = aimY = 0;
    queue();
  }
  fine.addEventListener('change', leave);
  c.onpointerleave = leave;
  c.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    // Interrumpir la entrada y conservar el ángulo que la persona acaba de tocar.
    if (phase < 1) [turn, tilt] = rotation();
    rest();
    hold = {id: e.pointerId, x: e.clientX, y: e.clientY, turn, tilt};
    c.setPointerCapture(e.pointerId);
    queue();
  };
  c.onpointermove = (e) => {
    if (hold) {
      if (e.pointerId !== hold.id) return;
      const dx = e.clientX - hold.x,
        dy = e.clientY - hold.y;
      if (e.pointerType === 'touch' && !hold.dragging && Math.abs(dx) < Math.max(5, Math.abs(dy)))
        return;
      hold.dragging = true;
      turn = clamp(hold.turn + dx * 0.006);
      tilt = clamp(hold.tilt - dy * 0.006);
    } else {
      if (reduced.matches || !fine.matches || e.pointerType !== 'mouse' || e.buttons) return;
      pointer = e;
    }
    queue();
  };
  c.onpointerup =
    c.onpointercancel =
    c.onlostpointercapture =
      (e) => {
        if (e.pointerId === hold?.id) hold = null;
      };
  c.onkeydown = (e) => {
    if (e.key !== 'Home' && !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    rest();
    if (e.key === 'Home') {
      turn = home.turn;
      tilt = home.tilt;
    } else {
      turn = clamp(turn + 0.13 * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')));
      tilt = clamp(tilt + 0.13 * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown')));
    }
    queue();
  };
})();
