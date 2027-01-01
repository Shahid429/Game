/* Reach the Rooftop: rules, controls, enemies, story and the on-screen display. */
import * as THREE from 'three';
import { SUN, clamp, lerp, damp, smooth, wrap, loading, Screen, Particles } from './engine.js';
import { buildWorld, FLOOR, ROOF } from './world.js';
import { loadSurvivor, Robot, GUNS, KINDS } from './actors.js';
import { wake, play, mood, volume, hush } from './audio.js';

const $ = id => document.getElementById(id), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), rand = (a, b) => a + Math.random() * (b - a), PI = Math.PI;
const thumbs = matchMedia('(pointer:coarse)').matches; document.documentElement.classList.toggle('thumbs', thumbs);

/* ---------- Scene ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' }); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .08, 620); scene.fog = new THREE.FogExp2(new THREE.Color(.72, .62, .42), .0085);
const sun = new THREE.DirectionalLight('#ffdca0', 5.2); sun.castShadow = true; sun.shadow.mapSize.set(thumbs ? 1024 : 2048, thumbs ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 120 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05; scene.add(sun, sun.target, new THREE.HemisphereLight('#bfd0cf', '#5a5a34', .85));
const flash = new THREE.PointLight('#ffb060', 0, 14, 1.6), torch = new THREE.SpotLight('#ffe9c4', 0, 26, .5, .7, 1.1); scene.add(flash, torch, torch.target);
const world = buildWorld(scene), { W } = world, glow = new Particles(scene, 420, true), dust = new Particles(scene, 260, false);
{ const p = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(), sky = scene.children.find(c => c.material?.side === THREE.BackSide); s.add(sky.clone()); scene.environment = p.fromScene(s, .02).texture; scene.environmentIntensity = .62; }
const screen = new Screen(renderer, scene, camera);

/* ---------- Picture quality follows the speed of the device ---------- */
const STEPS = [[2, 2], [2, 1.35], [1, 1.1], [1, .85], [0, .8], [0, .55]], quality = { i: thumbs ? 1 : 0, locked: false, sum: 0, n: 0, wait: 2 };
function resize() { const [t, d] = STEPS[quality.i]; screen.tier = t; screen.size(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, d)); camera.aspect = innerWidth / innerHeight; world.grass.forEach((g, k) => { g.userData.n ??= g.count; g.count = Math.ceil(g.userData.n * (t ? 1 : .45)); }); const o = $('over'), r = Math.min(devicePixelRatio || 1, 2); o.width = innerWidth * r; o.height = innerHeight * r; hud.setTransform(r, 0, 0, r, 0, 0); }
function pace(dt) { if (quality.locked || document.hidden) return; if ((quality.wait -= dt) > 0) return; quality.sum += dt; quality.n++; if (quality.sum < 1.2) return; const a = quality.sum / quality.n; quality.sum = quality.n = 0; if (a > .0215 && quality.i < STEPS.length - 1) { quality.i++; quality.wait = .8; resize(); } }
const hud = $('over').getContext('2d'), mapG = $('map').getContext('2d'); addEventListener('resize', resize);

/* ---------- State ---------- */
const LEVEL = { normal: { hurt: 1, hp: 1, notice: 1 }, hard: { hurt: 1.35, hp: 1.15, notice: 1.5 } };
const P = { p: V(0, 0, 2), v: V(), yaw: PI, cy: PI, cp: -.04 }, G = { mode: 'title', level: 'normal', t: 0, shake: 0, hurt: 0, slow: 0 }; let hero; const bots = [], items = [], waves = [];
const STAGES = [ // where each checkpoint puts you
  { at: [0, 0, 2], goal: 'Reach the rooftop. Find a way over the bus.' }, { at: [0, FLOOR, -60.5], goal: 'Cross the ruined hall' }, { at: [0, FLOOR, -100], goal: 'Go through the service corridor' }, { at: [0, FLOOR, -136], goal: 'Cross the bridge' }, { at: [0, ROOF, -187.5], goal: 'Secure the rooftop' } ];
const kit = () => ({ guns: GUNS.map(g => ({ mag: g.mag, res: g.reserve })), owned: [true, false, true], gun: 0, kits: 1, hp: 100 });
let saved;

function spawn(kind, x, z, o = {}) { const r = new Robot(kind, world.tex.rough), y = W.floor(x, z, 30, 99) || 0; r.root.position.set(x, o.y ?? W.floor(x, z, z > -57 ? 1 : z < -186 ? ROOF + 1 : FLOOR + 1), z); scene.add(r.root); const k = KINDS[kind], e = { r, k, p: r.root.position, v: V(), yaw: o.yaw ?? rand(0, 6), hp: k.hp * LEVEL[G.level].hp, max: k.hp * LEVEL[G.level].hp, state: o.sleep ? 'sleep' : o.hunt ? 'hunt' : 'idle', t: 0, cd: rand(.6, 1.8), seen: 0, home: V(x, 0, z), walk: o.walk, sight: false, look: rand(0, .2), side: Math.random() < .5 ? -1 : 1, dead: 0, vy: 0, tag: o.tag, hit: 0, stun: 0 }; bots.push(e); return e; }
function item(type, x, z, y) { const g = new THREE.Group(), c = { ammo: '#6b7340', med: '#d8d4c6', gun: '#3a3a38' }[type], m = new THREE.Mesh(new THREE.BoxGeometry(type === 'gun' ? .9 : .42, type === 'gun' ? .09 : .2, type === 'gun' ? .2 : .28), new THREE.MeshStandardMaterial({ color: c, roughness: .6 })); m.position.y = .12; m.castShadow = true; g.add(m); if (type !== 'gun') { const s = new THREE.Mesh(new THREE.BoxGeometry(type === 'med' ? .2 : .44, .21, type === 'med' ? .07 : .05), new THREE.MeshStandardMaterial({ color: type === 'med' ? '#b02c20' : '#c9a24a' })); s.position.y = .125; g.add(s); } const halo = new THREE.Mesh(new THREE.RingGeometry(.42, .48, 28).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.5, .7), transparent: true, opacity: .6, depthWrite: false })); halo.position.y = .03; g.add(halo); g.position.set(x, y ?? W.floor(x, z, z > -57 ? 1 : z < -186 ? ROOF + 1 : FLOOR + 1), z); g.rotation.y = rand(0, 6); scene.add(g); items.push({ type, g, halo }); }
function clear() { for (const e of bots) scene.remove(e.r.root); for (const i of items) scene.remove(i.g); bots.length = items.length = waves.length = 0; }

/* Sets the level up from a checkpoint. */
function stage(n) {
  clear(); G.stage = n; const S = STAGES[n], s = saved; Object.assign(P, { hp: Math.max(s.hp, 70), guns: s.guns.map(g => ({ ...g })), owned: [...s.owned], gun: s.gun, kits: s.kits, crouch: false, roll: -1, rollCd: 0, reload: -1, melee: -1, heal: -1, climb: null, air: false, cool: 0, aim: false, dead: 0, safe: 0, next: -1, swap: 0, bloom: 0, kick: 0, lastHit: -9, fallY: S.at[1], coyote: 0, buf: 0 });
  P.p.set(...S.at); P.v.set(0, 0, 0); P.yaw = P.cy = PI; P.cp = -.04; Object.assign(G, { hurt: 0, wave: 0, boss: null, crane: -1, open: n > 1, slabT: n > 1 ? 9 : -1, danger: 0, ending: false, adds: false, mark: null, mark2: 0 }); glow.list.length = dust.list.length = 0; goal(S.goal);
  world.slab.visible = world.slabSolid.on = n < 2; world.slab.position.y = FLOOR; world.beamFall.visible = false; world.crane.rotation.z = -.05; world.craneSolid.on = false; if (n > 3) { world.crane.rotation.z = 1.33; world.craneSolid.on = true; } cells();
  if (n === 0) { spawn('hound', 2.5, -23, { yaw: 2.6, walk: [[2.5, -23], [-3, -29]] }); spawn('hound', -5, -42, { sleep: true, yaw: 2 }); item('ammo', -3.2, -11); item('med', 7.6, -30); item('ammo', -7.6, -38.0 + 2); }
  if (n <= 1) { item('gun', -2.6, -65.8); item('ammo', 1, -65.5); item('med', 12.4, -76); item('ammo', 12, -84.5); item('ammo', -3, -92); item('med', 5.4, -97); }
  if (n <= 2) { spawn('hound', .4, -128.5, { yaw: PI, sleep: true }); item('ammo', -1.2, -119.5); }
  if (n <= 3) { item('med', -1, -139); item('ammo', 1.2, -146); }
  if (n <= 4) { item('ammo', -3, -189.5); item('med', 4, -190); item('ammo', 10, -205.5); item('ammo', -8, -212); item('med', -12.6, -214); item('ammo', 7, -221); G.boss = spawn('alpha', 0, -213, { sleep: true, yaw: 0, tag: 'boss' }); }
  hands(); weapon();
}
function save(n) { const edge = [0, -57, -101, -133, -185][n]; for (let i = bots.length; i--;) if (bots[i].p.z > edge && !bots[i].dead) { scene.remove(bots[i].r.root); bots.splice(i, 1); } // whatever was left behind cannot follow
  saved = { guns: P.guns.map(g => ({ ...g })), owned: [...P.owned], gun: P.gun, kits: P.kits, hp: P.hp }; G.stage = n; goal(STAGES[n].goal); say('Checkpoint reached'); }
function goal(t) { $('goal').textContent = t; } let sayT = 0;
function say(t, s = 3) { $('say').textContent = t; $('say').classList.add('on'); sayT = s; }

/* ---------- Path finding: steps to the player over a one-metre grid ---------- */
const GX = 35, GZ = 236, open = new Uint8Array(GX * GZ), steps = new Int16Array(GX * GZ), queue = new Int32Array(GX * GZ);
const level = z => z > -57.5 ? 0 : z > -172.5 ? FLOOR : z > -186 ? lerp(FLOOR, ROOF, (z + 172.5) / -13.5) : ROOF;
function cells() { const q = V(); for (let j = 0; j < GZ; j++) for (let i = 0; i < GX; i++) { const x = i - 17, z = 6 - j, y = level(z); open[j * GX + i] = W.floor(x, z, y, .3) > y - .5 ? (q.set(x, y, z), W.push(q, .5, 1.1, .5), Math.hypot(q.x - x, q.z - z) < .3 ? 1 : 0) : 0; } }
const cell = p => clamp(6 - Math.round(p.z), 0, GZ - 1) * GX + clamp(Math.round(p.x) + 17, 0, GX - 1);
function flow() { steps.fill(-1); let a = 0, b = 0; const c = cell(P.p); steps[c] = 0; queue[b++] = c; while (a < b) { const k = queue[a++], d = steps[k]; if (d > 48) break; const i = k % GX; for (const [n, ok] of [[k - 1, i > 0], [k + 1, i < GX - 1], [k - GX, k >= GX], [k + GX, k < GX * (GZ - 1)]]) if (ok && steps[n] < 0 && open[n]) { steps[n] = d + 1; queue[b++] = n; } } }
const way = V(); function route(p) { const k = cell(p), i = k % GX; let best = steps[k] < 0 ? 999 : steps[k], bx = 0, bz = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { if ((!dx && !dz) || i + dx < 0 || i + dx >= GX) continue; const n = k + dz * GX + dx; if (n < 0 || n >= steps.length || steps[n] < 0) continue; if (dx && dz && (!open[k + dx] || !open[k + dz * GX])) continue; if (steps[n] < best) { best = steps[n]; bx = dx; bz = dz; } } return bx || bz ? way.set(Math.round(p.x) + bx - p.x, 0, Math.round(p.z) - bz - p.z).normalize() : way.subVectors(P.p, p).setY(0).normalize(); }

/* ---------- Controls ---------- */
const keys = {}, touch = { x: 0, y: 0, run: false }, look = { x: 0, y: 0 }, held = {}, pad = {}; let speed = 1, locked = false;
try { speed = +localStorage.getItem('rooftop-look') || 1; volume(+(localStorage.getItem('rooftop-sound') ?? .8)); $('sound').value = localStorage.getItem('rooftop-sound') ?? .8; } catch { /* storage is optional */ } $('speed').value = speed;
const TAP = { Space: 'jump', KeyR: 'reload', KeyQ: 'roll', KeyC: 'crouch', ControlLeft: 'crouch', KeyF: 'melee', KeyV: 'melee', KeyH: 'heal', KeyX: 'swap', Digit1: 'g0', Digit2: 'g1', Digit3: 'g2' };
addEventListener('keydown', e => { if (e.target.matches?.('input')) return; if (e.code === 'Escape' || e.code === 'KeyP') { if (G.mode === 'play') pause(); else if (G.mode === 'paused') resume(); return; } if (G.mode !== 'play') return; if (!e.metaKey && !e.altKey) e.preventDefault(); if (e.repeat) return; keys[e.code] = true; if (TAP[e.code]) act(TAP[e.code]); });
addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; for (const k in held) held[k] = false; if (G.mode === 'play') pause(); }); addEventListener('contextmenu', e => e.preventDefault());
const view = $('view'), lock = () => { if (!thumbs) try { view.requestPointerLock?.()?.catch?.(() => {}); } catch { /* the page may not allow it: dragging still turns the camera */ } };
document.addEventListener('pointerlockchange', () => { const was = locked; locked = document.pointerLockElement === view; if (was && !locked && G.mode === 'play') pause(); });
const fingers = new Map();
view.addEventListener('pointerdown', e => {
  if (G.mode !== 'play') return; e.preventDefault(); wake();
  if (e.pointerType === 'mouse') return;
  const left = e.clientX < innerWidth * .42 && ![...fingers.values()].some(f => f.kind === 'stick'); fingers.set(e.pointerId, { kind: left ? 'stick' : 'look', x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }); try { view.setPointerCapture(e.pointerId); } catch { /* finger already gone */ }
  if (left) { const s = $('stick').style; s.left = e.clientX + 'px'; s.top = e.clientY + 'px'; s.bottom = 'auto'; }
});
// Mouse buttons use mouse events: pointer events stay silent when a second button goes down, as when shooting while aiming.
view.addEventListener('mousedown', e => { if (G.mode !== 'play' || thumbs && !matchMedia('(any-pointer:fine)').matches) return; if (!locked) lock(); if (e.button === 0) { held.fire = true; act('fire'); } if (e.button === 2) held.aim = true; });
addEventListener('mouseup', e => { if (e.button === 0) held.fire = false; if (e.button === 2) held.aim = false; });
const drag = (e, f, k) => { look.x += (e.clientX - f.x) * k; look.y += (e.clientY - f.y) * k; f.x = e.clientX; f.y = e.clientY; };
addEventListener('pointermove', e => {
  if (G.mode !== 'play') return; if (e.pointerType === 'mouse') { if (locked) { look.x += clamp(e.movementX, -200, 200) * .0021; look.y += clamp(e.movementY, -200, 200) * .0021; } else { const f = fingers.get('m') || { x: e.clientX, y: e.clientY }; drag(e, f, .0042); fingers.set('m', f); } return; }
  const f = fingers.get(e.pointerId); if (!f) return; if (f.kind === 'stick') { let x = (e.clientX - f.x0) / 62, y = (e.clientY - f.y0) / 62, d = Math.hypot(x, y); if (d > 1) { x /= d; y /= d; } touch.x = x; touch.y = y; touch.run = d > 1.12 && y < -.35; $('stick').classList.toggle('run', touch.run); $('stick').firstElementChild.style.transform = `translate(${x * 50}px,${y * 50}px)`; } else drag(e, f, .0058);
});
const lift = e => { const f = fingers.get(e.pointerId); if (!f) return; fingers.delete(e.pointerId); if (f.kind === 'stick') { touch.x = touch.y = 0; touch.run = false; const s = $('stick'); s.removeAttribute('style'); s.classList.remove('run'); s.firstElementChild.style.transform = ''; } };
addEventListener('pointerup', lift); addEventListener('pointercancel', lift); addEventListener('wheel', e => { if (G.mode === 'play') act(e.deltaY > 0 ? 'swap' : 'back'); }, { passive: true });
for (const b of document.querySelectorAll('#touch button')) { const a = b.dataset.act; b.addEventListener('pointerdown', e => { e.preventDefault(); wake(); try { b.setPointerCapture(e.pointerId); } catch { /* finger already gone */ } if (a === 'aim') { held.aim = !held.aim; b.classList.toggle('on', held.aim); } else { held[a] = true; act(a); } fingers.set(e.pointerId, { kind: 'button', x: e.clientX, y: e.clientY }); }); for (const n of ['pointerup', 'pointercancel']) b.addEventListener(n, () => { if (a !== 'aim') held[a] = false; }); }
const PAD = { 0: 'jump', 1: 'roll', 2: 'reload', 3: 'swap', 5: 'melee', 11: 'crouch', 12: 'heal' };
function gamepad(dt) { const g = navigator.getGamepads?.().find?.(x => x && x.buttons.length > 9); if (!g) { pad.x = pad.y = 0; pad.fire = pad.aim = false; return; } const d = (a, b) => { const x = g.axes[a] || 0, y = g.axes[b] || 0; return Math.hypot(x, y) < .16 ? [0, 0] : [x, y]; }; [pad.x, pad.y] = d(0, 1); const [lx, ly] = d(2, 3), k = P.aim ? 1.5 : 2.9; look.x += lx * Math.abs(lx) * k * dt; look.y += ly * Math.abs(ly) * k * .7 * dt; const f = g.buttons[7]?.pressed; if (f && !pad.fire) act('fire'); pad.fire = f; pad.aim = g.buttons[6]?.pressed; if (g.buttons[10]?.pressed) pad.run = true; if (!pad.x && !pad.y) pad.run = false; pad.was ||= {}; for (const b in PAD) { const on = g.buttons[b]?.pressed; if (on && !pad.was[b]) act(PAD[b]); pad.was[b] = on; } const s = g.buttons[9]?.pressed; if (s && !pad.was.s) { pad.was.s = s; if (G.mode === 'play') pause(); } pad.was.s = s; }

/* ---------- What the survivor can do ---------- */
const busy = () => P.roll >= 0 || P.climb || P.dead > 0, gun = () => GUNS[P.gun], clip = () => P.guns[P.gun], forward = (y, o = V()) => o.set(Math.sin(y), 0, Math.cos(y));
function act(a) {
  if (G.mode !== 'play' || P.dead || G.ending) return;
  if (a === 'fire') { P.trigger = true; return; } if (a === 'jump') { P.buf = .14; return; }
  if (a === 'crouch') { P.crouch = !P.crouch; play('cloth', .6); return; }
  if (a === 'roll') { if (busy() || P.air || P.rollCd > 0) return; const m = moving(), y = m.len > .1 ? P.cy + Math.atan2(-m.x, -m.y) : P.yaw; P.yaw = y; P.roll = 0; P.rollCd = .75; P.reload = P.heal = P.melee = -1; P.safe = .42; play('cloth'); return; }
  if (a === 'reload') { const g = gun(), c = clip(); if (busy() || P.reload >= 0 || c.mag >= g.mag) return; if (!c.res) { say('No spare ammo for this weapon', 1.6); return; } P.reload = 0; P.heal = -1; P.cue = 0; play('out'); return; }
  if (a === 'melee') { if (busy() || P.melee >= 0) return; P.melee = 0; P.struck = false; P.reload = P.heal = -1; play('swipe', .6); return; }
  if (a === 'heal') { if (busy() || P.heal >= 0) return; if (!P.kits) return say('No medkits', 1.4); if (P.hp > 97) return say('Health is full', 1.4); P.heal = 0; P.reload = -1; play('heal'); return; }
  let n = P.gun; if (a === 'swap' || a === 'back') do n = (n + (a === 'swap' ? 1 : 2)) % 3; while (!P.owned[n]); else if (a[0] === 'g') n = +a[1]; if (n !== P.gun && P.owned[n]) { P.gun = n; P.reload = -1; P.cool = .32; P.swap = .3; play('swap'); weapon(); }
}
function moving() { let x = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), y = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0); x += touch.x + (pad.x || 0); y += touch.y + (pad.y || 0); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return { x, y, len: Math.min(1, l) }; }
const noise = (r, p = P.p) => { for (const e of bots) if (!e.dead && e.k && e.state !== 'hunt' && e.p.distanceTo(p) < r && (!e.k.boss || G.stage > 3)) alert(e); };
function alert(e, quiet) { if (e.dead || !['sleep', 'idle', 'search'].includes(e.state)) return; e.state = 'rise'; e.t = 0; e.seen = 1; play(e.k.boss ? 'roar' : 'alert', ...hear(e.p)); if (e.k.boss) { G.shake = Math.max(G.shake, .5); say('The Alpha is awake. Shoot its glowing core.', 4); } if (!quiet) for (const o of bots) if (o !== e && !o.k.boss && o.p.distanceTo(e.p) < 9) alert(o, true); }
const hear = p => { const d = camera.position.distanceTo(p), s = V().subVectors(p, camera.position).normalize(); return [clamp(1.15 - d / 42, 0, 1), -(s.x * Math.cos(P.cy) - s.z * Math.sin(P.cy)) * .8]; };

const o3 = V(), d3 = V(), e3 = V(), n3 = V(), t3 = V(), m3 = V();
function ball(o, d, c, r) { t3.subVectors(c, o); const b = t3.dot(d), q = t3.lengthSq() - b * b; return b > 0 && q < r * r ? b - Math.sqrt(r * r - q) : 1e9; }
function parts(e) { const q = e.r.root, s = e.k.size, w = v => v.clone().multiplyScalar(s).applyAxisAngle(UP, q.rotation.y).add(q.position), f = forward(q.rotation.y); return [['weak', w(e.r.core).addScaledVector(f, .42 * s), .19 * s], ['head', w(e.r.head), .2 * s], ['body', w(e.r.core), .46 * s], ['body', w(e.r.rear), .36 * s]]; }
const UP = V(0, 1, 0);
function shoot() {
  const g = gun(), c = clip(); if (c.mag < 1) { play('empty'); P.cool = .25; act('reload'); return; } c.mag--; P.cool = 1 / g.rate; P.kick = 1; G.fired = (G.fired || 0) + 1; G.shake = Math.max(G.shake, g.pellets > 1 ? .22 : .06); play('shot' + P.gun); noise(g.noise); buzz(g.pellets > 1 ? 40 : 12);
  hero.root.updateMatrixWorld(true); const mz = hero.body.localToWorld(m3.copy(hero.muzzle)); flash.position.copy(mz); flash.intensity = g.pellets > 1 ? 70 : 34; G.flash = g.pellets > 1 ? .8 : .35; const spread = lerp(g.hip, g.spread, hero.s.aim) * (1 + P.bloom * 1.6) * (P.crouch ? .75 : 1); P.bloom = Math.min(1, P.bloom + .16); let any = false;
  const cf = camera.getWorldDirection(V()), right = V().crossVectors(cf, UP).normalize(), up = V().crossVectors(right, cf);
  for (let i = 0; i < g.pellets; i++) {
    const a = rand(0, 2 * PI), s = Math.sqrt(Math.random()) * spread; d3.copy(cf).addScaledVector(right, Math.cos(a) * s).addScaledVector(up, Math.sin(a) * s).normalize(); o3.copy(camera.position).addScaledVector(d3, Math.max(0, V().subVectors(P.p, camera.position).setY(0).dot(cf)) + .25);
    let best = W.ray(o3, d3, g.range), who = null, part = ''; W.normal(n3); let solid = W.hit; for (const e of bots) { if (e.dead) continue; if (ball(o3, d3, t3.clone().copy(e.p).setY(e.p.y + .9 * e.k.size), 1.9 * e.k.size) > best) continue; for (const [nm, p, r] of parts(e)) { const d = ball(o3, d3, p, r); if (d < best) { best = d; who = e; part = nm; } } }
    e3.copy(o3).addScaledVector(d3, best); const dm = V().subVectors(e3, mz), dl = dm.length(); dm.normalize(); const near = dl > .6 ? W.ray(mz, dm, dl - .15) : dl; if (near < dl - .2 && dl > .6) { who = null; solid = W.hit; W.normal(n3); e3.copy(mz).addScaledVector(dm, near); }
    if (i < 4) glow.add(mz.x, mz.y, mz.z, dm.x * 150, dm.y * 150, dm.z * 150, .012, Math.min(.16, dl / 150), 4, 2.6, 1, .8, { stretch: .012 });
    if (who) { any = true; damage(who, g.dmg * (part === 'weak' ? 2.6 : part === 'head' ? 1.6 : 1) * clamp(1.25 - best / g.range * .6, .4, 1), e3, part, d3); } else if (solid || best < g.range - .1) puff(e3, n3, solid?.kind);
  }
  if (any) G.hits = (G.hits || 0) + 1; for (let i = 0; i < 5; i++) glow.add(mz.x, mz.y, mz.z, cf.x * 5 + rand(-1, 1), cf.y * 5 + rand(-1, 1), cf.z * 5 + rand(-1, 1), rand(.03, .09), .05, 6, 3, .9, 1); glow.add(mz.x + cf.x * .1, mz.y, mz.z + cf.z * .1, 0, 0, 0, g.pellets > 1 ? .3 : .17, .05, 5, 2.6, .9, 1); dust.add(mz.x, mz.y, mz.z, cf.x * 1.4, .5, cf.z * 1.4, .05, .7, .7, .66, .58, .16, { grow: .35, drag: 2 });
  P.cp += g.kick * (P.crouch ? .7 : 1); P.cy += rand(-.4, .4) * g.kick;
}
function puff(p, n, kind) { const metal = kind === 'metal', k = metal ? 9 : 4; play(metal ? 'clang' : 'stone', ...hear(p)); for (let i = 0; i < k; i++) glow.add(p.x, p.y, p.z, n.x * 3 + rand(-3, 3), n.y * 3 + rand(-.5, 4), n.z * 3 + rand(-3, 3), .008, rand(.15, .4), 5, 2.6, .8, 1, { fall: 11, stretch: .025 }); if (!metal) for (let i = 0; i < 4; i++) dust.add(p.x, p.y, p.z, n.x * rand(.5, 2) + rand(-.5, .5), n.y * 1.5 + rand(0, .8), n.z * rand(.5, 2) + rand(-.5, .5), .06, rand(.5, 1), .6, .55, .44, .4, { grow: .5, drag: 3 }); }
function sparks(p, d, n, pow = 1) { for (let i = 0; i < n; i++) glow.add(p.x, p.y, p.z, (-d.x + rand(-1, 1)) * 4 * pow, rand(-.5, 1.6) * 4 * pow, (-d.z + rand(-1, 1)) * 4 * pow, .011, rand(.2, .6), 6, 2.4, .6, 1, { fall: 12, stretch: .03, bounce: P.p.y + .03 }); }
function damage(e, n, p, part, d) {
  const weak = part === 'weak' || part === 'head'; if (e.k.plate && part === 'body') n *= e.k.plate; if (['sleep', 'idle'].includes(e.state)) n *= 1.7; e.hp -= n; e.hit = Math.min(1, n / 30); G.mark2 = 1; G.crit = weak; sparks(p, d, weak ? 16 : 7, weak ? 1.3 : 1); play(weak ? 'crit' : 'clang', ...hear(p)); alert(e); e.stun += n; e.show = 4;
  if (e.hp <= 0) return kill(e, d); if (e.stun > e.k.hp * (e.k.boss ? .16 : .42) && !['leap', 'stagger'].includes(e.state)) { e.stun = 0; e.state = 'stagger'; e.t = 0; play('growl', ...hear(e.p)); }
}
function kill(e, d) { e.dead = .001; e.state = 'dead'; G.kills = (G.kills || 0) + 1; G.mark2 = 1.6; play('die', ...hear(e.p)); const p = e.p.clone().setY(e.p.y + .8 * e.k.size); sparks(p, d, e.k.boss ? 90 : 34, 1.8); for (let i = 0; i < 10; i++) dust.add(p.x, p.y, p.z, rand(-1.5, 1.5), rand(.2, 1.6), rand(-1.5, 1.5), .2, rand(1, 2), .1, .1, .1, .5, { grow: .8, drag: 2 }); if (e.k.boss) { G.slow = 1.6; G.shake = 1; for (const o of bots) if (!o.dead) kill(o, d); } else if (Math.random() < .55) item(Math.random() < .25 ? 'med' : 'ammo', e.p.x + rand(-.5, .5), e.p.z + rand(-.5, .5), e.p.y); }
function hurt(n, from, push = 5) { if (P.safe > 0 || P.dead || G.ending || G.god) return false; n *= LEVEL[G.level].hurt; P.hp -= n; P.lastHit = G.t; G.took = (G.took || 0) + n; G.hurt = 1; G.shake = Math.max(G.shake, .35); P.safe = .55; P.heal = -1; if (P.climb) P.climb = null; play('hurt'); buzz(120); if (from) { const d = V().subVectors(P.p, from).setY(0).normalize(); P.v.addScaledVector(d, push); G.from = Math.atan2(-d.x, -d.z); G.fromT = 1; } if (P.hp <= 0) { P.hp = 0; P.dead = .001; G.deaths = (G.deaths || 0) + 1; held.fire = false; } return true; }
const buzz = n => { try { navigator.vibrate?.(n); } catch { /* not supported */ } };

/* ---------- Climbing: looks ahead for a ledge within reach ---------- */
function ledge() { const f = forward(P.yaw); for (const d of [.45, .65, .9]) { const x = P.p.x + f.x * d, z = P.p.z + f.z * d, y = W.floor(x, z, P.p.y, 3.05, .02), h = y - P.p.y; if (h < .5 || h > 3.02) continue; o3.set(P.p.x, y + .5, P.p.z); if (W.ray(o3, f, d + .5) < d + .45) continue; o3.set(P.p.x, P.p.y + .3, P.p.z); if (W.ray(o3, UP, h + .8) < h + .7) continue; const far = W.floor(P.p.x + f.x * (d + 1.05), P.p.z + f.z * (d + 1.05), P.p.y, .5, 0), over = h < 1.3 && far > P.p.y - .6; if (over) { o3.set(P.p.x, y + .45, P.p.z); if (W.ray(o3, f, d + 1.3) < d + 1.2) continue; } return { y, h, d, f, vault: over, end: V(P.p.x + f.x * (over ? d + 1.1 : d + .22), over ? far : y, P.p.z + f.z * (over ? d + 1.1 : d + .22)) }; } return null; }

/* ---------- Every frame: survivor ---------- */
const tipOf = { climb: thumbs ? 'Tap the up arrow to climb' : '<kbd>Space</kbd>Climb', vault: thumbs ? 'Tap the up arrow to vault' : '<kbd>Space</kbd>Vault', kill: thumbs ? 'Strike to take it down' : '<kbd>F</kbd>Take it down' }; let tip = '';
function survivor(dt) {
  const m = moving(), g = gun(), fire = held.fire || pad.fire, wantAim = (held.aim || pad.aim || (fire && P.reload < 0)) && !busy() && P.melee < 0 && P.heal < 0; for (const k of ['rollCd', 'cool', 'safe', 'buf', 'swap', 'coyote']) P[k] -= dt; P.bloom = Math.max(0, P.bloom - dt * 1.5); P.kick = Math.max(0, P.kick - dt * 9);
  const sl = speed * lerp(1, .55, hero.s.aim); P.cy -= look.x * sl; P.cp = clamp(P.cp - look.y * sl, -1.15, 1.05); look.x = look.y = 0; if (P.dead) { P.dead = Math.min(1, P.dead + dt * 1.1); P.v.multiplyScalar(Math.exp(-6 * dt)); if (P.dead >= 1 && !G.over) { G.over = true; setTimeout(() => G.mode === 'play' && die(), 900); } }
  P.hold = wantAim ? .5 : (P.hold || 0) - dt; P.aim = wantAim || (fire && !busy()) || P.hold > 0 && !busy() && P.melee < 0 && P.heal < 0 && P.reload < 0 && !(held.run); if (thumbs && P.aim) assist(dt, fire);
  const fwd = -m.y > .3, run = (keys.ShiftLeft || keys.ShiftRight || touch.run || pad.run) && m.len > .5 && !P.aim && P.reload < 0 && P.heal < 0 && P.melee < 0; if (run) { P.crouch = false; P.hold = 0; }
  if (!P.dead && !G.ending) {
    const dir = P.cy + Math.atan2(-m.x, -m.y), top = run ? 6.1 : P.crouch ? 1.7 : P.aim ? 2.1 : P.reload >= 0 || P.heal >= 0 ? 2.6 : 3.5;
    if (P.roll >= 0) { P.roll += dt / .62; const s = 7.2 * (1 - P.roll * .55); P.v.x = Math.sin(P.yaw) * s; P.v.z = Math.cos(P.yaw) * s; if (P.roll >= 1) P.roll = -1; }
    else if (!P.climb) { const k = P.air ? 2.2 : 11; P.v.x = damp(P.v.x, Math.sin(dir) * top * m.len, k, dt); P.v.z = damp(P.v.z, Math.cos(dir) * top * m.len, k, dt); if (P.aim || P.melee >= 0) P.yaw += wrap(P.cy - P.yaw) * (1 - Math.exp(-18 * dt)); else if (m.len > .1) P.yaw += wrap(dir - P.yaw) * (1 - Math.exp(-(P.air ? 3 : 11) * dt)); }
  } else if (G.ending) { P.v.x = damp(P.v.x, 0, 5, dt); P.v.z = damp(P.v.z, 0, 5, dt); }
  const near = !P.climb && !P.dead && P.roll < 0 && !P.aim ? ledge() : null; let prey = null; if (!busy()) for (const e of bots) if (!e.dead && ['sleep', 'idle'].includes(e.state) && !e.k.boss && e.p.distanceTo(P.p) < 2.3) prey = e; const t = prey ? 'kill' : near ? (near.vault ? 'vault' : 'climb') : ''; if (t !== tip) { tip = t; $('tip').innerHTML = tipOf[t] || ''; }
  if (P.buf > 0 && !busy()) { if (near && !prey) { P.buf = 0; P.climb = { ...near, k: 0, from: P.p.clone(), t: near.vault ? .55 : .55 + near.h * .26 }; P.v.set(0, 0, 0); P.air = false; P.reload = P.heal = P.melee = -1; P.crouch = false; play('cloth'); } else if (!P.air || P.coyote > 0) { P.buf = 0; P.v.y = 6.1; P.air = true; P.coyote = 0; P.fallY = P.p.y; P.crouch = false; play('cloth', .7); } }
  if (P.climb) { const c = P.climb; c.k += dt / c.t; const q = Math.min(1, c.k), up = c.vault ? Math.sin(Math.min(1, q * 1.15) * PI) * (c.h * .82) : 0; if (c.vault) { P.p.lerpVectors(c.from, c.end, q); P.p.y = lerp(c.from.y, c.end.y, smooth(q)) + up; } else { const a = smooth(q / .78), b = smooth((q - .62) / .38); P.p.set(lerp(c.from.x + c.f.x * (c.d - .5) * a, c.end.x, b), lerp(c.from.y, c.y, a), lerp(c.from.z + c.f.z * (c.d - .5) * a, c.end.z, b)); } P.yaw = Math.atan2(c.f.x, c.f.z); if (q >= 1) { P.p.copy(c.end); P.climb = null; if (c.vault) forward(P.yaw, P.v).multiplyScalar(3); play('land', .4); } }
  else {
    P.v.y -= 17 * dt; const n = Math.ceil(Math.hypot(P.v.x, P.v.y, P.v.z) * dt / .25) || 1; for (let i = 0; i < n; i++) { P.p.addScaledVector(P.v, dt / n); W.push(P.p, .34, P.crouch ? 1.1 : 1.65); const y = W.floor(P.p.x, P.p.z, P.p.y, P.v.y > 0 ? .02 : .48); if (P.p.y <= y + .001 || (!P.air && P.p.y - y < .42 && P.v.y <= 0)) { if (P.air) { const d = P.fallY - y; play('land', clamp(.3 + d * .12, .2, 1)); if (d > 4.2) { P.safe = 0; hurt((d - 3.6) * 13); } noise(4); } P.p.y = y; P.v.y = 0; P.air = false; P.fallY = y; P.coyote = .12; } else { if (P.p.y - y > .42) P.air = true; P.fallY = Math.max(P.fallY, P.p.y); } }
    for (const e of bots) { if (e.dead) continue; const dx = P.p.x - e.p.x, dz = P.p.z - e.p.z, d = Math.hypot(dx, dz), r = .34 + .5 * e.k.size; if (d < r && d > .01 && P.roll < 0 && Math.abs(P.p.y - e.p.y) < 1.2) { P.p.x += dx / d * (r - d); P.p.z += dz / d * (r - d); } }
    if (P.p.y < level(P.p.z) - 7 && !P.dead) { const s = P.p.z < -151 ? -154.5 : -147; P.p.set(0, FLOOR, s); P.v.set(0, 0, 0); P.air = false; P.fallY = FLOOR; P.safe = 0; hurt(25); say('Sprint, then jump the gap', 3); }
  }
  if (P.trigger || (fire && g.auto)) { if (P.cool <= 0 && !busy() && P.reload < 0 && P.melee < 0 && P.heal < 0 && hero.s.aim > .72) { shoot(); P.trigger = false; } else if (P.reload >= 0 || busy()) P.trigger = false; P.held = .35; } if (P.trigger && !fire && (P.held -= dt) < 0) P.trigger = false; if (P.trigger) { P.aim = true; P.hold = .5; }
  if (P.reload >= 0) { const o = P.reload; P.reload += dt / g.reload; if (o < .62 && P.reload >= .62) play('in'); if (o < .88 && P.reload >= .88) play('rack'); if (P.reload >= 1) { const c = clip(), n = Math.min(g.mag - c.mag, c.res); c.mag += n; c.res -= n; P.reload = -1; } }
  if (P.melee >= 0) { P.melee += dt / .55; if (P.melee > .42 && !P.struck) { P.struck = true; const f = forward(P.cy); for (const e of bots) { if (e.dead) continue; const d = V().subVectors(e.p, P.p).setY(0), l = d.length(); if (l < 1.5 + .75 * e.k.size && d.normalize().dot(f) > .25) { const q = ['sleep', 'idle'].includes(e.state) && !e.k.boss; play('thud'); G.shake = .25; damage(e, q ? 999 : 38, e.p.clone().setY(e.p.y + 1), 'body', f); if (!e.dead && !e.k.boss) { e.state = 'stagger'; e.t = 0; } } } } if (P.melee >= 1) P.melee = -1; }
  if (P.heal >= 0) { P.heal += dt / 1.7; if (P.heal >= 1) { P.heal = -1; P.kits--; P.hp = Math.min(100, P.hp + 55); play('pick'); } } else if (G.t - P.lastHit > 7 && P.hp < 35 && !P.dead) P.hp = Math.min(35, P.hp + dt * 4);
  for (let i = items.length; i--;) { const it = items[i]; it.halo.material.opacity = .35 + .25 * Math.sin(G.t * 4); if (it.g.position.distanceTo(P.p) > 1.25) continue; if (it.type === 'med') { if (P.kits >= 3) continue; P.kits++; say('Picked up a medkit', 1.6); } else if (it.type === 'gun') { P.owned[1] = true; P.gun = 1; P.cool = .5; weapon(); say('Breaker shotgun: devastating up close', 3.5); } else { GUNS.forEach((q, k) => { P.guns[k].res = Math.min(q.max, P.guns[k].res + [40, 8, 15][k]); }); say('Picked up ammo', 1.4); } play('pick'); scene.remove(it.g); items.splice(i, 1); }
  /* pose */
  const c = Math.cos(P.yaw), s = Math.sin(P.yaw), vx = P.v.x * c - P.v.z * s, vz = P.v.x * s + P.v.z * c; hero.root.position.copy(P.p); hero.root.rotation.y = P.yaw;
  hero.pose({ vx: P.climb || P.roll >= 0 ? 0 : vx, vz: P.climb || P.roll >= 0 ? 0 : vz, aim: P.aim || P.trigger, crouch: P.crouch, sprint: run && Math.hypot(vx, vz) > 4, pitch: P.cp, air: P.air && !P.climb, vy: P.v.y, gun: P.gun, kick: P.kick, reload: P.reload, roll: P.roll, melee: P.melee, heal: P.heal, dead: P.dead, look: clamp(wrap(P.cy - P.yaw), -1, 1), owned: P.owned, climb: P.climb && { k: Math.min(1, P.climb.k), y: P.climb.y - P.p.y, z: P.climb.d - .1 - Math.hypot(P.p.x - P.climb.from.x, P.p.z - P.climb.from.z), vault: P.climb.vault } }, dt);
  if (hero.step && !P.air && !busy()) { const b = W.near(P.p.z).find(b => b.bus); play(b && P.p.y > 2.5 && P.p.y < 3.2 ? 'metal' : 'step', P.crouch ? .25 : run ? .9 : .5); if (run) { noise(7); if (P.p.y < 1 || P.p.y > 10) dust.add(P.p.x, P.p.y + .05, P.p.z, rand(-.3, .3), .3, rand(-.3, .3), .1, .7, .5, .44, .32, .22, { grow: .5, drag: 2 }); } }
}
/* On touch screens the aim leans gently towards the nearest robot close to the crosshair. */
function assist(dt, fire) { let best = .2, by = 0, bp = 0; for (const e of bots) { if (e.dead) continue; const p = parts(e)[0][1]; t3.subVectors(p, camera.position); const d = t3.length(), y = wrap(Math.atan2(t3.x, t3.z) - P.cy), q = Math.asin(t3.y / d) - P.cp, a = Math.hypot(y, q); if (a < best + .5 / d && d < 34 && e.sight) { best = a; by = y; bp = q; } } const k = 1 - Math.exp(-(fire ? 7 : 3.5) * dt); P.cy += by * k; P.cp += bp * k; }

/* ---------- Every frame: robots ---------- */
function robots(dt) {
  let attackers = bots.filter(e => ['wind', 'leap', 'swipe', 'charge', 'jump'].includes(e.state)).length, danger = 0; const L = LEVEL[G.level];
  for (const e of bots) {
    const r = e.r, k = e.k; if (e.dead) { e.dead = Math.min(1, e.dead + dt * 1.5); r.root.visible = e.p.distanceTo(P.p) < 60; r.pose({ speed: 0, turn: 0, wind: 0, leap: 0, hit: 0, dead: e.dead, look: 0, swipe: -1 }, dt); const y = W.floor(e.p.x, e.p.z, e.p.y, .6); if (e.p.y > y && y > -50) e.p.y = Math.max(y, e.p.y - dt * 7); if (Math.random() < dt * 2 && e.dead >= 1 && e.p.distanceTo(P.p) < 20) sparks(V(e.p.x + rand(-.3, .3), e.p.y + .4, e.p.z + rand(-.3, .3)), V(), 3, .5); continue; }
    const d = V().subVectors(P.p, e.p), dy = d.y, dist = d.setY(0).length(); d.divideScalar(dist || 1); r.root.visible = dist < 75; if (dist > 75) continue; e.t += dt; e.cd -= dt; e.hit = Math.max(0, e.hit - dt * 6); e.stun = Math.max(0, e.stun - dt * 14); e.show = (e.show || 0) - dt; const toward = Math.atan2(d.x, d.z), off = wrap(toward - e.yaw);
    if ((e.look -= dt) < 0) { e.look = .18; o3.copy(e.p).setY(e.p.y + 1.1 * k.size); t3.copy(P.p).setY(P.p.y + (P.crouch ? .75 : 1.3)).sub(o3); const l = t3.length(); e.sight = W.ray(o3, t3.normalize().clone(), l, true) >= l - .1; }
    let sp = 0, face = e.yaw, rate = 5, wind = 0, leap = 0, swipe = -1, go = null; const calm = P.dead || G.ending;
    if (e.state === 'sleep' || e.state === 'idle') {
      const range = (P.crouch ? 6 : Math.hypot(P.v.x, P.v.z) > 4.5 ? 17 : 12) * L.notice, can = e.sight && dist < range && Math.abs(dy) < 3 && (e.state === 'sleep' ? dist < (P.crouch ? 1.4 : 5) : Math.abs(off) < 1.15 || dist < (P.crouch ? 1.2 : 3)); e.seen = clamp(e.seen + (can ? dt * (1.9 - dist / range) * 1.1 : -dt * .5), 0, 1); if (k.boss) { if (P.p.z < -193) alert(e); } else if (e.seen >= 1) alert(e);
      if (e.state === 'idle' && e.walk) { const w = e.walk[e.wi ||= 0], dx = w[0] - e.p.x, dz = w[1] - e.p.z; if (Math.hypot(dx, dz) < .7) { if ((e.rest = (e.rest || 0) + dt) > 2.5) { e.rest = 0; e.wi = (e.wi + 1) % e.walk.length; } } else { go = way.set(dx, 0, dz).normalize().clone(); sp = 1.2; } }
    } else if (e.state === 'rise') { face = toward; wind = Math.sin(Math.min(1, e.t / .7) * PI) * .8; if (e.t > (k.boss ? 1.6 : .7)) { e.state = 'hunt'; e.t = 0; } }
    else if (e.state === 'stagger') { if (e.t > (k.boss ? .9 : .65)) { e.state = 'hunt'; e.t = 0; e.cd = Math.max(e.cd, .25); } }
    else if (e.state === 'hunt' && !calm) {
      danger = 1; face = toward; const max = k.boss ? 9 : G.level === 'hard' ? 3 : 2, free = attackers < max || k.boss; if (dist > (free || dist > 9 ? 1.1 + .7 * k.size : 6.5)) { go = e.sight && dist < 5 ? d.clone() : route(e.p).clone(); sp = k.speed * (dist > 12 ? 1.1 : free ? .9 : .6); if (dist > 6) face = Math.atan2(go.x, go.z); } else if (!free) { go = V(-d.z * e.side, 0, d.x * e.side); sp = 1.7; if (Math.random() < dt * .4) e.side *= -1; }
      if (e.cd <= 0 && free && Math.abs(dy) < 1.6) {
        if (k.boss && e.hp < e.max * .5 && !G.adds) { G.adds = true; play('roar', ...hear(e.p)); say('It is calling the pack', 2.5); spawn('hound', -8, -224, { hunt: true }); spawn('hound', 9, -224, { hunt: true }); e.cd = 1; }
        else if (k.boss && dist > 3.5 && dist < 17 && Math.random() < .45) { e.state = 'jump'; e.t = 0; e.vy = 9.5; e.to = P.p.clone().addScaledVector(P.v, .5); play('leap', ...hear(e.p)); attackers++; }
        else if (dist < 1.35 + 1.0 * k.size) { e.state = 'swipe'; e.t = 0; e.did = false; play('growl', ...hear(e.p)); attackers++; } else if (e.sight && dist > 3 && dist < k.leap && Math.abs(off) < .5) { e.state = 'wind'; e.t = 0; play('growl', ...hear(e.p)); attackers++; } else e.cd = .15; }
      if (Math.random() < dt * .25) play('growl', ...hear(e.p).map((x, i) => i ? x : x * .6));
    } else if (e.state === 'wind') { danger = 1; face = toward; rate = 9; wind = 1; if (e.t > (k.boss ? .6 : .48)) { e.state = 'leap'; e.t = 0; e.did = false; const T = clamp(dist / (k.boss ? 13 : 11.5), .3, .62); e.dur = T; e.v.copy(P.p).addScaledVector(P.v, .22).sub(e.p).setY(0).multiplyScalar(1 / T); const l = e.v.length(); e.v.multiplyScalar(Math.min(1, (k.leap + 2) / T / l) + .08); e.vy = 8.5 * T; play('leap', ...hear(e.p)); } }
    else if (e.state === 'leap') { danger = 1; leap = 1; face = Math.atan2(e.v.x, e.v.z); e.vy -= 17 * dt; e.p.y += e.vy * dt; e.p.addScaledVector(e.v, dt); if (!e.did && dist < .75 + .6 * k.size && Math.abs(dy) < 1.5) e.did = hurt(k.dmg, e.p, 7); if (e.t > e.dur && e.p.y <= W.floor(e.p.x, e.p.z, e.p.y, .7) + .05) { e.state = 'rest'; e.t = 0; e.cd = rand(1, 2.2); play('land', ...hear(e.p)); ring(e.p, .5); } }
    else if (e.state === 'jump') { danger = 1; leap = 1; face = toward; e.vy -= 15 * dt; e.p.y += e.vy * dt; go = null; e.p.x = damp(e.p.x, e.to.x, 2.6, dt); e.p.z = damp(e.p.z, e.to.z, 2.6, dt); if (e.t > .3 && e.p.y <= W.floor(e.p.x, e.p.z, e.p.y, .7)) { e.state = 'rest'; e.t = 0; e.cd = rand(.9, 1.8); play('slam', ...hear(e.p)); G.shake = Math.max(G.shake, .7); waves.push({ p: e.p.clone(), r: 1, did: false }); ring(e.p, 1.6); } }
    else if (e.state === 'swipe') { danger = 1; face = toward; rate = e.t < .28 ? 9 : 2; wind = e.t < .28 ? .5 : 0; swipe = clamp((e.t - .22) / .34, 0, 1) || -1; if (e.t > .34 && !e.did && e.t < .55) { if (dist < 1.3 + .95 * k.size && Math.abs(off) < 1.1 && Math.abs(dy) < 1.4) e.did = hurt(k.dmg * .8, e.p, 5); } if (e.t > .24 && !e.sw) { e.sw = true; play('swipe', ...hear(e.p)); } if (e.t > .75) { e.state = 'hunt'; e.sw = false; e.cd = rand(.5, 1.3) / (G.level === 'hard' ? 1.5 : 1); } }
    else if (e.state === 'rest') { danger = 1; if (e.t > (k.boss ? .65 : .5)) e.state = 'hunt'; }
    if (go) { e.v.x = damp(e.v.x, go.x * sp, 6, dt); e.v.z = damp(e.v.z, go.z * sp, 6, dt); if (e.state === 'idle') face = Math.atan2(go.x, go.z); } else if (!leap) { e.v.x = damp(e.v.x, 0, 8, dt); e.v.z = damp(e.v.z, 0, 8, dt); }
    const turn = wrap(face - e.yaw); e.yaw += turn * (1 - Math.exp(-rate * dt)); if (!leap) { e.p.x += e.v.x * dt; e.p.z += e.v.z * dt; } for (const o of bots) if (o !== e && !o.dead) { const x = e.p.x - o.p.x, z = e.p.z - o.p.z, q = Math.hypot(x, z), m = .62 * (k.size + o.k.size); if (q < m && q > .01) { e.p.x += x / q * (m - q) * .5; e.p.z += z / q * (m - q) * .5; } }
    W.push(e.p, .5 * Math.min(k.size, 1.5), 1.2, leap ? 1.25 : .5); const y = W.floor(e.p.x, e.p.z, e.p.y, leap ? 1.2 : .6); if (!leap || e.p.y < y) { if (y < -50) { const s = route(e.p); e.p.addScaledVector(s, .2); } else e.p.y = e.p.y < y ? y : Math.max(y, e.p.y - 9 * dt); }
    r.root.rotation.y = e.yaw; r.pose({ speed: leap ? 0 : Math.hypot(e.v.x, e.v.z), turn: clamp(turn, -1, 1), wind, leap, hit: e.hit, dead: 0, look: clamp(off, -.9, .9) * (e.state === 'sleep' ? 0 : 1), swipe, sleep: e.state === 'sleep' }, dt); if (r.step) play('servo', ...hear(e.p).map((x, i) => i ? x : x * Math.min(1, k.size * .6)));
  }
  for (let i = waves.length; i--;) { const w = waves[i]; w.r += dt * 11; const q = Math.hypot(P.p.x - w.p.x, P.p.z - w.p.z); if (!w.did && Math.abs(q - w.r) < .6 && P.p.y < w.p.y + .35 && q > 1) { w.did = true; hurt(26, w.p, 7); } for (let j = 0; j < 5; j++) { const a = rand(0, 2 * PI); dust.add(w.p.x + Math.cos(a) * w.r, w.p.y + .1, w.p.z + Math.sin(a) * w.r, Math.cos(a) * 3, rand(.6, 1.8), Math.sin(a) * 3, .16, .5, .62, .54, .4, .5, { grow: .7, drag: 3 }); glow.add(w.p.x + Math.cos(a) * w.r, w.p.y + .08, w.p.z + Math.sin(a) * w.r, Math.cos(a) * 4, 1.5, Math.sin(a) * 4, .02, .3, 5, 2, .5, 1, { fall: 9, stretch: .04 }); } if (w.r > 12) waves.splice(i, 1); }
  G.danger = damp(G.danger, danger, danger ? 3 : .6, dt);
}
function ring(p, s) { for (let i = 0; i < 16 * s + 6; i++) { const a = rand(0, 2 * PI); dust.add(p.x, p.y + .1, p.z, Math.cos(a) * 3.5 * s, rand(.3, 1.4), Math.sin(a) * 3.5 * s, .14, rand(.5, 1), .55, .48, .36, .4, { grow: .8, drag: 3 }); } }

/* ---------- Story ---------- */
function story(dt) {
  const z = P.p.z, left = bots.filter(e => !e.dead && !e.k.boss && e.p.z < -58 && e.p.z > -103).length; G.hint ??= 0;
  if (G.stage === 0) { if (G.hint === 0 && G.t > 1) { G.hint = 1; say(thumbs ? 'A robot is patrolling ahead. Crouch to sneak, or open fire.' : 'A robot is patrolling ahead. Crouch with C to sneak, or open fire.', 5); } if (G.hint === 1 && z < -41) { G.hint = 2; say('Climb onto the bus, run along its roof and jump for the ledge', 5); } if (z < -59.5 && P.p.y > 4) save(1); }
  if (G.stage === 1) {
    if (G.wave === 0 && z < -66) { G.wave = 1; spawn('hound', 11, -97, { hunt: true }); spawn('hound', -2, -99, { hunt: true }); play('alert'); say('They heard you. Use the rubble for cover.', 3.5); }
    if (G.wave === 1 && !left) { G.wave = 2; G.gap = 2.2; } if (G.wave === 2 && (G.gap -= dt) < 0) { G.wave = 3; spawn('brute', 2, -98.5, { hunt: true }); spawn('hound', 12.5, -61.5, { hunt: true }); spawn('hound', -12, -95, { hunt: true }); play('roar', .7); say('A brute. Its plates stop bullets: hit the glowing core.', 4); }
    if (G.wave === 3 && !left) { G.wave = 4; G.slabT = 0; world.beamFall.visible = true; play('creak'); say('The ceiling is coming down', 2.5); }
    if (G.wave === 4) { G.slabT += dt; const b = world.beamFall, q = clamp((G.slabT - .9) / .9, 0, 1), f = q * q; b.position.set(lerp(5, 2.6, f), lerp(15.5, FLOOR + 1.4, f), lerp(-97, -99.6, f)); b.rotation.set(0, .5 * f, lerp(.9, 1.35, f)); if (q >= 1 && !G.open) { G.open = true; play('crash'); G.shake = 1; world.slabSolid.on = false; cells(); for (let i = 0; i < 46; i++) { const x = rand(-2, 2); dust.add(x, FLOOR + rand(0, 3), -101 + rand(-.5, 1), rand(-2, 2), rand(0, 2), rand(0, 4), .4, rand(1.2, 3), .5, .44, .34, .5, { grow: 1.3, drag: 1.6 }); } sparks(V(0, FLOOR + 1.5, -101), V(0, 0, -1), 40, 1.6); } if (G.open) { world.slab.position.y -= dt * 9; if (world.slab.position.y < 0) { world.slab.visible = false; G.wave = 5; save(2); goal('The way out is open. Go through the door.'); } } }
  }
  if (G.stage === 2 && z < -104 && !G.h2) { G.h2 = 1; goal('Follow the corridor to daylight'); say('One of them is resting ahead. Get close quietly and strike.', 4.5); } if (G.stage === 2 && z < -135.5) { save(3); }
  if (G.stage === 3) {
    if (z < -144 && !G.h3) { G.h3 = 1; say(thumbs ? 'Push the stick to its edge to sprint, then jump the gap' : 'Hold Shift to sprint, then press Space to jump the gap', 4); }
    if (G.crane < 0 && z < -155.5) { G.crane = 0; play('creak'); G.shake = .3; say('The crane! Get clear!', 2); } if (G.crane >= 0 && G.crane < 9) { G.crane += dt; const q = clamp((G.crane - .9) / .85, 0, 1); world.crane.rotation.z = lerp(-.05, 1.33, q * q); if (q < 1) { if (Math.random() < .4) dust.add(rand(-2, 2), FLOOR + rand(3, 8), -161.5, 0, -2, 0, .1, .8, .5, .4, .3, .4, { grow: .4 }); } else if (!world.craneSolid.on) { world.craneSolid.on = true; cells(); play('crash'); G.shake = 1.1; if (Math.abs(z + 161.5) < 2.1) { hurt(38, V(P.p.x, 0, -161.5), 9); P.p.z = -161.5 + (z > -161.5 ? 1.2 : -1.2); } for (let i = 0; i < 40; i++) dust.add(rand(-2.3, 2.3), FLOOR + .2, -161.5 + rand(-.8, .8), rand(-2, 2), rand(.5, 3), rand(-3, 3), .3, rand(.8, 2), .5, .42, .3, .5, { grow: 1.1, drag: 2 }); sparks(V(0, FLOOR + .5, -161.5), V(), 46, 1.5); spawn('hound', -.9, -171, { hunt: true }); spawn('hound', .9, -171.5, { hunt: true }); } } if (world.craneSolid.on && !G.h4 && z < -163) { G.h4 = 1; goal('Take the stairs to the roof'); }
    if (z < -187 && P.p.y > 10) save(4);
  }
  if (G.stage === 4) { const b = G.boss; $('boss').hidden = !(b && !['sleep', 'idle'].includes(b.state) && b.dead < 1); if (b) $('boss').querySelector('b').style.transform = `scaleX(${Math.max(0, b.hp / b.max)})`; if (b?.dead && !G.h5) { G.h5 = 1; goal('Walk to the edge and find the signal tower'); play('goal'); } if (b?.dead >= 1 && z < -222.5 && !G.ending) { G.ending = true; G.end = 0; held.fire = held.aim = false; } if (G.ending && (G.end += dt) > 1.6 && G.mode === 'play') win(); } else $('boss').hidden = true;
  const M = G.stage === 0 ? (z > -45 ? [0, 3.6, -46] : [0, 6, -58]) : G.stage === 1 ? (G.wave ? null : [0, 6, -80]) : G.stage === 2 ? [0, 6, z > -102 ? -102 : -134] : G.stage === 3 ? (z > -172 ? [0, 6, -173] : [0, 12, -187]) : G.h5 ? [0, 12, -225] : null; G.mark = M;
}

/* ---------- Camera ---------- */
const cam = { dist: 2.7, side: .55, h: 1.5, fov: 60, p: V() };
function cameraStep(dt) {
  const a = hero.s.aim, tall = innerHeight > innerWidth; cam.h = damp(cam.h, P.roll >= 0 ? 1.05 : P.crouch ? 1.12 : P.dead ? .8 : 1.56, 9, dt); const want = lerp(tall ? 3.2 : 2.75, tall ? 1.9 : 1.45, a), side = lerp(tall ? .32 : .55, tall ? .42 : .6, a); cam.side = damp(cam.side, side, 10, dt); cam.fov = damp(cam.fov, lerp(hero.s.sprint > .5 ? 66 : 60, gun().zoom, a) * (tall ? 1.18 : 1), 10, dt);
  if (G.ending) P.cp = damp(P.cp, .1, 2, dt), P.cy += wrap(PI - .12 - P.cy) * (1 - Math.exp(-2 * dt)); cam.p.x = P.p.x; cam.p.z = P.p.z; cam.p.y = Math.abs(cam.p.y - P.p.y) > 4 ? P.p.y : damp(cam.p.y, P.p.y, P.climb ? 7 : 16, dt);
  const f = V(Math.sin(P.cy) * Math.cos(P.cp), Math.sin(P.cp), Math.cos(P.cy) * Math.cos(P.cp)), r = V(-Math.cos(P.cy), 0, Math.sin(P.cy)), o = cam.p.clone(); o.y += cam.h; const sd = Math.min(cam.side, W.ray(o, r, cam.side + .2) - .18); o.addScaledVector(r, Math.max(0, sd)); const back = f.clone().negate(), hit = W.ray(o, back, want + .2) - .2; cam.dist = hit < cam.dist ? Math.max(.25, hit) : damp(cam.dist, Math.min(want, hit), 7, dt); camera.position.copy(o).addScaledVector(back, cam.dist);
  const fl = W.floor(camera.position.x, camera.position.z, P.p.y + .5, .5); camera.position.y = Math.max(camera.position.y, fl > -50 ? fl + .18 : -99); G.shake = Math.max(0, G.shake - dt * 1.9); const s = G.shake * G.shake * .14; camera.position.x += Math.sin(G.t * 61) * s; camera.position.y += Math.sin(G.t * 73 + 1) * s; camera.fov = cam.fov; camera.updateProjectionMatrix(); camera.lookAt(o3.copy(camera.position).add(f)); camera.rotateZ(Math.sin(G.t * 53) * s * .25); hero.root.visible = cam.dist > .5;
  const q = 2 * 24 / sun.shadow.mapSize.x, c = V(Math.round((P.p.x + f.x * 11) / q / 8) * q * 8, Math.round(P.p.y), Math.round((P.p.z + f.z * 11) / q / 8) * q * 8); sun.target.position.copy(c); sun.position.copy(c).addScaledVector(SUN, 60);
  const dark = P.p.z < -102 && P.p.z > -133 ? 1 : 0; torch.intensity = damp(torch.intensity, dark * 130, 5, dt); torch.position.copy(P.p).addScaledVector(r, -.1).setY(P.p.y + 1.35); torch.target.position.copy(torch.position).addScaledVector(f, 6);
}

/* ---------- On-screen display ---------- */
const at = V(); function onScreen(p) { at.copy(p).project(camera); return at.z < 1 && Math.abs(at.x) < 1.1 ? [(at.x * .5 + .5) * innerWidth, (.5 - at.y * .5) * innerHeight] : null; }
let was = ''; function weapon() { $('gun').textContent = gun().name; $('slots').innerHTML = P.owned.map((o, i) => `<span class="${i === P.gun ? 'on' : o ? 'own' : ''}"></span>`).join(''); }
function hands() { $('touch').hidden = !thumbs || G.mode !== 'play'; }
function display(dt) {
  if ((sayT -= dt) < 0) $('say').classList.remove('on'); const c = clip(), t = [c.mag, c.res, P.kits, Math.ceil(P.hp)].join(); if (t !== was) { was = t; $('ammo').firstElementChild.textContent = c.mag; $('ammo').lastElementChild.textContent = c.res; $('ammo').classList.toggle('low', c.mag <= gun().mag * .25); $('hp').firstElementChild.style.width = P.hp + '%'; $('hp').classList.toggle('low', P.hp < 35); $('kits').textContent = `Medkits ${P.kits}`; }
  const g = hud, w = innerWidth, h = innerHeight, x = w / 2, y = h / 2; g.clearRect(0, 0, w, h); if (P.dead || G.ending) return; const a = hero.s.aim;
  if (P.reload >= 0 || P.heal >= 0) { g.lineWidth = 4; g.strokeStyle = 'rgb(244 241 228/.25)'; g.beginPath(); g.arc(x, y, 22, 0, 7); g.stroke(); g.strokeStyle = '#ffb65c'; g.beginPath(); g.arc(x, y, 22, -PI / 2, -PI / 2 + 2 * PI * Math.max(P.reload, P.heal)); g.stroke(); }
  else if (!P.climb) { const s = 5 + (lerp(gun().hip, gun().spread, a) * (1 + P.bloom * 1.6)) * h * 1.1 + P.kick * 5; g.strokeStyle = `rgb(244 241 228/${.35 + a * .6})`; g.lineWidth = 2; g.shadowColor = '#000'; g.shadowBlur = 3; g.beginPath(); for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(x + i * s, y + j * s); g.lineTo(x + i * (s + 8), y + j * (s + 8)); } g.stroke(); g.fillStyle = '#f4f1e4'; g.fillRect(x - 1, y - 1, 2, 2); g.shadowBlur = 0; }
  if ((G.mark2 -= dt * 4) > 0) { g.strokeStyle = G.crit ? '#ffb65c' : '#fff'; g.globalAlpha = Math.min(1, G.mark2); g.lineWidth = 3; g.beginPath(); for (const [i, j] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { g.moveTo(x + i * 9, y + j * 9); g.lineTo(x + i * 18, y + j * 18); } g.stroke(); g.globalAlpha = 1; }
  if ((G.fromT = (G.fromT || 0) - dt) > 0) { const q = wrap(G.from + PI - P.cy); g.strokeStyle = `rgb(255 90 60/${G.fromT})`; g.lineWidth = 10; g.beginPath(); const c0 = -q - PI / 2; g.arc(x, y, Math.min(w, h) * .3, c0 - .35, c0 + .35); g.stroke(); }
  for (const e of bots) { if (e.dead || !e.r.root.visible) continue; const p = onScreen(t3.copy(e.p).setY(e.p.y + 1.75 * e.k.size)); if (!p) continue; if (['sleep', 'idle'].includes(e.state)) { if (e.seen > .02) { g.lineWidth = 4; g.strokeStyle = 'rgb(0 0 0/.5)'; g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.stroke(); g.strokeStyle = e.seen > .6 ? '#ff5a3c' : '#f4f1e4'; g.beginPath(); g.arc(p[0], p[1], 11, -PI / 2, -PI / 2 + e.seen * 2 * PI); g.stroke(); } } else if (e.show > 0 && !e.k.boss) { g.fillStyle = 'rgb(10 12 8/.6)'; g.fillRect(p[0] - 26, p[1], 52, 5); g.fillStyle = '#ff5a3c'; g.fillRect(p[0] - 26, p[1], 52 * e.hp / e.max, 5); } }
  if (G.mark) { const m = t3.set(...G.mark), d = Math.round(m.distanceTo(P.p)); const p = onScreen(m); if (p && d > 4) { const X = clamp(p[0], 30, w - 30), Y = clamp(p[1], 60, h - 60); g.save(); g.translate(X, Y); g.rotate(PI / 4); g.strokeStyle = '#ffb65c'; g.lineWidth = 2.5; g.strokeRect(-6, -6, 12, 12); g.restore(); g.font = '600 14px Barlow,sans-serif'; g.textAlign = 'center'; g.fillStyle = '#f4f1e4'; g.shadowColor = '#000'; g.shadowBlur = 4; g.fillText(d + ' m', X, Y + 26); g.shadowBlur = 0; } }
  if (!thumbs) minimap();
}
function minimap() {
  const g = mapG, S = 220, k = 6.2; g.clearRect(0, 0, S, S); g.save(); g.beginPath(); g.arc(110, 110, 106, 0, 7); g.fillStyle = 'rgb(16 19 14/.62)'; g.fill(); g.clip(); g.translate(110, 110); g.rotate(P.cy + PI); g.scale(-k, -k); g.scale(-1, 1); g.translate(-P.p.x, P.p.z); // north is -z
  g.fillStyle = 'rgb(200 205 180/.34)'; const y = P.p.y; for (const b of W.list) { if (!b.on || b.thin || Math.abs(b.z - P.p.z) > 24 || b.y1 < y + .5 || b.y0 > y + 1.5) continue; g.save(); g.translate(b.x, -b.z); g.transform(b.c, b.s, -b.s, b.c, 0, 0); g.fillRect(-b.hx, -b.hz, b.hx * 2, b.hz * 2); g.restore(); }
  for (const i of items) { g.fillStyle = '#ffb65c'; g.beginPath(); g.arc(i.g.position.x, -i.g.position.z, .5, 0, 7); g.fill(); } for (const e of bots) { if (e.dead || Math.abs(e.p.y - y) > 4) continue; g.fillStyle = ['sleep', 'idle'].includes(e.state) ? '#d8d4c0' : '#ff5a3c'; g.beginPath(); g.arc(e.p.x, -e.p.z, .75 * e.k.size, 0, 7); g.fill(); } g.restore();
  g.save(); g.translate(110, 110); g.rotate(-wrap(P.yaw - P.cy)); g.fillStyle = '#f4f1e4'; g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.fill(); g.restore();
}

/* ---------- Screens ---------- */
const show = id => { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; $('hud').hidden = id === 'title' || id === 'won'; hands(); const b = id ? $(id).querySelector('button:not(:disabled)') : null; if (!thumbs) b?.focus({ preventScroll: true }); };
function begin(lv) { wake(); G.level = lv; G.t = 0; Object.assign(G, { mode: 'play', fired: 0, hits: 0, kills: 0, took: 0, deaths: 0, hint: 0, over: false, h2: 0, h3: 0, h4: 0, h5: 0, began: 0 }); saved = kit(); const f = $('film'); f.pause(); $('won').classList.remove('done'); stage(0); show(''); lock(); }
function pause() { if (G.mode !== 'play' || P.dead) return; G.mode = 'paused'; held.fire = held.aim = false; document.querySelector('[data-act=aim]').classList.remove('on'); document.exitPointerLock?.(); hush(); show('paused'); }
function resume() { G.mode = 'play'; wake(); show(''); lock(); }
function die() { G.mode = 'over'; document.exitPointerLock?.(); show('over-screen'); }
function retry() { G.mode = 'play'; G.over = false; saved.hp = 100; saved.kits = Math.max(saved.kits, 1); saved.guns.forEach((g, i) => { g.res = Math.max(g.res, GUNS[i].reserve >> 1); }); G.h2 = G.h3 = G.h4 = G.h5 = 0; wake(); stage(G.stage); show(''); lock(); }
function win() {
  G.mode = 'won'; document.exitPointerLock?.(); const acc = G.fired ? Math.round(G.hits / G.fired * 100) : 0, T = Math.round(G.t), sc = (G.deaths ? 0 : 2) + (acc > 55 ? 1 : 0) + (T < 420 ? 1 : 0) + (G.took < 120 ? 1 : 0), rank = ['C', 'C', 'B', 'B', 'A', 'S'][sc];
  $('stats').replaceChildren(...[['Rank', rank], ['Time', `${Math.floor(T / 60)}:${String(T % 60).padStart(2, '0')}`], ['Accuracy', acc + '%'], ['Robots', G.kills], ['Deaths', G.deaths]].map(([k, v]) => { const d = document.createElement('div'), a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; d.append(a, b); return d; }));
  show('won'); const f = $('film'), done = () => $('won').classList.add('done'); f.onended = f.onerror = done; f.currentTime = 0; f.volume = .8; f.play().catch(done); setTimeout(done, 9000);
}
$('start').onclick = () => begin('normal'); $('hard').onclick = () => begin('hard'); $('again').onclick = () => begin('normal'); $('againhard').onclick = () => begin('hard'); $('resume').onclick = resume; $('restart').onclick = () => begin(G.level); $('retry').onclick = retry; $('pause').onclick = pause;
$('speed').oninput = e => { speed = +e.target.value; try { localStorage.setItem('rooftop-look', speed); } catch { /* optional */ } }; $('sound').oninput = e => { volume(+e.target.value); try { localStorage.setItem('rooftop-sound', e.target.value); } catch { /* optional */ } };

/* ---------- Main loop ---------- */
let last = 0, path = 0;
function tick(dt) { G.t += dt; gamepad(dt); if (G.mode !== 'play') return; if ((path -= dt) < 0) { path = .25; flow(); } survivor(dt); robots(dt); story(dt); }
function frame(now) {
  requestAnimationFrame(frame); let real = Math.min(.1, (now - last) / 1000 || .016); last = now; if (G.mode === 'won') return; pace(real); G.fps = lerp(G.fps || 60, 1 / real, .05);
  let dt = real; if (G.slow > 0) { G.slow -= real; dt *= .35; } if (G.mode === 'play') { for (let n = Math.ceil(dt / .034), i = 0; i < n; i++) tick(dt / n); cameraStep(dt); display(dt); mood(P.p.z < -58 && P.p.z > -134 ? 1 : 0, G.danger > .4 ? 1 : 0, G.t); } else if (G.mode === 'title') { const t = now / 1000; camera.fov = 50; camera.updateProjectionMatrix(); camera.position.set(1.5 + Math.sin(t * .1) * .5, 1.45, 5.2); camera.lookAt(1.2, 1.9, -20); if (hero) { hero.root.position.set(1.1, 0, .6); hero.root.rotation.y = PI - .15; hero.pose({ vx: 0, vz: 0, aim: false, crouch: false, sprint: false, pitch: .05, air: false, gun: 0, kick: 0, reload: -1, roll: -1, melee: -1, heal: -1, dead: 0, look: Math.sin(t * .3) * .4, owned: [true, false, true], climb: null }, real); } sun.target.position.set(0, 0, -12); sun.position.copy(sun.target.position).addScaledVector(SUN, 60); }
  if (G.mode !== 'paused') { world.wind.value += dt; glow.step(dt); dust.step(dt); flash.intensity *= Math.exp(-26 * dt); G.flash = (G.flash || 0) * Math.exp(-22 * dt); G.hurt = Math.max(0, G.hurt - dt * 1.3); }
  screen.time = now / 1000; screen.hurt = G.hurt; screen.flash = G.flash || 0; screen.low = G.mode === 'title' ? 0 : P.dead ? 1 : clamp((32 - P.hp) / 32, 0, 1) * .7; screen.draw();
}
const bar = setInterval(() => { $('load').firstElementChild.style.width = loading.done / loading.total * 100 + '%'; }, 80);
try {
  hero = await loadSurvivor(); scene.add(hero.root); await loading.all(); if (thumbs) quality.i = 1; resize(); cells(); renderer.compile(scene, camera); clearInterval(bar); $('load').style.visibility = 'hidden';
  for (const [id, t] of [['start', 'Start'], ['hard', 'Play on hard']]) { $(id).disabled = false; $(id).textContent = t; } requestAnimationFrame(frame);
} catch (e) { clearInterval(bar); $('start').textContent = 'Could not load. Refresh to retry.'; console.error(e); }
addEventListener('visibilitychange', () => { if (document.hidden && G.mode === 'play') pause(); });
window.rooftop = { screen, G, P, bots, items, keys, held, touch, look, act, stage, save, quality, resize, hero, world, camera, tick, cameraStep, renderer, steps, open, cells, cell, route };
