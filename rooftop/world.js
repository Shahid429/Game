/* The level, laid out along -z in metres: street, bus, hall, corridor, bridge, stairs, rooftop. */
import * as THREE from 'three';
import { SUN, rnd, tex, surface, Batch, box, chunks, Solids, sky, clamp } from './engine.js';

export const FLOOR = 4.5, ROOF = 10.5;
const cyl = (r1, r2, h, n = 10) => new THREE.CylinderGeometry(r1, r2, h, n), PI = Math.PI;

export function buildWorld(scene) {
  const B = new Batch(scene), W = new Solids(), W1 = [1, 1, 1];
  const t = { moss: tex('moss.jpg'), mossN: tex('moss_n.jpg', false), rough: tex('rough_n.jpg', false), conc: tex('concrete.jpg'), plasterN: tex('plaster_n.jpg', false), rust: tex('rust.jpg'), plaster: tex('plaster.jpg'),
    brick: tex('brick.jpg'), brickN: tex('brick_n.jpg', false), tile: tex('tile.jpg'), bark: tex('bark.jpg'), barkN: tex('bark_n.jpg', false), facade: tex('facade.jpg'), paint: tex('paint.jpg'), grass: tex('grass.jpg'), mud: tex('mud.jpg'), asphalt: tex('asphalt.jpg') };
  const m = {
    conc: surface({ map: t.conc, normal: t.rough, moss: .8 }), dry: surface({ map: t.conc, normal: t.rough, moss: .25, tint: '#c9c1b0' }), rock: surface({ map: t.moss, normal: t.mossN, moss: .55 }), rubble: surface({ map: t.conc, normal: t.mossN, moss: .5, tint: '#d8cfbc' }),
    rust: surface({ map: t.rust, normal: t.rough, rough: .8, metal: .25, moss: .45 }), girder: surface({ map: t.rust, normal: t.rough, rough: .78, metal: .3, moss: .15, tint: '#e0b090' }), plaster: surface({ map: t.plaster, normal: t.plasterN, moss: .12 }), brick: surface({ map: t.brick, normal: t.brickN, moss: .6 }),
    tile: surface({ map: t.tile, normal: t.rough, rough: .75, moss: .22, wet: 1, bump: .5 }), deck: surface({ map: t.conc, normal: t.rough, moss: .5, wet: .5, tint: '#c8bda4' }), facade: surface({ map: t.facade, normal: t.plasterN, moss: .5 }), paint: surface({ map: t.paint, normal: t.rough, rough: .55, metal: .15, moss: .75, bump: .4 }),
    dark: surface({ map: t.asphalt, normal: t.rough, rough: .5, tint: '#4c4a44' }), glass: surface({ map: t.asphalt, rough: .12, metal: .2, tint: '#3a4440' }), wood: surface({ map: t.bark, normal: t.barkN, tint: '#9a8468' }), far: surface({ map: t.facade, tint: '#b8b2a0' }),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.6, 2) }), red: new THREE.MeshBasicMaterial({ color: new THREE.Color(8, .5, .2) }),
  };
  const mapM = {}; // what each solid is made of, for impact effects and footsteps
  const block = (mat, x, y0, z, w, h, d, o = {}) => { // visible box, solid unless told otherwise
    B.add(box, mat, [x, y0 + h / 2, z], [0, o.yaw || 0, 0], [w, h, d], o); if (o.solid === false) return null;
    return W.add(x, z, w / 2, d / 2, y0, y0 + h, o.yaw || 0, { kind: o.kind || (mat === m.rust || mat === m.paint || mat === m.girder ? 'metal' : 'stone'), ...o.flags });
  };
  const beam = (mat, a, b, w, h = w) => { const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), l = D.length(), e = new THREE.Euler(-Math.asin(D.y / l), Math.atan2(D.x, D.z), 0, 'YXZ'); A.addScaledVector(D, .5); B.add(box, mat, [A.x, A.y, A.z], [e.x, e.y, 0], [w, h, l]); };
  const rubble = (x, y, z, r, n, mat = m.rubble, s0 = .12, s1 = .7) => { for (let i = 0; i < n; i++) { const a = rnd(6.3), d = Math.sqrt(rnd()) * r, s = rnd(s0, s1) * (1.15 - d / r * .6); B.add(chunks[i % 6], mat, [x + Math.cos(a) * d, y + s * .12 + Math.max(0, 1 - d / r) * r * .18, z + Math.sin(a) * d], [rnd(6), rnd(6), rnd(6)], [s, s * rnd(.25, .8), s * rnd(.6, 1.1)], { uv: 1.6 }); } };

  /* ---------- Ground ---------- */
  {
    const g = new THREE.PlaneGeometry(150, 110, 75, 55).rotateX(-PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, Math.max(0, Math.abs(x) - 11) * .12 + (Math.abs(x) > 11 ? Math.sin(x * .7) * Math.cos(z * .5) * .5 : 0) - .01); } g.computeVertexNormals();
    const mat = surface({ map: t.grass, normal: t.rough, rough: 1, bump: 1.3 }), base = mat.onBeforeCompile;
    mat.onBeforeCompile = s => { base(s); s.uniforms.road = { value: t.asphalt }; s.uniforms.mud = { value: t.mud };
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform sampler2D road, mud; void main() {').replace('#include <color_fragment>', `
        { float n = vn(vWP * .55) * .55 + vn(vWP * 2.1) * .3 + vn(vWP * 7.) * .15; float off = abs(vWP.x - sin(vWP.z * .13) * 1.6);
          float path = smoothstep(.62, .42, n + (off - 2.1) * .2), tar = smoothstep(.5, .36, n + (off - 4.6) * .14);
          diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(road, vMapUv * .9).rgb, tar * .85); diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(mud, vMapUv * 1.3).rgb, path); }
        #include <color_fragment>`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        { float w = smoothstep(.6, .72, vn(vWP * .5 + 3.)) * smoothstep(3., .6, abs(vWP.x - sin(vWP.z * .13) * 1.6)); roughnessFactor = mix(roughnessFactor, .06, w); diffuseColor.rgb *= 1. - w * .45; }`); };
    mat.customProgramCacheKey = () => 'ground';
    const uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3.2, p.getZ(i) / 3.2);
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
    const mesh = new THREE.Mesh(g, mat); mesh.position.z = -20; mesh.receiveShadow = true; scene.add(mesh);
    const low = new THREE.Mesh(new THREE.PlaneGeometry(700, 420).rotateX(-PI / 2), surface({ map: t.grass, moss: .9 })); low.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(.7), 3)); const lu = low.geometry.attributes.uv; for (let i = 0; i < 4; i++) lu.setXY(i, lu.getX(i) * 150, lu.getY(i) * 90); low.position.set(0, -9, -285); scene.add(low);
    W.add(0, -25, 12, 34, -2, 0, 0, { kind: 'dirt' });
  }
  for (const s of [-1, 1]) W.add(s * 11.6, -25, .6, 36, 0, 14, 0, { wall: 1 }); W.add(0, 6.5, 12, .5, 0, 14, 0, { wall: 1 });

  /* ---------- Street ---------- */
  const facade = (x, z, w, d, h, y = -1, mat = m.facade) => B.add(box, mat, [x, y + h / 2, z], [0, 0, 0], [w, h, d], { uv: 10.5 });
  for (const [x, z, w, d, h] of [[-22, 2, 16, 18, 15], [-24, -24, 15, 20, 21], [-21, -48, 14, 18, 12], [23, -2, 17, 20, 19], [22, -28, 14, 22, 13], [24, -52, 16, 16, 24], [0, 24, 50, 10, 17]]) { facade(x, z, w, d, h); rubble(x - Math.sign(x) * (w / 2 + 1.2), 0, z, 4, 16, m.rock, .3, 1.3); }
  const wheel = cyl(.34, .34, .24, 16).rotateZ(PI / 2), hub = cyl(.18, .18, .26, 10).rotateZ(PI / 2);
  const shape = pts => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; };
  const carBody = new THREE.ExtrudeGeometry(shape([[-2.15, .32], [-2.2, .72], [-1.95, .9], [-1.15, .98], [-.55, 1.42], [.85, 1.44], [1.5, 1.0], [2.1, .92], [2.2, .55], [2.1, .3]]), { depth: 1.5, bevelEnabled: true, bevelSize: .09, bevelThickness: .12, bevelSegments: 3 }).translate(0, 0, -.75).rotateY(PI / 2);
  const carGlass = new THREE.ExtrudeGeometry(shape([[-.98, 1.0], [-.5, 1.36], [.8, 1.38], [1.32, 1.02]]), { depth: 1.78, bevelEnabled: false }).translate(0, 0, -.89).rotateY(PI / 2);
  const screenG = new THREE.BoxGeometry(1.34, .03, .6);
  const car = (x, z, yaw, paint = m.rust, tilt = 0, up = 0) => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, tilt, 'YXZ')), put = (g, mat, dx, dy, dz, rx = 0, sz = W1) => { const v = new THREE.Vector3(dx, dy, dz).applyQuaternion(q), e = new THREE.Euler().setFromQuaternion(q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0))), 'YXZ'); B.add(g, mat, [x + v.x, up + v.y, z + v.z], [e.x, e.y, e.z], sz, { uv: 2 }); };
    put(carBody, paint, 0, 0, 0); put(carGlass, m.glass, 0, 0, 0); put(screenG, m.glass, 0, 1.24, .83, .62); put(screenG, m.glass, 0, 1.22, -1.2, -.66);
    for (const i of [-1, 1]) for (const j of [-1.35, 1.38]) { put(wheel, m.dark, i * .8, .33, j); put(hub, m.rust, i * .81, .33, j); }
    for (const i of [-.6, .6]) put(box, m.dark, i, .68, 2.16, 0, [.3, .16, .06]); put(box, m.dark, 0, .45, 2.2, 0, [1.5, .14, .1]); put(box, m.dark, 0, .45, -2.2, 0, [1.5, .14, .1]);
    W.add(x, z, tilt ? .8 : .95, 2.25, 0, tilt ? 1.75 : 1.02, yaw, { kind: 'metal' }); if (!tilt) W.add(x + Math.sin(yaw) * -.15, z + Math.cos(yaw) * -.15, .85, .95, 0, 1.46, yaw, { kind: 'metal' });
  };
  car(-5.2, -7, .35); car(5.6, -13, -.5, m.paint); car(-6.4, -22, .12, m.rust, PI / 2, .95); car(3.6, -27, 1.25); car(-3.4, -32, -.25, m.paint); car(8.4, -35, .1); car(-9.2, -44, .2); car(7.6, -46, 2.2, m.paint);
  const barrier = new THREE.ExtrudeGeometry(shape([[-.32, 0], [-.32, .1], [-.17, .36], [-.1, .95], [.1, .95], [.17, .36], [.32, .1], [.32, 0]]), { depth: 2.3, bevelEnabled: true, bevelSize: .02, bevelThickness: .03, bevelSegments: 1 }).translate(0, 0, -1.15);
  const jersey = (x, y, z, yaw) => { B.add(barrier, m.conc, [x, y, z], [0, yaw, 0]); W.add(x, z, .24, 1.17, y, y + .97, yaw, { kind: 'stone' }); };
  for (let i = -4; i <= 4; i++) jersey(i * 2.5, 0, -38.6 + Math.sin(i * 2.1) * .35, PI / 2 + Math.sin(i * 3.7) * .1);
  jersey(-1.2, 0, -16.5, 1.2); jersey(2.4, 0, -19, .2); jersey(-7.4, 0, -14, .4); jersey(7.2, 0, -21, 1.9);
  for (let i = -3; i <= 3; i++) { beam(m.girder, [i * 3.4, 0, -40.2], [i * 3.4 + rnd(-.5, .5), 2.5, -40.2 + rnd(-.7, .4)], .07); } beam(m.girder, [-10, 2.4, -40.3], [-3.4, 2.2, -40.6], .05); beam(m.girder, [3.4, 1.2, -40.5], [10, 2.5, -40.2], .05);
  rubble(-9, 0, -30, 3, 22, m.rock); rubble(9, 0, -8, 3, 22, m.rock); rubble(-8.5, 0, -52, 4, 34, m.rock, .2, 1.1); rubble(8.5, 0, -54, 4.2, 40, m.rock, .2, 1.2);
  for (const s of [-1, 1]) { block(m.brick, s * 6.6, 0, -56.2, 8.6, 3.4, .5, { flags: { wall: 1 } }); } W.add(-6.8, -56.2, 4.6, .6, 0, 12, 0, { wall: 1 }); W.add(6.8, -56.2, 4.6, .6, 0, 12, 0, { wall: 1 });

  /* ---------- Bus: stands nose-on to the building, so its roof is the way up ---------- */
  { const z = -51.4, L = 10.8, w = 2.5;
    const side = (x) => { block(m.paint, x, .55, z, .08, 1.0, L, { solid: false, uv: 2.9 }); B.add(box, m.paint, [x, 2.62, z], [0, 0, 0], [.09, .5, L], { uv: 2.9 }); for (let i = 0; i <= 8; i++) B.add(box, m.paint, [x, 1.95, z - L / 2 + .06 + i * (L - .12) / 8], [0, 0, 0], [.1, 1, .13], { uv: 2.9 }); };
    side(-w / 2); side(w / 2); for (const e of [-1, 1]) { block(m.paint, 0, .55, z + e * L / 2, w, .95, .1, { solid: false, uv: 2.9 }); B.add(box, m.paint, [0, 2.68, z + e * L / 2], [0, 0, 0], [w, .44, .12], { uv: 2.9 }); B.add(box, m.glass, [e * .3, 1.95, z + e * L / 2], [0, 0, .05], [1.5, .95, .03]); for (const s of [-.95, .95]) B.add(box, m.red, [s, .95, z + e * (L / 2 + .06)], [0, 0, 0], [.22, .09, .02], { shadow: false }); }
    B.add(box, m.dark, [0, .62, z], [0, 0, 0], [w, .1, L]); B.add(box, m.paint, [0, 2.9, z], [0, 0, 0], [w + .1, .12, L + .1], { uv: 2.9 }); for (const i of [-3, 0, 3]) B.add(box, m.rust, [0, 2.93, z + i], [0, 0, 0], [1.1, .1, .9]);
    for (let i = 0; i < 7; i++) for (const s of [-.75, .75]) { B.add(box, m.dark, [s, 1.1, z - 4 + i * 1.3], [0, 0, 0], [.8, .12, .45]); B.add(box, m.dark, [s, 1.45, z - 4.2 + i * 1.3], [.15, 0, 0], [.8, .7, .08]); }
    for (const s of [-1, 1]) for (const j of [-3.4, 3.2]) B.add(wheel, m.dark, [s * 1.12, .46, z + j], [0, 0, 0], [1.1, 1.38, 1.38]);
    W.add(0, z, w / 2 + .04, L / 2 + .06, 0, 2.96, 0, { kind: 'metal', bus: 1 }); rubble(0, 0, z + L / 2 + 1, 2.2, 14, m.rock, .1, .35); }

  /* ---------- Building: front wall with the blown-out hole ---------- */
  const Z0 = -58, Z1 = -102, wall = (mat, x0, x1, y0, y1, z, th = .6, o = {}) => block(mat, (x0 + x1) / 2, y0, z, x1 - x0, y1 - y0, th, { uv: 3.4, ...o });
  wall(m.conc, -17, 17, -1, FLOOR, Z0, .8); B.add(box, m.conc, [0, FLOOR - .14, Z0 + .42], [0, 0, 0], [34, .28, .5]); W.add(0, Z0 + .3, 17, .4, FLOOR - .28, FLOOR, 0, { kind: 'stone' });
  wall(m.facade, -17, -3.2, FLOOR, 24, Z0, .6, { uv: 10.5, flags: { wall: 1 } }); wall(m.facade, 3.2, 17, FLOOR, 24, Z0, .6, { uv: 10.5, flags: { wall: 1 } }); wall(m.brick, -3.2, 3.2, 9.4, 24, Z0, .6, { uv: 2.4, flags: { wall: 1 } });
  for (let i = 0; i < 74; i++) { const a = i / 74 * 2 * PI, r = rnd(2.55, 3.3); B.add(chunks[i % 6], m.brick, [Math.cos(a) * r * 1.12, FLOOR + 2.45 + Math.sin(a) * r, Z0 + rnd(-.3, .3)], [rnd(3), rnd(3), a], [rnd(.3, .85), rnd(.25, .55), rnd(.4, .8)], { uv: 2.4 }); }
  rubble(0, FLOOR, Z0 - 1.6, 2.8, 26, m.rubble, .08, .3);

  /* ---------- Hall ---------- */
  block(m.tile, 0, FLOOR - .5, (Z0 + Z1) / 2, 33, .5, Z0 - Z1, { uv: 3, kind: 'stone', shadow: false });
  for (let i = 0; i < 11; i++) { const z = Z0 - 2 - i * 4; // left: window bays open to the forest. right: shopfronts under a gallery
    block(m.dry, -16.2, FLOOR, z, .6, 8, .7, { flags: { wall: 1 } }); B.add(box, m.dry, [-16.2, FLOOR + .45, z - 2], [0, 0, 0], [.5, .9, 3.4]); B.add(box, m.dry, [-16.2, FLOOR + 7.3, z - 2], [0, 0, 0], [.5, 1.6, 3.4]);
    for (const k of [-1.1, 0, 1.1]) B.add(box, m.rust, [-16.2, FLOOR + 3.7, z - 2 + k], [0, 0, 0], [.07, 5.8, .07]); for (const k of [2.4, 4.4]) B.add(box, m.rust, [-16.2, FLOOR + k, z - 2], [0, 0, 0], [.07, .07, 3.4]); }
  W.add(-16.2, -80, .35, 22.5, FLOOR, 13, 0, { wall: 1, glass: 1, kind: 'metal' });
  wall(m.plaster, 16, 16.6, FLOOR, 13, -80, 44, { uv: 3, flags: { wall: 1 } });
  for (let i = 0; i < 6; i++) { const z = -63 - i * 6.8; block(m.dry, 9, FLOOR, z, .75, 3.9, .75, { flags: { wall: 1 } }); block(m.dry, 9, FLOOR + 4.3, z, .7, 3.7, .7, { solid: false }); block(m.dry, -9.4, FLOOR, z - 1.5, .8, 8, .8, { flags: { wall: 1 } });
    B.add(box, m.glass, [15.6, FLOOR + 1.5, z - 3], [0, 0, 0], [.1, 2.6, 4.6]); for (const k of [-2.3, 0, 2.3]) B.add(box, m.rust, [15.5, FLOOR + 1.5, z - 3 + k], [0, 0, 0], [.14, 2.8, .1]); B.add(box, m.rust, [15.5, FLOOR + 2.9, z - 3], [0, 0, 0], [.2, .35, 5]); }
  block(m.dry, 12.5, FLOOR + 3.9, -80, 7.8, .42, 44, { uv: 3, flags: { wall: 1 } }); for (let i = 0; i < 30; i++) if (rnd() > .15) B.add(box, m.rust, [8.7, FLOOR + 4.8, -59 - i * 1.43], [rnd(-.1, .1), 0, 0], [.05, .95, .05]); B.add(box, m.rust, [8.7, FLOOR + 5.25, -80], [0, 0, 0], [.07, .07, 42]);
  const roof = (x0, x1, z0, z1) => B.add(box, m.dry, [(x0 + x1) / 2, 12.9, (z0 + z1) / 2], [0, 0, 0], [x1 - x0, .5, z0 - z1], { uv: 3 });
  roof(-16.6, 16.6, -58, -69); roof(4, 16.6, -69, -92); roof(-16.6, -13.5, -69, -92); roof(-16.6, 16.6, -92, -102);
  for (let i = 0; i < 46; i++) { const a = i / 46 * 2 * PI; B.add(chunks[i % 6], m.rubble, [-4.8 + Math.cos(a) * 8.9, 12.9 + rnd(-.3, .2), -80.5 + Math.sin(a) * 11.6], [rnd(3), rnd(3), rnd(3)], [rnd(.6, 2), rnd(.3, .6), rnd(.6, 2)]); }
  for (let i = 0; i < 7; i++) beam(m.girder, [-13.5, 12.6, -70.5 - i * 3.4], [i % 3 ? 4 : -6, i % 3 ? 12.6 : 10.8, -70.5 - i * 3.4 + rnd(-.8, .8)], .16, .26);
  for (let i = 0; i < 70; i++) { const x = rnd(-14, 4), z = rnd(-70, -91); beam(m.wood, [x, 12.6, z], [x + rnd(-.6, .6), 12.6 - rnd(.6, 2.6), z + rnd(-.5, .5)], .035); }
  rubble(-8.5, FLOOR, -84, 5.4, 150, m.rubble, .25, 1.9); W.add(-8.7, -84.2, 2.7, 2.6, FLOOR, FLOOR + 1.15, .3, { kind: 'stone' }); W.add(-9, -84.4, 1.5, 1.4, FLOOR, FLOOR + 1.75, .3, { kind: 'stone' });
  rubble(-13, FLOOR, -70, 2.6, 50); rubble(12.5, FLOOR, -97, 3, 50); rubble(4, FLOOR, -76, 7, 46, m.rubble, .05, .22); rubble(0, FLOOR, -94, 8, 50, m.rubble, .05, .22); rubble(-2, FLOOR, -66, 7, 40, m.rubble, .05, .2);
  const cover = (x, z, w, d, h, yaw, mat = m.dry) => { block(mat, x, FLOOR, z, w, h, d, { yaw, uv: 2 }); B.add(box, mat, [x, FLOOR + h + .04, z], [0, yaw, 0], [w + .14, .1, d + .14], { uv: 2 }); rubble(x, FLOOR, z, 1.6, 9, m.rubble, .06, .25); };
  cover(-2.6, -67.5, 3.4, .8, 1.05, .12); cover(4.4, -71, .9, 3, 1.05, -.1, m.brick); cover(0, -78.6, 3.6, .9, 1.08, -.3); cover(5.2, -84, 2.6, .9, 1.05, .5, m.brick); cover(-3.2, -90, 3.2, .8, 1.05, .1); cover(12.6, -74, 2.8, 1, 1.05, 0, m.plaster); cover(12.4, -88, 1, 3, 1.05, 0, m.plaster); cover(4.6, -95.4, 3, .8, 1.05, -.2);
  { beam(m.dry, [-13.6, FLOOR + .5, -76], [-4, FLOOR + .45, -73.6], .85); W.add(-8.8, -74.8, .5, 4.9, FLOOR, FLOOR + .95, Math.atan2(9.6, 2.4), { kind: 'stone' }); }
  for (let i = 0; i < 20; i++) B.add(box, m.dry, [13.2, FLOOR + .1 + i * .19, -93.4 + i * .3], [0, 0, 0], [3, .2, .34], { uv: 2 }); W.add(13.2, -90.4, 1.6, 3.2, FLOOR, 9, 0, { wall: 1, kind: 'stone' });
  wall(m.plaster, -16.5, -1.6, FLOOR, 13, Z1, .6, { uv: 3, flags: { wall: 1 } }); wall(m.plaster, 1.6, 16.5, FLOOR, 13, Z1, .6, { uv: 3, flags: { wall: 1 } }); wall(m.plaster, -1.6, 1.6, FLOOR + 3, 13, Z1, .6, { uv: 3, flags: { wall: 1 } });
  for (const s of [-1, 1]) B.add(box, m.rust, [s * 1.66, FLOOR + 1.55, Z1 + .33], [0, 0, 0], [.16, 3.1, .14]); B.add(box, m.rust, [0, FLOOR + 3.08, Z1 + .33], [0, 0, 0], [3.48, .18, .14]);

  /* ---------- Corridor ---------- */
  const H = 3.3; block(m.tile, 0, FLOOR - .5, -118, 5, .5, 32, { uv: 2.6, shadow: false }); for (const s of [-1, 1]) wall(m.plaster, s * 2.35 - .2, s * 2.35 + .2, FLOOR, FLOOR + H, -118, 32, { uv: 3, flags: { wall: 1 } });
  B.add(box, m.dry, [0, FLOOR + H + .2, -118], [0, 0, 0], [5.4, .4, 32]); for (const [x, r] of [[-1.5, .09], [-1.15, .06], [-.8, .12], [.9, .08], [1.3, .1]]) B.add(cyl(r, r, 31.5, 8).rotateX(PI / 2), m.rust, [x, FLOOR + H - .22, -118]);
  for (let i = 0; i < 10; i++) B.add(box, m.rust, [0, FLOOR + H - .08, -104 - i * 3.1], [0, 0, 0], [4.3, .1, .1]);
  const cabinet = (x, z, yaw, h = 1.35) => { block(m.rust, x, FLOOR, z, .62, h, .7, { yaw }); for (let i = 0; i < 3; i++) B.add(box, m.dark, [x - Math.sign(x) * .32, FLOOR + .25 + i * .42, z], [0, yaw, 0], [.03, .34, .58]); };
  cabinet(-1.8, -107, .1); cabinet(-1.8, -107.9, 0); cabinet(1.8, -111.4, -.12); cabinet(1.75, -113, .3, .95); cabinet(-1.8, -124, .05); cabinet(1.8, -125, 0);
  for (const [s, z] of [[1, -108], [-1, -113.5], [1, -121], [-1, -129]]) { B.add(box, m.wood, [s * 2.13, FLOOR + 1.1, z], [0, 0, 0], [.06, 2.2, 1]); B.add(box, m.rust, [s * 2.13, FLOOR + 1.12, z], [0, 0, 0], [.04, 2.34, 1.16]); }
  beam(m.girder, [-2.3, FLOOR + .45, -117.2], [2.3, FLOOR + 1.0, -116.6], .34, .34); W.add(0, -116.9, 2.3, .24, FLOOR, FLOOR + .92, -.13, { kind: 'metal' }); rubble(0, FLOOR, -117, 2.1, 46, m.rubble, .08, .42);
  B.add(box, m.lamp, [0, FLOOR + H - .3, -106], [0, 0, .12], [.9, .05, .12], { shadow: false });
  wall(m.plaster, -6, -1.7, FLOOR, 13, -134, .5, { uv: 3, flags: { wall: 1 } }); wall(m.plaster, 1.7, 6, FLOOR, 13, -134, .5, { uv: 3, flags: { wall: 1 } }); wall(m.conc, -1.7, 1.7, FLOOR + 2.9, 13, -134, .5, { flags: { wall: 1 } }); facade(-10, -124, 15, 20.5, 24, -10); facade(10, -124, 15, 20.5, 24, -10);

  /* ---------- Bridge, with a gap to jump ---------- */
  for (const [a, b] of [[-134, -150], [-152.7, -172.5]]) { block(m.deck, 0, FLOOR - .35, (a + b) / 2, 4.6, .35, a - b, { uv: 3, kind: 'stone' }); for (const s of [-1, 1]) { B.add(box, m.girder, [s * 2.3, FLOOR - .3, (a + b) / 2], [0, 0, 0], [.22, .55, a - b]); W.add(s * 2.35, (a + b) / 2, .12, (a - b) / 2, FLOOR, FLOOR + 2.4, 0, { wall: 1, glass: 1, thin: 1, kind: 'metal' }); } }
  for (let z = -134; z > -172; z -= 1.9) for (const s of [-1, 1]) if (rnd() > .12) { B.add(box, m.girder, [s * 2.3, FLOOR + .55, z], [0, 0, rnd(-.06, .06)], [.06, 1.1, .06]); if (z < -149 && z > -153) continue; for (const h of [.55, 1.08]) B.add(box, m.girder, [s * 2.3, FLOOR + h, z - .95], [rnd(-.04, .04), 0, 0], [.05, .05, 1.95]); }
  for (const s of [-1, 1]) { for (const z of [-136, -142, -148]) { beam(m.girder, [s * 2.5, FLOOR - .2, z], [s * 2.5, FLOOR + 4.2, z - 3], .2); beam(m.girder, [s * 2.5, FLOOR + 4.2, z - 3], [s * 2.5, FLOOR - .2, z - 6], .2); } beam(m.girder, [s * 2.5, FLOOR + 4.2, -137], [s * 2.5, FLOOR + 4, -147], .24); beam(m.girder, [s * 2.5, FLOOR + 4, -147], [s * 2.7, FLOOR + 2.3, -152.5], .24); for (const z of [-157, -165]) beam(m.girder, [s * 2.6, FLOOR - .2, z], [s * (2.6 + rnd(.2)), FLOOR + rnd(1.6, 4), z - 2.4], .2); }
  for (const z of [-137, -143]) beam(m.girder, [-2.5, FLOOR + 4.2, z], [2.5, FLOOR + 4.2, z], .18); for (const z of [-140, -160, -171]) for (const s of [-1, 1]) block(m.conc, s * 1.7, -10, z, .9, 14.2, 1.1, { solid: false }); rubble(0, FLOOR, -149, 1.8, 20, m.rubble, .06, .3); rubble(0, FLOOR, -154, 1.8, 20, m.rubble, .06, .3);
  jersey(.9, FLOOR, -158.5, 1.5); jersey(-1, FLOOR, -165, 1.7);

  /* ---------- Stairs and rooftop ---------- */
  const N = 34, zs = -172.5, ze = -186; for (let i = 0; i < N; i++) B.add(box, m.deck, [0, FLOOR + (i + 1) * (ROOF - FLOOR) / N - .05, zs + (i + .5) * (ze - zs) / N], [0, 0, 0], [4.6, .1, .44]);
  W.ramps.push({ x0: -2.5, x1: 2.5, z0: zs, z1: ze, y0: FLOOR, y1: ROOF }); for (const s of [-1, 1]) { beam(m.girder, [s * 2.35, FLOOR - .2, zs], [s * 2.35, ROOF - .2, ze], .12, .4); for (const h of [.55, 1.05]) beam(m.girder, [s * 2.35, FLOOR + h, zs], [s * 2.35, ROOF + h, ze], .06); for (let i = 0; i < 9; i++) B.add(box, m.girder, [s * 2.35, FLOOR + .5 + i * (ROOF - FLOOR) / 8, zs + i * (ze - zs) / 8], [0, 0, 0], [.06, 1.1, .06]); W.add(s * 2.5, (zs + ze) / 2, .14, 6.8, FLOOR, 13, 0, { wall: 1, glass: 1, thin: 1, kind: 'metal' }); }
  block(m.deck, 0, ROOF - .4, -206.2, 32, .4, 40.5, { uv: 3, kind: 'stone' }); facade(0, -206.2, 31.6, 40, 22, -11.6);
  const para = (x, z, w, d) => { block(m.conc, x, ROOF, z, w, .72, d); W.add(x, z, w / 2, d / 2, ROOF, ROOF + 6, 0, { wall: 1, glass: 1, thin: 1 }); };
  para(-15.8, -206.2, .4, 40.5); para(15.8, -206.2, .4, 40.5); para(0, -226.3, 32, .4); para(-9.2, -186.1, 13.4, .4); para(9.2, -186.1, 13.4, .4);
  const unit = (x, z, yaw, w = 2.4, d = 1.5, h = 1.15) => { block(m.paint, x, ROOF, z, w, h, d, { yaw, uv: 9 }); B.add(cyl(.5, .5, .1, 16), m.dark, [x, ROOF + h + .03, z], [0, yaw, 0]); B.add(box, m.dark, [x, ROOF + h * .5, z], [0, yaw, 0], [w * .8, h * .6, d + .03]); };
  unit(-6, -194, .1); unit(7, -196, -.2); unit(-1, -203, .5, 2.8); unit(-10, -208, 0); unit(9.6, -210, .3); unit(2, -215, -.2, 3); block(m.brick, 11.4, ROOF, -201, 4, 3, 3.4, { flags: { wall: 1 }, uv: 2.4 }); block(m.brick, -12, ROOF, -199.5, 2.6, 2.4, 3, { flags: { wall: 1 }, uv: 2.4 });
  for (const s of [-1, 1]) for (const k of [-1, 1]) beam(m.girder, [-11 + s, ROOF, -218 + k], [-11 + s * .8, ROOF + 3, -218 + k * .8], .12); B.add(cyl(1.5, 1.5, 2.6, 18), m.rust, [-11, ROOF + 4.3, -218]); B.add(cyl(.1, 1.6, .7, 18), m.rust, [-11, ROOF + 5.95, -218]); W.add(-11, -218, 1.2, 1.2, ROOF, ROOF + 5, 0, { wall: 1, kind: 'metal' });
  for (const [x, z, r] of [[13, -192, 2.2], [-13.5, -190, 2], [13, -221, 2.4], [-4, -223, 1.5]]) rubble(x, ROOF, z, r, 26, m.rock, .15, .7);

  /* ---------- The city beyond ---------- */
  const tower = (x, z, w, h) => { let y = -12; for (let i = 0; i < 3 && y < h - 12; i++) { const k = h * rnd(.3, .5); B.add(box, m.far, [x + rnd(-1, 1) * i, y + k / 2, z], [0, rnd(-.06, .06), rnd(-.012, .012)], [w * (1 - i * .16), k, w * .8 * (1 - i * .14)], { uv: 10.5, shadow: false }); y += k; } for (let i = 0; i < 5; i++) B.add(chunks[i], m.far, [x + rnd(-w, w) * .4, y + rnd(-1, 2), z + rnd(-w, w) * .3], [rnd(3), rnd(3), rnd(3)], [w * .4, rnd(2, 7), w * .3], { shadow: false, uv: 10 }); };
  for (let i = 0; i < 46; i++) { const a = rnd(-1.25, 1.25), d = rnd(70, 260); tower(Math.sin(a) * d, -226 - Math.cos(a) * d, rnd(11, 24), rnd(24, 74)); } for (const s of [-1, 1]) for (let i = 0; i < 11; i++) tower(s * rnd(48, 120), -70 - i * 15, rnd(12, 22), rnd(28, 66));
  const mast = [26, -345]; for (let i = 0; i < 9; i++) { const y = -10 + i * 11, r = 7 * (1 - i / 9.6), q = 7 * (1 - (i + 1) / 9.6); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { beam(m.girder, [mast[0] + a * r, y, mast[1] + b * r], [mast[0] + a * q, y + 11, mast[1] + b * q], .8); beam(m.girder, [mast[0] + a * r, y, mast[1] + b * r], [mast[0] - b * q, y + 11, mast[1] + a * q], .4); } } B.add(box, m.red, [mast[0], 91, mast[1]], [0, 0, 0], [1.6, 1.6, 1.6], { shadow: false });

  /* ---------- Trees, ivy, ferns, grass ---------- */
  const wind = { value: 0 }, sway = (mat, amt, key) => { const o = mat.onBeforeCompile; mat.onBeforeCompile = s => { o?.(s); s.uniforms.wind = wind; if (mat.side === THREE.DoubleSide) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);'); s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float wind; void main() {').replace('#include <begin_vertex>', `#include <begin_vertex>
      { vec3 o_ = vec3(0); 
      #ifdef USE_INSTANCING
        o_ = instanceMatrix[3].xyz;
      #endif
      float a_ = ${amt}; transformed.x += sin(wind * 1.7 + o_.x * .6 + o_.z * .4 + position.y) * a_; transformed.z += cos(wind * 1.3 + o_.z * .7 + position.x) * a_ * .7; }`); }; mat.customProgramCacheKey = () => key; return mat; };
  const leafMat = (name, col, key, amt) => sway(new THREE.MeshLambertMaterial({ map: tex(name), color: col, alphaTest: .45, side: THREE.DoubleSide, vertexColors: true }), amt, key);
  const oak = leafMat('leaf_oak.webp', '#a9ad72', 'oak', '.05'), ash = leafMat('leaf_ash.webp', '#99a268', 'ash', '.012');
  const cards = (n, fn) => { const p = [], no = [], uv = [], c = [], ix = [], v = new THREE.Vector3(); for (let i = 0; i < n; i++) { const k = fn(i), b = p.length / 3, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(k.rx, k.ry, k.rz, 'YXZ')); for (const [a, e] of [[-.5, 0], [.5, 0], [.5, 1], [-.5, 1]]) { v.set(a * k.s, e * k.s, 0).applyQuaternion(q); p.push(k.x + v.x, k.y + v.y, k.z + v.z); no.push(k.nx, k.ny, k.nz); uv.push(a + .5, e); c.push(k.c, k.c, k.c); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(no, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); return g; };
  const crown = cards(150, () => { const a = rnd(6.28), u = rnd(-1, 1), r = Math.cbrt(rnd(.25, 1)), h = Math.sqrt(1 - u * u), nx = Math.cos(a) * h, nz = Math.sin(a) * h; return { x: nx * r * 2.9, y: 6.4 + u * r * 2.5, z: nz * r * 2.9, s: rnd(1.5, 2.5), rx: rnd(-1.2, 1.2), ry: rnd(6.3), rz: rnd(-2.5, 2.5), nx: nx * .8, ny: .45 + u * .5, nz: nz * .8, c: .5 + .5 * r * (.65 + .35 * u) }; });
  const trunk = (() => { const g = cyl(.13, .32, 6, 9).translate(0, 3, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * .7) * .22); p.setZ(i, p.getZ(i) + Math.cos(y * .5) * .16); } g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(p.count * 3).fill(.8), 3)); return g; })();
  const inst = (geo, mat, list, shadow = true, chunk = 40) => { const by = {}; for (const l of list) (by[Math.floor(l[2] / chunk)] ||= []).push(l); const out = []; for (const k in by) { const im = new THREE.InstancedMesh(geo, mat, by[k].length), o = new THREE.Object3D(); by[k].forEach(([x, y, z, s = 1, ry = 0, rx = 0, sy = s], i) => { o.position.set(x, y, z); o.rotation.set(rx, ry, 0, 'YXZ'); o.scale.set(s, sy, s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); out.push(im); } return out; };
  const trees = []; for (const [x, z, s] of [[-10.8, -3, 1], [10.6, -18, 1.1], [-10.5, -17, .9], [-11, -36, 1.15], [10.8, -31, .9], [11, -43, 1.2], [-10.6, -47, 1], [6, -50, .8], [-13, -84, 1], [-12.6, 0, 1.2], [12, 2, 1.1]]) trees.push([x, z < -60 ? FLOOR : 0, z, s, rnd(6)]);
  for (let i = 0; i < 90; i++) { const s = i % 2 ? 1 : -1; trees.push([s * rnd(7, 44), -9, rnd(-136, -184), rnd(1.1, 2), rnd(6)]); } for (let i = 0; i < 26; i++) trees.push([-rnd(20, 40), 0 - rnd(3), rnd(-58, -104), rnd(1, 1.7), rnd(6)]); for (const [x, z, s] of [[13, -192, .55], [-13.4, -190, .6], [13.2, -220, .7]]) trees.push([x, ROOF, z, s, rnd(6)]); for (let i = 0; i < 60; i++) trees.push([rnd(-90, 90), -11, rnd(-232, -300), rnd(1.2, 2.2), rnd(6)]);
  inst(crown, oak, trees); inst(trunk, sway(surface({ map: t.bark, normal: t.barkN, moss: .4 }), '0.', 'trunk'), trees);
  const fern = cards(9, i => ({ x: 0, y: 0, z: 0, s: rnd(.55, .85), rx: -rnd(.5, 1), ry: i * .7 + rnd(.3), rz: 0, nx: 0, ny: 1, nz: 0, c: rnd(.7, 1) })), sprig = cards(5, () => ({ x: rnd(-.35, .35), y: rnd(-.5, .1), z: rnd(0, .12), s: rnd(.45, .8), rx: rnd(-.5, .2), ry: rnd(-.6, .6), rz: rnd(1.8, 4.4), nx: 0, ny: .4, nz: .9, c: rnd(.55, 1) }));
  const ferns = [], ivy = [], tufts = [], path = z => Math.sin(z * .13) * 1.6;
  for (let i = 0; i < 260; i++) { const z = rnd(4, -56), x = rnd(-10.8, 10.8); if (Math.abs(x - path(z)) > 2.6) ferns.push([x, 0, z, rnd(.6, 1.35), rnd(6)]); } for (let i = 0; i < 60; i++) ferns.push([rnd(-15.5, -10), FLOOR, rnd(-60, -100), rnd(.5, 1), rnd(6)]); for (let i = 0; i < 46; i++) ferns.push([-8.6 + rnd(-4.5, 4.5), FLOOR + rnd(.1, .9), -84 + rnd(-4, 4), rnd(.5, 1), rnd(6)]); for (let i = 0; i < 90; i++) { const e = rnd() > .5; ferns.push([e ? (rnd() > .5 ? 1 : -1) * rnd(12, 15.4) : rnd(-15, 15), ROOF, e ? rnd(-188, -225) : rnd(-221, -225.6), rnd(.5, 1.1), rnd(6)]); }
  const drape = (n, x0, x1, y0, y1, z0, z1, ry, pow = 1) => { for (let i = 0; i < n; i++) ivy.push([rnd(x0, x1), y1 - Math.pow(rnd(), pow) * (y1 - y0), rnd(z0, z1), rnd(.8, 1.5), ry + rnd(-.3, .3)]); };
  for (const s of [-1, 1]) { const f = s > 0 ? PI / 2 : -PI / 2; drape(75, s * 1.32, s * 1.36, 1.1, 3, -56.5, -46.2, f, 1.6); drape(160, s * 2.9, s * 12, .5, 12, -57.6, -57.55, 0); drape(40, s * 2, s * 12, 1, 3.5, -55.9, -55.85, 0); drape(26, s * 2.14, s * 2.12, FLOOR, FLOOR + 3, -126, -134, -f); drape(30, s * 2.35, s * 2.4, FLOOR - 1, FLOOR + 1, -135, -172, f); }
  drape(70, -2.8, 2.8, 3.2, 4.4, -57.1, -57.05, 0); drape(50, -1.3, 1.3, 2.9, 3.0, -56, -47, 0); drape(36, -1.2, 1.2, 1, 3, -45.9, -45.85, 0); drape(190, -15.85, -15.8, FLOOR, 12.6, -59, -101, PI / 2); drape(90, 8.55, 8.5, FLOOR + 2.6, FLOOR + 4.3, -60, -101, -PI / 2, .5); for (let i = 0; i < 6; i++) { const z = -63 - i * 6.8; drape(16, 8.6, 8.58, FLOOR, FLOOR + 4, z - .3, z + .3, -PI / 2); drape(20, -8.97, -8.95, FLOOR, 12, z - 1.8, z - 1.2, PI / 2); } drape(50, -14, -8, 11, 13, -69, -69.1, PI); drape(120, -15, 15, 2, ROOF + .3, -185.7, -185.6, 0); drape(44, 9.5, 13.3, ROOF, ROOF + 3, -199.2, -199.1, 0); drape(36, -10.6, -10.55, ROOF, ROOF + 2.4, -201, -198, PI / 2);
  for (let i = 0; i < 90; i++) ivy.push([rnd(-1.25, 1.25), 3.0, rnd(-46.2, -56.6), rnd(.6, 1.1), rnd(6), -1.35]);
  inst(fern, ash, ferns, false); inst(sprig, ash, ivy, false);
  { const p = [], c = [], n = []; for (let b = 0; b < 9; b++) { const a = rnd(6.28), r = rnd(.16), h = rnd(.28, .62), w = rnd(.011, .02), lean = rnd(.06, .26), x = Math.cos(a) * r, z = Math.sin(a) * r, dx = Math.cos(a + 1.57) * w, dz = Math.sin(a + 1.57) * w, mx = x + Math.cos(a) * lean * .35, mz = z + Math.sin(a) * lean * .35, tx = x + Math.cos(a) * lean, tz = z + Math.sin(a) * lean, hm = h * .6, V = [[x - dx, 0, z - dz, .28], [x + dx, 0, z + dz, .28], [mx + dx * .7, hm, mz + dz * .7, .75], [mx - dx * .7, hm, mz - dz * .7, .75], [tx, h, tz, 1.25]]; for (const i of [0, 1, 2, 0, 2, 3, 3, 2, 4]) { p.push(V[i][0], V[i][1], V[i][2]); c.push(V[i][3], V[i][3], V[i][3] * .9); n.push(0, 1, 0); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    for (let i = 0; i < 9500; i++) { const z = rnd(5, -56.5), x = rnd(-13, 13), d = Math.abs(x - path(z)); if (d < 1.9 + rnd(1.5) || (Math.abs(x) < 1.6 && z < -46)) continue; tufts.push([x, Math.max(0, Math.abs(x) - 11) * .12, z, rnd(.7, 1.5), rnd(6), 0, rnd(.6, 1.6)]); }
    for (let i = 0; i < 700; i++) tufts.push([-rnd(9.6, 15.8), FLOOR, rnd(-60, -101), rnd(.5, 1), rnd(6), 0, rnd(.4, 1)]); for (let i = 0; i < 1500; i++) { const e = i % 3; tufts.push([e ? (i % 2 ? 1 : -1) * (15.5 - Math.pow(rnd(), 2) * 7) : rnd(-15, 15), ROOF, e ? rnd(-187, -226) : -225.8 + Math.pow(rnd(), 2) * 6, rnd(.5, 1.1), rnd(6), 0, rnd(.4, 1.1)]); } for (let i = 0; i < 300; i++) tufts.push([(i % 2 ? 1 : -1) * rnd(1.5, 2.2), FLOOR, rnd(-135, -171), rnd(.4, .8), rnd(6), 0, rnd(.3, .8)]);
    var grass = inst(g, sway(new THREE.MeshLambertMaterial({ color: '#7d8646', vertexColors: true, side: THREE.DoubleSide }), 'position.y * position.y * .28', 'grass'), tufts, false, 15); }

  /* ---------- Shafts of light ---------- */
  const shaftMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false, uniforms: { t: wind }, vertexShader: 'varying vec2 u; varying vec3 w; varying float n; void main(){ u = uv; vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; vec3 N = normalize(mat3(modelMatrix) * normal); n = abs(dot(N, normalize(cameraPosition - w))); gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `varying vec2 u; varying vec3 w; varying float n; uniform float t; ${AIRN} void main(){ float a = smoothstep(0., .3, u.x) * smoothstep(1., .7, u.x) * smoothstep(0., .45, u.y) * (.55 + .45 * u.y); a *= .5 + .8 * nz(w * .8 + vec3(t * .12, 0, 0)); gl_FragColor = vec4(vec3(1., .74, .4) * a * smoothstep(.02, .5, n) * .17, 1.); }` });
  const shaft = (x, y, z, w, len) => { const g = new THREE.PlaneGeometry(w, len).translate(0, -len / 2, 0), s = new THREE.Mesh(g, shaftMat); s.position.set(x, y, z); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd(-.5, .9))); s.renderOrder = 4; scene.add(s); };
  for (let i = 0; i < 11; i++) shaft(rnd(-12, 3), 13, rnd(-71, -91), rnd(1.2, 3.4), 15); for (let i = 0; i < 9; i++) shaft(-16, FLOOR + 7, -62 - i * 4.4, rnd(1.5, 2.8), 11); for (let i = 0; i < 9; i++) shaft(rnd(-9, 9), 12, rnd(-6, -46), rnd(1.5, 3.5), 17); for (let i = 0; i < 2; i++) shaft(rnd(-1, 1), FLOOR + 3, -134, 1.6, 7);

  /* ---------- Things that move in the story ---------- */
  const prop = (list) => { const b = new Batch(new THREE.Group()); for (const a of list) b.add(...a); const g = b.scene; b.flush(); g.children.forEach(c => c.matrixAutoUpdate = true); scene.add(g); return g; };
  const slab = prop([[box, m.rubble, [0, 1.5, 0], [0, 0, .08], [3.3, 3.3, .45]], ...Array.from({ length: 16 }, (_, i) => [chunks[i % 6], m.rubble, [rnd(-1.7, 1.7), rnd(.1, 2.4), rnd(.1, .7)], [rnd(3), rnd(3), rnd(3)], rnd(.3, .8)])]); slab.position.set(0, FLOOR, Z1 + .2);
  const slabSolid = W.add(0, Z1 + .3, 1.7, .6, FLOOR, FLOOR + 3.3, 0, { wall: 1, kind: 'stone' });
  const crane = prop((() => { const o = [], q = 24; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) o.push([box, m.girder, [a * .55, q / 2, b * .55], [0, 0, 0], [.14, q, .14]]); for (let i = 0; i < 16; i++) for (const s of [-1, 1]) { o.push([box, m.girder, [s * .55, i * 1.5 + .75, 0], [(i % 2 ? 1 : -1) * .63, 0, 0], [.07, 1.85, .07]]); o.push([box, m.girder, [0, i * 1.5 + .75, s * .55], [0, 0, (i % 2 ? 1 : -1) * .63], [.07, 1.85, .07]]); } return o; })()); crane.position.set(7.5, -3, -161.5); crane.rotation.z = -.05;
  const craneSolid = W.add(0, -161.5, 3, .6, FLOOR, FLOOR + .9, 0, { kind: 'metal', on: false });
  const beamFall = prop([[box, m.girder, [0, 0, 0], [0, 0, 0], [.3, 9, .34]]]); beamFall.position.set(5, 15.5, -97); beamFall.rotation.z = .9; beamFall.visible = false;

  B.flush(); sky(scene);
  return { W, mats: m, wind, grass, slab, slabSolid, crane, craneSolid, beamFall, tex: t };
}
const AIRN = `float nz(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  #define G(o) fract(sin(dot(i+o, vec3(127.1,311.7,74.7)))*43758.5453)
  return mix(mix(mix(G(vec3(0,0,0)),G(vec3(1,0,0)),f.x),mix(G(vec3(0,1,0)),G(vec3(1,1,0)),f.x),f.y),mix(mix(G(vec3(0,0,1)),G(vec3(1,0,1)),f.x),mix(G(vec3(0,1,1)),G(vec3(1,1,1)),f.x),f.y),f.z); }`;
