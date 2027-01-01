'use strict';
{
/* ---------- The mission, in seconds of footage ----------
   run  : footage only advances while Run is held. With `limit`, standing still that long (real seconds) is a miss.
   cue  : footage slows between `at` and `by`; the player must press `act` in that window.
   shoot: footage slows the same way for `time` real seconds; the player must land `hits` rounds on the robot.
          `track` is where the robot is on screen, [time, x, y, radius] in 1280x720; `gun` is the muzzle.
   `back` is where the film rewinds to after a miss. */
const BEATS = [
  {run:1, from:0,    to:3.95, say:'Hold to run'},
  {at:4.02,  by:4.24,  act:'jump',  back:3.5,  say:'Vault'},
  {at:6.26,  by:6.58,  act:'jump',  back:5.9,  say:'Climb'},
  {at:6.96,  by:7.18,  act:'jump',  back:6.7,  say:'Pull up'},
  {run:1, from:7.95, to:9.4,  say:'Run'},
  {at:9.46,  by:9.64,  act:'jump',  back:9.1,  say:'Leap for the ledge'},
  {at:10.04, by:10.34, act:'jump',  back:9.75, say:'Pull up'},
  {run:1, from:11.2, to:14.35, say:'Run'},
  {at:14.44, by:14.72, act:'dodge', back:14.0, say:'Take cover'},
  {shoot:1, at:15.74, by:15.97, time:3.2, hits:3, back:15.3,  gun:[640,480], track:[[15.67,600,372,58],[15.97,640,362,58]]},
  {shoot:1, at:16.68, by:16.82, time:2.2, hits:4, back:16.4,  gun:[432,392], track:[[16.67,607,387,55],[16.83,655,374,62]]},
  {shoot:1, at:17.0,  by:17.42, time:2.4, hits:7, back:16.85, gun:[428,398], track:[[17,667,395,75],[17.17,693,385,95],[17.33,667,395,135],[17.5,655,400,150]]},
  {shoot:1, at:17.68, by:17.95, time:2.2, hits:7, back:17.52, gun:[428,398], track:[[17.67,655,370,140],[17.83,680,378,140],[18,655,385,135]]},
  {shoot:1, at:18.14, by:18.42, time:2.2, hits:7, back:18.0,  gun:[428,398], track:[[18.17,640,368,125],[18.33,645,385,130],[18.5,690,375,130]]},
  {at:19.0,  by:19.13, act:'dodge', back:18.75, say:'Roll'},
  {shoot:1, at:20.2,  by:20.46, time:2.4, hits:9, back:19.95, gun:[432,420], track:[[20.17,800,425,160],[20.25,775,425,155],[20.5,693,400,150]]},
  {shoot:1, at:22.28, by:22.47, time:2.6, hits:4, back:21.9,  gun:[418,440], track:[[22.25,627,385,46],[22.5,653,362,48]]},
  {shoot:1, at:22.72, by:22.96, time:2.4, hits:6, back:22.58, gun:[418,440], track:[[22.75,667,360,48],[23,650,362,48]]},
  {run:1, from:24.8, to:28.3, limit:2.5, back:24.6, say:'Run'},
  {at:28.4,  by:28.6,  act:'jump',  back:28.0, say:'Vault'},
  {run:1, from:29.3, to:33.65, limit:2.5, back:29.2, say:'Run'},
  {at:33.74, by:33.97, act:'dodge', back:33.3, say:'Get down'},
  {run:1, from:35.2, to:36.9, limit:3, back:35.1, say:'Climb the stairs'},
];
const CUES = BEATS.filter(b => !b.run).length;
const SHAKES = [[5.2,3],[16,4],[17.5,5],[18,4],[18.4,4],[19.25,10],[20.5,4],[20.75,5],[22.5,3],[23,3],[24.75,10],[25.6,8],[34.15,20]];
/* What each impact throws off: [time, x, y, kind, amount]. */
const IMPACTS = [[16.05,640,360,'hot',.5],[17.5,655,385,'hot',1],[18,655,385,'hot',1],[18.5,690,390,'hot',1.5],[20.75,640,360,'hot',1],[21,620,440,'hot',1],
  [22.5,650,362,'hot',.5],[23.05,650,360,'hot',.5],[24.75,690,420,'fall',1],[25.6,760,380,'fall',1],[34.15,860,240,'fall',2]];
const MAG = 30, RATE = 10;      // rounds in a magazine, rounds per second
const LEVEL = {normal:{window:1.15, hurt:18}, hard:{window:.68, hurt:30}};
const PERFECT = .6;   // press in the last 40% of the ring for a Perfect
const KEYS = {KeyW:'run',Space:'jump',KeyI:'jump',KeyK:'dodge',KeyC:'dodge',KeyS:'dodge',ShiftLeft:'dodge',KeyJ:'fire',Enter:'fire'};
const ARROWS = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
const KEYCAP = {run:'W', jump:'Space', dodge:'K'};
const PADMAP = {0:'jump',1:'dodge',7:'fire',5:'fire',12:'run'};

const $ = id => document.getElementById(id);
const film = $('film'), cv = $('hud'), g = cv.getContext('2d'), stage = $('stage');
const post = new Film($('post'), film), sparks = new Sparks();
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const touch = matchMedia('(pointer: coarse)');
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));
const held = {run:false, jump:false, dodge:false, fire:false}, arrows = {};
const aim = {x:640, y:360, kick:0};

let s = fresh('normal'), usingPad = false, lastFrame = 0;

function fresh(level) {
  return {mode:'title', level, i:0, cue:null, hp:100, hpLag:100, st:100, ammo:MAG, reload:0, cool:0, calm:0, fired:0, landed:0, mark:0, idle:0,
          perfect:0, good:0, miss:0, deaths:0, prev:0, clock:0, shake:0, flash:0, hurtLeft:0,
          note:null, time:0, punch:0, glare:0, x:640, y:360, wash:0};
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
function noise(dur, freq, vol) {
  if (!ac || muted) return;
  if (!noise.buf) { noise.buf = ac.createBuffer(1, ac.sampleRate * .4, ac.sampleRate); const d = noise.buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const n = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain(), at = ac.currentTime;
  n.buffer = noise.buf; f.type = 'lowpass'; f.frequency.setValueAtTime(freq * 2.4, at); f.frequency.exponentialRampToValueAtTime(freq * .25, at + dur);
  v.gain.setValueAtTime(vol, at); v.gain.exponentialRampToValueAtTime(.001, at + dur);
  n.connect(f).connect(v).connect(ac.destination); n.start(at); n.stop(at + dur); tone(150, 45, dur, 'sine', vol * .9);
}
const sfx = {
  cue:  () => tone(520, 540, .09, 'sine', .12),
  good: () => tone(660, 990, .16, 'triangle', .18),
  perfect: () => { tone(880, 1320, .2, 'triangle', .18); tone(1320, 1980, .3, 'sine', .1); },
  shot: () => noise(.13, 1900, .32),
  ping: () => tone(1500 + Math.random() * 500, 700, .07, 'square', .05),
  empty: () => tone(240, 200, .05, 'square', .08),
  reload: () => { tone(320, 180, .06, 'square', .08); setTimeout(() => tone(520, 420, .06, 'square', .09), 260); },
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
  const tired = s.st < 15 ? .7 : 1, win = b.shoot ? b.time * (s.level === 'hard' ? .68 : 1) : LEVEL[s.level].window * tired;
  s.cue = {b, t:0, win, total:win, left:b.hits, fired:0, landed:0};
  if (b.shoot) s.ammo = Math.max(s.ammo, 12);           // never start a fight on an empty magazine
  // spread the remaining footage over the whole reaction window
  rate((b.by - film.currentTime) / s.cue.total);
  sfx.cue();
}
function hit(b, perfect) {
  s.cue = null; s.i++;
  perfect ? s.perfect++ : s.good++;
  if (perfect) s.hp = Math.min(100, s.hp + 4);
  const [x, y] = b.shoot ? spot(b) : [1000, 280];
  if (!b.shoot) s.st = Math.max(0, s.st - 12);
  sparks.ring(x, y, perfect ? '255 190 95' : '235 235 220', perfect ? 210 : 130);
  sparks.burst(x, y, 'hot', b.shoot ? 60 : perfect ? 34 : 0);
  say(perfect ? (b.shoot ? 'Sharp shooting' : 'Perfect') : (b.shoot ? 'Target hit' : 'Good'), perfect ? '#ffbe55' : '#f4f1e4');
  perfect ? sfx.perfect() : sfx.good();
}
function miss(b, why) {
  s.cue = null; s.miss++; s.idle = 0;
  s.hp = Math.max(0, s.hp - LEVEL[s.level].hurt);
  s.mode = 'hurt'; s.hurtLeft = .75; s.flash = 1; s.shake = 22;
  rate(0); say(why, '#ff7a66'); sfx.miss(); rumble(300);
}
function rewind() {
  const b = BEATS[s.i];
  if (s.hp <= 0) {
    s.mode = 'over'; s.note = null; s.deaths++; film.pause();
    const way = film.currentTime / 36.9;
    $('overtext').textContent = `You made it ${Math.round(way * 100)}% of the way to the rooftop. Get up to carry on from here with full health.`;
    show('over'); $('retry').focus(); return;
  }
  s.mode = 'play'; film.currentTime = b.back; s.prev = b.back; rate(1);
}
function retry() { s.hp = 100; s.st = 100; show(null); focusOff(); rewind(); play(); }
function win() {
  s.mode = 'won'; film.pause();
  const share = s.perfect / CUES;
  const rank = s.deaths ? 'C' : !s.miss && share >= .7 ? 'S' : s.miss <= 2 ? 'A' : 'B';
  $('rank').textContent = {S:'Rank S. Not a scratch, and hardly a wasted move.', A:'Rank A. Clean work. The signal tower is next.',
    B:'Rank B. Bruised, but you made the roof.', C:'Rank C. You fell, got up, and made it anyway.'}[rank];
  const rows = [['Perfect', `${s.perfect} of ${CUES}`], ['Misses', s.miss], ['Accuracy', `${s.fired ? Math.round(s.landed / s.fired * 100) : 0}%`], ['Time', `${Math.round(s.time)}s`]];
  $('stats').replaceChildren(...rows.map(([k, v]) => {
    const d = document.createElement('div'), t = document.createElement('dt'), x = document.createElement('dd');
    t.textContent = k; x.textContent = v; d.append(t, x); return d;
  }));
  const label = rank + (s.level === 'hard' ? ' on hard' : ''), score = 'CBAS'.indexOf(rank) + (s.level === 'hard' ? 4 : 0);
  try {
    const old = JSON.parse(localStorage.getItem('rooftop-best') || 'null');
    if (!old || score > old.score) localStorage.setItem('rooftop-best', JSON.stringify({score, label}));
  } catch { /* storage unavailable */ }
  best(); show('won'); $('again').focus();
}
function best() {
  try { const b = JSON.parse(localStorage.getItem('rooftop-best') || 'null'); if (b) $('best').textContent = `Best rank: ${b.label}`; } catch { /* storage unavailable */ }
}

/* ---------- Input ---------- */
/* Where the robot is right now, and how big: [x, y, radius]. */
function spot(b) {
  const k = b.track, t = film.currentTime; let i = 1;
  while (i < k.length - 1 && k[i][0] < t) i++;
  const a = k[i - 1], c = k[i], f = clamp((t - a[0]) / (c[0] - a[0]), 0, 1);
  return [1, 2, 3].map(n => a[n] + (c[n] - a[n]) * f);
}
function fire() {
  if (s.reload > 0) return;
  const c = s.cue; if (!c || !c.b.shoot) return;
  if (s.ammo < 1) return reload();
  s.ammo--; s.cool = 1 / RATE; s.fired++; c.fired++; aim.kick = 1;
  const x = aim.x + (Math.random() - .5) * 10, y = aim.y + (Math.random() - .5) * 10, [tx, ty, r] = spot(c.b);
  const reach = Math.max(r, 30 * 1280 / cv.clientWidth), far = Math.hypot(x - tx, y - ty);   // generous on small screens
  sparks.shot(...c.b.gun, x, y); sfx.shot(); s.shake = Math.max(s.shake, 2.5); s.glare = Math.max(s.glare, .22);
  if (far > reach) { sparks.burst(x, y, 'dust', 2); return; }
  s.landed++; c.landed++; s.mark = 1; sfx.ping(); rumble(25);
  c.left -= far < reach * .35 ? 2 : 1;                     // the core takes double damage
  sparks.burst(x, y, 'hot', far < reach * .35 ? 22 : 11);
  if (c.left <= 0) hit(c.b, c.landed / c.fired >= .8);
}
function reload() { if (s.reload > 0 || s.ammo === MAG) return; s.reload = .75; sfx.reload(); }
function press(act) {
  if (held[act]) return;
  held[act] = true; mark();
  if (s.mode !== 'play' || act === 'run') return;
  if (act === 'fire') { if (s.cool <= 0) fire(); return; }
  if (s.cue && s.cue.b.shoot) return;
  const c = s.cue;
  if (!c) { s.st = Math.max(0, s.st - 8); return; }        // flailing tires you out
  if (act !== c.b.act) return miss(c.b, 'Wrong move');
  hit(c.b, c.t / c.win >= PERFECT);
}
function release(act) { held[act] = false; mark(); }
function releaseAll() { for (const a in held) held[a] = false; for (const a in arrows) arrows[a] = false; mark(); }
const padButtons = [...document.querySelectorAll('#pad button')];
function mark() { for (const b of padButtons) b.classList.toggle('down', held[b.dataset.act]); }

addEventListener('keydown', e => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (e.repeat) return;
    if (s.mode === 'paused') resume(); else pause();
    return;
  }
  if (e.code === 'KeyF' && !e.repeat) { meter.on = !meter.on; $('fps').hidden = !meter.on; return; }
  if (e.code === 'KeyR' && s.mode === 'play') { reload(); return; }
  if (ARROWS[e.code] && s.mode === 'play') { arrows[e.code] = true; e.preventDefault(); return; }
  const act = KEYS[e.code];
  if (!act || e.ctrlKey || e.metaKey || e.altKey || (s.mode !== 'play' && s.mode !== 'hurt')) return;
  e.preventDefault(); usingPad = false;
  if (!e.repeat) press(act);
});
addEventListener('keyup', e => { arrows[e.code] = false; if (KEYS[e.code]) release(KEYS[e.code]); });
for (const b of padButtons) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* already released */ } press(b.dataset.act); });
  for (const n of ['pointerup','pointercancel','lostpointercapture']) b.addEventListener(n, () => release(b.dataset.act));
}
/* Mouse or finger on the film: aim there, and fire while it is down. */
function point(e) {
  const q = stage.getBoundingClientRect();
  aim.x = clamp((e.clientX - q.left) / q.width * 1280, 0, 1280); aim.y = clamp((e.clientY - q.top) / q.height * 720, 0, 720);
}
stage.addEventListener('pointerdown', e => { if (s.mode !== 'play' || e.button > 0) return; e.preventDefault(); usingPad = false; point(e); try { stage.setPointerCapture(e.pointerId); } catch { /* already released */ } press('fire'); });
stage.addEventListener('pointermove', point);
for (const n of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(n, () => release('fire'));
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
  const ax = p.axes[2] || 0, ay = p.axes[3] || 0;
  if (Math.hypot(ax, ay) > .18) { aim.x = clamp(aim.x + ax * 15, 0, 1280); aim.y = clamp(aim.y + ay * 15, 0, 720); }
  if (p.buttons[2] && p.buttons[2].pressed && s.mode === 'play') reload();
  const go = p.buttons[9] && p.buttons[9].pressed;
  if ((go || now.jump) && !padWas.any && !['play','hurt'].includes(s.mode)) {
    const b = document.querySelector('.screen:not([hidden]) .main'); if (b && !b.disabled) b.click();
  } else if (go && !padWas.any) pause();
  else for (const a in held) {
    if (now[a] && !padWas[a]) { usingPad = true; press(a); }
    if (!now[a] && padWas[a]) release(a);
  }
  for (const a in held) padWas[a] = !!now[a];
  padWas.any = !!(go || now.jump);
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
    for (const [at, amount] of SHAKES) if (s.prev < at && t >= at) { s.shake = amount; rumble(amount * 8); }
    for (const [at, x, y, kind, n] of IMPACTS) if (s.prev < at && t >= at) {
      s.x = x; s.y = y; s.punch = kind === 'fall' ? .3 + n * .25 : .12;
      if (kind === 'hot') { s.glare = n * .2; sparks.burst(x, y, 'hot', 34 * n); }
      else { sparks.burst(x, y, 'dust', 34 * n); sparks.burst(x, y, 'rock', 26 * n); }
    }
    s.prev = t;
    s.cool -= dt; s.calm = c && c.b.shoot ? 0 : s.calm + dt;
    if (s.reload > 0 && (s.reload -= dt) <= 0) s.ammo = MAG;
    if (s.calm > .9 && s.ammo < MAG) reload();              // tops up by itself between fights
    for (const k in ARROWS) if (arrows[k]) { aim.x = clamp(aim.x + ARROWS[k][0] * 620 * dt, 0, 1280); aim.y = clamp(aim.y + ARROWS[k][1] * 620 * dt, 0, 720); }
    let drain = -16;                                        // stamina comes back on its own
    if (c) {
      c.t += dt;
      if (c.b.shoot) {
        rate((c.b.by - t) / Math.max(.05, c.total - c.t));   // keep the robot inside its window however the film drifts
        if (held.fire && s.cool <= 0) fire();
      }
      if (s.cue && c.t >= c.total) miss(c.b, c.b.shoot ? 'It got you' : 'Too slow');
    } else if (b && b.run && t >= b.from) {
      if (t >= b.to) { s.i++; s.idle = 0; rate(1); }
      else if (held.run) { rate(1); drain = 9; }
      else {
        rate(0); s.idle += dt;
        if (b.limit && s.idle > b.limit) miss(b, 'Keep running');
      }
    } else if (b && !b.run && t >= b.at) openCue(b);
    else rate(1);
    s.st = clamp(s.st - drain * dt, 0, 100);
    if (!b && (film.ended || t >= film.duration - .06)) win();
  }
  s.shake *= Math.exp(-7 * dt); s.flash = Math.max(0, s.flash - dt * 1.6);
  s.punch *= Math.exp(-6 * dt); s.glare *= Math.exp(-5 * dt); s.wash += ((s.mode === 'hurt' || s.mode === 'over' ? 1 : 0) - s.wash) * Math.min(1, dt * 9);
  s.hpLag += (s.hp - s.hpLag) * Math.min(1, dt * 2.5); s.mark = Math.max(0, s.mark - dt * 6); aim.kick = Math.max(0, aim.kick - dt * 9);
  if (s.note && (s.note.t += dt) > .9) s.note = null;
}

function wanted() {
  if (s.mode !== 'play') return null;
  if (s.cue) return s.cue.b;
  const b = BEATS[s.i];
  return b && b.run && film.currentTime >= b.from && !held.run ? b : null;
}

/* ---------- Drawing, in the footage's own 1280x720 space ---------- */
/* Health, stamina and ammo, drawn on plates that cover the small read-outs in the footage. */
function plate(x, y, w, h) { g.fillStyle = 'rgb(16 19 14/.94)'; g.beginPath(); g.roundRect(x, y, w, h, 6); g.fill(); }
function status(scale) {
  const big = scale > 1.1, w = 250, x = 150, y = big ? 636 : 648;
  plate(x, y, w, big ? 56 : 44);
  g.fillStyle = 'rgb(255 255 255/.16)'; g.fillRect(x + 14, y + 11, w - 28, big ? 18 : 12);
  const full = w - 28, h = big ? 18 : 12;
  g.fillStyle = '#ffb65c'; g.fillRect(x + 14, y + 11, full * clamp(s.hpLag, 0, 100) / 100, h);
  g.fillStyle = s.hp > 35 ? '#f1efe2' : '#ff5a3c'; g.fillRect(x + 14, y + 11, full * s.hp / 100, h);
  g.fillStyle = 'rgb(16 19 14/.94)'; for (let i = 1; i < 4; i++) g.fillRect(x + 13 + full * i / 4, y + 11, 3, h);
  g.fillStyle = 'rgb(255 255 255/.16)'; g.fillRect(x + 14, y + 18 + h, full, 5);
  g.fillStyle = s.st < 15 ? '#ff8a3c' : '#9fb878'; g.fillRect(x + 14, y + 18 + h, full * s.st / 100, 5);
  plate(1078, 622, 176, 72);
  const low = s.ammo <= 8;
  label(s.reload > 0 ? 'Reloading' : String(s.ammo), 1166, s.reload > 0 ? 652 : 648, s.reload > 0 ? 26 : 38, low && !s.reload ? '#ff7a4a' : '#f4f1e4');
  for (let i = 0; i < MAG; i++) { g.fillStyle = i < s.ammo ? (low ? '#ff7a4a' : '#ffb65c') : 'rgb(255 255 255/.15)'; g.fillRect(1091 + i * 5, 674, 3, 10); }
}
/* Brackets round the robot, its core, and the time left. */
function target(b, scale) {
  const c = s.cue, [x, y, r0] = spot(b), r = Math.max(r0, 30 * 1280 / cv.clientWidth) * 1.12, k = clamp(1 - c.t / c.total, 0, 1);
  const col = k < .35 ? '#ff5a3c' : '#ffb65c', n = r * .34;
  g.lineCap = 'butt'; g.lineWidth = 4 * scale; g.strokeStyle = col; g.beginPath();
  for (const [i, j] of [[-1,-1],[1,-1],[1,1],[-1,1]]) { g.moveTo(x + i * r, y + j * (r - n)); g.lineTo(x + i * r, y + j * r); g.lineTo(x + i * (r - n), y + j * r); }
  g.stroke();
  g.fillStyle = 'rgb(16 19 14/.85)'; g.fillRect(x - r, y + r + 10 * scale, r * 2, 7 * scale);
  g.fillStyle = col; g.fillRect(x - r, y + r + 10 * scale, r * 2 * k, 7 * scale);
  const pulse = 5 + Math.sin(s.clock * 12) * 2;
  g.fillStyle = 'rgb(255 70 40/.9)'; g.beginPath(); g.arc(x, y, pulse * scale, 0, 7); g.fill();
  const gap = 6 * scale, w = (r * 2 - gap * (b.hits - 1)) / b.hits;
  for (let i = 0; i < b.hits; i++) { g.fillStyle = i < c.left ? '#f4f1e4' : 'rgb(255 255 255/.2)'; g.fillRect(x - r + i * (w + gap), y - r - 16 * scale, w, 6 * scale); }
  if (!s.note) label(touch.matches ? 'Hold on the robot to fire' : 'Aim and hold to fire', x, y - r - 40 * scale, 28 * scale, '#fff');
}
function reticle(scale) {
  const c = s.cue; if (touch.matches && !held.fire) return;
  const on = c && c.b.shoot, r = (14 + aim.kick * 12) * scale;
  g.strokeStyle = on ? '#fff' : 'rgb(255 255 255/.45)'; g.lineWidth = 2.5 * scale; g.lineCap = 'butt'; g.beginPath();
  for (const [i, j] of [[1,0],[-1,0],[0,1],[0,-1]]) { g.moveTo(aim.x + i * r, aim.y + j * r); g.lineTo(aim.x + i * (r + 11 * scale), aim.y + j * (r + 11 * scale)); }
  g.stroke(); g.fillStyle = '#ff7a3c'; g.fillRect(aim.x - 2, aim.y - 2, 4, 4);
  if (s.mark > 0) {
    g.strokeStyle = `rgb(255 120 60/${s.mark})`; g.lineWidth = 4 * scale; g.beginPath();
    for (const [i, j] of [[1,1],[-1,1],[1,-1],[-1,-1]]) { g.moveTo(aim.x + i * 10 * scale, aim.y + j * 10 * scale); g.lineTo(aim.x + i * 22 * scale, aim.y + j * 22 * scale); }
    g.stroke();
  }
}
function glyph(act, x, y, r) {
  g.beginPath();
  if (act === 'dodge') g.arc(x, y, r, 0, 7);
  if (act === 'jump') { g.moveTo(x, y-r); g.lineTo(x+r, y+r*.75); g.lineTo(x-r, y+r*.75); g.closePath(); }
  if (act === 'run') { g.moveTo(x, y+r); g.lineTo(x, y-r); g.moveTo(x-r*.7, y-r*.25); g.lineTo(x, y-r); g.lineTo(x+r*.7, y-r*.25); }
  g.stroke();
}
function label(text, x, y, size, color, align = 'center', font = '700 $px "Barlow",sans-serif') {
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
  if (c) {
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
  const soft = calm.matches ? 0 : 1, live = s.mode === 'paused' ? 0 : dt;
  post.draw(dt, {x:s.x, y:s.y, hit:s.punch * soft, flash:s.glare * (calm.matches ? .25 : 1), time:s.clock, hurt:s.wash});
  sparks.draw(g, live, calm.matches ? 0 : 1);
  const scale = clamp(620 / w, 1, 1.7);
  if (s.flash > 0) {
    const v = g.createRadialGradient(640, 360, 200, 640, 360, 760), a = s.flash * (calm.matches ? .4 : .85);
    v.addColorStop(0, `rgb(150 12 12/${a * .25})`); v.addColorStop(1, `rgb(150 12 12/${a})`);
    g.fillStyle = v; g.fillRect(0, 0, 1280, 720);
  }
  status(scale);
  const want = wanted();
  if (want && want.shoot) target(want, scale); else if (want) prompt(want, scale);
  if (s.note) {
    g.globalAlpha = clamp((.9 - s.note.t) / .35, 0, 1);
    label(s.note.text, 640, 215 - s.note.t * 24, 52 * Math.min(scale, 1.4), s.note.color, 'center', '600 $px "Barlow Condensed",sans-serif');
    g.globalAlpha = 1;
  }
  for (const b of padButtons) b.classList.toggle('want', !!want && b.dataset.act === (want.run ? 'run' : want.act || ''));
  if (s.mode === 'play') reticle(scale);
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
function ready() { for (const id of ['start','hard']) $(id).disabled = false; $('start').textContent = 'Start the mission'; $('start').focus(); }
async function load() {
  // phones get the 720p film: same 60 fps, a smaller download, easier to decode
  const small = touch.matches && Math.min(screen.width, screen.height) < 600;
  const url = small || (navigator.connection && navigator.connection.saveData) ? 'media/rooftop-720.mp4' : 'media/rooftop-1080.mp4';
  film.preservesPitch = film.webkitPreservesPitch = false;  // slow motion sounds slow
  film.addEventListener('loadeddata', ready, {once:true});
  film.addEventListener('error', () => { $('start').textContent = 'Could not load the film'; });
  try {
    let res = await fetch(url);
    if (!res.ok) res = await fetch('media/rooftop-720.mp4');
    if (!res.ok) throw new Error(res.status);
    const reader = res.body.getReader(), parts = []; let got = 0;
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      parts.push(value); got += value.length;
      $('start').textContent = `Loading ${(got / 1e6).toFixed(0)} MB`;
    }
    film.src = URL.createObjectURL(new Blob(parts, {type:'video/mp4'}));
  } catch { film.src = 'media/rooftop-720.mp4'; }                               // e.g. opened straight from disk
  film.load();
}
window.rooftop = {get state() { return s; }, get wanted() { return wanted(); }, film, BEATS, post};
best(); show('title'); load(); requestAnimationFrame(frame);
}
