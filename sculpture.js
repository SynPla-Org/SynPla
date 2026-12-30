// El símbolo de assets/logo.svg, extruido en láminas. Solo se dibuja al cambiar la pose.
(() => {
  const c = document.querySelector('canvas');
  const g = c.getContext('2d');
  if (!g) return;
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
  let turn = -0.52,
    tilt = 0.28,
    hold = null,
    frame;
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
    const st = Math.sin(turn),
      ct = Math.cos(turn),
      sp = Math.sin(tilt),
      cp = Math.cos(tilt);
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
    const polish = ramp(-221, 150, 145, -270, [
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
    const plates = 5;
    for (let layer = 0; layer < plates; layer++) {
      const near = layer === plates - 1,
        mid = (layer - 2) * 45,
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
        if (near) polygon(face, polish, '#c8f6ff', 1);
      }
      g.restore();
    }
    g.restore();
  }
  const clamp = (x) => Math.min(0.84, Math.max(-0.84, x));
  function queue() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  }
  c.onpointerdown = (e) => {
    hold = [e.clientX, e.clientY, turn, tilt];
    c.setPointerCapture(e.pointerId);
  };
  c.onpointermove = (e) => {
    if (!hold) return;
    turn = clamp(hold[2] + (e.clientX - hold[0]) * 0.006);
    tilt = clamp(hold[3] - (e.clientY - hold[1]) * 0.006);
    queue();
  };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => (hold = null);
  c.onkeydown = (e) => {
    if (e.key === 'Home') {
      e.preventDefault();
      turn = -0.52;
      tilt = 0.28;
      queue();
    }
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      turn = clamp(turn + 0.13 * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')));
      tilt = clamp(tilt + 0.13 * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown')));
      queue();
    }
  };
  draw();
})();
