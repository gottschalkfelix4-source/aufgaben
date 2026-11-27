// Kleines Konfetti-Feuerwerk aus einer Konfetti-Tüte neben dem Abhak-Kreis
const Confetti = (() => {
  const COLORS = ['#ff5a5f', '#ffb400', '#2564cf', '#22b573', '#a259ff', '#ff7ac6', '#00c2d1'];

  // Eigene Konfetti-Tüte in Schultüten-Form: oben offen und breit, unten spitz
  const BAG_SVG = `<svg viewBox="0 0 24 34" width="22" height="31" aria-hidden="true">
    <defs><clipPath id="bagClip"><path d="M2.5 9h19L12 33z"/></clipPath></defs>
    <path d="M2.5 9h19L12 33z" fill="#ffcf4d"/>
    <g clip-path="url(#bagClip)">
      <path d="M0 15l24-6M0 21l24-6M0 27l24-6M0 33l24-6" stroke="#ff6b6b" stroke-width="2.4"/>
      <circle cx="9" cy="13" r="1" fill="#2564cf"/><circle cx="15" cy="19" r="1" fill="#22b573"/><circle cx="11" cy="25" r=".9" fill="#a259ff"/>
    </g>
    <path d="M2.5 9h19L12 33z" fill="none" stroke="#d9952b" stroke-width="1" stroke-linejoin="round"/>
    <!-- Krepp-Rand oben -->
    <path d="M2.5 9c0-2 1.2-4 2.4-4.4s1.4 1.3 2.4.8 1.2-2.2 2.4-2.2 1.3 1.6 2.3 1.6 1.2-1.7 2.4-1.6 1.2 1.9 2.4 1.9 1.6-.8 2.2.2.9 2.2.9 3.7z" fill="#4fb3ff" stroke="#2f86c9" stroke-width=".8" stroke-linejoin="round"/>
    <ellipse cx="12" cy="9" rx="9.5" ry="1.8" fill="#1d5f94"/>
  </svg>`;

  function burst(anchorEl) {
    if (!anchorEl) return;
    const r = anchorEl.getBoundingClientRect();
    // Tüte sitzt links unten neben dem Kreis und zeigt schräg nach oben rechts
    const ox = r.left + r.width / 2;
    const oy = r.top + r.height / 2;

    const layer = document.createElement('div');
    layer.className = 'confetti-layer';
    document.body.appendChild(layer);

    const bag = document.createElement('div');
    bag.className = 'confetti-bag';
    bag.innerHTML = BAG_SVG;
    bag.style.left = (ox - 28) + 'px';
    bag.style.top = (oy - 16) + 'px';
    layer.appendChild(bag);

    // Öffnung oben an der Tüte (leicht nach rechts geneigt)
    const mx = ox - 12;
    const my = oy - 13;

    const parts = [];
    const N = 34;
    for (let i = 0; i < N; i++) {
      const el = document.createElement('i');
      el.className = 'confetti-bit';
      const c = COLORS[i % COLORS.length];
      const round = Math.random() < 0.3;
      const w = round ? 5 : 3 + Math.random() * 3;
      const h = round ? 5 : 6 + Math.random() * 4;
      el.style.cssText = `width:${w}px;height:${h}px;background:${c};border-radius:${round ? '50%' : '1px'}`;
      layer.appendChild(el);
      // Fontäne nach oben, leicht nach rechts: -115° bis -35°
      const ang = (-115 + Math.random() * 80) * Math.PI / 180;
      const speed = 3.2 + Math.random() * 4.2;
      parts.push({
        el, x: mx, y: my,
        vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        rot: Math.random() * 360, vr: (Math.random() - 0.5) * 24,
        tilt: Math.random() * Math.PI, vt: 0.15 + Math.random() * 0.2,
        delay: Math.random() * 4,
      });
    }

    const start = performance.now();
    const LIFE = 1100;
    function frame(now) {
      const t = now - start;
      const fade = Math.max(0, 1 - Math.max(0, t - LIFE * 0.55) / (LIFE * 0.45));
      for (const p of parts) {
        if (p.delay > 0) { p.delay--; p.el.style.opacity = 0; continue; }
        p.vy += 0.16;          // Schwerkraft
        p.vx *= 0.97; p.vy *= 0.97; // Luftwiderstand
        p.x += p.vx; p.y += p.vy;
        p.rot += p.vr; p.tilt += p.vt;
        const sy = Math.abs(Math.cos(p.tilt)); // flatterndes Papier
        p.el.style.opacity = fade;
        p.el.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.rot}deg) scaleY(${0.3 + sy * 0.7})`;
      }
      if (t < LIFE) requestAnimationFrame(frame);
      else layer.remove();
    }
    requestAnimationFrame(frame);
  }

  return { burst };
})();
