/* Rendering and world-building tools: shared lighting, materials, static geometry batches, solid shapes and the final image pass. */
import * as THREE from 'three';

export const SUN = new THREE.Vector3(-.5, .6, -.62).normalize();
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt)), smooth = t => (t = clamp(t, 0, 1), t * t * (3 - 2 * t));
export const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
let seed = 7;
export const rnd = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };

/* ---------- Every material shares one atmosphere: sunlit haze outside, dim air inside the building ---------- */
const C = THREE.ShaderChunk, v3 = v => `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`;
C.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth; varying vec3 vWP;
#endif`;
C.fog_vertex = `#ifdef USE_FOG
  vFogDepth = -mvPosition.z; vec4 wp_ = vec4(transformed, 1.);
  #ifdef USE_INSTANCING
    wp_ = instanceMatrix * wp_;
  #endif
  vWP = (modelMatrix * wp_).xyz;
#endif`;
const AIR = `
float airIn(vec3 p){                       // 1 outside, lower inside the hall and lowest in the corridor
  float box = step(4., p.y) * step(p.y, 13.);
  float hall = smoothstep(-59., -64., p.z) * smoothstep(-103., -101., p.z) * step(abs(p.x), 16.5) * box;
  float hallway = smoothstep(-100.5, -104., p.z) * smoothstep(-136., -126., p.z) * step(abs(p.x), 2.7) * step(p.y, 8.2) * step(4., p.y);
  return 1. - hall * .42 - hallway * .62;
}
float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  #define H(o) fract(sin(dot(i+o, vec3(127.1,311.7,74.7)))*43758.5453)
  return mix(mix(mix(H(vec3(0,0,0)),H(vec3(1,0,0)),f.x),mix(H(vec3(0,1,0)),H(vec3(1,1,0)),f.x),f.y),mix(mix(H(vec3(0,0,1)),H(vec3(1,0,1)),f.x),mix(H(vec3(0,1,1)),H(vec3(1,1,1)),f.x),f.y),f.z); }
`;
C.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; varying float vFogDepth; varying vec3 vWP; uniform float fogDensity; ${AIR}
#endif`;
C.fog_fragment = `#ifdef USE_FOG
  float air_ = airIn(vWP), d_ = vFogDepth * fogDensity * mix(.55, 1., air_);
  float f_ = 1. - exp(-d_ * d_ - d_ * .22);
  float s_ = pow(max(dot(normalize(vWP - cameraPosition), ${v3(SUN)}), 0.), 5.);
  vec3 fc_ = mix(fogColor, vec3(1.25, .92, .52), s_ * .8) * mix(.16, 1., air_);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc_, f_);
#endif`;
C.lights_fragment_end += `
#ifdef USE_FOG
  { float a_ = airIn(vWP); a_ *= a_; reflectedLight.indirectDiffuse *= a_; reflectedLight.indirectSpecular *= a_; }
#endif`;

/* ---------- Textures and materials ---------- */
const loads = [], loader = new THREE.TextureLoader();
export const loading = { done: 0, total: 0, all: () => Promise.all(loads) };
export function track(p) { loading.total++; loads.push(p.then(v => { loading.done++; return v; })); return p; }
export function tex(name, srgb = true) {
  const t = new THREE.Texture(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  track(new Promise((ok, no) => loader.load(`assets/${name}`, i => { t.image = i.image; t.needsUpdate = true; ok(); }, undefined, () => no(new Error(name)))));
  return t;
}
/* moss: how much grows on upward faces. wet: puddles. tint: colour multiplier. */
export function surface({ map, normal, rough = .92, metal = 0, moss = 0, wet = 0, tint = '#fff', bump = 1, ...rest }) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, roughness: rough, metalness: metal, color: tint, vertexColors: true, ...rest });
  if (normal) m.normalScale.set(bump, bump);
  m.onBeforeCompile = s => {
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float mk_ = 0.;
      #ifdef USE_FOG
      { vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix); float n1 = vn(vWP * .9), n2 = vn(vWP * 4.3);
        diffuseColor.rgb *= .72 + .5 * vn(vWP * .31);
        ${moss ? `mk_ = smoothstep(.5, .68, n1 * .55 + n2 * .25 + max(wn.y, 0.) * ${(moss * .5).toFixed(3)} + ${(moss * .08).toFixed(3)});
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.075, .088, .03) * (.5 + n2 * 1.1), mk_ * .92);` : ''} }
      #endif`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      ${wet ? `#ifdef USE_FOG
      { float w = smoothstep(.5, .66, vn(vWP * .42 + 9.) * .8 + vn(vWP * 1.7) * .2); roughnessFactor = mix(roughnessFactor, .07, w * ${wet.toFixed(2)}); diffuseColor.rgb *= 1. - w * .5; }
      #endif` : ''}`);
  };
  m.customProgramCacheKey = () => `s${moss}|${wet}`;
  return m;
}

/* ---------- Static geometry: everything that never moves is merged by material and by stretch of level ---------- */
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), nm = new THREE.Matrix3();
export class Batch {
  constructor(scene) { this.scene = scene; this.sets = new Map(); }
  add(geo, mat, at = [0, 0, 0], rot = [0, 0, 0], size = 1, { uv = 2.5, tint = 1, keepUV = false, shadow = true } = {}) {
    M.compose(P.set(...at), Q.setFromEuler(E.set(...rot, 'YXZ')), Array.isArray(size) ? S.set(...size) : S.setScalar(size)); nm.getNormalMatrix(M);
    const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, key = mat.uuid + Math.floor(at[2] / 36) + shadow;
    if (!this.sets.has(key)) this.sets.set(key, { mat, shadow, p: [], n: [], u: [], c: [] });
    const s = this.sets.get(key), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      a.fromBufferAttribute(p, i).applyMatrix4(M); b.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      s.p.push(a.x, a.y, a.z); s.n.push(b.x, b.y, b.z); s.c.push(tint, tint, tint);
      if (keepUV) s.u.push(t.getX(i), t.getY(i));
      else { const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z); if (y > x && y > z) s.u.push(a.x / uv, a.z / uv); else if (x > z) s.u.push(a.z / uv, a.y / uv); else s.u.push(a.x / uv, a.y / uv); }
    }
  }
  flush() {
    for (const { mat, shadow, p, n, u, c } of this.sets.values()) {
      const g = new THREE.BufferGeometry(); for (const [k, d, w] of [['position', p, 3], ['normal', n, 3], ['uv', u, 2], ['color', c, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(d, w));
      const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; this.scene.add(m);
    }
    this.sets.clear();
  }
}
export const box = new THREE.BoxGeometry(1, 1, 1);
/* A broken lump of concrete: a box with its corners knocked about. */
export const chunks = Array.from({ length: 6 }, () => {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), p = g.attributes.position, seen = {};
  for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].join(); seen[k] ||= [rnd(-.17, .17), rnd(-.17, .17), rnd(-.17, .17)]; p.setXYZ(i, p.getX(i) + seen[k][0], p.getY(i) + seen[k][1], p.getZ(i) + seen[k][2]); }
  const f = g.toNonIndexed(); f.computeVertexNormals(); return f;
});

/* ---------- Solid shapes: upright boxes turned about the vertical axis, and ramps ---------- */
export class Solids {
  constructor() { this.list = []; this.grid = new Map(); this.ramps = []; }
  add(x, z, hx, hz, y0, y1, yaw = 0, o = {}) {
    const b = { x, z, hx, hz, y0, y1, c: Math.cos(yaw), s: Math.sin(yaw), on: true, ...o }, r = Math.hypot(hx, hz) + 1;
    this.list.push(b);
    for (let i = Math.floor((z - r) / 4); i <= Math.floor((z + r) / 4); i++) { if (!this.grid.has(i)) this.grid.set(i, []); this.grid.get(i).push(b); }
    return b;
  }
  near(z) { return this.grid.get(Math.floor(z / 4)) || []; }
  /* Highest floor under a point that someone standing at height y could step onto. */
  floor(x, z, y, reach = .45, pad = .12) {
    let best = -1e3;
    for (const b of this.near(z)) {
      if (!b.on || b.wall || b.y1 > y + reach || b.y1 <= best) continue;
      const dx = x - b.x, dz = z - b.z; if (Math.abs(dx * b.c - dz * b.s) < b.hx + pad && Math.abs(dx * b.s + dz * b.c) < b.hz + pad) best = b.y1;
    }
    for (const r of this.ramps) if (x > r.x0 && x < r.x1 && z <= r.z0 && z >= r.z1) { const h = lerp(r.y0, r.y1, (z - r.z0) / (r.z1 - r.z0)); if (h < y + reach + .3 && h > best) best = h; }
    return best;
  }
  /* Pushes a standing cylinder out of everything it overlaps. */
  push(p, r, h, step = .45) {
    let hit = null;
    for (let k = 0; k < 2; k++) for (const b of this.near(p.z)) {
      if (!b.on || b.y1 < p.y + step || b.y0 > p.y + h) continue;
      const dx = p.x - b.x, dz = p.z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c, qx = clamp(lx, -b.hx, b.hx), qz = clamp(lz, -b.hz, b.hz);
      let ox = lx - qx, oz = lz - qz, d = Math.hypot(ox, oz); if (d >= r) continue;
      if (d < 1e-5) { const ex = b.hx - Math.abs(lx), ez = b.hz - Math.abs(lz); if (ex < ez) { ox = Math.sign(lx) || 1; oz = 0; d = -ex; } else { oz = Math.sign(lz) || 1; ox = 0; d = -ez; } } else { ox /= d; oz /= d; }
      const m = r - d; p.x += (ox * b.c + oz * b.s) * m; p.z += (-ox * b.s + oz * b.c) * m; hit = b;
    }
    return hit;
  }
  /* First solid along a ray: distance, or max. */
  ray(o, d, max, see = false) {
    let best = max; this.hit = null;
    const z0 = Math.floor(Math.min(o.z, o.z + d.z * max) / 4), z1 = Math.floor(Math.max(o.z, o.z + d.z * max) / 4), done = new Set();
    for (let i = z0; i <= z1; i++) for (const b of this.grid.get(i) || []) {
      if (!b.on || done.has(b) || (see && b.glass)) continue; done.add(b);
      const ox = o.x - b.x, oz = o.z - b.z; let a = 0, e = best, ax = 1;
      const S3 = [[ox * b.c - oz * b.s, d.x * b.c - d.z * b.s, -b.hx, b.hx], [o.y, d.y, b.y0, b.y1], [ox * b.s + oz * b.c, d.x * b.s + d.z * b.c, -b.hz, b.hz]];
      for (let k = 0; k < 3; k++) { const [p, q, l, h] = S3[k]; if (Math.abs(q) < 1e-7) { if (p < l || p > h) { e = -1; break; } continue; } let t0 = (l - p) / q, t1 = (h - p) / q; if (t0 > t1) [t0, t1] = [t1, t0]; if (t0 > a) { a = t0; ax = k; } if (t1 < e) e = t1; }
      if (e > a && a > 0 && a < best) { best = a; this.hit = b; this.axis = ax; this.sign = -Math.sign(S3[ax][1]); }
    }
    return best;
  }
  normal(out) { const b = this.hit, s = this.sign; return !b ? out.set(0, 1, 0) : this.axis === 1 ? out.set(0, s, 0) : this.axis === 0 ? out.set(b.c * s, 0, -b.s * s) : out.set(b.s * s, 0, b.c * s); }
}

/* ---------- Sky ---------- */
export function sky(scene) {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = (projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.)).xyww; }',
    fragmentShader: `varying vec3 d; uniform float t; ${AIR}
      void main(){ vec3 v = normalize(d); float h = max(v.y, 0.), s = max(dot(v, ${v3(SUN)}), 0.);
        vec3 c = mix(vec3(1.0,.84,.58), vec3(.34,.47,.58), smoothstep(0., .55, h));
        vec2 q = v.xz / (h + .16); float n = vn(vec3(q * 1.3 + t * .01, 1.)) * .5 + vn(vec3(q * 3.1, 4.)) * .3 + vn(vec3(q * 7.3, 7.)) * .2;
        c = mix(c, vec3(1.15, 1.02, .82) * (.75 + .5 * n), smoothstep(.45, .8, n) * smoothstep(.02, .25, h) * .8);
        c += vec3(1.5, 1., .5) * pow(s, 7.) * .55 + vec3(5., 3.8, 2.2) * pow(s, 420.) * 2.5;
        gl_FragColor = vec4(c, 1.); }` });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), m); mesh.frustumCulled = false; mesh.renderOrder = -1; scene.add(mesh); return mesh;
}

/* ---------- Final image: glow, sun rays, film grade. `tier` 2 high, 1 medium, 0 plain ---------- */
const QUAD = 'varying vec2 v; void main(){ v = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }';
export class Screen {
  constructor(renderer, scene, camera) {
    Object.assign(this, { r: renderer, scene, camera, tier: 2, hurt: 0, flash: 0, time: 0, low: 0 });
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))); this.quad.frustumCulled = false;
    const mk = (f, u) => new THREE.ShaderMaterial({ vertexShader: QUAD, fragmentShader: 'varying vec2 v;' + f, uniforms: Object.fromEntries(Object.entries(u).map(([k, x]) => [k, { value: x }])), depthTest: false, depthWrite: false, toneMapped: false });
    this.bright = mk('uniform sampler2D a; uniform vec2 px; void main(){ vec3 c = vec3(0); for(int i=0;i<4;i++){ vec2 o = vec2(float(i%2)*2.-1., float(i/2)*2.-1.); c += min(texture2D(a, v + o*px).rgb, vec3(6.)); } c *= .25; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(.95, 1.9, l), 1.); }', { a: null, px: new THREE.Vector2() });
    this.blur = mk('uniform sampler2D a; uniform vec2 d; void main(){ vec3 c = texture2D(a, v).rgb * .227; c += (texture2D(a, v+d*1.385).rgb + texture2D(a, v-d*1.385).rgb) * .316; c += (texture2D(a, v+d*3.23).rgb + texture2D(a, v-d*3.23).rgb) * .07; gl_FragColor = vec4(c, 1.); }', { a: null, d: new THREE.Vector2() });
    this.rays = mk('uniform sampler2D a; uniform vec2 sun; uniform float k; void main(){ vec2 d = (sun - v) / 22., p = v; vec3 c = vec3(0); float w = 1.; for(int i=0;i<20;i++){ p += d; c += texture2D(a, p).rgb * w; w *= .93; } gl_FragColor = vec4(texture2D(a, v).rgb + c * k * .05, 1.); }', { a: null, sun: new THREE.Vector2(), k: 0 });
    this.final = mk(`uniform sampler2D a, b; uniform vec2 px; uniform float t, hurt, flash, low, glow;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
      void main(){ vec2 q = v - .5; float r = dot(q, q); vec2 o = q * r * (.004 + hurt * .02);
        vec3 c = vec3(texture2D(a, v + o).r, texture2D(a, v).g, texture2D(a, v - o).b);
        vec3 s = (texture2D(a, v + vec2(px.x,0)).rgb + texture2D(a, v - vec2(px.x,0)).rgb + texture2D(a, v + vec2(0,px.y)).rgb + texture2D(a, v - vec2(0,px.y)).rgb) * .25;
        c = max(c + clamp(c - s, -.25, .25) * .3, 0.) + texture2D(b, v).rgb * glow; c += flash * vec3(.16, .09, .03);
        c = aces(c * .92); float l = dot(c, vec3(.3, .59, .11)); c = mix(vec3(l), c, .9 - low * .5); c *= mix(vec3(.94, 1., .97), vec3(1.04, 1., .93), smoothstep(0., .7, l));
        c *= 1. - r * (.85 + hurt * .8); c = mix(c, vec3(.35, .02, .01), clamp(r * (hurt * 1.5 + low * .8), 0., .8));
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c));
        c += (fract(sin(dot(gl_FragCoord.xy + t * 60., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .028; gl_FragColor = vec4(c, 1.); }`, { a: null, b: null, px: new THREE.Vector2(), t: 0, hurt: 0, flash: 0, low: 0, glow: .55 });
  }
  size(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr; this.r.setPixelRatio(dpr); this.r.setSize(w, h, false);
    for (const t of [this.a, this.b, this.c]) t?.dispose(); this.a = null; if (!this.tier) return;
    const W = Math.max(2, w * dpr | 0), H = Math.max(2, h * dpr | 0), o = { type: THREE.HalfFloatType, depthBuffer: false };
    this.a = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: this.tier > 1 ? 4 : 0 }); this.b = new THREE.WebGLRenderTarget(W >> 2, H >> 2, o); this.c = new THREE.WebGLRenderTarget(W >> 2, H >> 2, o);
  }
  pass(m, to) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.quad, this.cam); }
  draw(air) {
    const r = this.r; this.frame = (this.frame || 0) + 1; if (this.tier || this.frame % 3 === 0) r.shadowMap.needsUpdate = true;
    if (!this.a) { r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.35; r.setRenderTarget(null); r.render(this.scene, this.camera); return; }
    r.toneMapping = THREE.NoToneMapping; r.setRenderTarget(this.a); r.render(this.scene, this.camera);
    const px = 1 / this.b.width, py = 1 / this.b.height, u = this.final.uniforms, s = P.copy(SUN).multiplyScalar(500).add(this.camera.position).project(this.camera), front = SUN.dot(this.camera.getWorldDirection(S)) > 0;
    this.bright.uniforms.a.value = this.a.texture; this.bright.uniforms.px.value.set(px * .5, py * .5); this.pass(this.bright, this.b);
    this.rays.uniforms.a.value = this.b.texture; this.rays.uniforms.sun.value.set(s.x * .5 + .5, s.y * .5 + .5); this.rays.uniforms.k.value = front ? clamp(1.6 - Math.hypot(s.x, s.y) * .6, 0, 1) : 0; this.pass(this.rays, this.c);
    for (const k of [1, 2.2]) { this.blur.uniforms.a.value = this.c.texture; this.blur.uniforms.d.value.set(px * k, 0); this.pass(this.blur, this.b); this.blur.uniforms.a.value = this.b.texture; this.blur.uniforms.d.value.set(0, py * k); this.pass(this.blur, this.c); }
    u.a.value = this.a.texture; u.b.value = this.c.texture; u.px.value.set(1 / this.a.width, 1 / this.a.height); u.t.value = this.time % 10; u.hurt.value = this.hurt; u.flash.value = this.flash; u.low.value = this.low; this.pass(this.final, null);
  }
}

/* ---------- Particles: camera-facing streaks, drawn in one call each for light and for dust ---------- */
export class Particles {
  constructor(scene, max, light) {
    this.max = max; this.n = 0; this.list = []; const g = this.g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [k, w] of [['p', 4], ['q', 3], ['c', 4]]) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(max * w), w).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: light ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
      vertexShader: `attribute vec4 p, c; attribute vec3 q; varying vec2 u; varying vec4 k;
        void main(){ u = position.xy; k = c; vec4 m = viewMatrix * vec4(p.xyz, 1.); vec3 s = (viewMatrix * vec4(q, 0.)).xyz; float l = length(s.xy);
          vec2 a = l > .001 ? s.xy / l : vec2(1, 0), b = vec2(-a.y, a.x); m.xy += a * position.x * (p.w + l) + b * position.y * p.w; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 u; varying vec4 k; void main(){ float d = 1. - dot(u, u); if (d <= 0.) discard; gl_FragColor = vec4(k.rgb, k.a * ${light ? 'd' : 'd * d'}); }` });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = light ? 6 : 5; scene.add(this.mesh);
  }
  /* life in seconds; grow = size added per second; stretch = streak length per unit of speed */
  add(x, y, z, vx, vy, vz, size, life, r, g, b, a = 1, { fall = 0, drag = 0, grow = 0, stretch = 0, bounce = -1e3 } = {}) {
    if (this.list.length >= this.max) this.list.shift(); this.list.push({ x, y, z, vx, vy, vz, size, life, age: 0, r, g, b, a, fall, drag, grow, stretch, bounce });
  }
  step(dt) {
    const { p, q, c } = this.g.attributes; let n = 0;
    this.list = this.list.filter(o => (o.age += dt) < o.life);
    for (const o of this.list) {
      const k = Math.exp(-o.drag * dt); o.vx *= k; o.vy = o.vy * k - o.fall * dt; o.vz *= k; o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; o.size += o.grow * dt;
      if (o.y < o.bounce) { o.y = o.bounce; o.vy *= -.35; o.vx *= .6; o.vz *= .6; }
      const t = o.age / o.life; p.setXYZW(n, o.x, o.y, o.z, o.size); q.setXYZ(n, o.vx * o.stretch, o.vy * o.stretch, o.vz * o.stretch); c.setXYZW(n, o.r, o.g, o.b, o.a * (1 - t * t)); n++;
    }
    this.g.instanceCount = n; for (const a of [p, q, c]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }
}
