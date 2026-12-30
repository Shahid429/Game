'use strict';
{
/* ---------- The fight, in seconds of footage ----------
   run : footage only advances while Run is held.
         With `limit`, standing still that long (in real seconds) is a miss.
   cue : footage slows between `at` and `by`; the player must act in that window.
         `back` is where the film rewinds to after a miss.
         `skip` fast-forwards past the prompt that is baked into the footage. */
const BEATS = [
  {run:1, from:0,     to:2.9,   say:'Hold to walk'},
  {at:3.05,  by:3.42,  act:'strike', back:2.6,  say:'Draw your sword'},
  {at:7.7,   by:8.15,  act:'dodge',  back:7.0,  say:'Dodge'},
  {at:9.3,   by:9.55,  act:'strike', back:9.0,  say:'Strike'},
  {at:9.98,  by:10.16, act:'strike', back:9.75, say:'Strike'},
  {at:10.62, by:10.86, act:'strike', back:10.4, say:'Strike'},
  {at:11.14, by:11.44, act:'strike', back:10.95,say:'Hold to charge', hold:.6},
  {at:12.68, by:12.95, act:'jump',   back:12.3, say:'Jump'},
  {run:1, from:13.9,  to:14.9,  limit:2.5, back:13.8, say:'Run'},
  {at:15.0,  by:15.22, act:'jump',   back:14.5, say:'Jump'},
  {run:1, from:15.5,  to:17.2,  limit:2.5, back:15.4, say:'Run'},
  {at:17.38, by:17.62, act:'jump',   back:16.9, say:'Jump'},
  {at:18.0,  by:19.1,  act:'dodge',  back:17.7, say:'Slide under', skip:19.2},
  {at:19.62, by:19.86, act:'strike', back:19.4, say:'Counter'},
  {at:20.68, by:20.94, act:'dodge',  back:20.4, say:'Dodge'},
  {run:1, from:21.85, to:22.3,  limit:2.5, back:21.7, say:'Run'},
  {at:22.42, by:22.64, act:'strike', back:22.1, say:'Strike'},
  {at:23.0,  by:23.18, act:'strike', back:22.85,say:'Strike'},
  {at:24.08, by:24.38, act:'strike', back:23.8, say:'Strike'},
  {run:1, from:25.5,  to:27.2,  limit:2.5, back:25.3, say:'Run'},
  {at:27.32, by:27.6,  act:'jump',   back:26.9, say:'Leap'},
  {at:28.1,  by:29.15, act:'strike', back:27.7, say:'Finish it', skip:29.25},
];
const CUES = BEATS.filter(b => !b.run).length;
/* Boss health left after each blow lands in the footage. */
const BLOWS = [[9.65,.96],[10.2,.92],[10.95,.86],[11.65,.72],[20.05,.62],[22.7,.58],[23.3,.54],[24.45,.42],[29.65,0]];
const SHAKES = [[8.6,16],[9.65,5],[10.2,5],[10.95,5],[11.65,14],[14.5,8],[20.05,8],[21.1,14],[22.7,5],[23.3,5],[24.45,8],[29.65,18],[31.6,10]];
/* What each impact throws off: [time, x, y, kind, amount]. */
const IMPACTS = [[8.62,660,560,'fist',1],[9.65,540,400,'volt',1],[10.2,510,430,'volt',1],[10.95,555,440,'volt',1],[11.65,610,420,'volt',2],
  [14.5,1120,260,'rock',1],[20.05,860,330,'volt',1.5],[21.1,560,480,'fist',1],[22.7,590,430,'volt',1],[23.3,620,450,'volt',1],
  [24.45,690,500,'volt',1.5],[29.65,720,260,'volt',3],[31.6,640,340,'volt',2]];
const STORM_IN = 1.6, STORM_OUT = 33;
const BOSS_IN = 4.75, BOSS_OUT = 31.1;
const LEVEL = {normal:{window:1.15, hurt:18}, hard:{window:.68, hurt:30}};
const PERFECT = .6;   // press in the last 40% of the ring for a Perfect
const KEYS = {KeyW:'run',ArrowUp:'run',Space:'jump',KeyI:'jump',KeyK:'dodge',KeyO:'dodge',ShiftLeft:'dodge',KeyJ:'strike',KeyX:'strike',Enter:'strike'};
const KEYCAP = {run:'W', jump:'Space', dodge:'K', strike:'J'};
const PADMAP = {0:'strike',1:'dodge',3:'jump',12:'run'};

const $ = id => document.getElementById(id);
const film = $('film'), cv = $('hud'), g = cv.getContext('2d'), stage = $('stage');
const post = new Film($('post'), film), sparks = new Sparks();
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const touch = matchMedia('(pointer: coarse)');
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const held = {run:false, jump:false, dodge:false, strike:false};

let s = fresh('normal'), usingPad = false, lastFrame = 0;

function fresh(level) {
  return {mode:'title', level, i:0, cue:null, hp:100, hpLag:100, st:100, boss:1, bossLag:1, idle:0,
          perfect:0, good:0, miss:0, deaths:0, prev:0, clock:0, shake:0, flash:0, hurtLeft:0,
          note:null, boost:0, time:0, punch:0, glare:0, x:640, y:360, wash:0};
}

/* ---------- Sound effects (the film carries its own soundtrack) ---------- */
let ac = null, muted = false;
function tone(freq, to, dur, type, vol) {
  if (!ac || muted) return;
  const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(v).connect(ac.destination); o.start(t); o.stop(t + dur);
}
const sfx = {
  cue:  () => tone(520, 540, .09, 'sine', .12),
  good: () => tone(660, 990, .16, 'triangle', .18),
  perfect: () => { tone(880, 1320, .2, 'triangle', .18); tone(1320, 1980, .3, 'sine', .1); },
  miss: () => { tone(150, 38, .55, 'sawtooth', .22); tone(70, 30, .7, 'sine', .4); },
};

/* ---------- Film speed ---------- */
function rate(r) {
  r = r <= 0 ? 0 : clamp(r, .0625, 4);
  if (Math.abs(film.playbackRate - r) > .001) film.playbackRate = r;
}
function play() { const p = film.play(); if (p) p.catch(() => { if (s.mode === 'play') pause(); }); }

/* ---------- Flow ---------- */
function show(id) { for (const n of ['title','paused','over','won']) $(n).hidden = n !== id; $('tools').hidden = $('pad').hidden = !!id; }
function begin(level) {
  sparks.clear();
  s = fresh(level); s.mode = 'play';
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch { ac = null; }
  show(null); focusOff(); film.currentTime = 0; rate(0); play();
}
function focusOff() { if (document.activeElement) document.activeElement.blur(); }
function pause() {
  if (s.mode !== 'play' && s.mode !== 'hurt') return;
  s.resume = s.mode; s.mode = 'paused'; film.pause(); show('paused'); $('resume').focus();
}
function resume() { s.mode = s.resume; show(null); focusOff(); play(); }
function quit() { s = fresh(s.level); film.pause(); show('title'); $('start').focus(); }

function say(text, color) { s.note = {text, color, t:0}; $('live').textContent = text; }

function openCue(b) {
  const win = LEVEL[s.level].window * (s.st < 15 ? .7 : 1);
  s.cue = {b, t:0, win, charge:0, total:win + (b.hold || 0)};
  // spread the remaining footage over the whole reaction window
  rate((b.by - film.currentTime) / s.cue.total);
  sfx.cue();
}
function hit(b, perfect) {
  s.cue = null; s.i++;
  perfect ? s.perfect++ : s.good++;
  if (perfect) s.hp = Math.min(100, s.hp + 4);
  s.st = Math.max(0, s.st - 12);
  s.boost = b.skip || 0;
  sparks.ring(1000, 280, perfect ? '255 205 95' : '225 235 245', perfect ? 210 : 130);
  if (perfect) sparks.burst(1000, 280, 'gold', 34);
  say(perfect ? 'Perfect' : 'Good', perfect ? '#f3cf74' : '#f1eee6');
  perfect ? sfx.perfect() : sfx.good();
}
function miss(b, why) {
  s.cue = null; s.miss++; s.idle = 0; s.boost = 0;
  s.hp = Math.max(0, s.hp - LEVEL[s.level].hurt);
  s.mode = 'hurt'; s.hurtLeft = .75; s.flash = 1; s.shake = 22;
  rate(0); say(why, '#ff7a66'); sfx.miss(); rumble(300);
}
function rewind() {
  const b = BEATS[s.i];
  if (s.hp <= 0) {
    s.mode = 'over'; s.note = null; s.deaths++; film.pause();
    $('overtext').textContent = `The Colossus has ${Math.round(s.boss * 100)}% of its health left. Rise again to continue from here with full health.`;
    show('over'); $('retry').focus(); return;
  }
  s.mode = 'play'; film.currentTime = b.back; s.prev = b.back; rate(1);
}
function retry() { s.hp = 100; s.st = 100; show(null); focusOff(); rewind(); play(); }
function win() {
  s.mode = 'won'; film.pause();
  const share = s.perfect / CUES;
  const rank = s.deaths ? 'C' : !s.miss && share >= .7 ? 'S' : s.miss <= 2 ? 'A' : 'B';
  $('rank').textContent = {S:'Rank S. Flawless, and nearly every blow perfect.', A:'Rank A. The city will remember this.',
    B:'Rank B. You bled for it, but it fell.', C:'Rank C. The sea took you, and you came back.'}[rank];
  const rows = [['Perfect', `${s.perfect} of ${CUES}`], ['Misses', s.miss], ['Falls', s.deaths], ['Time', `${Math.round(s.time)}s`]];
  $('stats').replaceChildren(...rows.map(([k, v]) => {
    const d = document.createElement('div'), t = document.createElement('dt'), x = document.createElement('dd');
    t.textContent = k; x.textContent = v; d.append(t, x); return d;
  }));
  const label = rank + (s.level === 'hard' ? ' on hard' : ''), score = 'CBAS'.indexOf(rank) + (s.level === 'hard' ? 4 : 0);
  try {
    const old = JSON.parse(localStorage.getItem('colossus-best') || 'null');
    if (!old || score > old.score) localStorage.setItem('colossus-best', JSON.stringify({score, label}));
  } catch { /* storage unavailable */ }
  best(); show('won'); $('again').focus();
}
function best() {
  try { const b = JSON.parse(localStorage.getItem('colossus-best') || 'null'); if (b) $('best').textContent = `Best rank: ${b.label}`; } catch { /* storage unavailable */ }
}

/* ---------- Input ---------- */
function press(act) {
  if (held[act]) return;
  held[act] = true; mark();
  if (s.mode !== 'play' || act === 'run') return;
  const c = s.cue;
  if (!c) { s.st = Math.max(0, s.st - 8); return; }        // flailing tires you out
  if (act !== c.b.act) return miss(c.b, 'Wrong move');
  if (!c.b.hold) hit(c.b, c.t / c.win >= PERFECT);
}
function release(act) { held[act] = false; mark(); }
function releaseAll() { for (const a in held) held[a] = false; mark(); }
const padButtons = [...document.querySelectorAll('#pad button')];
function mark() { for (const b of padButtons) b.classList.toggle('down', held[b.dataset.act]); }

addEventListener('keydown', e => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (e.repeat) return;
    if (s.mode === 'paused') resume(); else pause();
    return;
  }
  if (e.code === 'KeyF' && !e.repeat) { meter.on = !meter.on; $('fps').hidden = !meter.on; return; }
  const act = KEYS[e.code];
  if (!act || e.ctrlKey || e.metaKey || e.altKey || (s.mode !== 'play' && s.mode !== 'hurt')) return;
  e.preventDefault(); usingPad = false;
  if (!e.repeat) press(act);
});
addEventListener('keyup', e => { if (KEYS[e.code]) release(KEYS[e.code]); });
for (const b of padButtons) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* already released */ } press(b.dataset.act); });
  for (const n of ['pointerup','pointercancel','lostpointercapture']) b.addEventListener(n, () => release(b.dataset.act));
}
addEventListener('contextmenu', e => { if (e.target.closest('#game')) e.preventDefault(); });
addEventListener('blur', () => { releaseAll(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); pause(); } });

const padWas = {};
function pollPad() {
  const p = navigator.getGamepads ? [...navigator.getGamepads()].find(x => x && x.connected) : null;
  if (!p) return;
  const now = {};
  for (const k in PADMAP) if (p.buttons[k] && p.buttons[k].pressed) now[PADMAP[k]] = true;
  if (p.axes[1] < -.5) now.run = true;
  const go = p.buttons[9] && p.buttons[9].pressed;
  if ((go || now.strike) && !padWas.any && !['play','hurt'].includes(s.mode)) {
    const b = document.querySelector('.screen:not([hidden]) .main'); if (b && !b.disabled) b.click();
  } else if (go && !padWas.any) pause();
  else for (const a in held) {
    if (now[a] && !padWas[a]) { usingPad = true; press(a); }
    if (!now[a] && padWas[a]) release(a);
  }
  for (const a in held) padWas[a] = !!now[a];
  padWas.any = !!(go || now.strike);
}
function rumble(ms) {
  if (calm.matches) return;
  if (touch.matches && navigator.vibrate) navigator.vibrate(ms);
  const p = usingPad && [...navigator.getGamepads()].find(x => x && x.vibrationActuator);
  if (p) p.vibrationActuator.playEffect('dual-rumble', {duration:ms, strongMagnitude:.8, weakMagnitude:.5}).catch(() => {});
}

/* ---------- Every frame ---------- */
function step(dt) {
  s.clock += dt;
  if (s.mode === 'hurt') { s.hurtLeft -= dt; if (s.hurtLeft <= 0) rewind(); }
  if (s.mode === 'play' && !film.seeking) {
    s.time += dt;
    const t = film.currentTime, b = BEATS[s.i], c = s.cue;
    for (const [at, hp] of BLOWS) if (t >= at) s.boss = Math.min(s.boss, hp);
    for (const [at, amount] of SHAKES) if (s.prev < at && t >= at) { s.shake = amount; rumble(amount * 8); }
    for (const [at, x, y, kind, n] of IMPACTS) if (s.prev < at && t >= at) {
      s.x = x; s.y = y; s.punch = kind === 'rock' ? .3 : Math.min(1, .45 + n * .2);
      if (kind === 'volt') { s.glare = Math.min(1, n * .4); sparks.burst(x, y, 'volt', 45 * n); sparks.ring(x, y, '120 175 255', 170 + 110 * n); }
      else { sparks.burst(x, y, 'dust', 34); sparks.burst(x, y, 'rock', 30); }
    }
    s.prev = t;
    let drain = -16;                                        // stamina comes back on its own
    if (c) {
      c.t += dt;
      if (c.b.hold) {
        c.charge = held[c.b.act] ? c.charge + dt : Math.max(0, c.charge - dt * 2);
        if (c.charge >= c.b.hold) hit(c.b, c.t < c.win * .5 + c.b.hold);
      }
      if (s.cue && c.t >= c.total) miss(c.b, 'Too slow');
    } else if (b && b.run && t >= b.from) {
      if (t >= b.to) { s.i++; s.idle = 0; rate(1); }
      else if (held.run) { rate(1); drain = 9; }
      else {
        rate(0); s.idle += dt;
        if (b.limit && s.idle > b.limit) miss(b, 'Keep running');
      }
    } else if (b && !b.run && t >= b.at) openCue(b);
    else if (s.boost && t < s.boost) rate(2.5);
    else { s.boost = 0; rate(1); }
    s.st = clamp(s.st - drain * dt, 0, 100);
    if (!b && (film.ended || t >= film.duration - .06)) win();
  }
  s.shake *= Math.exp(-7 * dt); s.flash = Math.max(0, s.flash - dt * 1.6);
  s.punch *= Math.exp(-6 * dt); s.glare *= Math.exp(-5 * dt); s.wash += ((s.mode === 'hurt' || s.mode === 'over' ? 1 : 0) - s.wash) * Math.min(1, dt * 9);
  s.hpLag += (s.hp - s.hpLag) * Math.min(1, dt * 2.5); s.bossLag += (s.boss - s.bossLag) * Math.min(1, dt * 2);
  if (s.note && (s.note.t += dt) > .9) s.note = null;
}

function wanted() {
  if (s.mode !== 'play') return null;
  if (s.cue) return s.cue.b;
  const b = BEATS[s.i];
  return b && b.run && film.currentTime >= b.from && !held.run ? b : null;
}

/* ---------- Drawing, in the footage's own 1280x720 space ---------- */
function bar(x, y, w, h, val, lag, top, low, back) {
  val = clamp(val, 0, 1); lag = clamp(Math.max(lag, val), 0, 1);
  g.fillStyle = 'rgb(0 0 0/.55)'; g.fillRect(x - 4, y - 4, w + 8, h + 8);
  const rim = g.createLinearGradient(0, y - 2, 0, y + h + 2); rim.addColorStop(0, '#c9b27a'); rim.addColorStop(1, '#5c4d2b');
  g.fillStyle = rim; g.fillRect(x - 2, y - 2, w + 4, h + 4);
  g.fillStyle = back; g.fillRect(x, y, w, h);
  g.fillStyle = '#f0d28a'; g.fillRect(x, y, w * lag, h);
  const f = g.createLinearGradient(0, y, 0, y + h); f.addColorStop(0, top); f.addColorStop(1, low);
  g.fillStyle = f; g.fillRect(x, y, w * val, h);
  g.fillStyle = 'rgb(255 255 255/.22)'; g.fillRect(x, y, w * val, Math.max(1, h * .22));
  if (val > 0 && val < 1) { g.fillStyle = 'rgb(255 240 215/.85)'; g.fillRect(x + w * val - 1.5, y, 1.5, h); }
}
function glyph(act, x, y, r) {
  g.beginPath();
  if (act === 'dodge') g.arc(x, y, r, 0, 7);
  if (act === 'strike') { const d = r * .8; g.moveTo(x-d,y-d); g.lineTo(x+d,y+d); g.moveTo(x+d,y-d); g.lineTo(x-d,y+d); }
  if (act === 'jump') { g.moveTo(x, y-r); g.lineTo(x+r, y+r*.75); g.lineTo(x-r, y+r*.75); g.closePath(); }
  if (act === 'run') { g.moveTo(x, y+r); g.lineTo(x, y-r); g.moveTo(x-r*.7, y-r*.25); g.lineTo(x, y-r); g.lineTo(x+r*.7, y-r*.25); }
  g.stroke();
}
function label(text, x, y, size, color, align = 'center', font = '700 $px "Alegreya Sans",sans-serif') {
  g.font = font.replace('$', size); g.textAlign = align; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineWidth = size / 5; g.strokeStyle = 'rgb(6 12 15/.75)';
  g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y);
}
function prompt(b, scale) {
  const c = s.cue, x = 1000, y = 280, r = 49 * scale, act = b.run ? 'run' : b.act;
  const halo = g.createRadialGradient(x, y, r * .8, x, y, r * 2.6);
  halo.addColorStop(0, 'rgb(4 9 12/.6)'); halo.addColorStop(1, 'rgb(4 9 12/0)');
  g.fillStyle = halo; g.beginPath(); g.arc(x, y, r * 2.6, 0, 7); g.fill();
  const disc = g.createRadialGradient(x, y - r * .5, r * .1, x, y, r); disc.addColorStop(0, '#26363d'); disc.addColorStop(1, '#070d10');
  g.fillStyle = disc; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.lineWidth = 3 * scale; g.strokeStyle = '#fff'; g.stroke();
  let hot = false;
  if (c && c.b.hold) {
    g.strokeStyle = '#f0c24f'; g.lineWidth = 8 * scale;
    g.beginPath(); g.arc(x, y, r * 1.28, -Math.PI/2, -Math.PI/2 + Math.PI*2*clamp(c.charge/c.b.hold, 0, 1)); g.stroke();
    hot = held[act];
  } else if (c) {
    const k = clamp(c.t / c.win, 0, 1); hot = k >= PERFECT;
    // the band just outside the button is where a press counts as Perfect
    g.strokeStyle = 'rgb(240 194 79/.3)'; g.lineWidth = r * .52; g.beginPath(); g.arc(x, y, r * 1.28, 0, 7); g.stroke();
    g.beginPath(); g.arc(x, y, r * (1.02 + (1 - k) * 1.3), 0, 7);
    for (const [w, a] of [[17, .14], [10, .25], [5, 1]]) {
      g.lineWidth = w * scale; g.strokeStyle = hot ? `rgb(255 ${a < 1 ? 181 : 217} ${a < 1 ? 46 : 112}/${a})` : `rgb(${a < 1 ? '159 208 255' : '255 255 255'}/${a})`; g.stroke();
    }
  }
  g.strokeStyle = hot ? '#ffd970' : '#fff'; g.lineWidth = 6 * scale; g.lineCap = 'round'; g.lineJoin = 'round';
  glyph(act, x, y, 24 * scale);
  const key = usingPad || touch.matches ? '' : `  [${KEYCAP[act]}]`;
  label(b.say + key, x, y + r * 2.05, 30 * scale, '#fff');
}
function draw(dt) {
  const w = cv.clientWidth, d = Math.min(devicePixelRatio || 1, 2), W = Math.min(1920, Math.round(w * d)), H = Math.round(W * 9 / 16);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
  g.setTransform(W / 1280, 0, 0, W / 1280, 0, 0);
  if (s.mode === 'title') return;
  const t = film.currentTime, storm = clamp((t - STORM_IN) / 1.2, 0, 1) * clamp((STORM_OUT - t) / .8, 0, 1);
  const soft = calm.matches ? 0 : 1, live = s.mode === 'paused' ? 0 : dt;
  post.draw(dt, {x:s.x, y:s.y, hit:s.punch * soft, flash:s.glare * (calm.matches ? .25 : 1), time:s.clock, storm, hurt:s.wash});
  sparks.draw(g, live, storm * (calm.matches ? 0 : .9));
  const scale = clamp(620 / w, 1, 1.7);
  if (s.flash > 0) {
    const v = g.createRadialGradient(640, 360, 200, 640, 360, 760), a = s.flash * (calm.matches ? .4 : .85);
    v.addColorStop(0, `rgb(150 12 12/${a * .25})`); v.addColorStop(1, `rgb(150 12 12/${a})`);
    g.fillStyle = v; g.fillRect(0, 0, 1280, 720);
  }
  bar(48, 42, 287, 11, s.hp / 100, s.hpLag / 100, '#e2473a', '#8c1a17', '#17191b');
  bar(48, 61, 222, 7, s.st / 100, 0, s.st < 15 ? '#d3a83c' : '#57b066', s.st < 15 ? '#7a5c14' : '#24603a', '#17191b');
  const a = clamp((t - BOSS_IN) / .4, 0, 1) * clamp((BOSS_OUT + .4 - t) / .4, 0, 1);
  if (a > 0) { g.globalAlpha = a; bar(273, 649, 734, 11, s.boss, s.bossLag, '#e2473a', '#8c1a17', '#2a261d'); g.globalAlpha = 1; }
  const want = wanted();
  if (want) prompt(want, scale);
  else if (s.boost) {                                       // confirm over the film's own prompt
    g.fillStyle = '#f0c24f'; g.beginPath(); g.arc(1000, 280, 72, 0, 7); g.fill();
    g.strokeStyle = '#1b1406'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round'; glyph(BEATS[s.i - 1].act, 1000, 280, 30);
  }
  if (s.note) {
    g.globalAlpha = clamp((.9 - s.note.t) / .35, 0, 1);
    label(s.note.text, 640, 215 - s.note.t * 24, 52 * Math.min(scale, 1.4), s.note.color, 'center', '600 $px Cinzel,Georgia,serif');
    g.globalAlpha = 1;
  }
  for (const b of padButtons) b.classList.toggle('want', !!want && b.dataset.act === (want.run ? 'run' : want.act));
  const k = calm.matches || s.shake < .3 || s.mode === 'paused' ? 0 : s.shake * w / 1280;
  stage.style.transform = k ? `translate(${Math.sin(s.clock * 71) * k}px,${Math.cos(s.clock * 83) * k}px) scale(${1 + k / w * 2})` : '';
}
const meter = {on:false, n:0, t:0, film:0};
if (film.requestVideoFrameCallback) film.requestVideoFrameCallback(function count() { meter.film++; film.requestVideoFrameCallback(count); });
function measure(now) {
  meter.n++;
  if (now - meter.t < 500) return;
  const per = 1000 / (now - meter.t);
  $('fps').textContent = `Game ${Math.round(meter.n * per)} fps, film ${Math.round(meter.film * per)} fps, effects ${post.ok ? post.cv.width + 'px' : 'off'}`;
  meter.n = meter.film = 0; meter.t = now;
}
function frame(now) {
  if (meter.on) measure(now);
  const dt = Math.min(.1, (now - lastFrame) / 1000); lastFrame = now;
  pollPad();
  if (s.mode !== 'paused') step(dt);
  draw(dt); requestAnimationFrame(frame);
}

/* ---------- Buttons ---------- */
const on = (id, fn) => $(id).addEventListener('click', fn);
on('start', () => begin('normal')); on('hard', () => begin('hard'));
on('again', () => begin('normal')); on('againhard', () => begin('hard'));
on('retry', retry); on('restart', () => begin(s.level));
on('pause', pause); on('resume', resume); on('quit', quit);
on('mute', () => { muted = !muted; film.muted = muted; $('mute').textContent = muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', muted); focusOff(); });

/* ---------- Load the whole film first, so rewinds never buffer ---------- */
function ready() { for (const id of ['start','hard']) $(id).disabled = false; $('start').textContent = 'Start the fight'; $('start').focus(); }
async function load() {
  // phones get the 720p film: same 60 fps, less than half the download, easier to decode
  const small = touch.matches && Math.min(screen.width, screen.height) < 600;
  const url = small || (navigator.connection && navigator.connection.saveData) ? 'media/colossus-720.mp4' : 'media/colossus-1080.mp4';
  film.preservesPitch = film.webkitPreservesPitch = false;  // slow motion sounds slow
  film.addEventListener('loadeddata', ready, {once:true});
  film.addEventListener('error', () => { $('start').textContent = 'Could not load the film'; });
  try {
    let res = await fetch(url);
    if (!res.ok) res = await fetch('media/colossus.mp4');   // until the new films are added
    if (!res.ok) throw new Error(res.status);
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      parts.push(value); got += value.length;
      $('start').textContent = `Loading ${(got / 1e6).toFixed(0)} MB`;
    }
    film.src = URL.createObjectURL(new Blob(parts, {type:'video/mp4'}));
  } catch { film.src = url; }                               // e.g. opened straight from disk
  film.load();
}
window.colossus = {get state() { return s; }, get wanted() { return wanted(); }, film, BEATS, post};
best(); show('title'); load(); requestAnimationFrame(frame);
}
