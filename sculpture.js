// Discos orientados según la tangente de un nudo de trébol.
(() => {
  const c = document.querySelector('canvas'),
    g = c.getContext('2d'),
    pi = Math.PI;
  let turn = -0.17,
    tilt = 0.29,
    spin = -0.48,
    hold = null,
    frame;
  const n = 258;
  function point(t) {
    const x = Math.sin(t) + 2 * Math.sin(2 * t),
      y = Math.cos(t) - 2 * Math.cos(2 * t),
      z = -1.28 * Math.sin(3 * t);
    const a = x * Math.cos(turn) - z * Math.sin(turn),
      b = x * Math.sin(turn) + z * Math.cos(turn);
    const v = y * Math.cos(tilt) - b * Math.sin(tilt);
    return [
      a * Math.cos(spin) - v * Math.sin(spin),
      a * Math.sin(spin) + v * Math.cos(spin),
      v * Math.sin(tilt) + b * Math.cos(tilt),
    ];
  }
  function draw() {
    const p = Array.from({length: n}, (_, i) => point((2 * pi * i) / n));
    const radius = 0.73;
    const bounds = (j) => [
      Math.min(...p.map((q) => q[j])) - radius,
      Math.max(...p.map((q) => q[j])) + radius,
    ];
    const [x0, x1] = bounds(0),
      [y0, y1] = bounds(1),
      s = Math.min(1060 / (x1 - x0), 910 / (y1 - y0));
    g.clearRect(0, 0, c.width, c.height);
    g.save();
    g.translate(550 - ((x1 + x0) * s) / 2, 475 - ((y1 + y0) * s) / 2);
    const colors = [
      [0, '#013cbb'],
      [0.08, '#427cff'],
      [0.22, '#c7efff'],
      [0.29, '#68c7ff'],
      [0.42, '#2479ff'],
      [0.58, '#224bf3'],
      [0.74, '#132baf'],
      [0.94, '#040938'],
      [1, '#2134da'],
    ];
    const r = radius * s;
    const fill = g.createLinearGradient(-0.6 * r, -0.8 * r, 0.6 * r, 0.8 * r);
    colors.forEach(([offset, color]) => fill.addColorStop(offset, color));
    const ring = g.createLinearGradient(-0.6 * r, -0.8 * r, 0.6 * r, 0.8 * r);
    ring.addColorStop(0, '#d4e5ff');
    ring.addColorStop(0.45, '#80bbff');
    ring.addColorStop(0.83, '#4053fc');
    ring.addColorStop(1, '#001276');
    p.map(([x, y, z], i) => ({x, y, z, i}))
      .sort((a, b) => a.z - b.z)
      .forEach(({x, y, z, i}) => {
        const d = p[(i + 1) % n].map((q, k) => q - p[(i + n - 1) % n][k]);
        let dz = Math.abs(d[2]) / Math.hypot(...d);
        const angle = Math.atan2(d[1], d[0]),
          w = Math.max(r * dz, 10);
        g.save();
        g.translate(x * s, y * s);
        g.beginPath();
        g.ellipse(0, 0, w, r, angle, 0, 2 * pi);
        g.fillStyle = fill;
        g.fill();
        g.strokeStyle = '#041866';
        g.lineWidth = 3;
        g.stroke();
        g.beginPath();
        g.ellipse(0, 0, Math.max(3, w - 2), r - 2, angle, 0, 2 * pi);
        g.strokeStyle = ring;
        g.lineWidth = 2.3;
        g.stroke();
        g.fillStyle = 'rgba(0,0,67,' + Math.max(0, 0.23 - z * 0.16) + ')';
        g.fill();
        g.restore();
      });
    g.restore();
  }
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
    turn = hold[2] + (e.clientX - hold[0]) * 0.012;
    tilt = hold[3] - (e.clientY - hold[1]) * 0.012;
    queue();
  };
  c.onpointerup = c.onpointercancel = c.onlostpointercapture = () => (hold = null);
  c.onkeydown = (e) => {
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      turn += 0.13 * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft'));
      tilt += 0.13 * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown'));
      queue();
    }
  };
  draw();
})();
