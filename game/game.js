// Neon Reef Rush — an original neon underwater arcade game.
// Swim a glowing lanternfish through a coral reef: collect pearls, chain
// combos, dash through danger, dodge urchins and sharks, ride power-ups.
// Vanilla JS, single canvas, no libraries, no network, WebAudio synth only.
// Deterministic seeded RNG; ?shot=title|play|frenzy|over stages fixed scenes
// for screenshots (fixed seed + fixed staged ticks, world frozen after).

const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// ---------- seeded RNG (mulberry32) ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const params = new URLSearchParams(location.search);
const SEED = parseInt(params.get('seed') || '1337', 10) || 1337;
const SHOT = params.get('shot') || '';
let rng = mulberry32(SEED);
const rr = (a, b) => a + rng() * (b - a);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];

// ---------- audio (WebAudio synth, no files) ----------
let audioCtx = null, muted = false;
function audio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; } }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function tone(freq, dur, type, vol, slideTo) {
  if (muted) return;
  const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, ac.currentTime);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + dur);
  g.gain.setValueAtTime(vol || 0.12, ac.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(); o.stop(ac.currentTime + dur);
}
function noiseBurst(dur, vol) {
  if (muted) return;
  const ac = audio(); if (!ac) return;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource(); src.buffer = buf;
  const g = ac.createGain(); g.gain.value = vol || 0.15;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
  src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
}
const sfx = {
  pearl: (combo) => { tone(660 + combo * 60, 0.12, 'sine', 0.14, 990 + combo * 60); tone(1320, 0.08, 'triangle', 0.06); },
  dash: () => noiseBurst(0.18, 0.18),
  hit: () => { tone(160, 0.35, 'sawtooth', 0.2, 50); noiseBurst(0.25, 0.2); },
  power: () => { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, 0.14, 'triangle', 0.12), i * 70)); },
  wave: () => { [392, 523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'square', 0.07), i * 90)); },
  nearMiss: () => tone(1200, 0.1, 'sine', 0.1, 1800),
  over: () => { [440, 349, 262, 196].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.12), i * 160)); },
};

// ---------- state ----------
const G = {
  mode: 'title', // title | play | over
  t: 0, score: 0, best: 0, wave: 1, lives: 3,
  combo: 0, comboTimer: 0, chain: 0,
  shake: 0, flash: 0, frozen: false,
  pearlsCollected: 0, pearlsTarget: 8,
  dashCd: 0, dashTime: 0,
  magnet: 0, shield: false, frenzy: 0,
  msg: '', msgT: 0,
  player: null, pearls: [], urchins: [], sharks: [], powerups: [],
  parts: [], bubbles: [], popups: [], corals: [], rays: [],
};
try { G.best = parseInt(localStorage.getItem('neonReefBest') || '0', 10) || 0; } catch (e) { G.best = 0; }

function newPlayer(x, y) {
  return { x, y, vx: 0, vy: 0, r: 22, angle: 0, tilt: 0, invuln: 0, dashTrail: [], glow: 0 };
}
G.player = newPlayer(W / 2, H / 2);

// ---------- reef decoration (built from the seeded RNG) ----------
function buildReef() {
  G.corals = [];
  for (let i = 0; i < 26; i++) {
    const x = rr(0, W);
    G.corals.push({ x, base: H + rr(-6, 30), h: rr(50, 190), w: rr(14, 42), hue: pick(['#ff2e88', '#ff7a18', '#00e5ff', '#b967ff', '#ffd319', '#2ee6a8']), sway: rr(0, 6.28), swayAmp: rr(0.02, 0.07), branches: Math.floor(rr(2, 5)), layer: rng() < 0.45 ? 0 : 1 });
  }
  G.rays = [];
  for (let i = 0; i < 5; i++) G.rays.push({ x: rr(80, W - 80), w: rr(50, 130), a: rr(0.04, 0.09), drift: rr(-6, 6) });
  G.bubbles = [];
  for (let i = 0; i < 42; i++) G.bubbles.push({ x: rr(0, W), y: rr(0, H), r: rr(2, 7), sp: rr(12, 42), wob: rr(0, 6.28) });
}
buildReef();

// ---------- spawning ----------
const PEARL_COLORS = ['#ffffff', '#ffd319', '#7df9ff', '#ffb3e6'];
function spawnPearl() {
  const margin = 90;
  G.pearls.push({ x: rr(margin, W - margin), y: rr(90, H - 130), r: 13, hue: pick(PEARL_COLORS), ph: rr(0, 6.28), vx: rr(-14, 14), vy: rr(-8, 8), born: G.t });
}
function spawnUrchin() {
  const side = rng() < 0.5;
  G.urchins.push({ x: side ? rr(60, W * 0.4) : rr(W * 0.6, W - 60), y: rr(110, H - 150), r: rr(20, 28), ph: rr(0, 6.28), drift: rr(-10, 10), spikes: 12 });
}
function spawnShark() {
  const dir = rng() < 0.5 ? 1 : -1;
  G.sharks.push({ x: dir > 0 ? -140 : W + 140, y: rr(120, H - 180), dir, speed: rr(70, 110) + G.wave * 7, ph: rr(0, 6.28), nearMissed: false, size: rr(0.9, 1.15) });
}
function spawnPowerup() {
  const kinds = ['magnet', 'shield', 'frenzy'];
  G.powerups.push({ x: rr(120, W - 120), y: rr(120, H - 200), r: 18, kind: pick(kinds), ph: rr(0, 6.28) });
}
function startWave(n) {
  G.wave = n;
  G.pearls = []; G.urchins = []; G.sharks = []; G.powerups = [];
  G.pearlsTarget = 6 + n * 2;
  G.pearlsCollected = 0;
  const pearlCount = Math.min(4 + n, 9);
  for (let i = 0; i < pearlCount; i++) spawnPearl();
  const urchinCount = Math.min(1 + n, 6);
  for (let i = 0; i < urchinCount; i++) spawnUrchin();
  const sharkCount = Math.min(Math.floor((n + 1) / 2), 3);
  for (let i = 0; i < sharkCount; i++) spawnShark();
  if (n >= 2 && rng() < 0.8) spawnPowerup();
  G.msg = n === 1 ? 'WAVE 1 — COLLECT THE PEARLS!' : 'WAVE ' + n + ' — FASTER! MORE TEETH!';
  G.msgT = 2.4;
}
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rng() * 6.283, s = rr(speed * 0.3, speed);
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rr(0.3, 0.8), max: 0.8, color, r: rr(2, 5) });
  }
}
function popup(x, y, text, color, big) {
  G.popups.push({ x, y, text, color: color || '#fff', life: 1.1, big: !!big });
}
function addScore(base, x, y, label) {
  let mult = 1 + Math.min(Math.floor(G.chain / 4), 3); // x1..x4 combo
  if (G.frenzy > 0) mult *= 2;
  const pts = base * mult;
  G.score += pts;
  popup(x, y, '+' + pts + (label ? ' ' + label : ''), mult >= 2 ? '#ffd319' : '#ffffff', mult >= 2);
  return pts;
}

// ---------- input ----------
const keys = {};
let mouse = { x: W / 2, y: H / 2, active: false, down: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key.toLowerCase()] = true;
  audio();
  if (e.key === 'm' || e.key === 'M') { muted = !muted; }
  if (e.key === 'Enter' || e.key === ' ') {
    if (G.mode === 'title') startGame();
    else if (G.mode === 'over') startGame();
    else if (G.mode === 'play') tryDash();
  }
  if ((e.key === 'r' || e.key === 'R') && G.mode !== 'title') startGame();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); mouse.x = (e.clientX - r.left) * W / r.width; mouse.y = (e.clientY - r.top) * H / r.height; mouse.active = true; });
canvas.addEventListener('mousedown', (e) => { audio(); mouse.down = true; const r = canvas.getBoundingClientRect(); mouse.x = (e.clientX - r.left) * W / r.width; mouse.y = (e.clientY - r.top) * H / r.height; mouse.active = true; if (G.mode === 'title' || G.mode === 'over') startGame(); else tryDash(); });
addEventListener('mouseup', () => { mouse.down = false; });

function tryDash() {
  if (G.mode !== 'play' || G.dashCd > 0) return;
  G.dashTime = 0.22; G.dashCd = 2.5;
  sfx.dash();
  const p = G.player;
  const a = p.angle;
  p.vx += Math.cos(a) * 620; p.vy += Math.sin(a) * 620;
  burst(p.x, p.y, '#7df9ff', 12, 160);
}
function startGame() {
  rng = mulberry32((Date.now() % 100000) | 0);
  G.score = 0; G.lives = 3; G.combo = 0; G.chain = 0; G.comboTimer = 0;
  G.dashCd = 0; G.dashTime = 0; G.magnet = 0; G.shield = false; G.frenzy = 0;
  G.shake = 0; G.flash = 0; G.parts = []; G.popups = [];
  G.player = newPlayer(W / 2, H / 2);
  G.mode = 'play';
  startWave(1);
  statusEl.textContent = 'Playing Neon Reef Rush';
}
function loseLife(x, y) {
  const p = G.player;
  if (p.invuln > 0 || G.mode !== 'play') return;
  if (G.shield) {
    G.shield = false;
    p.invuln = 1.6;
    burst(x, y, '#7df9ff', 26, 260);
    popup(p.x, p.y - 40, 'SHIELD SAVED YOU!', '#7df9ff', true);
    sfx.hit();
    G.shake = 8;
    return;
  }
  G.lives--;
  G.chain = 0; G.combo = 0;
  G.shake = 16; G.flash = 0.55;
  burst(x, y, '#ff2e63', 34, 320);
  sfx.hit();
  p.invuln = 2.0;
  if (G.lives <= 0) {
    G.mode = 'over';
    if (G.score > G.best) { G.best = G.score; try { localStorage.setItem('neonReefBest', String(G.best)); } catch (e) {} }
    sfx.over();
    statusEl.textContent = 'Game over. Final score ' + G.score;
  } else {
    popup(p.x, p.y - 44, 'OUCH! ' + G.lives + (G.lives === 1 ? ' LIFE' : ' LIVES') + ' LEFT', '#ff5b7f', true);
  }
}

// ---------- update ----------
function update(dt) {
  G.t += dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 30);
  if (G.flash > 0) G.flash = Math.max(0, G.flash - dt * 1.8);
  if (G.msgT > 0) G.msgT -= dt;
  // bubbles always drift up
  for (const b of G.bubbles) {
    b.y -= b.sp * dt; b.x += Math.sin(G.t * 1.5 + b.wob) * 12 * dt;
    if (b.y < -10) { b.y = H + 10; b.x = rr(0, W); }
  }
  for (const pt of G.parts) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vx *= 0.96; pt.vy *= 0.96; pt.life -= dt; }
  G.parts = G.parts.filter((p) => p.life > 0);
  for (const p of G.popups) { p.y -= 34 * dt; p.life -= dt; }
  G.popups = G.popups.filter((p) => p.life > 0);

  if (G.mode === 'title') {
    // attract mode: the fish cruises in a lazy loop
    const p = G.player;
    const tx = W / 2 + Math.cos(G.t * 0.45) * 260, ty = H / 2 + Math.sin(G.t * 0.8) * 90 - 20;
    p.vx += (tx - p.x) * 1.4 * dt; p.vy += (ty - p.y) * 1.4 * dt;
    p.vx *= 0.94; p.vy *= 0.94;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.angle = Math.atan2(p.vy, p.vx);
    return;
  }
  if (G.mode !== 'play') return;

  const p = G.player;
  // timers
  if (G.dashCd > 0) G.dashCd -= dt;
  if (G.dashTime > 0) G.dashTime -= dt;
  if (G.magnet > 0) G.magnet -= dt;
  if (G.frenzy > 0) G.frenzy -= dt;
  if (p.invuln > 0) p.invuln -= dt;
  if (G.comboTimer > 0) { G.comboTimer -= dt; if (G.comboTimer <= 0) { G.chain = 0; G.combo = 0; } }

  // steering: keys, else chase the mouse
  let ax = 0, ay = 0;
  if (keys['arrowleft'] || keys['a']) ax -= 1;
  if (keys['arrowright'] || keys['d']) ax += 1;
  if (keys['arrowup'] || keys['w']) ay -= 1;
  if (keys['arrowdown'] || keys['s']) ay += 1;
  if (ax || ay) {
    const l = Math.hypot(ax, ay);
    p.vx += (ax / l) * 1500 * dt; p.vy += (ay / l) * 1500 * dt;
    mouse.active = false;
  } else if (mouse.active) {
    const dx = mouse.x - p.x, dy = mouse.y - p.y, d = Math.hypot(dx, dy);
    if (d > 12) { p.vx += (dx / d) * 1250 * dt; p.vy += (dy / d) * 1250 * dt; }
  }
  const speedCap = G.dashTime > 0 ? 900 : (G.frenzy > 0 ? 380 : 330);
  const sp = Math.hypot(p.vx, p.vy);
  if (sp > speedCap) { p.vx *= speedCap / sp; p.vy *= speedCap / sp; }
  p.vx *= 0.985; p.vy *= 0.985;
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.x = Math.max(30, Math.min(W - 30, p.x));
  p.y = Math.max(70, Math.min(H - 50, p.y));
  if (sp > 30) p.angle = Math.atan2(p.vy, p.vx);
  p.glow = G.dashTime > 0 ? 1 : Math.max(0, p.glow - dt * 3);
  p.dashTrail.unshift({ x: p.x, y: p.y, a: p.angle });
  if (p.dashTrail.length > 10) p.dashTrail.pop();

  // pearls: bob, drift, magnet pull, collect
  const spawnRate = G.frenzy > 0 ? 1.6 : 1;
  for (let i = G.pearls.length - 1; i >= 0; i--) {
    const q = G.pearls[i];
    q.ph += dt * 2;
    q.x += q.vx * dt; q.y += q.vy * dt + Math.sin(q.ph) * 14 * dt;
    if (q.x < 40 || q.x > W - 40) q.vx *= -1;
    if (q.y < 90 || q.y > H - 90) q.vy *= -1;
    if (G.magnet > 0) {
      const dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy);
      if (d < 280 && d > 1) { q.x += (dx / d) * 420 * dt; q.y += (dy / d) * 420 * dt; }
    }
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < p.r + q.r + 6) {
      G.pearls.splice(i, 1);
      G.chain++; G.combo = Math.min(Math.floor(G.chain / 4), 3); G.comboTimer = 2.5;
      G.pearlsCollected++;
      let bonus = 0;
      if (G.dashTime > 0) bonus = 5;
      addScore(10 + bonus, q.x, q.y, bonus ? 'DASH!' : '');
      burst(q.x, q.y, q.hue, 14, 190);
      sfx.pearl(G.combo);
      if (rng() < 0.12) spawnPowerup();
      if (G.pearlsCollected >= G.pearlsTarget) {
        const wb = 50 * G.wave;
        G.score += wb;
        popup(W / 2, H / 2 - 60, 'WAVE ' + G.wave + ' CLEAR!  +' + wb, '#ffd319', true);
        burst(p.x, p.y, '#ffd319', 40, 320);
        sfx.wave();
        startWave(G.wave + 1);
      } else if (G.pearls.length < 3 + Math.min(G.wave, 5)) {
        spawnPearl();
      }
    }
  }
  // keep a trickle of new pearls coming
  if (G.pearls.length < 2 && rng() < 0.02 * spawnRate) spawnPearl();

  // urchins: bob and drift
  for (const u of G.urchins) {
    u.ph += dt; u.x += u.drift * dt + Math.sin(u.ph) * 8 * dt; u.y += Math.cos(u.ph * 0.7) * 10 * dt;
    if (u.x < 30) u.x = 30; if (u.x > W - 30) u.x = W - 30;
    const d = Math.hypot(p.x - u.x, p.y - u.y);
    if (d < p.r + u.r - 4) loseLife(u.x, u.y);
  }
  // sharks: patrol, wrap, near-miss bonus while dashing
  for (const s of G.sharks) {
    s.x += s.dir * s.speed * dt;
    s.y += Math.sin(G.t * 1.4 + s.ph) * 26 * dt;
    if (s.dir > 0 && s.x > W + 160) { s.x = -160; s.y = rr(120, H - 180); s.nearMissed = false; }
    if (s.dir < 0 && s.x < -160) { s.x = W + 160; s.y = rr(120, H - 180); s.nearMissed = false; }
    const d = Math.hypot(p.x - s.x, p.y - s.y);
    if (d < p.r + 34 * s.size) { loseLife(s.x, s.y); }
    else if (G.dashTime > 0 && d < 110 && !s.nearMissed) {
      s.nearMissed = true;
      addScore(25, p.x, p.y - 30, 'NEAR MISS!');
      sfx.nearMiss();
    }
  }
  // power-ups: bob, collect
  for (let i = G.powerups.length - 1; i >= 0; i--) {
    const u = G.powerups[i];
    u.ph += dt * 2;
    const d = Math.hypot(p.x - u.x, p.y - u.y);
    if (d < p.r + u.r + 4) {
      G.powerups.splice(i, 1);
      if (u.kind === 'magnet') { G.magnet = 8; popup(p.x, p.y - 40, 'MAGNET! 8s', '#7df9ff', true); }
      if (u.kind === 'shield') { G.shield = true; popup(p.x, p.y - 40, 'SHIELD UP!', '#7df9ff', true); }
      if (u.kind === 'frenzy') { G.frenzy = 8; popup(p.x, p.y - 40, 'FRENZY! 2X POINTS!', '#ffd319', true); }
      burst(u.x, u.y, '#ffd319', 22, 240);
      sfx.power();
    }
  }
}

// ---------- drawing ----------
function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a3a5c'); g.addColorStop(0.45, '#082a4a'); g.addColorStop(1, '#06182e');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // god rays
  ctx.save(); ctx.globalAlpha = 1;
  for (const r of G.rays) {
    const x = r.x + Math.sin(G.t * 0.1) * r.drift;
    const lg = ctx.createLinearGradient(x, 0, x + r.w, 0);
    lg.addColorStop(0, 'rgba(125,249,255,0)'); lg.addColorStop(0.5, `rgba(125,249,255,${r.a})`); lg.addColorStop(1, 'rgba(125,249,255,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + r.w, 0); ctx.lineTo(x + r.w + 90, H); ctx.lineTo(x + 90, H); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // far reef silhouettes (parallax layer 0)
  ctx.fillStyle = 'rgba(10,42,74,0.9)';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H - 60 - Math.sin(x * 0.008 + 1.2) * 46 - Math.sin(x * 0.02) * 18);
  ctx.lineTo(W, H); ctx.closePath(); ctx.fill();
  // corals (layer 0 = darker, behind; layer 1 = bright, front)
  for (const layer of [0, 1]) {
    for (const c of G.corals) {
      if (c.layer !== layer) continue;
      const sway = Math.sin(G.t * 0.9 + c.sway) * c.swayAmp * c.h;
      drawCoral(c, sway, layer === 0 ? 'rgba(20,60,100,0.85)' : c.hue);
    }
  }
  // sandy floor glow
  const fg = ctx.createLinearGradient(0, H - 70, 0, H);
  fg.addColorStop(0, 'rgba(255,211,25,0)'); fg.addColorStop(1, 'rgba(255,211,25,0.10)');
  ctx.fillStyle = fg; ctx.fillRect(0, H - 70, W, 70);
  // bubbles
  for (const b of G.bubbles) {
    ctx.strokeStyle = 'rgba(180,240,255,0.45)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.3, 0, 6.283); ctx.fill();
  }
}
function drawCoral(c, sway, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = c.layer === 0 ? 0.9 : 1;
  for (let b = 0; b < c.branches; b++) {
    const bx = c.x + (b - (c.branches - 1) / 2) * c.w * 0.55;
    const tipX = bx + sway * (0.5 + b * 0.2);
    const tipY = c.base - c.h * (0.55 + b * 0.12);
    ctx.lineWidth = c.w * 0.34;
    ctx.beginPath(); ctx.moveTo(bx, c.base); ctx.quadraticCurveTo(bx + sway * 0.4, c.base - c.h * 0.5, tipX, tipY); ctx.stroke();
    ctx.beginPath(); ctx.arc(tipX, tipY, c.w * 0.3, 0, 6.283); ctx.fill();
  }
  ctx.restore();
}
function drawPearl(q) {
  const pulse = 1 + Math.sin(q.ph * 2) * 0.12;
  ctx.save();
  ctx.shadowColor = q.hue; ctx.shadowBlur = 22;
  ctx.fillStyle = q.hue;
  ctx.beginPath(); ctx.arc(q.x, q.y, q.r * pulse, 0, 6.283); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(q.x - 4, q.y - 4, q.r * 0.32, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(q.x, q.y, q.r * pulse + 6, 0, 6.283); ctx.stroke();
  ctx.restore();
}
function drawUrchin(u) {
  ctx.save();
  ctx.translate(u.x, u.y);
  ctx.strokeStyle = '#c9184a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  for (let i = 0; i < u.spikes; i++) {
    const a = (i / u.spikes) * 6.283 + Math.sin(u.ph) * 0.15;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * u.r * 0.5, Math.sin(a) * u.r * 0.5);
    ctx.lineTo(Math.cos(a) * (u.r + 9), Math.sin(a) * (u.r + 9)); ctx.stroke();
  }
  ctx.shadowColor = '#ff2e63'; ctx.shadowBlur = 14;
  ctx.fillStyle = '#5e0a24';
  ctx.beginPath(); ctx.arc(0, 0, u.r, 0, 6.283); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff5b7f';
  ctx.beginPath(); ctx.arc(-u.r * 0.3, -u.r * 0.3, u.r * 0.28, 0, 6.283); ctx.fill();
  ctx.restore();
}
function drawShark(s) {
  ctx.save();
  ctx.translate(s.x, s.y); ctx.scale(s.dir * s.size, s.size);
  ctx.rotate(Math.sin(G.t * 1.4 + s.ph) * 0.08);
  ctx.shadowColor = '#ff2e63'; ctx.shadowBlur = 16;
  ctx.fillStyle = '#8d99ae';
  ctx.beginPath();
  ctx.moveTo(-58, 0); ctx.quadraticCurveTo(-20, -26, 34, -12); ctx.quadraticCurveTo(58, -6, 62, 0);
  ctx.quadraticCurveTo(58, 4, 34, 10); ctx.quadraticCurveTo(-20, 24, -58, 0);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  // tail
  ctx.fillStyle = '#6c7a90';
  ctx.beginPath(); ctx.moveTo(-56, -2); ctx.lineTo(-82, -22); ctx.lineTo(-74, 0); ctx.lineTo(-82, 20); ctx.lineTo(-56, 4); ctx.closePath(); ctx.fill();
  // dorsal fin
  ctx.beginPath(); ctx.moveTo(-8, -14); ctx.lineTo(6, -34); ctx.lineTo(16, -12); ctx.closePath(); ctx.fill();
  // belly
  ctx.fillStyle = 'rgba(237,242,244,0.85)';
  ctx.beginPath(); ctx.moveTo(-40, 6); ctx.quadraticCurveTo(0, 18, 44, 4); ctx.quadraticCurveTo(0, 14, -40, 6); ctx.closePath(); ctx.fill();
  // eye + teeth
  ctx.fillStyle = '#ff2e63'; ctx.beginPath(); ctx.arc(38, -6, 4, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#fff';
  for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(30 + i * 6, 2); ctx.lineTo(33 + i * 6, 8); ctx.lineTo(36 + i * 6, 2); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}
function drawPowerup(u) {
  const bob = Math.sin(u.ph) * 4;
  const colors = { magnet: '#ff2e88', shield: '#7df9ff', frenzy: '#ffd319' };
  const labels = { magnet: 'M', shield: 'S', frenzy: '2X' };
  ctx.save();
  ctx.translate(u.x, u.y + bob);
  ctx.shadowColor = colors[u.kind]; ctx.shadowBlur = 20;
  ctx.fillStyle = 'rgba(6,24,46,0.9)';
  ctx.strokeStyle = colors[u.kind]; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(0, 0, u.r, 0, 6.283); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = colors[u.kind];
  ctx.font = 'bold 20px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(labels[u.kind], 0, 1);
  ctx.restore();
}
function drawPlayer() {
  const p = G.player;
  if (p.invuln > 0 && Math.floor(G.t * 12) % 2 === 0 && G.mode === 'play' && !SHOT) return; // blink while invulnerable (not in staged shots)
  ctx.save();
  ctx.translate(p.x, p.y);
  // dash trail
  for (let i = 0; i < p.dashTrail.length; i++) {
    const tr = p.dashTrail[i];
    ctx.globalAlpha = 0.25 * (1 - i / p.dashTrail.length);
    ctx.fillStyle = '#7df9ff';
    ctx.beginPath(); ctx.arc(tr.x - p.x, tr.y - p.y, p.r * 0.7 * (1 - i / 12), 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.rotate(p.angle);
  // glow halo
  const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 64);
  halo.addColorStop(0, G.frenzy > 0 ? 'rgba(255,211,25,0.55)' : 'rgba(125,249,255,0.5)');
  halo.addColorStop(1, 'rgba(125,249,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(0, 0, 64, 0, 6.283); ctx.fill();
  // tail (wiggling)
  const wag = Math.sin(G.t * 14) * 7;
  ctx.fillStyle = '#ff9f1c';
  ctx.beginPath(); ctx.moveTo(-16, 0); ctx.quadraticCurveTo(-34, -12 + wag, -44, -16 + wag); ctx.quadraticCurveTo(-32, 0, -44, 16 + wag); ctx.quadraticCurveTo(-34, 12 + wag, -16, 0); ctx.closePath(); ctx.fill();
  // body
  const bodyG = ctx.createLinearGradient(-26, -14, 26, 14);
  bodyG.addColorStop(0, '#00b4d8'); bodyG.addColorStop(0.6, '#48cae4'); bodyG.addColorStop(1, '#90e0ef');
  ctx.fillStyle = bodyG;
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 15, 0, 0, 6.283); ctx.fill();
  // belly stripes
  ctx.strokeStyle = 'rgba(0,119,182,0.7)'; ctx.lineWidth = 3;
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * 8, 0, 12, -0.9, 0.9); ctx.stroke(); }
  // dorsal fin
  ctx.fillStyle = '#ff7a18';
  ctx.beginPath(); ctx.moveTo(-6, -13); ctx.quadraticCurveTo(2, -26, 12, -12); ctx.closePath(); ctx.fill();
  // eye
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(14, -5, 5.5, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#06182e'; ctx.beginPath(); ctx.arc(15.5, -5, 2.8, 0, 6.283); ctx.fill();
  // lantern lure: stalk + glowing orb
  ctx.strokeStyle = '#ffd319'; ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(10, -12); ctx.quadraticCurveTo(22, -26, 34, -24); ctx.stroke();
  const orbPulse = 5 + Math.sin(G.t * 5) * 1.4;
  ctx.shadowColor = '#ffd319'; ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffe66d';
  ctx.beginPath(); ctx.arc(34, -24, orbPulse, 0, 6.283); ctx.fill();
  ctx.shadowBlur = 0;
  // shield ring
  if (G.shield) {
    ctx.strokeStyle = 'rgba(125,249,255,0.9)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 38 + Math.sin(G.t * 4) * 2, 0, 6.283); ctx.stroke();
  }
  ctx.restore();
}
function drawParticles() {
  for (const pt of G.parts) {
    ctx.globalAlpha = Math.max(0, pt.life / pt.max);
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 6.283); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const p of G.popups) {
    ctx.globalAlpha = Math.min(1, p.life);
    ctx.font = (p.big ? 'bold 30px' : 'bold 20px') + ' system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(6,24,46,0.9)';
    ctx.strokeText(p.text, p.x, p.y);
    ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y);
  }
  ctx.globalAlpha = 1;
}
function heart(x, y, s, filled) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s / 16, s / 16);
  ctx.fillStyle = filled ? '#ff2e63' : 'rgba(255,255,255,0.18)';
  ctx.shadowColor = filled ? '#ff2e63' : 'transparent'; ctx.shadowBlur = filled ? 12 : 0;
  ctx.beginPath();
  ctx.moveTo(0, 5); ctx.bezierCurveTo(-11, -4, -5, -13, 0, -6); ctx.bezierCurveTo(5, -13, 11, -4, 0, 5);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawHUD() {
  // top bar backing
  const bg = ctx.createLinearGradient(0, 0, 0, 64);
  bg.addColorStop(0, 'rgba(4,16,32,0.72)'); bg.addColorStop(1, 'rgba(4,16,32,0)');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, 64);
  // lives top-left
  for (let i = 0; i < 3; i++) heart(36 + i * 40, 32, 20, i < G.lives);
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText('LIVES', 130, 33);
  // score top-centre
  ctx.textAlign = 'center';
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = '#7df9ff';
  ctx.fillText('SCORE', W / 2, 18);
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(6,24,46,0.9)';
  ctx.strokeText(String(G.score), W / 2, 44);
  ctx.fillStyle = '#ffffff'; ctx.fillText(String(G.score), W / 2, 44);
  // combo meter under the score
  const mult = 1 + Math.min(Math.floor(G.chain / 4), 3);
  if (G.chain > 0) {
    const label = 'COMBO x' + mult + (G.frenzy > 0 ? '  ·  FRENZY 2X!' : '');
    ctx.font = 'bold 17px system-ui, sans-serif';
    ctx.fillStyle = G.frenzy > 0 ? '#ffd319' : '#ffb3e6';
    ctx.fillText(label, W / 2, 76);
    const w = 130, frac = Math.max(0, G.comboTimer / 2.5);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(W / 2 - w / 2, 86, w, 6);
    ctx.fillStyle = G.frenzy > 0 ? '#ffd319' : '#ff2e88';
    ctx.fillRect(W / 2 - w / 2, 86, w * frac, 6);
  }
  // wave top-right — one big high-contrast pill, readable at thumbnail scale
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 36px system-ui, sans-serif';
  const waveText = 'WAVE ' + G.wave;
  const tw = ctx.measureText(waveText).width;
  const pw = tw + 46, ph = 58, px = W - 24 - pw, pillY = 10;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(px, pillY, pw, ph, 16);
  else ctx.rect(px, pillY, pw, ph);
  ctx.fillStyle = 'rgba(4,16,32,0.88)';
  ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = '#00e5ff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(waveText, px + 23, pillY + ph / 2 + 2);
  ctx.textAlign = 'right';
  ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(G.pearlsCollected + '/' + G.pearlsTarget + ' pearls', W - 24, pillY + ph + 20);
  // dash cooldown bar (bottom centre) + power-up timers — play only
  if (G.mode !== 'play') return;
  const bw = 220, bx = W / 2 - bw / 2, by = H - 30;
  ctx.fillStyle = 'rgba(4,16,32,0.55)';
  ctx.fillRect(bx - 74, by - 28, bw + 148, 42);
  ctx.textAlign = 'center';
  ctx.font = 'bold 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.fillText('DASH  [SPACE / CLICK]', W / 2, by - 10);
  ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.fillRect(bx, by, bw, 8);
  const dashFrac = G.dashCd > 0 ? 1 - G.dashCd / 2.5 : 1;
  ctx.fillStyle = dashFrac >= 1 ? '#00e5ff' : '#ff7a18';
  ctx.fillRect(bx, by, bw * dashFrac, 8);
  let py = H - 62;
  if (G.magnet > 0) { ctx.fillStyle = '#7df9ff'; ctx.fillText('🧲 MAGNET ' + G.magnet.toFixed(0) + 's', W / 2, py); py -= 18; }
  if (G.frenzy > 0) { ctx.fillStyle = '#ffd319'; ctx.fillText('★ FRENZY ' + G.frenzy.toFixed(0) + 's — 2X POINTS!', W / 2, py); py -= 18; }
  if (G.shield) { ctx.fillStyle = '#7df9ff'; ctx.fillText('◉ SHIELD READY', W / 2, py); }
  // wave banner
  if (G.msgT > 0 && G.mode === 'play') {
    ctx.globalAlpha = Math.min(1, G.msgT);
    ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(6,24,46,0.9)';
    ctx.strokeText(G.msg, W / 2, 150);
    ctx.fillStyle = '#ffd319'; ctx.fillText(G.msg, W / 2, 150);
    ctx.globalAlpha = 1;
  }
  // frenzy gold wash
  if (G.frenzy > 0) {
    ctx.fillStyle = 'rgba(255,211,25,0.06)';
    ctx.fillRect(0, 0, W, H);
  }
}
function drawTitle() {
  ctx.save();
  ctx.fillStyle = 'rgba(4,16,32,0.45)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  // title with neon glow
  ctx.shadowColor = '#00e5ff'; ctx.shadowBlur = 34;
  ctx.font = 'bold 84px system-ui, sans-serif';
  ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(6,24,46,0.95)';
  ctx.strokeText('NEON REEF', W / 2, 190);
  ctx.fillStyle = '#7df9ff'; ctx.fillText('NEON REEF', W / 2, 190);
  ctx.shadowColor = '#ff2e88'; ctx.shadowBlur = 34;
  ctx.strokeText('RUSH', W / 2, 278);
  ctx.fillStyle = '#ff5db1'; ctx.fillText('RUSH', W / 2, 278);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 24px system-ui, sans-serif'; ctx.fillStyle = '#ffe66d';
  ctx.fillText('◆  COLLECT PEARLS · DODGE URCHINS & SHARKS  ◆', W / 2, 336);
  ctx.font = '20px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText('WASD / arrows or mouse to swim  ·  SPACE / click to DASH', W / 2, 386);
  ctx.fillText('Dash through pearls for +5  ·  near-miss a shark for +25', W / 2, 416);
  ctx.fillText('Magnet · Shield · Frenzy power-ups  ·  M to mute', W / 2, 446);
  const blink = Math.floor(G.t * 2) % 2 === 0;
  if (blink) {
    ctx.font = 'bold 30px system-ui, sans-serif'; ctx.fillStyle = '#ffd319';
    ctx.fillText('— PRESS ENTER OR CLICK TO PLAY —', W / 2, 520);
  }
  ctx.font = '18px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.65)';
  if (G.best > 0) ctx.fillText('BEST SCORE: ' + G.best, W / 2, 566);
  ctx.restore();
}
function drawOver() {
  ctx.save();
  ctx.fillStyle = 'rgba(4,10,24,0.62)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = '#ff2e63'; ctx.shadowBlur = 30;
  ctx.font = 'bold 76px system-ui, sans-serif';
  ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(6,24,46,0.95)';
  ctx.strokeText('GAME OVER', W / 2, 220);
  ctx.fillStyle = '#ff5b7f'; ctx.fillText('GAME OVER', W / 2, 220);
  ctx.shadowBlur = 0;
  ctx.font = 'bold 20px system-ui, sans-serif'; ctx.fillStyle = '#7df9ff';
  ctx.fillText('FINAL SCORE', W / 2, 300);
  ctx.font = 'bold 72px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
  ctx.fillText(String(G.score), W / 2, 372);
  ctx.font = 'bold 24px system-ui, sans-serif'; ctx.fillStyle = '#ffe66d';
  ctx.fillText('WAVE ' + G.wave + '  ·  BEST ' + Math.max(G.best, G.score), W / 2, 432);
  if (G.score >= G.best && G.score > 0) {
    ctx.fillStyle = '#ffd319'; ctx.fillText('★ NEW BEST SCORE! ★', W / 2, 472);
  }
  const blink = Math.floor(G.t * 2) % 2 === 0;
  if (blink) {
    ctx.font = 'bold 28px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
    ctx.fillText('PRESS R TO PLAY AGAIN', W / 2, 540);
  }
  ctx.restore();
}
function render() {
  ctx.save();
  if (G.shake > 0) ctx.translate(rr(-G.shake, G.shake) * 0.5, rr(-G.shake, G.shake) * 0.5);
  drawBackground();
  for (const q of G.pearls) drawPearl(q);
  for (const u of G.powerups) drawPowerup(u);
  for (const u of G.urchins) drawUrchin(u);
  for (const s of G.sharks) drawShark(s);
  drawPlayer();
  drawParticles();
  if (G.mode === 'title') { drawTitle(); drawHUD(); }
  else drawHUD();
  if (G.mode === 'over') drawOver();
  ctx.restore();
  if (G.flash > 0) {
    ctx.fillStyle = `rgba(255,46,99,${G.flash * 0.5})`;
    ctx.fillRect(0, 0, W, H);
  }
  // vignette
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(2,8,20,0.5)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

// ---------- staged screenshot scenes ----------
// Staged-only density: extra entities for busy action shots. Live gameplay
// spawn rates (startWave) are untouched — densify() runs only in ?shot=.
function stageShark(x, y, dir, size) {
  G.sharks.push({ x, y, dir, speed: rr(70, 110) + G.wave * 7, ph: rr(0, 6.28), nearMissed: false, size: size || 1 });
}
function densify(nPearls, nUrchins, sharks, nPowerups, nBubbles) {
  for (let i = 0; i < nPearls; i++) spawnPearl();
  for (let i = 0; i < nUrchins; i++) spawnUrchin();
  for (const s of sharks) stageShark(s[0], s[1], s[2] || 1, s[3]);
  for (let i = 0; i < nPowerups; i++) spawnPowerup();
  for (let i = 0; i < nBubbles; i++) G.bubbles.push({ x: rr(0, W), y: rr(0, H), r: rr(2, 7), sp: rr(12, 42), wob: rr(0, 6.28) });
}
function stageShot(name) {
  rng = mulberry32(SEED);
  buildReef();
  G.parts = []; G.popups = []; G.t = 0;
  G.magnet = 0; G.shield = false; G.frenzy = 0; G.flash = 0; G.shake = 0;
  if (name === 'title') {
    G.mode = 'title'; G.score = 0; G.wave = 1; G.lives = 3; G.best = 3120;
    G.player = newPlayer(W / 2, H / 2 + 40);
    for (let i = 0; i < 7; i++) spawnPearl();
    G.pearls.forEach((q, i) => { q.x = 180 + i * 150; q.y = 480 + (i % 2) * 60; });
    for (let i = 0; i < 90; i++) update(1 / 60);
  } else if (name === 'play') {
    G.mode = 'play'; G.score = 530; G.wave = 2; G.lives = 3; G.best = 3120;
    G.chain = 4; G.combo = 1; G.comboTimer = 2.0;
    G.player = newPlayer(W / 2 - 60, H / 2);
    mouse.x = W / 2 + 120; mouse.y = H / 2 - 60; mouse.active = true;
    startWave(2); G.score = 530; G.wave = 2; G.msgT = 0;
    G.pearlsCollected = 3;
    // dense staged action: ~3x the live wave-2 counts, player kept safe
    densify(12, 4, [[200, 210, 1, 1], [1060, 490, -1, 1.05]], 1, 30);
    G.player.invuln = 999;
    for (let i = 0; i < 120; i++) update(1 / 60);
    G.player.invuln = 0; G.score = 530; G.wave = 2; G.lives = 3; G.chain = 4; G.combo = 1; G.comboTimer = 2.0; G.frenzy = 0; G.magnet = 0; G.shield = false;
    burst(300, 300, '#ffd319', 16, 200); burst(980, 240, '#7df9ff', 16, 200); burst(640, 520, '#ff2e88', 16, 200);
  } else if (name === 'frenzy') {
    G.mode = 'play'; G.score = 2870; G.wave = 5; G.lives = 2; G.best = 3120;
    G.chain = 12; G.combo = 3; G.comboTimer = 2.2; G.frenzy = 6.2;
    G.player = newPlayer(W / 2 - 40, H / 2 + 30);
    mouse.x = W / 2 + 160; mouse.y = H / 2 - 80; mouse.active = true;
    startWave(5); G.score = 2870; G.wave = 5; G.msgT = 0; G.frenzy = 6.2;
    G.pearlsCollected = 7;
    // dense staged action: ~3x the live wave-5 counts, player kept safe
    densify(14, 4, [[180, 180, 1, 1.1], [1100, 520, -1, 0.95]], 2, 30);
    G.player.invuln = 999;
    for (let i = 0; i < 120; i++) update(1 / 60);
    G.player.invuln = 0; G.frenzy = 6.2; G.score = 2870; G.lives = 2; G.chain = 12; G.combo = 3; G.comboTimer = 2.2;
    burst(260, 260, '#ffd319', 18, 220); burst(1020, 220, '#7df9ff', 18, 220); burst(620, 540, '#ff2e88', 18, 220);
  } else if (name === 'over') {
    G.mode = 'over'; G.score = 1980; G.wave = 4; G.lives = 0; G.best = 3120; G.pearlsTarget = 14; G.pearlsCollected = 9;
    G.player = newPlayer(W / 2, H / 2 + 120);
    for (let i = 0; i < 5; i++) spawnPearl();
    for (let i = 0; i < 60; i++) update(1 / 60);
    G.score = 1980; G.wave = 4; G.lives = 0; G.best = 3120;
  }
  G.frozen = true;
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!G.frozen) update(dt);
  render();
  requestAnimationFrame(frame);
}
if (SHOT) { stageShot(SHOT); render(); }
requestAnimationFrame(frame);
