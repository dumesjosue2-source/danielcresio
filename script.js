(() => {
  'use strict';

  const STORAGE_KEY = 'sorteo_navidad_v2';
  const DEFAULT_BADGE = 'Gran Sorteo de Navidad 2026';
  const DEFAULT_SUBTITLE = 'La magia de la Navidad también se vive con alegría, carisma y espíritu festivo. ¡Participan todos!';

  const DEMO_PRINCES = [
    'Carlos Méndez', 'Mateo Salazar', 'Andrés López', 'Diego Ramírez',
    'Sebastián Vargas', 'Gabriel Castro', 'Julián Herrera', 'Alejandro Ruiz',
    'Nicolás Paredes', 'Fernando Ortiz', 'Daniel Morales', 'Tomás Aguilar'
  ];
  const DEMO_PRINCESSES = [
    'Sofía Herrera', 'Valentina Ríos', 'Camila Torres', 'Isabella Cruz',
    'Mariana Silva', 'Lucía Navarro', 'Gabriela Peña', 'Valeria Domínguez',
    'Natalia Gómez', 'Paula Mendoza', 'Daniela Flores', 'Elena Vargas'
  ];

  const $ = (id) => document.getElementById(id);

  const state = {
    winners: { 1: null, 2: null },
    absent: new Set(), // lowercased names
    history: [],
    busy: false,
    sound: true,
    snow: true,
    countdown: true,
    theme: 'dark',
    presentation: false,
    modalTimer: null,
    activeSpinRole: null
  };

  /* -------------------- Utilities -------------------- */
  function safeStorageGet() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage errors (e.g., restricted file:// contexts)
    }
  }

  function rnd(n) {
    if (n <= 1) return 0;
    const arr = new Uint32Array(1);
    const max = Math.floor(4294967296 / n) * n;
    do {
      crypto.getRandomValues(arr);
    } while (arr[0] >= max);
    return arr[0] % n;
  }

  function shuffleArray(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = rnd(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function normalizeName(s) {
    return s.replace(/\s+/g, ' ').trim();
  }

  function parseList(text) {
    const tokens = String(text || '')
      .split(/[\r\n;]+/)
      .flatMap((line) => {
        const commaCount = (line.match(/,/g) || []).length;
        return commaCount >= 2 || (commaCount === 1 && !line.includes(' ')) ? line.split(',') : [line];
      })
      .map(normalizeName)
      .filter(Boolean);

    const seen = new Set();
    const unique = [];
    let duplicates = 0;

    for (const name of tokens) {
      const key = name.toLowerCase();
      if (seen.has(key)) {
        duplicates++;
      } else {
        seen.add(key);
        unique.push(name);
      }
    }
    return { unique, duplicates };
  }

  function formatTime(iso) {
    try {
      return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '';
    }
  }

  function setMsg(text) {
    $('msg').textContent = text || '';
  }

  function roleLabel(role) {
    return role === 1 ? 'Príncipe de Navidad' : 'Princesa de Navidad';
  }

  function getPool(role, extraExclude = []) {
    const same = $('same').checked;
    const excludeAbsent = $('excludeAbsent').checked;
    const sourceText = same ? $('l1').value : (role === 1 ? $('l1').value : $('l2').value);
    const { unique } = parseList(sourceText);

    const blocked = new Set(extraExclude.map((n) => n.toLowerCase()));
    const otherWinner = state.winners[role === 1 ? 2 : 1];
    if (otherWinner) blocked.add(otherWinner.toLowerCase());
    if (excludeAbsent) {
      for (const nameKey of state.absent) blocked.add(nameKey);
      if (state.winners[role]) blocked.add(state.winners[role].toLowerCase());
    }
    return unique.filter((name) => !blocked.has(name.toLowerCase()));
  }

  function saveState() {
    safeStorageSet({
      l1: $('l1').value,
      l2: $('l2').value,
      same: $('same').checked,
      excludeAbsent: $('excludeAbsent').checked,
      badge: $('inputBadge').value,
      subtitle: $('inputSubtitle').value,
      sound: state.sound,
      snow: state.snow,
      countdown: state.countdown,
      theme: state.theme,
      presentation: state.presentation,
      winners: state.winners,
      absent: Array.from(state.absent),
      history: state.history
    });
  }

  /* -------------------- Web Audio Sound Engine -------------------- */
  let audioCtx = null;

  function ensureAudio() {
    if (!state.sound) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playTick(progress = 0) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const freq = 340 + progress * 260;
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + 0.045);

      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore audio errors
    }
  }

  function playCountdownBeat(step) {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const isGo = step === 0;
      osc.type = isGo ? 'triangle' : 'sine';
      const baseFreq = isGo ? 520 : step === 1 ? 190 : step === 2 ? 160 : 135;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(isGo ? 880 : 52, now + (isGo ? 0.32 : 0.28));

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(isGo ? 0.16 : 0.24, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (isGo ? 0.42 : 0.36));

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.46);
    } catch {
      // Ignore
    }
  }

  let drumTimer = null;
  let noiseBuffer = null;

  function getNoiseBuffer(ctx) {
    if (noiseBuffer) return noiseBuffer;
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.12);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  }

  function startDrumroll() {
    stopDrumroll();
    const ctx = ensureAudio();
    if (!ctx) return;
    const startedAt = performance.now();

    function hit() {
      if (!state.sound || !drumTimer) return;
      try {
        const c = ensureAudio();
        if (!c) return;
        const elapsed = (performance.now() - startedAt) / 1000;
        const intensity = Math.min(1, elapsed / 3.8);
        const now = c.currentTime;

        const src = c.createBufferSource();
        src.buffer = getNoiseBuffer(c);

        const filter = c.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1400 + intensity * 900, now);
        filter.Q.setValueAtTime(1.6, now);

        const gain = c.createGain();
        const vol = 0.022 + intensity * 0.055;
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(c.destination);
        src.start(now);
        src.stop(now + 0.06);

        const gap = Math.max(42, 92 - intensity * 46);
        drumTimer = setTimeout(hit, gap);
      } catch {
        drumTimer = null;
      }
    }

    drumTimer = setTimeout(hit, 20);
  }

  function stopDrumroll() {
    if (drumTimer) {
      clearTimeout(drumTimer);
      drumTimer = null;
    }
  }

  function playImpactBoom() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.55);

      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.62);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.65);
    } catch {
      // Ignore
    }
  }

  function playWinChime() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
      notes.forEach((freq, i) => {
        const t = now + i * 0.095;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);

        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.68);
      });
    } catch {
      // Ignore
    }
  }

  function playCoronationFanfare() {
    const ctx = ensureAudio();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const melody = [
        { f: 523.25, t: 0.00, d: 0.22 },
        { f: 659.25, t: 0.11, d: 0.22 },
        { f: 783.99, t: 0.22, d: 0.28 },
        { f: 1046.5, t: 0.36, d: 0.90 },
        { f: 783.99, t: 0.36, d: 0.90 },
        { f: 659.25, t: 0.36, d: 0.90 },
        { f: 1318.5, t: 0.52, d: 0.95 }
      ];
      melody.forEach((n) => {
        const start = now + n.t;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, start);

        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.09, start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + n.d);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + n.d + 0.05);
      });
    } catch {
      // Ignore
    }
  }

  /* -------------------- Snowfall & Confetti FX -------------------- */
  const snowCanvas = $('snowCanvas');
  const snowCtx = snowCanvas.getContext('2d');
  const fxCanvas = $('fxCanvas');
  const fxCtx = fxCanvas.getContext('2d');

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let snowflakes = [];
  let particles = [];
  let fxRunning = false;
  let snowRaf = null;

  function resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = window.innerWidth;
    viewH = window.innerHeight;

    [snowCanvas, fxCanvas].forEach((c) => {
      c.width = Math.floor(viewW * dpr);
      c.height = Math.floor(viewH * dpr);
      const context = c.getContext('2d');
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    });

    const targetFlakes = Math.min(85, Math.max(32, Math.floor(viewW / 18)));
    snowflakes = Array.from({ length: targetFlakes }, () => ({
      x: Math.random() * viewW,
      y: Math.random() * viewH,
      r: 1.1 + Math.random() * 2.8,
      vy: 0.35 + Math.random() * 0.9,
      vx: -0.25 + Math.random() * 0.5,
      wobble: Math.random() * Math.PI * 2,
      a: 0.25 + Math.random() * 0.55
    }));
  }

  function renderSnow() {
    if (!state.snow) {
      snowCtx.clearRect(0, 0, viewW, viewH);
      snowRaf = null;
      return;
    }
    snowCtx.clearRect(0, 0, viewW, viewH);
    const isLight = state.theme === 'light';

    for (const f of snowflakes) {
      f.wobble += 0.015;
      f.x += f.vx + Math.sin(f.wobble) * 0.35;
      f.y += f.vy;

      if (f.y > viewH + 10) {
        f.y = -10;
        f.x = Math.random() * viewW;
      }
      if (f.x > viewW + 10) f.x = -10;
      if (f.x < -10) f.x = viewW + 10;

      snowCtx.beginPath();
      snowCtx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      snowCtx.fillStyle = isLight
        ? `rgba(212, 162, 58, ${f.a * 0.65})`
        : `rgba(255, 248, 234, ${f.a})`;
      snowCtx.fill();
    }
    snowRaf = requestAnimationFrame(renderSnow);
  }

  function startSnowIfEnabled() {
    if (state.snow && !snowRaf) {
      snowRaf = requestAnimationFrame(renderSnow);
    } else if (!state.snow) {
      snowCtx.clearRect(0, 0, viewW, viewH);
    }
  }

  const CONFETTI_COLORS = ['#f5c962', '#ffe8a3', '#c8102e', '#ff5470', '#1fa465', '#fff6e6'];

  function burstConfetti(originX, originY, count = 95, spread = 12) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2.6 + Math.random() * spread;
      particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 4.2,
        g: 0.16 + Math.random() * 0.12,
        drag: 0.985,
        w: 5 + Math.random() * 6,
        h: 7 + Math.random() * 8,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        life: 1,
        decay: 0.008 + Math.random() * 0.008,
        shape: Math.random() > 0.35 ? 'rect' : 'circle'
      });
    }
    if (!fxRunning) {
      fxRunning = true;
      requestAnimationFrame(renderFX);
    }
  }

  function burstFromElement(el, count = 95) {
    if (!el) return;
    const rect = el.getBoundingClientRect();
    burstConfetti(rect.left + rect.width / 2, rect.top + rect.height * 0.42, count, 11);
  }

  function fireSideCannons(power = 1) {
    const count = Math.round(78 * power);
    const makeStream = (originX, angleMin, angleMax) => {
      for (let i = 0; i < count; i++) {
        const angle = angleMin + Math.random() * (angleMax - angleMin);
        const speed = (10 + Math.random() * 14) * (0.85 + power * 0.25);
        particles.push({
          x: originX,
          y: viewH - 12,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          g: 0.28 + Math.random() * 0.14,
          drag: 0.988,
          w: 6 + Math.random() * 6,
          h: 8 + Math.random() * 9,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.3,
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          life: 1.15,
          decay: 0.007 + Math.random() * 0.006,
          shape: Math.random() > 0.3 ? 'rect' : 'circle'
        });
      }
    };
    makeStream(16, -Math.PI * 0.44, -Math.PI * 0.18);
    makeStream(viewW - 16, -Math.PI * 0.82, -Math.PI * 0.56);
    if (!fxRunning) {
      fxRunning = true;
      requestAnimationFrame(renderFX);
    }
  }

  function grandCelebrationBurst() {
    fireSideCannons(1.25);
    burstConfetti(viewW * 0.28, viewH * 0.38, 110, 14);
    burstConfetti(viewW * 0.72, viewH * 0.38, 110, 14);
    setTimeout(() => {
      burstConfetti(viewW * 0.5, viewH * 0.26, 140, 16);
      fireSideCannons(0.95);
    }, 360);
  }

  function renderFX() {
    fxCtx.clearRect(0, 0, viewW, viewH);
    const next = [];
    for (const p of particles) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.g;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      p.life -= p.decay;

      if (p.life > 0 && p.y < viewH + 40) {
        fxCtx.save();
        fxCtx.globalAlpha = Math.max(0, p.life);
        fxCtx.translate(p.x, p.y);
        fxCtx.rotate(p.rot);
        fxCtx.fillStyle = p.color;
        if (p.shape === 'circle') {
          fxCtx.beginPath();
          fxCtx.arc(0, 0, p.w * 0.48, 0, Math.PI * 2);
          fxCtx.fill();
        } else {
          fxCtx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * 0.65);
        }
        fxCtx.restore();
        next.push(p);
      }
    }
    particles = next;
    if (particles.length) {
      requestAnimationFrame(renderFX);
    } else {
      fxRunning = false;
      fxCtx.clearRect(0, 0, viewW, viewH);
    }
  }

  /* -------------------- UI Synchronization -------------------- */
  function updateEventMeta() {
    const badge = $('inputBadge').value.trim() || DEFAULT_BADGE;
    const sub = $('inputSubtitle').value.trim() || DEFAULT_SUBTITLE;
    $('eventBadgeDisplay').textContent = badge;
    $('modalBadge').textContent = badge;
    $('eventSubtitleDisplay').textContent = sub;
  }

  function renderReelStatic(role, text, isWinner = false) {
    const track = $('reel' + role);
    track.style.transform = 'translateY(0px)';
    track.innerHTML = '';
    const item = document.createElement('div');
    item.className = 'reel-item' + (isWinner ? ' winner' : ' placeholder');
    item.textContent = text || '?';
    track.appendChild(item);

    const stage = $('stage' + role);
    stage.classList.toggle('crowned', Boolean(isWinner));
    $('actions' + role).hidden = !isWinner;
  }

  function updateCountsAndPools() {
    const same = $('same').checked;
    const p1 = parseList($('l1').value);
    const p2 = parseList($('l2').value);

    $('c1').textContent = `${p1.unique.length} ${p1.unique.length === 1 ? 'participante' : 'participantes'}`;
    $('c2').textContent = `${p2.unique.length} ${p2.unique.length === 1 ? 'participante' : 'participantes'}`;

    const d1 = $('d1');
    if (p1.duplicates > 0) {
      d1.hidden = false;
      d1.textContent = `${p1.duplicates} ${p1.duplicates === 1 ? 'duplicado omitido' : 'duplicados omitidos'}`;
    } else {
      d1.hidden = true;
    }

    const d2 = $('d2');
    if (p2.duplicates > 0) {
      d2.hidden = false;
      d2.textContent = `${p2.duplicates} ${p2.duplicates === 1 ? 'duplicado omitido' : 'duplicados omitidos'}`;
    } else {
      d2.hidden = true;
    }

    $('box2').style.display = same ? 'none' : '';
    document.querySelector('.lists-grid').classList.toggle('single-mode', same);
    $('titleList1').textContent = same ? '🎅 Todos los participantes' : '🤴 Candidatos a Príncipe';

    const pool1 = getPool(1).length;
    const pool2 = getPool(2).length;
    $('pool1').textContent = `${pool1} ${pool1 === 1 ? 'disponible' : 'disponibles'}`;
    $('pool2').textContent = `${pool2} ${pool2 === 1 ? 'disponible' : 'disponibles'}`;

    const hasBoth = Boolean(state.winners[1] && state.winners[2]);
    $('final').classList.toggle('show', hasBoth);
    $('resetRow').style.display = (state.winners[1] || state.winners[2]) && !hasBoth ? '' : 'none';

    if (hasBoth) {
      $('f1').textContent = state.winners[1];
      $('f2').textContent = state.winners[2];
      $('m1').textContent = state.winners[1];
      $('m2').textContent = state.winners[2];
    }

    // Button labels
    $('b1').textContent = state.winners[1] ? '🔄 Volver a sortear Príncipe' : '🎁 Sortear Príncipe';
    $('b2').textContent = state.winners[2] ? '🔄 Volver a sortear Princesa' : '🎁 Sortear Princesa';
  }

  function renderHistory() {
    const list = $('historyList');
    const empty = $('historyEmpty');
    $('historyCount').textContent = String(state.history.length);
    list.innerHTML = '';

    if (!state.history.length) {
      empty.style.display = '';
      return;
    }
    empty.style.display = 'none';

    for (let i = state.history.length - 1; i >= 0; i--) {
      const entry = state.history[i];
      const li = document.createElement('li');
      li.className = 'history-item';

      const main = document.createElement('div');
      main.className = 'h-main';

      const r = document.createElement('span');
      r.className = 'h-role';
      r.textContent = entry.role === 1 ? '🤴 Príncipe' : '👸 Princesa';

      const name = document.createElement('span');
      name.className = 'h-name';
      name.textContent = entry.name;

      main.append(r, name);

      const meta = document.createElement('div');
      meta.className = 'h-meta';

      const tag = document.createElement('span');
      tag.className = `status-tag ${entry.status}`;
      tag.textContent = entry.status === 'win'
        ? 'Ganador'
        : entry.status === 'absent'
          ? 'Ausente · Re-sorteado'
          : 'Quitado';

      const time = document.createElement('span');
      time.textContent = formatTime(entry.time);

      meta.append(tag, time);
      li.append(main, meta);
      list.appendChild(li);
    }
  }

  function addHistory(role, name, status) {
    state.history.push({
      role,
      name,
      status,
      time: new Date().toISOString()
    });
    if (state.history.length > 200) state.history.shift();
    renderHistory();
  }

  function applyTogglesUI() {
    document.body.classList.toggle('presentation-mode', state.presentation);
    $('btnToggleSetup').classList.toggle('active', !state.presentation);
    $('btnToggleSetup').querySelector('.tool-label').textContent = state.presentation ? 'Mostrar listas' : 'Participantes';

    $('btnSound').classList.toggle('active', state.sound);
    $('soundIcon').textContent = state.sound ? '🔊' : '🔇';

    $('btnSnow').classList.toggle('active', state.snow);
    $('btnCountdown').classList.toggle('active', state.countdown);

    document.documentElement.setAttribute('data-theme', state.theme);
    $('themeIcon').textContent = state.theme === 'dark' ? '☀️' : '🌙';
  }

  function setBusy(flag) {
    state.busy = flag;
    $('b1').disabled = flag;
    $('b2').disabled = flag;
    $('bBoth').disabled = flag;
  }

  /* -------------------- Slot-Reel Draw Engine -------------------- */
  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function triggerImpactFX() {
    const overlay = $('spinOverlay');
    const flash = $('spinFlash');
    const wave = $('spinShockwave');

    overlay.classList.remove('impact');
    flash.classList.remove('boom');
    wave.classList.remove('boom');
    void overlay.offsetWidth; // Restart keyframe animations

    overlay.classList.add('impact');
    flash.classList.add('boom');
    wave.classList.add('boom');
  }

  function setSuspenseText(text, hype = false) {
    const el = $('spinSuspense');
    el.textContent = text;
    el.classList.toggle('hype', hype);
  }

  async function runCountdown(mode) {
    const cd = $('spinCountdown');
    const numEl = $('countdownNum');
    const labelEl = $('countdownLabel');
    const stage = $('spinStage');
    const suspense = $('spinSuspense');

    stage.hidden = true;
    suspense.hidden = true;
    cd.hidden = false;
    labelEl.textContent = mode === 'both'
      ? '¡Elegiremos al Príncipe y la Princesa!'
      : mode === 1
        ? '¡Elegiremos al Príncipe de Navidad!'
        : '¡Elegiremos a la Princesa de Navidad!';

    const steps = [
      { n: 3, t: '3' },
      { n: 2, t: '2' },
      { n: 1, t: '1' },
      { n: 0, t: '¡YA!' }
    ];

    for (const s of steps) {
      numEl.textContent = s.t;
      numEl.classList.remove('pop');
      void numEl.offsetWidth;
      numEl.classList.add('pop');
      playCountdownBeat(s.n);
      await wait(s.n === 0 ? 400 : 560);
    }

    cd.hidden = true;
    stage.hidden = false;
    suspense.hidden = false;
  }

  function openSpinOverlay(mode) {
    const overlay = $('spinOverlay');
    const stage = $('spinStage');
    const isDouble = mode === 'both';

    overlay.classList.remove('tension', 'celebrating', 'impact');
    $('spinFlash').classList.remove('boom');
    $('spinShockwave').classList.remove('boom');
    $('spinCountdown').hidden = true;
    $('spinSuspense').hidden = false;
    setSuspenseText('¡Girando la ruleta real…!', false);

    stage.hidden = false;
    stage.classList.toggle('double', isDouble);
    $('spinSlot1').hidden = mode === 2;
    $('spinSlot2').hidden = mode === 1;
    $('spinSlot1').classList.remove('spinning', 'crowned');
    $('spinSlot2').classList.remove('spinning', 'crowned');
    $('spinActions').hidden = true;
    state.activeSpinRole = mode;
    overlay.hidden = false;
  }

  function closeSpinOverlay() {
    stopDrumroll();
    const overlay = $('spinOverlay');
    overlay.hidden = true;
    overlay.classList.remove('tension', 'celebrating', 'impact');
    $('spinActions').hidden = true;
    $('spinCountdown').hidden = true;
    $('spinSuspense').hidden = true;
    state.activeSpinRole = null;
  }

  function animateReel(role, pool, winner, durationMs, hooks = {}) {
    return new Promise((resolve) => {
      const slot = $('spinSlot' + role);
      const track = $('spinReel' + role);
      const reelWin = $('spinWin' + role);
      const reelHeight = reelWin.clientHeight || 168;

      // Build scrolling strip ending strictly on the winner
      const totalSteps = Math.max(30, Math.min(48, 28 + pool.length));
      const strip = [];
      for (let i = 0; i < totalSteps - 1; i++) {
        let pick = pool[rnd(pool.length)];
        if (pool.length > 1 && i > 0 && pick === strip[i - 1]) {
          pick = pool[(pool.indexOf(pick) + 1) % pool.length];
        }
        strip.push(pick);
      }
      strip.push(winner);

      track.innerHTML = '';
      track.style.transform = 'translateY(0px)';

      const frag = document.createDocumentFragment();
      strip.forEach((name) => {
        const div = document.createElement('div');
        div.className = 'reel-item';
        div.style.height = `${reelHeight}px`;
        div.style.minHeight = `${reelHeight}px`;
        div.textContent = name;
        frag.appendChild(div);
      });
      track.appendChild(frag);

      slot.classList.remove('crowned');
      slot.classList.add('spinning');

      const maxTranslate = (strip.length - 1) * reelHeight;
      const startTime = performance.now();
      let lastIndex = -1;
      let firedMid = false;
      let firedTension = false;

      // Deeper ease-out curve for longer nail-biting slow crawl at the end
      function easeOutSuspense(t) {
        return 1 - Math.pow(1 - t, 4.6);
      }

      function frame(now) {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / durationMs);
        const eased = easeOutSuspense(progress);
        const currentY = eased * maxTranslate;
        track.style.transform = `translateY(-${currentY}px)`;

        if (!firedMid && progress >= 0.42) {
          firedMid = true;
          hooks.onMid?.();
        }
        if (!firedTension && progress >= 0.72) {
          firedTension = true;
          hooks.onTension?.();
        }

        const idx = Math.min(strip.length - 1, Math.round(currentY / reelHeight));
        if (idx !== lastIndex && progress < 0.996) {
          lastIndex = idx;
          playTick(progress);
        }

        if (progress < 1) {
          requestAnimationFrame(frame);
        } else {
          // Tiny breath hold right as it locks onto the winner!
          setTimeout(() => {
            slot.classList.remove('spinning');
            slot.classList.add('crowned');
            track.innerHTML = '';
            track.style.transform = 'translateY(0px)';
            const winItem = document.createElement('div');
            winItem.className = 'reel-item winner';
            winItem.style.height = `${reelHeight}px`;
            winItem.style.minHeight = `${reelHeight}px`;
            winItem.textContent = winner;
            track.appendChild(winItem);

            // Sync underlying stage card immediately
            renderReelStatic(role, winner, true);
            hooks.onLock?.();
            resolve();
          }, hooks.lockPauseMs || 140);
        }
      }

      requestAnimationFrame(frame);
    });
  }

  function scheduleCoronationModal() {
    clearTimeout(state.modalTimer);
    state.modalTimer = setTimeout(() => {
      if (state.winners[1] && state.winners[2]) {
        closeSpinOverlay();
        openModal();
      }
    }, 1500);
  }

  async function drawSingle(role, options = {}) {
    if (state.busy) return;
    ensureAudio();
    setMsg('');

    const pool = getPool(role);
    if (!pool.length) {
      closeSpinOverlay();
      setMsg(
        `No hay candidatos disponibles para ${roleLabel(role)}. Agrega más nombres o revisa los filtros.`
      );
      if (state.presentation) {
        state.presentation = false;
        applyTogglesUI();
      }
      return;
    }

    setBusy(true);
    clearTimeout(state.modalTimer);
    closeModal();
    openSpinOverlay(role);

    if (state.countdown && !options.skipCountdown) {
      await runCountdown(role);
    }

    const overlay = $('spinOverlay');
    const chosen = pool[rnd(pool.length)];
    startDrumroll();

    await animateReel(role, pool, chosen, options.durationMs || 4600, {
      onMid: () => setSuspenseText('¿Quién se llevará la corona?', false),
      onTension: () => {
        overlay.classList.add('tension');
        setSuspenseText('🥁 ¡Redoble de tambores…!', true);
      },
      lockPauseMs: 180
    });

    stopDrumroll();
    overlay.classList.remove('tension');
    overlay.classList.add('celebrating');
    triggerImpactFX();
    playImpactBoom();
    setSuspenseText(
      role === 1 ? '👑 ¡Y el Príncipe de Navidad es…!' : '👑 ¡Y la Princesa de Navidad es…!',
      true
    );

    state.winners[role] = chosen;
    addHistory(role, chosen, 'win');
    updateCountsAndPools();
    saveState();

    const bothDone = Boolean(state.winners[1] && state.winners[2]);
    if (bothDone) {
      playCoronationFanfare();
      grandCelebrationBurst();
      setMsg('🎉 ¡Tenemos a nuestro Príncipe y nuestra Princesa de Navidad!');
      scheduleCoronationModal();
    } else {
      playWinChime();
      fireSideCannons(1.1);
      burstFromElement($('spinWin' + role), 130);
      $('spinActions').hidden = false;
      setMsg(`✨ ¡Felicitaciones! ${chosen} es nuestro ${roleLabel(role)}.`);
    }

    setBusy(false);
  }

  async function drawBoth() {
    if (state.busy) return;
    ensureAudio();
    setMsg('');

    const same = $('same').checked;
    const pool1 = getPool(1);

    if (!pool1.length) {
      setMsg('No hay candidatos disponibles para Príncipe. Agrega nombres primero.');
      if (state.presentation) {
        state.presentation = false;
        applyTogglesUI();
      }
      return;
    }

    const chosen1 = pool1[rnd(pool1.length)];
    const pool2 = getPool(2, same ? [chosen1] : []);

    if (!pool2.length) {
      setMsg(
        same
          ? 'Se necesitan al menos 2 participantes distintos en la lista única para sortear ambos.'
          : 'No hay candidatas disponibles para Princesa. Agrega nombres primero.'
      );
      return;
    }

    // Ensure Prince and Princess are never the same person even across separate lists
    let chosen2 = pool2[rnd(pool2.length)];
    if (chosen2.toLowerCase() === chosen1.toLowerCase()) {
      const filtered = pool2.filter((n) => n.toLowerCase() !== chosen1.toLowerCase());
      if (!filtered.length) {
        setMsg('Se necesitan al menos 2 nombres distintos para coronar a ambos.');
        return;
      }
      chosen2 = filtered[rnd(filtered.length)];
    }

    setBusy(true);
    clearTimeout(state.modalTimer);
    closeModal();
    openSpinOverlay('both');

    if (state.countdown) {
      await runCountdown('both');
    }

    const overlay = $('spinOverlay');
    startDrumroll();

    await Promise.all([
      animateReel(1, pool1, chosen1, 4200, {
        onMid: () => setSuspenseText('¿Quiénes serán nuestra Corte Real?', false),
        onTension: () => {
          overlay.classList.add('tension');
          setSuspenseText('🥁 ¡Atención! ¡El Príncipe está por salir…!', true);
        },
        lockPauseMs: 140,
        onLock: () => {
          playImpactBoom();
          playWinChime();
          burstFromElement($('spinWin1'), 95);
          setSuspenseText('✨ ¡Ya tenemos Príncipe! ¡Falta nuestra Princesa…!', true);
        }
      }),
      animateReel(2, pool2, chosen2, 6250, {
        lockPauseMs: 220
      })
    ]);

    stopDrumroll();
    overlay.classList.remove('tension');
    overlay.classList.add('celebrating');
    triggerImpactFX();
    playImpactBoom();
    setSuspenseText('👑 ¡Felicitaciones a nuestra Corte Real! 👑', true);

    state.winners[1] = chosen1;
    state.winners[2] = chosen2;
    addHistory(1, chosen1, 'win');
    addHistory(2, chosen2, 'win');
    updateCountsAndPools();
    saveState();

    playCoronationFanfare();
    grandCelebrationBurst();
    setMsg(`🎉 ¡Felicitaciones a ${chosen1} y ${chosen2}!`);
    scheduleCoronationModal();
    setBusy(false);
  }

  function markAbsent(role) {
    if (state.busy || !state.winners[role]) return;
    const current = state.winners[role];
    state.absent.add(current.toLowerCase());
    addHistory(role, current, 'absent');
    state.winners[role] = null;
    clearTimeout(state.modalTimer);
    closeModal();
    updateCountsAndPools();
    saveState();
    setMsg(`${current} marcado como ausente. Sorteando reemplazo…`);
    drawSingle(role, { durationMs: 3600, skipCountdown: true });
  }

  function clearWinner(role) {
    if (state.busy || !state.winners[role]) return;
    const current = state.winners[role];
    addHistory(role, current, 'cleared');
    state.winners[role] = null;
    clearTimeout(state.modalTimer);
    closeModal();
    renderReelStatic(role, '?', false);
    updateCountsAndPools();
    saveState();
    setMsg(`Se quitó a ${current} de ${roleLabel(role)}.`);
  }

  function resetDraw() {
    if (state.busy) return;
    clearTimeout(state.modalTimer);
    closeModal();
    state.winners[1] = null;
    state.winners[2] = null;
    state.absent.clear();
    renderReelStatic(1, '?', false);
    renderReelStatic(2, '?', false);
    updateCountsAndPools();
    saveState();
    setMsg('Sorteo reiniciado. ¡Listos para una nueva ronda!');
  }

  /* -------------------- Modal & Sharing -------------------- */
  function openModal() {
    if (!state.winners[1] || !state.winners[2]) return;
    $('m1').textContent = state.winners[1];
    $('m2').textContent = state.winners[2];
    $('coronationModal').hidden = false;
  }

  function closeModal() {
    $('coronationModal').hidden = true;
  }

  function resultText() {
    const badge = $('inputBadge').value.trim() || DEFAULT_BADGE;
    return [
      `🎄 ${badge} 🎄`,
      `🤴 Príncipe de Navidad: ${state.winners[1] || '—'}`,
      `👸 Princesa de Navidad: ${state.winners[2] || '—'}`,
      '¡Felicitaciones a nuestros ganadores! 👑✨'
    ].join('\n');
  }

  async function copyResult() {
    const text = resultText();
    try {
      await navigator.clipboard.writeText(text);
      setMsg('✅ ¡Resultado copiado al portapapeles!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setMsg('✅ ¡Resultado copiado!');
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function downloadCertificatePNG() {
    if (!state.winners[1] || !state.winners[2]) return;
    const W = 1200;
    const H = 675;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Velvet festive gradient background
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#18050b');
    bg.addColorStop(0.52, '#3a0e1b');
    bg.addColorStop(1, '#0e2b1d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle radial spotlights
    const glow = ctx.createRadialGradient(W / 2, 120, 20, W / 2, 220, 520);
    glow.addColorStop(0, 'rgba(245, 201, 98, 0.28)');
    glow.addColorStop(1, 'rgba(245, 201, 98, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Stars / sparkles
    for (let i = 0; i < 65; i++) {
      const sx = (i * 197 + 43) % W;
      const sy = (i * 131 + 29) % H;
      const sr = (i % 3) + 1.1;
      ctx.fillStyle = `rgba(255, 232, 163, ${0.18 + (i % 5) * 0.1})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Double gold border frame
    ctx.strokeStyle = '#f5c962';
    ctx.lineWidth = 4;
    roundRect(ctx, 28, 28, W - 56, H - 56, 28);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 163, 0.42)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, 42, 42, W - 84, H - 84, 22);
    ctx.stroke();

    // Event badge
    const badge = ($('inputBadge').value.trim() || DEFAULT_BADGE).toUpperCase();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe8a3';
    ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`✦  ${badge}  ✦`, W / 2, 108);

    // Title
    ctx.fillStyle = '#f5c962';
    ctx.font = '700 54px Georgia, "Times New Roman", serif';
    ctx.fillText('Príncipe y Princesa de Navidad', W / 2, 182);

    // Divider
    ctx.strokeStyle = 'rgba(245, 201, 98, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 220, 210);
    ctx.lineTo(W / 2 + 220, 210);
    ctx.stroke();

    // Winner cards
    const drawWinnerCard = (x, label, name, accent) => {
      ctx.fillStyle = 'rgba(255, 244, 224, 0.08)';
      roundRect(ctx, x, 250, 460, 250, 24);
      ctx.fill();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      roundRect(ctx, x, 250, 460, 250, 24);
      ctx.stroke();

      ctx.fillStyle = '#f5c962';
      ctx.font = '42px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
      ctx.fillText('👑', x + 230, 315);

      ctx.fillStyle = '#e6c9ba';
      ctx.font = '700 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(label.toUpperCase(), x + 230, 358);

      // Fit long names cleanly
      ctx.fillStyle = '#fff6e6';
      let fontSize = 42;
      ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
      while (ctx.measureText(name).width > 400 && fontSize > 22) {
        fontSize -= 2;
        ctx.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
      }
      ctx.fillText(name, x + 230, 428);
    };

    drawWinnerCard(100, 'Príncipe de Navidad', state.winners[1], 'rgba(245, 201, 98, 0.75)');
    drawWinnerCard(640, 'Princesa de Navidad', state.winners[2], 'rgba(245, 201, 98, 0.75)');

    // Footer message + date
    const dateStr = new Date().toLocaleDateString('es', { year: 'numeric', month: 'long', day: 'numeric' });
    ctx.fillStyle = '#dfc3b4';
    ctx.font = '500 21px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('¡Felicitaciones por irradiar alegría, carisma y espíritu festivo!', W / 2, 560);

    ctx.fillStyle = 'rgba(245, 201, 98, 0.75)';
    ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(dateStr, W / 2, 600);

    const link = document.createElement('a');
    link.download = 'principe-y-princesa-navidad.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    setMsg('🖼️ ¡Imagen conmemorativa descargada!');
  }

  function exportHistoryTxt() {
    if (!state.history.length) {
      setMsg('No hay historial para exportar aún.');
      return;
    }
    const badge = $('inputBadge').value.trim() || DEFAULT_BADGE;
    const lines = [
      `${badge}`,
      `Acta de Sorteo — ${new Date().toLocaleString('es')}`,
      '--------------------------------------------------',
      ...state.history.map((e, idx) => {
        const status = e.status === 'win' ? 'GANADOR' : e.status === 'absent' ? 'AUSENTE / RE-SORTEADO' : 'QUITADO';
        return `${idx + 1}. [${formatTime(e.time)}] ${roleLabel(e.role)} — ${e.name} (${status})`;
      })
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'acta-sorteo-navidad.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMsg('⬇️ Acta exportada correctamente.');
  }

  /* -------------------- File Import -------------------- */
  function attachFileImport(inputId, targetTextareaId) {
    $(inputId).addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const raw = String(reader.result || '');
        const parsed = parseList(raw);
        if (!parsed.unique.length) {
          setMsg('El archivo no contenía nombres válidos.');
          return;
        }
        $(targetTextareaId).value = parsed.unique.join('\n');
        updateCountsAndPools();
        saveState();
        setMsg(`📂 Importados ${parsed.unique.length} nombres desde ${file.name}.`);
      };
      reader.readAsText(file, 'UTF-8');
      ev.target.value = '';
    });
  }

  /* -------------------- Bind Events -------------------- */
  ['l1', 'l2'].forEach((id) => {
    $(id).addEventListener('input', () => {
      updateCountsAndPools();
      saveState();
    });
  });

  ['inputBadge', 'inputSubtitle'].forEach((id) => {
    $(id).addEventListener('input', () => {
      updateEventMeta();
      saveState();
    });
  });

  $('same').addEventListener('change', () => {
    updateCountsAndPools();
    saveState();
  });

  $('excludeAbsent').addEventListener('change', () => {
    updateCountsAndPools();
    saveState();
  });

  $('btnDemo').addEventListener('click', () => {
    if (state.busy) return;
    $('l1').value = DEMO_PRINCES.join('\n');
    $('l2').value = DEMO_PRINCESSES.join('\n');
    $('same').checked = false;
    updateCountsAndPools();
    saveState();
    setMsg('✨ Lista de ejemplo cargada. ¡Haz clic en "Ir al escenario" o sortea ahora!');
  });

  $('btnShuffle').addEventListener('click', () => {
    if (state.busy) return;
    const p1 = parseList($('l1').value).unique;
    const p2 = parseList($('l2').value).unique;
    if (p1.length) $('l1').value = shuffleArray(p1).join('\n');
    if (p2.length) $('l2').value = shuffleArray(p2).join('\n');
    updateCountsAndPools();
    saveState();
    setMsg('🔀 Listas mezcladas al azar.');
  });

  $('btnClearLists').addEventListener('click', () => {
    if (state.busy) return;
    if (!$('l1').value.trim() && !$('l2').value.trim()) return;
    $('l1').value = '';
    $('l2').value = '';
    updateCountsAndPools();
    saveState();
    setMsg('Listas limpiadas.');
  });

  attachFileImport('file1', 'l1');
  attachFileImport('file2', 'l2');

  $('btnToggleSetup').addEventListener('click', () => {
    state.presentation = !state.presentation;
    applyTogglesUI();
    saveState();
  });

  $('btnStartShow').addEventListener('click', () => {
    state.presentation = true;
    applyTogglesUI();
    saveState();
    document.querySelector('.stage-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  $('btnSound').addEventListener('click', () => {
    state.sound = !state.sound;
    applyTogglesUI();
    saveState();
    if (state.sound) playTick(0.6);
  });

  $('btnSnow').addEventListener('click', () => {
    state.snow = !state.snow;
    applyTogglesUI();
    startSnowIfEnabled();
    saveState();
  });

  $('btnCountdown').addEventListener('click', () => {
    state.countdown = !state.countdown;
    applyTogglesUI();
    saveState();
  });

  $('btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTogglesUI();
    saveState();
  });

  $('btnFullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  $('b1').addEventListener('click', () => drawSingle(1));
  $('b2').addEventListener('click', () => drawSingle(2));
  $('bBoth').addEventListener('click', drawBoth);

  $('absent1').addEventListener('click', () => markAbsent(1));
  $('absent2').addEventListener('click', () => markAbsent(2));
  $('clear1').addEventListener('click', () => clearWinner(1));
  $('clear2').addEventListener('click', () => clearWinner(2));

  $('reset').addEventListener('click', resetDraw);
  $('resetTop').addEventListener('click', resetDraw);

  $('btnSpinDone').addEventListener('click', closeSpinOverlay);
  $('btnSpinAbsent').addEventListener('click', () => {
    const role = state.activeSpinRole;
    if (role === 1 || role === 2) {
      markAbsent(role);
    }
  });
  $('spinOverlay').addEventListener('click', (ev) => {
    if (!state.busy && ev.target === $('spinOverlay')) {
      closeSpinOverlay();
    }
  });

  $('btnShowModal').addEventListener('click', openModal);
  $('btnCloseModal').addEventListener('click', closeModal);
  $('btnModalDismiss').addEventListener('click', closeModal);
  $('coronationModal').addEventListener('click', (ev) => {
    if (ev.target === $('coronationModal')) closeModal();
  });

  $('btnDownloadCard').addEventListener('click', downloadCertificatePNG);
  $('btnModalDownload').addEventListener('click', downloadCertificatePNG);
  $('btnCopyResult').addEventListener('click', copyResult);
  $('btnModalCopy').addEventListener('click', copyResult);

  $('btnExportLog').addEventListener('click', exportHistoryTxt);
  $('btnClearHistory').addEventListener('click', () => {
    state.history = [];
    renderHistory();
    saveState();
    setMsg('Historial borrado.');
  });

  window.addEventListener('resize', resizeCanvases);

  // Host keyboard shortcuts
  window.addEventListener('keydown', (ev) => {
    const tag = (ev.target && ev.target.tagName) || '';
    if (!$('spinOverlay').hidden) {
      if (!state.busy && (ev.key === 'Escape' || ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault();
        closeSpinOverlay();
      }
      return;
    }
    if (ev.key === 'Escape' && !$('coronationModal').hidden) {
      closeModal();
      return;
    }
    if (ev.key === 'Escape' && !$('qrModal').hidden) {
      $('qrModal').hidden = true;
      return;
    }
    if (ev.key === 'Escape' && !$('adminRevealOverlay').hidden && !state.busy) {
      stopDrumroll();
      $('adminRevealOverlay').hidden = true;
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || ev.ctrlKey || ev.metaKey || ev.altKey) {
      return;
    }
    if (ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      $('btnFullscreen').click();
      return;
    }
    if (!$('tabAdmin').hidden) {
      return;
    }
    if (ev.key === '1') {
      ev.preventDefault();
      drawSingle(1);
    } else if (ev.key === '2') {
      ev.preventDefault();
      drawSingle(2);
    } else if (ev.key === ' ') {
      ev.preventDefault();
      if (!state.winners[1] && !state.winners[2]) {
        drawBoth();
      } else if (!state.winners[1]) {
        drawSingle(1);
      } else if (!state.winners[2]) {
        drawSingle(2);
      }
    } else if (ev.key.toLowerCase() === 'm') {
      ev.preventDefault();
      state.presentation = !state.presentation;
      applyTogglesUI();
      saveState();
    }
  });

  /* -------------------- Initialize -------------------- */
  function init() {
    resizeCanvases();
    const saved = safeStorageGet();

    if (saved) {
      $('l1').value = saved.l1 || '';
      $('l2').value = saved.l2 || '';
      $('same').checked = Boolean(saved.same);
      $('excludeAbsent').checked = saved.excludeAbsent !== false;
      $('inputBadge').value = saved.badge || '';
      $('inputSubtitle').value = saved.subtitle || '';
      state.sound = saved.sound !== false;
      state.snow = saved.snow !== false;
      state.countdown = saved.countdown !== false;
      state.theme = saved.theme === 'light' ? 'light' : 'dark';
      state.presentation = Boolean(saved.presentation);
      state.winners = saved.winners || { 1: null, 2: null };
      state.absent = new Set(Array.isArray(saved.absent) ? saved.absent : []);
      state.history = Array.isArray(saved.history) ? saved.history : [];
    }

    updateEventMeta();
    applyTogglesUI();
    renderReelStatic(1, state.winners[1] || '?', Boolean(state.winners[1]));
    renderReelStatic(2, state.winners[2] || '?', Boolean(state.winners[2]));
    updateCountsAndPools();
    renderHistory();
    startSnowIfEnabled();
    initAdminModule();
  }

  /* -------------------- Mejor Administrador Module -------------------- */
  const ADMIN_STORAGE_KEY = 'mejor_admin_panel_v1';
  const adminState = {
    activeTab: 'raffle',
    candidates: Array.isArray(window.ADMIN_CANDIDATES) ? window.ADMIN_CANDIDATES.slice() : [],
    votes: {}, // code -> count
    totalVotes: 0,
    voteUrl: '',
    apiUrl: window.ADMIN_DEFAULT_ENDPOINT || '',
    customQrData: '',
    showResults: false,
    revealed: false,
    autoRefreshTimer: null,
    serverBackend: 'local' // 'redis' | 'sheets' | 'local'
  };

  function isHttpOrigin() {
    return window.location.protocol === 'http:' || window.location.protocol === 'https:';
  }

  function getActiveAdminApi() {
    const manual = $('inputAdminApi').value.trim();
    if (manual) return { url: manual, type: 'sheets' };
    if (isHttpOrigin()) return { url: '/api/votes', type: 'vercel' };
    return { url: '', type: 'local' };
  }

  function setAdminMsg(text) {
    $('adminMsg').textContent = text || '';
  }

  function loadAdminState() {
    try {
      const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.activeTab === 'admin' || saved.activeTab === 'raffle') adminState.activeTab = saved.activeTab;
      if (Array.isArray(saved.candidates) && saved.candidates.length) adminState.candidates = saved.candidates;
      if (saved.votes && typeof saved.votes === 'object') adminState.votes = saved.votes;
      if (typeof saved.voteUrl === 'string') adminState.voteUrl = saved.voteUrl;
      if (typeof saved.apiUrl === 'string') adminState.apiUrl = saved.apiUrl;
      if (typeof saved.customQrData === 'string') adminState.customQrData = saved.customQrData;
      adminState.showResults = Boolean(saved.showResults);
      adminState.revealed = Boolean(saved.revealed);
    } catch {
      // ignore
    }
  }

  function saveAdminState() {
    try {
      localStorage.setItem(ADMIN_STORAGE_KEY, JSON.stringify({
        activeTab: adminState.activeTab,
        candidates: adminState.candidates,
        votes: adminState.votes,
        voteUrl: adminState.voteUrl,
        apiUrl: adminState.apiUrl,
        customQrData: adminState.customQrData,
        showResults: adminState.showResults,
        revealed: adminState.revealed
      }));
    } catch {
      // ignore
    }
  }

  function switchTab(tab) {
    adminState.activeTab = tab;
    const isAdmin = tab === 'admin';
    $('tabRaffle').hidden = isAdmin;
    $('tabAdmin').hidden = !isAdmin;
    $('tabBtnRaffle').classList.toggle('active', !isAdmin);
    $('tabBtnRaffle').setAttribute('aria-selected', String(!isAdmin));
    $('tabBtnAdmin').classList.toggle('active', isAdmin);
    $('tabBtnAdmin').setAttribute('aria-selected', String(isAdmin));
    saveAdminState();
    if (isAdmin && getActiveAdminApi().url) {
      fetchLiveVotes(true);
    }
  }

  function getComputedVoteUrl() {
    const manual = $('inputVoteUrl').value.trim();
    const api = $('inputAdminApi').value.trim();
    let base = manual;

    if (!base && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
      base = new URL('votar.html', window.location.href).href;
    }
    if (!base) return '';

    const looksLikeVotar = /votar\.html/i.test(base);
    if (looksLikeVotar) {
      try {
        const u = new URL(base);
        if (api) u.searchParams.set('api', api);
        const badge = $('inputBadge').value.trim();
        if (badge) u.searchParams.set('evento', badge);
        return u.toString();
      } catch {
        return base;
      }
    }
    return base;
  }

  function updateQrPreview() {
    const manualApi = $('inputAdminApi').value.trim();
    const status = $('adminConnStatus');
    if (manualApi || adminState.serverBackend === 'sheets') {
      status.textContent = 'En vivo (Sheets)';
      status.classList.add('live');
    } else if (adminState.serverBackend === 'redis') {
      status.textContent = 'En vivo (Vercel)';
      status.classList.add('live');
    } else {
      status.textContent = 'Prueba local';
      status.classList.remove('live');
    }

    const url = getComputedVoteUrl();
    const openLink = $('btnOpenVotePage');
    openLink.href = url || 'votar.html';

    const img = $('qrImage');
    const placeholder = $('qrPlaceholder');
    const modalImg = $('qrModalImage');
    const modalUrl = $('qrModalUrl');

    if (adminState.customQrData) {
      img.src = adminState.customQrData;
      img.hidden = false;
      placeholder.hidden = true;
      modalImg.src = adminState.customQrData;
      modalUrl.textContent = url || 'QR personalizado';
      return;
    }

    if (!url) {
      img.hidden = true;
      placeholder.hidden = false;
      placeholder.innerHTML = '<div style="font-size:40px;margin-bottom:8px;">📲</div><strong>Configura tu enlace público</strong><p>Pega abajo el enlace donde subiste <code>votar.html</code> (o un enlace de Google Forms) para generar el QR escaneable.</p>';
      modalImg.removeAttribute('src');
      modalUrl.textContent = 'Configura un enlace público para generar el QR';
      return;
    }

    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=12&data=${encodeURIComponent(url)}`;
    img.onerror = () => {
      img.hidden = true;
      placeholder.hidden = false;
      placeholder.innerHTML = '<div style="font-size:36px;margin-bottom:6px;">🌐</div><strong>Sin conexión para generar QR</strong><p>Conéctate a internet para mostrar el QR automáticamente o usa el botón <b>Subir QR</b>.</p>';
    };
    img.onload = () => {
      img.hidden = false;
      placeholder.hidden = true;
    };
    img.src = qrSrc;
    modalImg.src = qrSrc;
    modalUrl.textContent = url;
  }

  function getSortedRanking() {
    const ranked = adminState.candidates.map((c) => ({
      code: c.code,
      name: c.name,
      label: window.formatAdminLabel ? window.formatAdminLabel(c) : `${c.code} ${c.name}`,
      votes: Math.max(0, Number(adminState.votes[c.code] || 0))
    }));
    ranked.sort((a, b) => b.votes - a.votes || a.label.localeCompare(b.label, 'es'));
    return ranked;
  }

  function renderAdminViews() {
    const ranked = getSortedRanking();
    const total = ranked.reduce((sum, item) => sum + item.votes, 0);
    adminState.totalVotes = total;

    $('adminTotalVotes').textContent = `${total} ${total === 1 ? 'voto' : 'votos'}`;
    $('adminCandCount').textContent = String(adminState.candidates.length);
    const qrLive = $('qrModalLive');
    if (qrLive) {
      const isLive = adminState.serverBackend === 'redis' || adminState.serverBackend === 'sheets';
      qrLive.classList.toggle('live', isLive);
      qrLive.textContent = isLive
        ? `🟢 ${total} ${total === 1 ? 'voto recibido en vivo' : 'votos recibidos en vivo'}`
        : `Prueba local · ${total} ${total === 1 ? 'voto' : 'votos'}`;
    }

    // Winner banner
    const banner = $('adminWinnerBanner');
    if (adminState.revealed && total > 0 && ranked[0]) {
      banner.classList.add('revealed');
      $('adminWinnerLabel').textContent = `🏆 Mejor Administrador (${ranked[0].votes} ${ranked[0].votes === 1 ? 'voto' : 'votos'})`;
      $('adminWinnerName').textContent = ranked[0].label;
    } else {
      banner.classList.remove('revealed');
      $('adminWinnerLabel').textContent = total > 0 ? 'Votación secreta lista para revelar' : 'Votación en curso (secreta)';
      $('adminWinnerName').textContent = total > 0 ? '🤫 ?' : '?';
    }

    // Results box
    $('adminResultsBox').hidden = !adminState.showResults;
    $('btnToggleResults').textContent = adminState.showResults ? '🙈 Ocultar ranking' : '👁️ Ver ranking';

    if (adminState.showResults) {
      const list = $('adminResultsList');
      list.innerHTML = '';
      const maxVotes = Math.max(1, ranked[0]?.votes || 1);
      const visible = ranked.filter((r) => r.votes > 0);
      const rows = visible.length ? visible : ranked.slice(0, 10);

      rows.forEach((r, idx) => {
        const pct = total > 0 ? Math.round((r.votes / total) * 100) : 0;
        const row = document.createElement('div');
        row.className = 'res-row';

        const head = document.createElement('div');
        head.className = 'res-head';

        const nm = document.createElement('span');
        nm.className = 'res-name';
        nm.textContent = `${idx + 1}. ${r.label}`;

        const val = document.createElement('span');
        val.className = 'res-val';
        val.textContent = `${r.votes} (${pct}%)`;

        head.append(nm, val);

        const bg = document.createElement('div');
        bg.className = 'res-bar-bg';

        const fill = document.createElement('div');
        fill.className = 'res-bar-fill';
        fill.style.width = `${r.votes > 0 ? Math.max(4, (r.votes / maxVotes) * 100) : 0}%`;

        bg.appendChild(fill);
        row.append(head, bg);
        list.appendChild(row);
      });
    }

    // Candidate chips
    const chips = $('adminCandChips');
    chips.innerHTML = '';
    const chipFrag = document.createDocumentFragment();
    adminState.candidates.forEach((c) => {
      const span = document.createElement('span');
      span.className = 'cand-chip';
      const b = document.createElement('b');
      b.textContent = c.code;
      span.append(b, document.createTextNode(c.name));
      chipFrag.appendChild(span);
    });
    chips.appendChild(chipFrag);
  }

  function renderManualInputs() {
    const grid = $('adminManualGrid');
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();

    adminState.candidates.forEach((c) => {
      const row = document.createElement('label');
      row.className = 'manual-item';

      const span = document.createElement('span');
      span.title = `${c.code} ${c.name}`;
      span.textContent = `${c.code} ${c.name}`;

      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = '1';
      input.dataset.code = c.code;
      input.value = String(Number(adminState.votes[c.code] || 0));
      input.addEventListener('input', () => {
        const val = Math.max(0, parseInt(input.value, 10) || 0);
        adminState.votes[c.code] = val;
        renderAdminViews();
        saveAdminState();
      });

      row.append(span, input);
      frag.appendChild(row);
    });
    grid.appendChild(frag);
  }

  function syncManualInputsValues() {
    const grid = $('adminManualGrid');
    const active = document.activeElement;
    if (active && grid.contains(active)) return; // Don't disturb typing
    const inputs = grid.querySelectorAll('input[data-code]');
    if (!inputs.length) {
      renderManualInputs();
      return;
    }
    inputs.forEach((inp) => {
      const code = inp.dataset.code;
      const nextVal = String(Number(adminState.votes[code] || 0));
      if (inp.value !== nextVal) inp.value = nextVal;
    });
  }

  function reloadLocalVotes() {
    try {
      const raw = localStorage.getItem(ADMIN_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && saved.votes && typeof saved.votes === 'object') {
        adminState.votes = saved.votes;
        syncManualInputsValues();
        renderAdminViews();
      }
    } catch {
      // ignore
    }
  }

  async function fetchLiveVotes(silent = false) {
    const target = getActiveAdminApi();

    if (!target.url) {
      reloadLocalVotes();
      if (!silent) {
        setAdminMsg(`Votos locales actualizados: ${adminState.totalVotes}. Para juntar votos de todos los celulares en Vercel, conecta Upstash Redis (ver CONFIGURACION-VOTACION.md).`);
      }
      return;
    }

    try {
      if (!silent) {
        setAdminMsg(target.type === 'vercel' ? 'Actualizando votos desde Vercel…' : 'Actualizando votos desde Google Sheets…');
      }
      const sep = target.url.includes('?') ? '&' : '?';
      const resp = await fetch(`${target.url}${sep}action=results&round=2026&_=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP error');
      const data = await resp.json();

      if (target.type === 'vercel' && data && data.backend === 'unconfigured') {
        adminState.serverBackend = 'local';
        reloadLocalVotes();
        updateQrPreview();
        const msg = data.message
          ? `⚠️ ${data.message}`
          : `Modo prueba local (${adminState.totalVotes} votos en este navegador). En Vercel → Storage agrega Upstash Redis gratis para recibir votos de todos los celulares.`;
        setAdminMsg(msg);
        return;
      }

      if (data && (data.backend === 'redis' || data.backend === 'sheets')) {
        adminState.serverBackend = data.backend;
      } else if (target.type === 'sheets') {
        adminState.serverBackend = 'sheets';
      }

      const counts = data && data.counts ? data.counts : {};
      adminState.votes = {};
      for (const [k, v] of Object.entries(counts)) {
        adminState.votes[String(k).toUpperCase()] = Math.max(0, Number(v) || 0);
      }
      updateQrPreview();
      syncManualInputsValues();
      renderAdminViews();
      saveAdminState();
      if (!silent) {
        setAdminMsg(`✅ Votos actualizados en vivo: ${adminState.totalVotes} recibidos.`);
      }
    } catch {
      if (target.type === 'vercel') {
        adminState.serverBackend = 'local';
        reloadLocalVotes();
        updateQrPreview();
        if (!silent) {
          setAdminMsg(`No se pudo conectar con /api/votes. Verifica que el proyecto se haya redeployado en Vercel y que api/votes.js esté en la raíz. (${adminState.totalVotes} votos locales)`);
        }
      } else if (!silent) {
        setAdminMsg('No se pudo conectar con Google Apps Script. Revisa la URL y los permisos de acceso.');
      }
    }
  }

  function updateAutoRefresh() {
    if (adminState.autoRefreshTimer) {
      clearInterval(adminState.autoRefreshTimer);
      adminState.autoRefreshTimer = null;
    }
    if ($('chkAutoRefresh').checked && getActiveAdminApi().url) {
      adminState.autoRefreshTimer = setInterval(() => {
        if (adminState.serverBackend === 'redis' || adminState.serverBackend === 'sheets') {
          fetchLiveVotes(true);
        }
      }, 5000);
    }
  }

  function triggerAdminImpact() {
    const overlay = $('adminRevealOverlay');
    const flash = $('adminFlash');
    const wave = $('adminShockwave');
    overlay.classList.remove('impact');
    flash.classList.remove('boom');
    wave.classList.remove('boom');
    void overlay.offsetWidth;
    overlay.classList.add('impact');
    flash.classList.add('boom');
    wave.classList.add('boom');
  }

  async function revealAdminWinner() {
    if (state.busy) return;
    const ranked = getSortedRanking();
    const total = ranked.reduce((sum, r) => sum + r.votes, 0);
    if (total <= 0) {
      setAdminMsg('Aún no hay votos registrados. Actualiza desde Google Sheets, ingresa votos o usa "Probar con ejemplo".');
      return;
    }

    ensureAudio();
    setBusy(true);
    const overlay = $('adminRevealOverlay');
    const cd = $('adminCountdown');
    const cdNum = $('adminCountNum');
    const cdLabel = $('adminCountLabel');
    const suspense = $('adminSuspense');
    const podium = $('podiumReveal');
    const actions = $('adminRevealActions');

    overlay.classList.remove('tension', 'celebrating', 'impact');
    $('podium1').hidden = true;
    $('podium2').hidden = true;
    $('podium3').hidden = true;
    podium.hidden = true;
    actions.hidden = true;
    suspense.hidden = true;
    cd.hidden = false;
    overlay.hidden = false;

    if (state.countdown) {
      cdLabel.textContent = '¡Premiación al Mejor Administrador!';
      for (const s of [{ n: 3, t: '3' }, { n: 2, t: '2' }, { n: 1, t: '1' }, { n: 0, t: '¡YA!' }]) {
        cdNum.textContent = s.t;
        cdNum.classList.remove('pop');
        void cdNum.offsetWidth;
        cdNum.classList.add('pop');
        playCountdownBeat(s.n);
        await wait(s.n === 0 ? 400 : 560);
      }
    }

    cd.hidden = true;
    podium.hidden = false;
    suspense.hidden = false;
    overlay.classList.add('tension');
    startDrumroll();

    const fillSlot = (idx, item) => {
      const rank = idx + 1;
      $(`podiumName${rank}`).textContent = item ? item.label : '—';
      $(`podiumVotes${rank}`).textContent = item ? `${item.votes} ${item.votes === 1 ? 'voto' : 'votos'}` : '0 votos';
    };

    // 3rd place
    if (ranked[2] && ranked[2].votes > 0) {
      suspense.textContent = '🥁 En tercer lugar…';
      suspense.classList.add('hype');
      await wait(1200);
      fillSlot(2, ranked[2]);
      $('podium3').hidden = false;
      playWinChime();
      burstFromElement($('podium3'), 55);
      await wait(1350);
    }

    // 2nd place
    if (ranked[1] && ranked[1].votes > 0) {
      suspense.textContent = '🥁 En segundo lugar…';
      await wait(1250);
      fillSlot(1, ranked[1]);
      $('podium2').hidden = false;
      playWinChime();
      burstFromElement($('podium2'), 70);
      await wait(1550);
    }

    // 1st place grand finale
    suspense.textContent = '👑 ¡Y el Mejor Administrador es…! 👑';
    await wait(1450);
    stopDrumroll();

    overlay.classList.remove('tension');
    overlay.classList.add('celebrating');
    fillSlot(0, ranked[0]);
    $('podium1').hidden = false;
    triggerAdminImpact();
    playImpactBoom();
    playCoronationFanfare();
    grandCelebrationBurst();
    suspense.textContent = `🏆 ¡Felicitaciones ${ranked[0].label}! 🏆`;

    adminState.revealed = true;
    adminState.showResults = true;
    renderAdminViews();
    saveAdminState();
    actions.hidden = false;
    setBusy(false);
  }

  function downloadAdminCertificatePNG() {
    const ranked = getSortedRanking();
    const total = ranked.reduce((s, r) => s + r.votes, 0);
    if (!total || !ranked[0]) {
      setAdminMsg('No hay resultados todavía para generar la imagen.');
      return;
    }

    const W = 1200;
    const H = 675;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#18050b');
    bg.addColorStop(0.5, '#3b0e1c');
    bg.addColorStop(1, '#0d2a1c');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W / 2, 180, 20, W / 2, 220, 540);
    glow.addColorStop(0, 'rgba(245, 201, 98, 0.3)');
    glow.addColorStop(1, 'rgba(245, 201, 98, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = '#f5c962';
    ctx.lineWidth = 4;
    roundRect(ctx, 28, 28, W - 56, H - 56, 28);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 232, 163, 0.4)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, 42, 42, W - 84, H - 84, 22);
    ctx.stroke();

    const badge = ($('inputBadge').value.trim() || DEFAULT_BADGE).toUpperCase();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffe8a3';
    ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`✦  ${badge}  ✦`, W / 2, 102);

    ctx.fillStyle = '#f5c962';
    ctx.font = '700 48px Georgia, serif';
    ctx.fillText('Reconocimiento: Mejor Administrador', W / 2, 168);

    ctx.fillStyle = 'rgba(255, 244, 224, 0.09)';
    roundRect(ctx, 200, 210, 800, 220, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 201, 98, 0.85)';
    ctx.lineWidth = 3;
    roundRect(ctx, 200, 210, 800, 220, 26);
    ctx.stroke();

    ctx.font = '50px "Segoe UI Emoji", sans-serif';
    ctx.fillText('🏆', W / 2, 280);

    ctx.fillStyle = '#fff6e6';
    let fontSize = 52;
    ctx.font = `700 ${fontSize}px Georgia, serif`;
    while (ctx.measureText(ranked[0].label).width > 740 && fontSize > 26) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px Georgia, serif`;
    }
    ctx.fillText(ranked[0].label, W / 2, 348);

    ctx.fillStyle = '#ffe8a3';
    ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${ranked[0].votes} votos de ${total} totales`, W / 2, 396);

    // 2nd & 3rd summary
    ctx.fillStyle = '#e5cbbe';
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    const runners = [];
    if (ranked[1] && ranked[1].votes > 0) runners.push(`🥈 ${ranked[1].label} (${ranked[1].votes})`);
    if (ranked[2] && ranked[2].votes > 0) runners.push(`🥉 ${ranked[2].label} (${ranked[2].votes})`);
    if (runners.length) {
      ctx.fillText(runners.join('    ·    '), W / 2, 492);
    }

    ctx.fillStyle = '#dfc3b4';
    ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('¡Gracias por tu liderazgo, compromiso y apoyo durante todo el año!', W / 2, 558);

    ctx.fillStyle = 'rgba(245, 201, 98, 0.78)';
    ctx.font = '600 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(new Date().toLocaleDateString('es', { year: 'numeric', month: 'long', day: 'numeric' }), W / 2, 600);

    const a = document.createElement('a');
    a.download = 'mejor-administrador-navidad.png';
    a.href = canvas.toDataURL('image/png');
    a.click();
    setAdminMsg('🖼️ Imagen conmemorativa descargada.');
  }

  function exportAdminResultsTxt() {
    const ranked = getSortedRanking();
    const total = ranked.reduce((s, r) => s + r.votes, 0);
    const badge = $('inputBadge').value.trim() || DEFAULT_BADGE;
    const lines = [
      `${badge} — Resultados Mejor Administrador`,
      `Fecha: ${new Date().toLocaleString('es')}`,
      `Total de votos: ${total}`,
      '--------------------------------------------------',
      ...ranked.map((r, i) => `${i + 1}. ${r.label} — ${r.votes} votos (${total ? Math.round((r.votes / total) * 100) : 0}%)`)
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resultados-mejor-administrador.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setAdminMsg('⬇️ Resultados exportados correctamente.');
  }

  function initAdminModule() {
    loadAdminState();
    $('inputVoteUrl').value = adminState.voteUrl;
    $('inputAdminApi').value = adminState.apiUrl;
    $('adminListEditor').value = adminState.candidates.map((c) => `${c.code} ${c.name}`).join('\n');

    $('tabBtnRaffle').addEventListener('click', () => switchTab('raffle'));
    $('tabBtnAdmin').addEventListener('click', () => switchTab('admin'));

    $('inputVoteUrl').addEventListener('input', () => {
      adminState.voteUrl = $('inputVoteUrl').value.trim();
      adminState.customQrData = '';
      updateQrPreview();
      saveAdminState();
    });

    $('inputAdminApi').addEventListener('input', () => {
      adminState.apiUrl = $('inputAdminApi').value.trim();
      updateQrPreview();
      updateAutoRefresh();
      saveAdminState();
    });

    $('inputBadge').addEventListener('input', updateQrPreview);

    $('inputCustomQr').addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        adminState.customQrData = String(reader.result || '');
        updateQrPreview();
        saveAdminState();
        setAdminMsg('🖼️ Imagen de QR personalizada cargada.');
      };
      reader.readAsDataURL(file);
      ev.target.value = '';
    });

    const copyVoteLink = async () => {
      const url = getComputedVoteUrl();
      if (!url) {
        setAdminMsg('Primero ingresa un enlace público para poder copiarlo.');
        return;
      }
      try {
        await navigator.clipboard.writeText(url);
        setAdminMsg('✅ Enlace de votación copiado.');
      } catch {
        setAdminMsg(`Enlace: ${url}`);
      }
    };

    $('btnCopyVoteUrl').addEventListener('click', copyVoteLink);
    $('btnQrModalCopy').addEventListener('click', copyVoteLink);

    $('btnQrFullscreen').addEventListener('click', () => {
      if (!getComputedVoteUrl() && !adminState.customQrData) {
        setAdminMsg('Agrega primero el enlace de votación o sube una imagen de QR.');
        return;
      }
      updateQrPreview();
      $('qrModal').hidden = false;
    });
    $('btnCloseQrModal').addEventListener('click', () => { $('qrModal').hidden = true; });
    $('btnQrModalClose').addEventListener('click', () => { $('qrModal').hidden = true; });
    $('qrModal').addEventListener('click', (ev) => {
      if (ev.target === $('qrModal')) $('qrModal').hidden = true;
    });

    $('btnRefreshVotes').addEventListener('click', () => fetchLiveVotes(false));
    $('chkAutoRefresh').addEventListener('change', updateAutoRefresh);

    $('btnToggleResults').addEventListener('click', () => {
      adminState.showResults = !adminState.showResults;
      renderAdminViews();
      saveAdminState();
    });

    $('btnAdminReveal').addEventListener('click', revealAdminWinner);
    $('btnRevealClose').addEventListener('click', () => {
      stopDrumroll();
      $('adminRevealOverlay').hidden = true;
    });
    $('btnRevealDownload').addEventListener('click', downloadAdminCertificatePNG);
    $('btnAdminDownload').addEventListener('click', downloadAdminCertificatePNG);
    $('btnAdminExport').addEventListener('click', exportAdminResultsTxt);

    $('btnAdminDemo').addEventListener('click', () => {
      if (adminState.serverBackend === 'redis' || adminState.serverBackend === 'sheets') {
        $('chkAutoRefresh').checked = false;
        updateAutoRefresh();
      }
      adminState.votes = {};
      adminState.candidates.forEach((c) => { adminState.votes[c.code] = 0; });
      const sampleTotal = 48;
      for (let i = 0; i < sampleTotal; i++) {
        const pick = adminState.candidates[rnd(adminState.candidates.length)];
        adminState.votes[pick.code] = (adminState.votes[pick.code] || 0) + 1;
      }
      adminState.revealed = false;
      syncManualInputsValues();
      renderAdminViews();
      saveAdminState();
      setAdminMsg('🧪 Se cargaron 48 votos de prueba (solo visuales; no alteran los votos reales). Pulsa "Actualizar votos" para volver al conteo real.');
    });

    $('btnAdminResetVotes').addEventListener('click', async () => {
      if (adminState.serverBackend === 'redis') {
        const ok = confirm('¿Seguro que quieres borrar TODOS los votos guardados en Vercel Redis para iniciar desde cero?');
        if (!ok) return;
        try {
          const resp = await fetch('/api/votes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reset', round: '2026' })
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || data.ok === false) {
            setAdminMsg(data.message || 'No se pudo reiniciar en el servidor.');
            return;
          }
        } catch {
          setAdminMsg('Error de conexión al reiniciar los votos.');
          return;
        }
      }
      adminState.votes = {};
      adminState.revealed = false;
      try { localStorage.removeItem('mejor_admin_votado_2026'); } catch {}
      renderManualInputs();
      renderAdminViews();
      saveAdminState();
      setAdminMsg('Conteo reiniciado a 0.');
    });

    $('btnApplyAdminList').addEventListener('click', () => {
      const lines = $('adminListEditor').value.split(/\r?\n/);
      const parsed = lines.map((l) => window.parseAdminLine(l)).filter(Boolean);
      if (!parsed.length) {
        setAdminMsg('La lista no puede quedar vacía.');
        return;
      }
      adminState.candidates = parsed;
      renderManualInputs();
      renderAdminViews();
      saveAdminState();
      setAdminMsg(`Lista actualizada con ${parsed.length} administradores.`);
    });

    switchTab(adminState.activeTab);
    updateQrPreview();
    renderManualInputs();
    renderAdminViews();

    // Sync local test votes instantaneously across tabs in the same browser
    window.addEventListener('storage', (ev) => {
      if (ev.key === ADMIN_STORAGE_KEY && adminState.serverBackend === 'local') {
        reloadLocalVotes();
        setAdminMsg(`✅ Nuevo voto recibido en prueba local (${adminState.totalVotes} votos).`);
      }
    });

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('mejor_admin_votes');
        ch.addEventListener('message', (ev) => {
          if (ev.data && ev.data.type === 'vote' && adminState.serverBackend === 'local') {
            reloadLocalVotes();
            setAdminMsg(`✅ Nuevo voto recibido en prueba local (${adminState.totalVotes} votos).`);
          }
        });
      } catch {
        // ignore
      }
    }

    // Auto-check Vercel /api/votes or Google Apps Script when hosted on http/https
    if (getActiveAdminApi().url) {
      fetchLiveVotes(true).finally(() => updateAutoRefresh());
    }
  }

  init();
})();
