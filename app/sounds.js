// Eigene, per Web Audio erzeugte Sounds (keine fremden Audiodateien)
const Sound = (() => {
  let ctx = null;
  let enabled = localStorage.getItem('todo.sound') !== 'off';

  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // Ein einzelner weicher Ton mit Hüllkurve
  function tone({ freq, start = 0, dur = 0.3, vol = 0.18, type = 'sine', glideTo = null, attack = 0.005 }) {
    const c = ac();
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur * 0.6);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Glockenartiger Ton: Grundton + leise Obertöne
  function bell(freq, start, vol = 0.16, dur = 0.55) {
    tone({ freq, start, dur, vol });
    tone({ freq: freq * 2, start, dur: dur * 0.6, vol: vol * 0.25 });
    tone({ freq: freq * 3.01, start, dur: dur * 0.35, vol: vol * 0.08 });
  }

  const sounds = {
    // Aufgabe erledigt: helles, aufsteigendes Zwei-Ton-"Ding"
    complete() {
      bell(1046.5, 0, 0.14, 0.4);   // C6
      bell(1568.0, 0.085, 0.16, 0.7); // G6
    },
    // Erledigt rückgängig: kurzer, tieferer Ton
    uncomplete() {
      tone({ freq: 660, dur: 0.18, vol: 0.09, glideTo: 520 });
    },
    // Aufgabe hinzugefügt: kleiner "Pop"
    add() {
      tone({ freq: 520, dur: 0.12, vol: 0.12, glideTo: 880, type: 'sine' });
    },
    // Wichtig markiert
    star() {
      tone({ freq: 1320, dur: 0.12, vol: 0.08 });
      tone({ freq: 1760, start: 0.05, dur: 0.16, vol: 0.07 });
    },
    // Gelöscht: absteigender, gedämpfter Ton
    remove() {
      tone({ freq: 440, dur: 0.22, vol: 0.1, glideTo: 220, type: 'triangle' });
    },
    // Schritt erledigt: leiser Einzelton
    step() {
      bell(1318.5, 0, 0.08, 0.3);
    },
    // Erinnerung: weiches, marimbaartiges Klopfen – drei Töne auf und ein Echo,
    // klar anders als das helle Abhak-"Ding"
    reminder() {
      const mallet = (freq, start, vol) => {
        tone({ freq, start, dur: 0.5, vol, type: 'triangle', attack: 0.004 });
        tone({ freq: freq * 4, start, dur: 0.07, vol: vol * 0.25, attack: 0.002 }); // Anschlag
        tone({ freq: freq / 2, start, dur: 0.35, vol: vol * 0.35 });                 // Wärme
      };
      mallet(659.3, 0.00, 0.16);  // E5
      mallet(830.6, 0.16, 0.16);  // G#5
      mallet(987.8, 0.32, 0.18);  // B5
      mallet(830.6, 0.70, 0.08);  // leises Echo
      mallet(987.8, 0.86, 0.09);
    },
  };

  // Optionale eigene Sounddateien, eingetragen in sounds/sounds.json,
  // z. B. { "complete": "complete.mp3" }. Fehlt ein Eintrag, wird der erzeugte Ton gespielt.
  const files = {};
  const DEFAULT_FILES = { complete: 'complete.mp3' };
  function loadFiles(map) {
    for (const [name, file] of Object.entries(map)) {
      if (!sounds[name] || typeof file !== 'string') continue;
      const a = new Audio(`sounds/${file}`);
      a.preload = 'auto';
      a.addEventListener('canplaythrough', () => { files[name] = a; }, { once: true });
    }
  }
  // fetch() klappt über file:// (Desktop) nicht immer – dann die Standardliste nehmen
  fetch('sounds/sounds.json').then(r => r.ok ? r.json() : DEFAULT_FILES).catch(() => DEFAULT_FILES).then(loadFiles);

  return {
    play(name) {
      if (!enabled || !sounds[name]) return;
      if (files[name]) {
        const a = files[name].cloneNode();
        a.volume = 0.8;
        a.play().catch(() => sounds[name]());
        return;
      }
      try { sounds[name](); } catch (e) { /* Audio nicht verfügbar */ }
    },
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      localStorage.setItem('todo.sound', enabled ? 'on' : 'off');
      if (enabled) this.play('step');
      return enabled;
    },
  };
})();
