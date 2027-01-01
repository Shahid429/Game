/* The survivor and the robots. Both use a flat rig: every bone is placed directly from solved joint positions, so movement is computed, not played back. */
import * as THREE from 'three';
import { surface, track, tex, clamp, lerp, smooth, rnd } from './engine.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), PI = Math.PI;
const bx = V(), by = V(), bz = V(), bm = new THREE.Matrix4();
/* Rotation whose y axis is `dir` and whose z axis leans towards `pole`. */
function frame(dir, pole, out) {
  by.copy(dir).normalize(); bz.copy(pole).addScaledVector(by, -pole.dot(by)); if (bz.lengthSq() < 1e-6) bz.set(by.y, by.z, by.x).addScaledVector(by, -(by.y * by.x + by.z * by.y + by.x * by.z)); bz.normalize(); bx.crossVectors(by, bz);
  return out.setFromRotationMatrix(bm.makeBasis(bx, by, bz));
}
const ia = V(), ib = V();
/* Two-bone reach: where the middle joint goes so that a limb from a ends at c, bending towards hint. c is pulled in if out of reach. */
function reach(a, c, l1, l2, hint, mid) {
  ia.subVectors(c, a); let d = ia.length(); const m = (l1 + l2) * .999; if (d > m) { c.copy(a).addScaledVector(ia, m / d); d = m; } d = Math.max(d, Math.abs(l1 - l2) + .01); ia.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)); ib.copy(hint).addScaledVector(ia, -hint.dot(ia)).normalize(); return mid.copy(a).addScaledVector(ia, x).addScaledVector(ib, h);
}
class Rig {
  constructor(geo, mats, rest) {
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body);
    this.bones = rest.map(r => { const b = new THREE.Bone(); b.position.copy(r.p); this.body.add(b); return b; }); this.q0 = rest.map(r => frame(r.d, r.z, new THREE.Quaternion()).invert());
    const sk = new THREE.Skeleton(this.bones, rest.map(r => new THREE.Matrix4().makeTranslation(-r.p.x, -r.p.y, -r.p.z)));
    this.meshes = geo.map((g, i) => { const m = new THREE.SkinnedMesh(g, mats[i]); m.frustumCulled = false; m.castShadow = i === 0; m.receiveShadow = true; this.body.add(m); m.bind(sk, new THREE.Matrix4()); return m; });
  }
  set(i, p, d, z) { const b = this.bones[i]; b.position.copy(p); frame(d, z, b.quaternion).multiply(this.q0[i]); }
}

/* ---------- Weapons: modelled with the grip at the origin and the barrel along +z ---------- */
export const GUNS = [
  { id: 'rifle', name: 'AR-7 rifle', mag: 30, reserve: 90, max: 210, dmg: 15, rate: 9.5, auto: true, spread: .012, hip: .045, kick: .011, range: 90, reload: 1.9, left: [0, .035, .34], muzzle: [0, .075, .74], zoom: 42, pellets: 1, noise: 40 },
  { id: 'shotgun', name: 'Breaker shotgun', mag: 6, reserve: 18, max: 36, dmg: 14, rate: 1.25, auto: false, spread: .05, hip: .075, kick: .05, range: 26, reload: 2.5, left: [0, .03, .4], muzzle: [0, .08, .8], zoom: 50, pellets: 9, noise: 45 },
  { id: 'pistol', name: 'M9 pistol', mag: 15, reserve: 60, max: 120, dmg: 22, rate: 5, auto: false, spread: .007, hip: .03, kick: .016, range: 60, reload: 1.3, left: [.02, -.015, .03], muzzle: [0, .07, .17], zoom: 48, pellets: 1, noise: 26 },
];
function merge(parts) { // [geometry, position, rotation, scale, colour]
  const p = [], n = [], c = [], si = [], sw = [], uv = [], m = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = V(), col = new THREE.Color();
  for (const [g0, at = [0, 0, 0], rot = [0, 0, 0], sc = 1, colour = '#888', bone = 0] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone(); if (!g0.userData.round) g.computeVertexNormals(); m.compose(V(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), Array.isArray(sc) ? V(...sc) : V(sc, sc, sc)); nm.getNormalMatrix(m); col.set(colour); const flip = m.determinant() < 0;
    const P = g.attributes.position, N = g.attributes.normal; for (let t = 0; t < P.count; t += 3) for (const k of flip ? [0, 2, 1] : [0, 1, 2]) { const i = t + k; v.fromBufferAttribute(P, i).applyMatrix4(m); p.push(v.x, v.y, v.z); uv.push((v.x + v.z) * 2.2, (v.y + v.z * .3) * 2.2); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); n.push(v.x, v.y, v.z); c.push(col.r, col.g, col.b); si.push(bone, 0, 0, 0); sw.push(1, 0, 0, 0); }
  }
  const g = new THREE.BufferGeometry(); for (const [k, d, w] of [['position', p, 3], ['normal', n, 3], ['color', c, 3], ['uv', uv, 2], ['skinWeight', sw, 4]]) g.setAttribute(k, new THREE.Float32BufferAttribute(d, w)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); return g;
}
const box = new THREE.BoxGeometry(1, 1, 1), tube = (r1, r2, h, n = 12) => { const g = new THREE.CylinderGeometry(r1, r2, h, n).rotateX(PI / 2); g.userData.round = 1; return g; };
const glowMat = () => new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.1, .4) });
function gunModel(i) {
  const k = '#2b2d29', o = '#4a5138', d = '#16171a', b = (x, y, z, w, h, l, c = k, rx = 0) => [box, [x, y, z], [rx, 0, 0], [w, h, l], c], t = (y, z, r, l, c = d) => [tube(r, r, l), [0, y, z], [0, 0, 0], 1, c];
  const sets = [
    [b(0, .07, .06, .05, .085, .34, o), b(0, .07, .36, .046, .066, .27, o), b(0, .118, .2, .028, .014, .5), t(.075, .6, .011, .3), t(.075, .72, .018, .07), b(0, -.045, -.015, .036, .11, .05, d, .25), b(0, -.06, .1, .03, .17, .062, d, -.14), b(0, .06, -.16, .034, .05, .16), b(0, .035, -.27, .04, .13, .07, o), b(0, .155, .1, .05, .05, .085, d), t(.165, .1, .021, .1), b(0, .03, .3, .04, .03, .05, d), b(.028, .08, .05, .006, .03, .1, '#777'), b(0, .016, .03, .01, .012, .07)],
    [b(0, .065, .05, .05, .085, .26, '#3a3b3c'), t(.085, .46, .0135, .66, '#232427'), t(.05, .42, .0155, .54), [tube(.03, .03, .2, 10), [0, .05, .4], [0, 0, 0], [1, .85, 1], '#5b3a22'], b(0, .035, -.13, .038, .07, .18, '#5b3a22', .18), b(0, .0, -.28, .042, .125, .16, '#5b3a22', .08), b(0, -.03, -.02, .036, .09, .05, '#5b3a22', .4), b(0, .105, .78, .008, .014, .012, '#ddd')],
    [b(0, .07, .05, .028, .036, .2, '#3c3e42'), b(0, .04, .045, .026, .03, .17), b(0, -.03, -.022, .03, .11, .046, d, .22), b(0, .012, .05, .01, .01, .055), t(.075, .155, .008, .03)],
  ];
  const g = new THREE.Group(), mesh = new THREE.Mesh(merge(sets[i]), surface({ normal: weave, rough: .42, metal: .55, bump: .5 })); mesh.castShadow = true; g.add(mesh);
  if (i === 0) g.add(new THREE.Mesh(merge([b(.027, .075, .12, .006, .018, .12), b(-.027, .075, .12, .006, .018, .12)]), glowMat())); return g;
}
let weave;

/* ---------- Survivor ---------- */
const d45 = V(.7071, -.7071, 0), J = { hip: V(.088, .9, 0), knee: V(.105, .49, .012), ank: V(.115, .085, -.015), toe: V(.125, .035, .13), sh: V(.16, 1.375, -.005) };
J.el = J.sh.clone().addScaledVector(d45, .27); J.wr = J.el.clone().addScaledVector(d45, .245);
const flip = v => V(-v.x, v.y, v.z), UP = V(0, 1, 0), FW = V(0, 0, 1);
function restPose() {
  const o = [[V(0, .93, 0), UP, FW], [V(0, 1.06, 0), UP, FW], [V(0, 1.2, 0), UP, FW], [V(0, 1.42, -.015), UP, FW], [V(0, 1.49, 0), UP, FW]];
  for (const f of [v => v.clone(), flip]) o.push([f(J.sh), f(d45), FW], [f(J.el), f(d45), FW], [f(J.wr), f(d45), FW]); for (const f of [v => v.clone(), flip]) o.push([f(J.hip), f(J.knee.clone().sub(J.hip)), FW], [f(J.knee), f(J.ank.clone().sub(J.knee)), FW], [f(J.ank), f(J.toe.clone().sub(J.ank)), UP]);
  return o.map(([p, d, z]) => ({ p, d, z }));
}
const L1 = .27, L2 = .245, T1 = J.hip.distanceTo(J.knee), T2 = J.knee.distanceTo(J.ank);
export async function loadSurvivor() {
  weave = tex('fabric_n.jpg', false); weave.repeat.set(1, 1);
  const buf = await track(fetch('assets/survivor.bin').then(r => { if (!r.ok) throw new Error('survivor'); return r.arrayBuffer(); })), [n, m] = new Uint32Array(buf, 0, 2); let o = 8; const g = new THREE.BufferGeometry();
  const p16 = new Int16Array(buf, o, n * 3), pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), col = new Float32Array(n * 3); o += (n * 6 + 3) & ~3; const nor = new Int8Array(buf, o, n * 4); o += n * 4; const c8 = new Uint8Array(buf, o, n * 4); o += n * 4; const si = new Uint8Array(buf, o, n * 4); o += n * 4; const sw = new Uint8Array(buf, o, n * 4); o += n * 4;
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = p16[i * 3 + k] / 16000; col[i * 3 + k] = Math.pow(c8[i * 4 + k] / 255, 2.1); } uv[i * 2] = (pos[i * 3] + pos[i * 3 + 2]) * 7; uv[i * 2 + 1] = pos[i * 3 + 1] * 7; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf, o, m), 1));
  const nn = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nn[i * 3 + k] = nor[i * 4 + k] / 127; g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  return new Survivor(g);
}
export class Survivor extends Rig {
  constructor(geo) {
    super([geo], [surface({ normal: weave, rough: .86, bump: 1.4 })], restPose());
    this.guns = GUNS.map((_, i) => { const g = gunModel(i); this.body.add(g); return g; }); this.phase = 0; this.s = { run: 0, aim: 0, crouch: 0, sprint: 0, air: 0, lean: 0, vx: 0, vz: 0 };
    this.tmp = Array.from({ length: 24 }, () => V()); this.qc = new THREE.Quaternion(); this.qh = new THREE.Quaternion(); this.qg = new THREE.Quaternion(); this.muzzle = V(); this.time = 0; this.step = 0;
  }
  /* a: { vx, vz (local m/s), aim, crouch, sprint, pitch, air, vy, gun, kick, reload 0..1|-1, roll 0..1|-1, climb {k, y, z}|null, vault, melee 0..1|-1, heal 0..1|-1, dead 0..1, hurt } */
  pose(a, dt) {
    const s = this.s, k = r => 1 - Math.exp(-r * dt), T = this.tmp; this.time += dt;
    s.vx += (a.vx - s.vx) * k(12); s.vz += (a.vz - s.vz) * k(12); s.aim += ((a.aim ? 1 : 0) - s.aim) * k(a.aim ? 18 : 9); s.crouch += ((a.roll >= 0 ? 1.45 : a.crouch ? 1 : 0) - s.crouch) * k(a.roll >= 0 ? 26 : 11); s.sprint += ((a.sprint ? 1 : 0) - s.sprint) * k(9); s.air += ((a.air ? 1 : 0) - s.air) * k(12);
    const sp = Math.hypot(s.vx, s.vz), w = clamp(sp / .9, 0, 1) * (1 - s.air), run = clamp((sp - 2) / 3, 0, 1), cyc = .8 + sp * .36, old = this.phase; if (!a.air) this.phase += sp / cyc * dt; this.step = Math.floor(this.phase * 2) !== Math.floor(old * 2) && sp > .5 ? 1 : 0;
    const dx = sp > .05 ? s.vx / sp : 0, dz = sp > .05 ? s.vz / sp : 1, breath = Math.sin(this.time * 1.9) * .006 * (1 - w), cr = s.crouch, dead = smooth(a.dead || 0), climb = a.climb;
    const stance = lerp(.62, .36, run), half = cyc * stance / 2, bob = Math.cos(this.phase * 4 * PI) * lerp(.014, .038, run) * w;
    const lean = (.05 + run * .2 * (1 - s.aim * .7) + cr * .42 + s.sprint * .07) * (1 - dead), pelvis = T[0].set(Math.sin(this.phase * 2 * PI) * .018 * w, .925 - cr * .36 - run * .035 * w + bob - s.air * .02 - dead * .1, -cr * .1 - lean * .12);
    if (climb) pelvis.set(0, .93, -.05);
    const yaw = -s.aim * .5 - .12 * (1 - s.aim) * (1 - s.sprint) + Math.sin(this.phase * 2 * PI) * .16 * w * (1 - s.aim), hipYaw = clamp(Math.atan2(s.vx, Math.abs(s.vz) + .4) * (s.vz < -.1 ? -1 : 1), -.7, .7) * w * .6;
    const qe = new THREE.Euler(lean * 1.5 - a.pitch * .35 * s.aim, yaw, 0, 'YXZ'), qc = this.qc.setFromEuler(qe), up = T[1].set(0, 1, 0).applyQuaternion(qc), fw = T[2].set(0, 0, 1).applyQuaternion(qc), hf = T[3].set(Math.sin(hipYaw + yaw * .3), 0, Math.cos(hipYaw + yaw * .3)), hu = T[4].set(0, 1, 0).lerp(up, .35).normalize();
    this.set(0, pelvis, hu, hf); const spine = T[5].copy(pelvis).addScaledVector(hu, .13); T[6].copy(hu).add(up).normalize(); this.set(1, spine, T[6], T[7].copy(hf).add(fw)); const chest = T[8].copy(spine).addScaledVector(T[6], .14); chest.y += breath; this.set(2, chest, up, fw);
    const neck = T[9].set(0, .22, -.015).applyQuaternion(qc).add(chest), look = this.qh.setFromEuler(qe.set(-a.pitch * .75 + cr * .05 + .04, (a.look || 0) * .8 * (1 - s.aim), s.aim * -.14, 'YXZ')), lu = T[10].set(0, 1, 0).applyQuaternion(look), lf = T[11].set(0, 0, 1).applyQuaternion(look); this.set(3, neck, T[6].copy(up).add(lu).normalize(), lf); this.set(4, T[7].copy(neck).addScaledVector(T[6], .07), lu, lf);
    /* legs */
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1, hip = T[12].set(sd * .088, -.03, 0), c = Math.cos(hipYaw), sn = Math.sin(hipYaw); hip.set(hip.x * c, hip.y, -hip.x * sn).add(pelvis);
      let t = (this.phase + i * .5) % 1, along, lift = 0, toe = 0; if (t < stance) { const u = t / stance; along = half * (1 - 2 * u); toe = -Math.max(0, u - .65) * 2.1 * (.4 + run) + Math.max(0, .18 - u) * 2; lift = Math.max(0, u - .7) * .22 * run; } else { const u = (t - stance) / (1 - stance); along = -half + 2 * half * smooth(u); lift = Math.sin(u * PI) * lerp(.1, .3, run) * (1 - u * .35); toe = lerp(-.75 * (.4 + run), .36, smooth(u)); }
      const f = T[13].set(sd * (.115 + cr * .05) + dx * along * w, .085 + lift * w, dz * along * w + (1 - w) * (sd * .11 + s.aim * sd * .09) - cr * .02); toe *= w;
      if (s.air > .02) { f.lerp(T[14].set(sd * .1, .2 + (i ? .24 : .05) + clamp(a.vy || 0, -4, 4) * .02, i ? .3 : -.28), s.air); toe = lerp(toe, -.5, s.air); }
      if (climb) { const q = climb.k, side = Math.sin(q * 9 + i * PI); f.set(sd * .12, climb.vault ? lerp(.2, .75, Math.sin(q * PI)) : .22 + Math.max(0, side) * .42 * (q < .75 ? 1 : 1 - (q - .75) * 4), climb.vault ? lerp(.1, .35, q) : lerp(.24, .05, q)); if (climb.vault) f.x += .25 * Math.sin(q * PI); toe = -.3; }
      if (dead) f.lerp(T[14].set(sd * .2, .09, sd * .16), dead);
      const knee = reach(hip, f, T1, T2, T[14].set(hf.x + sd * .12 + sd * cr * .25, .1, hf.z + .3), T[15]); this.set(11 + i * 3, hip, T[16].subVectors(knee, hip), T[14]); this.set(12 + i * 3, knee, T[16].subVectors(f, knee), T[14]);
      T[16].set(hf.x * .14, Math.sin(toe) * .15 - .045, hf.z * .14); this.set(13 + i * 3, f, T[16], UP);
    }
    /* weapon */
    const gi = a.gun, G = GUNS[gi], pist = gi === 2, hide = !!climb || a.roll >= 0 || a.heal >= 0, gp = T[17], gd = T[18], gu = T[19].set(0, 1, 0), cp = Math.cos(a.pitch), spn = Math.sin(a.pitch), sw = Math.sin(this.phase * 2 * PI) * w;
    if (pist) gp.set(-.14, -.1, .22); else gp.set(-.15, -.1 - cr * .02, .2); gd.set(pist ? .25 : .62, pist ? -.75 : -.42, .68);
    if (s.sprint > .01) { gp.lerp(T[20].set(-.17 + sw * .03, -.08 + Math.abs(sw) * .03, .2 + sw * .09), s.sprint); gd.lerp(T[20].set(.78, pist ? .2 : .3, .5), s.sprint); }
    gp.applyQuaternion(qc); const ax = pist ? -.03 : -.085, ay = pist ? .2 : .155, az = pist ? .47 : .27; gp.lerp(T[20].set(ax, ay + spn * az * .9 - cr * .0, az * cp - spn * .06 - a.kick * .05), s.aim); gd.lerp(T[20].set(0, spn + a.kick * .05, cp), s.aim).normalize();
    const re = a.reload >= 0 ? Math.sin(Math.min(1, a.reload * 1.25) * PI) : 0; if (re) { gd.lerp(T[20].set(.35, .5, .75), re * .55).normalize(); gp.y -= re * .05; gu.set(re * .7, 1, 0); }
    if (a.melee >= 0) { const q = a.melee < .35 ? -smooth(a.melee / .35) * .6 : Math.sin((a.melee - .35) / .65 * PI); gp.add(T[20].set(.16 * q, .12, .3 * q)); gd.lerp(T[20].set(1, .25 - q * .2, .35 * q), .85).normalize(); }
    gp.add(chest); if (dead) { gp.lerp(T[20].set(-.5, .55, .06), dead); gd.lerp(T[20].set(.35, 1, 0), dead).normalize(); gu.set(1, 0, 0); }
    for (let i = 0; i < 3; i++) { const g = this.guns[i]; if (i === gi && !hide) { g.position.copy(gp); frame(gd, gu, this.qg); /* y along barrel → barrel is z */ bz.copy(gd); bx.crossVectors(gu, bz).normalize(); by.crossVectors(bz, bx); g.quaternion.setFromRotationMatrix(bm.makeBasis(bx, by, bz)); g.visible = true; } else if (i < 2 && a.owned[i]) { g.visible = true; g.position.set(i ? .07 : -.07, -.2, -.345).applyQuaternion(qc).add(chest); g.quaternion.copy(qc).multiply(this.qg.setFromEuler(qe.set(-PI / 2, 0, (i ? -1 : 1) * .2, 'ZXY'))); } else g.visible = false; }
    const g = this.guns[gi]; this.muzzle.set(...G.muzzle).applyQuaternion(g.quaternion).add(g.position);
    /* arms */
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1, sh = T[12].set(sd * .16, .175, -.005 + (i ? 0 : s.aim * .03)).applyQuaternion(qc).add(chest), h = T[13], hd = T[14], th = T[15], el = T[16], hint = T[20];
      if (climb) { const q = climb.k, y = climb.y; h.set(sd * .2, climb.vault && i ? 1.1 : Math.min(y, 2.02) + .02, climb.vault ? lerp(.45, .1, q) : Math.max(.1, climb.z)); if (!climb.vault && y < .7) h.set(sd * .22, Math.max(.75, y), .22); hd.set(-sd * .15, .55, .8); th.set(-sd, .2, 0); hint.set(sd * .7, -.6, -.2); }
      else if (a.roll >= 0) { h.set(sd * .12, .62, .36); hd.set(-sd * .6, -.3, .6); th.set(0, 1, .3); hint.set(sd, -.4, 0); }
      else if (i) { hd.set(0, -.5, .85).applyQuaternion(g.quaternion); th.set(0, .85, .5).applyQuaternion(g.quaternion); h.set(-.012, -.02, -.01).applyQuaternion(g.quaternion).add(g.position).addScaledVector(hd, -.075); hint.set(-.75, -.75 - s.aim * .1, -.35); if (a.heal >= 0) { h.set(.02, 1.13 - cr * .36 + Math.sin(this.time * 14) * .05, .27); hd.set(.9, .1, .35); th.set(0, 1, 0); } }
      else {
        h.set(...G.left).applyQuaternion(g.quaternion).add(g.position); hd.set(-.5, 0, .85).applyQuaternion(g.quaternion); th.set(.85, 0, .5).applyQuaternion(g.quaternion); if (pist) { hd.set(-.55, -.2, .8); th.set(.3, .9, .3); } h.addScaledVector(hd, -.075); T[21].set(0, -.045, 0).applyQuaternion(g.quaternion); if (!pist) h.add(T[21]); hint.set(.45, -1, -.1);
        if (re) { const q = a.reload, belt = T[21].set(.2, 1.0 - cr * .38, .12), mag = T[22].set(0, -.1, .1).applyQuaternion(g.quaternion).add(g.position); if (q < .2) h.lerp(mag, smooth(q / .2)); else if (q < .45) h.copy(mag).lerp(belt, smooth((q - .2) / .25)); else if (q < .7) h.copy(belt).lerp(mag, smooth((q - .45) / .25)); else h.lerp(mag, 1 - smooth((q - .7) / .3)); }
        if (a.melee >= 0) h.copy(g.position).add(T[21].set(.25, .05, .05)); if (a.heal >= 0) { h.set(.2, 1.1 - cr * .36, .26); hd.set(-.95, .1, .25); th.set(0, 1, 0); }
        if (pist && s.aim < .9 && !re && a.heal < 0) h.lerp(T[21].set(.27, .88 - cr * .3 + Math.abs(sw) * .08, .05 - sw * .22), 1 - s.aim);
      }
      if (dead) { h.lerp(T[21].set(sd * .5, .3, .25), dead); hd.lerp(T[21].set(sd, 0, .3), dead); }
      reach(sh, h, L1, L2, hint, el); const ua = T[21].subVectors(el, sh), fa = T[22].subVectors(h, el); T[23].copy(fa); this.set(5 + i * 3, sh, ua, T[23]); T[23].subVectors(sh, el).normalize().addScaledVector(T[6].copy(th).normalize(), 1.1); this.set(6 + i * 3, el, fa, T[23]); this.set(7 + i * 3, h, hd, th);
    }
    /* whole body: rolls and falls */
    const b = this.body; b.position.set(0, 0, 0); b.rotation.set(0, 0, 0); if (a.roll >= 0) { const an = smooth(a.roll) * 2 * PI; b.rotation.x = an; b.position.set(0, .42 - Math.cos(an) * .42, -Math.sin(an) * .42); } if (dead) { b.rotation.x = -dead * PI / 2 * .96; b.position.y = dead * .12; }
  }
}

/* ---------- Robots: a hunched, long-armed beast in black steel ---------- */
const steel = '#33363a', dark = '#1a1c1f', edge = '#5c5f62', org = '#a8561c';
export const KINDS = {
  hound: { hp: 105, size: 1, speed: 6.3, dmg: 20, leap: 9, name: 'Hound' },
  brute: { hp: 260, size: 1.3, speed: 5, dmg: 30, leap: 8, name: 'Brute', plate: .55 },
  alpha: { hp: 1250, size: 1.95, speed: 5.4, dmg: 34, leap: 12, name: 'The Alpha', plate: .5, boss: true },
};
let shared;
function robotGeometry() {
  if (shared) return shared; const H = [], G = [], pr = (r1, r2, h, n = 6) => new THREE.CylinderGeometry(r1, r2, h, n), cone = (r, h, n = 5) => new THREE.ConeGeometry(r, h, n), P = (b, g, at, rot, sc, c) => H.push([g, at, rot, sc, c, b]), L = (b, g, at, rot, sc) => G.push([g, at, rot, sc, '#fff', b]);
  const ball = new THREE.IcosahedronGeometry(1, 1), ring = new THREE.TorusGeometry(1, .22, 5, 12);
  // 0 chest: z forward, y up. 1 rear. 2 head. 3-6 tail. then four legs of three
  P(0, ball, [0, 0, .02], [0, 0, 0], [.36, .33, .48], dark); P(0, ball, [0, .14, -.05], [.15, 0, 0], [.33, .24, .5], steel); for (const s of [-1, 1]) { P(0, ball, [s * .31, .07, .2], [0, 0, s * -.4], [.18, .23, .27], steel); P(0, box, [s * .24, .24, .05], [.1, s * .2, s * -.65], [.2, .045, .52], edge); P(0, box, [s * .37, .1, .18], [0, s * .3, s * -1.1], [.2, .05, .3], org); P(0, pr(.03, .03, .5), [s * .2, -.16, .05], [PI / 2, 0, 0], 1, edge); P(0, pr(.02, .02, .5), [s * .12, -.24, 0], [PI / 2, 0, 0], 1, org); }
  for (let i = 0; i < 6; i++) { P(0, cone(.045, .32 - Math.abs(i - 2) * .035, 4), [0, .38 - i * .012, .28 - i * .13], [-.55, 0, 0], 1, steel); for (const s of [-1, 1]) P(0, cone(.03, .2, 4), [s * .13, .32 - i * .01, .22 - i * .13], [-.6, 0, s * -.35], 1, dark); }
  P(0, ring, [0, -.06, .44], [.25, 0, 0], [.13, .13, .13], edge); L(0, ball, [0, -.06, .45], [0, 0, 0], [.1, .1, .07]); for (const s of [-1, 1]) L(0, box, [s * .352, -.05, .05], [0, 0, s * .2], [.012, .03, .26]);
  P(1, ball, [0, 0, 0], [0, 0, 0], [.25, .24, .36], dark); P(1, ball, [0, .09, .02], [0, 0, 0], [.22, .17, .36], steel); for (const s of [-1, 1]) { P(1, ball, [s * .2, .0, -.08], [0, 0, 0], [.12, .17, .18], steel); P(1, box, [s * .17, .17, 0], [0, 0, s * -.7], [.15, .04, .36], edge); } for (let i = 0; i < 3; i++) P(1, cone(.035, .2, 4), [0, .25, .18 - i * .14], [-.6, 0, 0], 1, steel); P(1, pr(.12, .15, .4, 8), [0, .02, .36], [PI / 2, 0, 0], 1, dark);
  P(2, pr(.1, .13, .26, 8), [0, .02, -.1], [PI / 2, 0, 0], 1, dark); P(2, pr(.1, .17, .42, 6), [0, .03, .16], [PI / 2, PI / 6, 0], [1, 1, .78], steel); P(2, box, [0, .13, .1], [.2, 0, 0], [.16, .04, .4], edge); P(2, box, [0, -.08, .2], [-.12, 0, 0], [.14, .045, .34], dark); for (let i = 0; i < 5; i++) for (const s of [-1, 1]) P(2, cone(.012, .05, 4), [s * .06, -.045, .12 + i * .055], [PI, 0, 0], 1, '#9a9a96'); for (const s of [-1, 1]) { P(2, cone(.035, .26, 4), [s * .11, .15, -.08], [-1.1, 0, s * -.25], 1, steel); L(2, box, [s * .098, .055, .27], [0, s * -.28, s * .3], [.018, .022, .09]); }
  for (let i = 0; i < 4; i++) { const r = .075 - i * .014; for (let j = 0; j < 4; j++) { P(3 + i, pr(r * .8, r, .1, 6), [0, .05 + j * .1, 0], [0, j * .5, 0], 1, j % 2 ? dark : steel); P(3 + i, cone(.018, .09, 4), [0, .06 + j * .1, r + .02], [.9, 0, 0], 1, edge); } }
  for (let l = 0; l < 4; l++) { const b = 7 + l * 3, f = l < 2, k = f ? 1 : .86, a = f ? .56 : .46, c = f ? .62 : .5; // y runs down the limb, z is the outer side of the joint
    P(b, ball, [0, 0, 0], [0, 0, 0], .115 * k, edge); P(b, pr(.065 * k, .115 * k, a * .9, 7), [0, a * .48, 0], [0, 0, 0], 1, steel); P(b, box, [0, a * .45, .085 * k], [.1, 0, 0], [.13 * k, a * .62, .04], edge); P(b, pr(.025, .025, a * .8), [.07 * k, a * .5, -.05], [0, 0, 0], 1, '#77797a'); P(b, pr(.025, .025, a * .8), [-.07 * k, a * .5, -.05], [0, 0, 0], 1, org);
    P(b + 1, ball, [0, 0, 0], [0, 0, 0], .088 * k, edge); P(b + 1, pr(.045 * k, .085 * k, c * .92, 7), [0, c * .48, 0], [0, 0, 0], 1, dark); P(b + 1, box, [0, c * .42, .065 * k], [.06, 0, 0], [.1 * k, c * .6, .035], steel); P(b + 1, cone(.03, .2, 4), [0, .02, .11 * k], [.9, 0, 0], 1, steel); L(b + 1, box, [0, c * .3, .087 * k], [.06, 0, 0], [.02, .12, .006]);
    P(b + 2, ball, [0, 0, 0], [0, 0, 0], .065 * k, edge); for (const s of [-1, 0, 1]) { P(b + 2, pr(.02, .03, .14, 5), [s * .06, .07, .01], [.35, 0, s * -.35], 1, steel); P(b + 2, cone(.022, .14, 4), [s * .095, .17, -.01], [-.25, 0, s * -.35], 1, '#8b8c8c'); } }
  return shared = [merge(H), merge(G)];
}
const robotMats = {}; const ORIGIN = Array.from({ length: 19 }, () => ({ p: V(), d: V(0, 1, 0), z: V(0, 0, 1) }));
export class Robot extends Rig {
  constructor(kind, rough) {
    const k = KINDS[kind], mat = robotMats[kind] ||= surface({ normal: rough, rough: .38, metal: .72, bump: .7, tint: kind === 'hound' ? '#fff' : kind === 'brute' ? '#d9b79a' : '#c9a5a0' }); const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 1.9, .3) }); super(robotGeometry(), [mat, glow], ORIGIN); this.glow = glow;
    this.kind = kind; this.k = k; this.root.scale.setScalar(k.size); this.phase = rnd(1); this.time = rnd(9); this.T = Array.from({ length: 14 }, () => V()); this.head = V(); this.core = V(); this.rear = V(); this.s = { y: .96, pitch: 0, sp: 0, turn: 0, wind: 0, leap: 0, hit: 0, dead: 0, look: 0 }; this.step = 0;
  }
  /* a: { speed, turn, wind, leap 0..1, hit, dead 0..1, look, swipe 0..1|-1, sleep } */
  pose(a, dt) {
    const s = this.s, T = this.T, k = r => 1 - Math.exp(-r * dt); this.time += dt; s.sp += (a.speed - s.sp) * k(10); s.turn += (a.turn - s.turn) * k(8); s.wind += (a.wind - s.wind) * k(14); s.leap += ((a.leap > 0 ? 1 : 0) - s.leap) * k(16); s.hit = Math.max(a.hit, s.hit - dt * 5); s.look += (a.look - s.look) * k(8);
    const d = smooth(a.dead), sp = s.sp / this.k.size, w = clamp(sp / 1.2, 0, 1) * (1 - s.leap), cyc = 1.1 + sp * .3, old = this.phase; this.phase += sp / cyc * dt; this.step = Math.floor(this.phase * 2) !== Math.floor(old * 2) && sp > .5 ? 1 : 0; const ph = this.phase * 2 * PI, run = clamp((sp - 2) / 4, 0, 1);
    const br = Math.sin(this.time * 2.2) * .012, pitch = -s.wind * .32 + Math.sin(ph) * .09 * run * w - s.leap * .35 + s.hit * .25 + (a.sleep ? .1 : 0), y = .98 - s.wind * .24 + Math.sin(ph * 2) * .035 * w + br - d * .66 + (a.sleep ? -.12 : 0), roll = s.hit * .25 * (this.time % 2 > 1 ? 1 : -1) + d * .5;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * -1, s.turn * .18, roll, 'YXZ')), up = T[0].set(0, 1, 0).applyQuaternion(q), fw = T[1].set(0, 0, 1).applyQuaternion(q), c = T[2].set(0, y + .1, .3), r = T[3].set(-s.turn * .12, y - .1 - pitch * .45 + d * .02, -.5); if (d) r.y = Math.max(.3, r.y);
    this.set(0, c, up, fw); T[4].subVectors(c, r).normalize(); this.set(1, r, T[5].set(0, 1, 0), T[4]); const hq = new THREE.Quaternion().setFromEuler(new THREE.Euler(.22 - s.wind * .5 + d * .7 - s.leap * .3 + Math.sin(ph * 2) * .05 * w, s.look, Math.sin(this.time * .7) * .06, 'YXZ')), h = T[6].set(0, -.04, .5).applyQuaternion(q).add(c); this.set(2, h, T[5].set(0, 1, 0).applyQuaternion(hq), T[7].set(0, 0, 1).applyQuaternion(hq));
    this.head.copy(h).addScaledVector(T[7], .12); this.core.copy(c); this.rear.copy(r); const tp = T[8].set(0, .02, -.32).add(r); for (let i = 0; i < 4; i++) { const u = T[9].set(Math.sin(this.time * 2.1 - i * .8) * (.25 + .12 * i) - s.turn * .3, lerp(.25 - i * .22 + s.wind * .5, -.35 + i * .1, d), -1).normalize(); this.set(3 + i, tp, u, UP); tp.addScaledVector(u, .39); if (tp.y < .06) tp.y = .06; }
    for (let l = 0; l < 4; l++) { const f = l < 2, sd = l % 2 ? -1 : 1, hip = T[8].set(sd * (f ? .36 : .22), f ? .02 : -.02, f ? .18 : -.08).applyQuaternion(q).add(f ? c : r), a1 = f ? .56 : .46, a2 = f ? .62 : .5, t = (this.phase + (f ? 0 : .5) + (sd > 0 ? .5 - run * .18 : 0)) % 1, half = cyc * .25; let al, li = 0; if (t < .5) al = half * (1 - 4 * t); else { const u = (t - .5) * 2; al = -half + 2 * half * smooth(u); li = Math.sin(u * PI) * (.14 + run * .12); }
      const e = T[9].set(sd * (f ? .5 : .32), .1 + li * w, (f ? .66 : -.58) + al * w); if (f && a.swipe >= 0 && sd > 0) { const u = a.swipe; e.set(lerp(.9, -.5, smooth(u)), .95 + Math.sin(u * PI) * .3, .9 + Math.sin(u * PI) * .35); } if (s.leap) e.lerp(T[10].set(sd * .45, f ? .7 : .35, f ? 1.05 : -1.05), s.leap); if (s.wind) e.z += s.wind * (f ? .05 : .12); if (d) e.lerp(T[10].set(sd * (f ? .95 : .7), .06, (f ? .7 : -.75) + (sd > 0 ? .25 : 0)), d);
      const kn = reach(hip, e, a1, a2, T[10].set(sd * .75, .8, f ? -.55 : .65), T[11]), b = 7 + l * 3; this.set(b, hip, T[12].subVectors(kn, hip), T[10]); this.set(b + 1, kn, T[12].subVectors(e, kn), T[10]); this.set(b + 2, e, T[12].set(sd * .1, -.35 + li, 1), UP); }
    const on = 1 - d; this.glow.color.setRGB(7 * (.35 + .65 * on) * (1 + s.wind * 1.5), 1.9 * on * (1 + s.hit * 2), .3 * on).multiplyScalar(a.sleep ? .35 : 1); if (a.dead >= 1) this.glow.color.setRGB(.25, .06, .02);
  }
}
