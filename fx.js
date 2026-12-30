'use strict';
/* Real-time picture effects.
   Film  : draws the video through a WebGL2 shader (sharpening, grade, glow, impact blur).
           If WebGL2 is missing or too slow it hides itself and the plain video shows instead.
   Sparks: rain, sparks, dust and shockwaves, drawn on the HUD canvas in 1280x720 space. */
class Film {
  constructor(canvas, video) {
    this.cv = canvas; this.video = video; this.ok = false; this.locked = false;
    this.tier = 0; this.sum = 0; this.n = 0; this.wait = .5; this.before = 0;   // skip the first half second: start-up is always uneven
    this.fresh = true; this.last = -1;
    // upload a frame only when the film has really moved on
    this.byFrame = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    if (this.byFrame) { const next = () => { this.fresh = true; video.requestVideoFrameCallback(next); }; video.requestVideoFrameCallback(next); }
    const gl = this.gl = canvas.getContext('webgl2', {alpha:false, antialias:false, powerPreference:'high-performance'});
    if (!gl) return this.off();
    canvas.addEventListener('webglcontextlost', () => this.off());
    const make = (type, src) => { const x = gl.createShader(type); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, `#version 300 es
      out vec2 uv; void main(){ vec2 p=vec2((gl_VertexID<<1)&2, gl_VertexID&2); uv=p; gl_Position=vec4(p*2.-1.,0,1); }`));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float; in vec2 uv; out vec4 o;
      uniform sampler2D film; uniform vec2 px; uniform vec2 at; uniform float hit, flash, time, storm, hurt;
      float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
      vec3 tap(vec2 p){ return textureLod(film, clamp(p,.001,.999), 0.).rgb; }
      void main(){
        vec2 dir = uv-at; vec3 c;
        if(hit>.02){                                   // blow landed: streak outward from it, split colours
          c=vec3(0); for(int i=0;i<7;i++){ vec2 q=uv-dir*hit*.075*float(i)/6.;
            c+=vec3(tap(q+dir*hit*.012).r, tap(q).g, tap(q-dir*hit*.012).b); } c/=7.;
        } else {                                       // contrast-limited sharpening
          c=tap(uv); vec3 n=tap(uv+vec2(0,px.y)), s=tap(uv-vec2(0,px.y)), e=tap(uv+vec2(px.x,0)), w=tap(uv-vec2(px.x,0));
          vec3 lo=min(c,min(min(n,s),min(e,w))), hi=max(c,max(max(n,s),max(e,w)));
          c=clamp(c+(c*4.-n-s-e-w)*.16, lo-.035, hi+.035);
        }
        vec3 g=vec3(0);                                // glow from the brightest, bluest light
        for(int i=3;i<7;i++){ vec3 b=textureLod(film,uv,float(i)).rgb;
          g+=b*smoothstep(.55,1.,max(b.b*1.05,luma(b)))*(1.+2.5*max(0.,b.b-b.r)); }
        c+=g*.055*(1.+flash*2.);
        float l=luma(c);
        c=mix(c, c*c*(3.-2.*c), .22);                  // gentle S-curve
        c=mix(vec3(l), c, 1.1);
        c+=storm*(1.-smoothstep(0.,.5,l))*vec3(-.012,.002,.012);
        c+=flash*vec3(.10,.15,.24);
        vec2 v=uv-.5; c*=1.-dot(v,v)*.5;
        c=mix(c, vec3(luma(c))*vec3(1.05,.8,.8), hurt*.65);
        float n=fract(sin(dot(gl_FragCoord.xy+fract(time)*61.,vec2(12.9898,78.233)))*43758.5453);
        o=vec4(c+(n-.5)*.018,1);
      }`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); return this.off(); }
    gl.useProgram(p);
    this.u = {}; for (const n of ['px','at','hit','flash','time','storm','hurt']) this.u[n] = gl.getUniformLocation(p, n);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.ok = true;
  }
  off() { this.ok = false; this.cv.hidden = true; }
  /* Aim for 60 fps: lower the internal resolution step by step, and give up the shader only if that isn't enough.
     If a step doesn't help, the display itself is slow (e.g. a phone in low-power mode), so go back and stop. */
  pace(dt) {
    if (this.locked) return;
    if (this.wait > 0) { this.wait -= dt; return; }
    this.sum += dt; this.n++; if (this.sum < .8) return;
    const avg = this.sum / this.n; this.sum = this.n = 0; this.wait = .15;
    if (this.before && avg > this.before * .87) { this.tier--; this.locked = true; if (avg > .045) this.off(); return; }
    this.before = 0;
    if (avg < .021) return;
    if (avg > .07) return this.off();                          // hopeless, don't make the player wait
    if (this.tier < Film.SIZES.length - 1) { this.tier++; this.before = avg; }
    else if (avg > .03) this.off();
  }
  draw(dt, look) {
    const {gl, cv, video, u} = this;
    if (!this.ok || video.readyState < 2) return;
    this.pace(dt); if (!this.ok) return;
    const W = Math.min(Film.SIZES[this.tier], Math.round(cv.clientWidth * Math.min(devicePixelRatio || 1, 2))), H = Math.round(W * 9 / 16);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; gl.viewport(0, 0, W, H); }
    if (this.byFrame ? this.fresh : video.currentTime !== this.last) {
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video); } catch { return this.off(); }
      gl.generateMipmap(gl.TEXTURE_2D); this.fresh = false; this.last = video.currentTime;
    }
    gl.uniform2f(u.px, 1 / W, 1 / H); gl.uniform2f(u.at, look.x / 1280, 1 - look.y / 720);
    for (const n of ['hit','flash','time','storm','hurt']) gl.uniform1f(u[n], look[n]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

Film.SIZES = [1920, 1440, 960];

class Sparks {
  constructor() {
    const c = this.puff = document.createElement('canvas'); c.width = c.height = 64;   // dust is one soft sprite, drawn many times
    const p = c.getContext('2d'), f = p.createRadialGradient(32, 32, 0, 32, 32, 32);
    f.addColorStop(0, 'rgb(176 176 180)'); f.addColorStop(1, 'rgb(176 176 180/0)'); p.fillStyle = f; p.fillRect(0, 0, 64, 64);
    this.bits = []; this.rings = [];
    this.drops = Array.from({length:130}, () => ({x:Math.random()*1500, y:Math.random()*720, z:.35+Math.random()*.65}));
  }
  clear() { this.bits.length = this.rings.length = 0; }
  burst(x, y, kind, n) {
    for (let i = 0; i < n && this.bits.length < 420; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() ** .6;
      if (kind === 'dust') this.bits.push({kind, x:x+Math.cos(a)*90*v, y:y+Math.sin(a)*24, vx:Math.cos(a)*240*v, vy:-50-Math.random()*130, r:16+Math.random()*34, t:0, life:.9+Math.random()*.9});
      else if (kind === 'rock') this.bits.push({kind, x, y, vx:Math.cos(a)*620*v, vy:-250-Math.random()*560, r:2+Math.random()*7, spin:a, t:0, life:1+Math.random()*.6});
      else this.bits.push({kind, x, y, vx:Math.cos(a)*760*v, vy:Math.sin(a)*620*v-120, r:1+Math.random()*2.2, t:0, life:.25+Math.random()*.6});
    }
  }
  ring(x, y, color, size) { this.rings.push({x, y, color, size, t:0}); }
  draw(g, dt, storm) {
    if (storm > 0) {                                  // keeps falling while the film holds
      g.lineCap = 'butt';
      for (const near of [false, true]) {
        g.beginPath();
        for (const d of this.drops) {
          if (d.z > .72 !== near) continue;
          d.y += 1500 * d.z * dt; d.x -= 260 * d.z * dt;
          if (d.y > 740) { d.y = -40; d.x = Math.random() * 1500; }
          g.moveTo(d.x, d.y); g.lineTo(d.x + 7 * d.z, d.y - 42 * d.z);
        }
        g.lineWidth = near ? 1.5 : .9; g.strokeStyle = `rgb(205 225 240/${storm * (near ? .3 : .2)})`; g.stroke();
      }
    }
    this.bits = this.bits.filter(b => (b.t += dt) < b.life);
    g.save();
    for (const b of this.bits) {
      const k = 1 - b.t / b.life;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.kind === 'dust') {
        b.vx *= 1 - 2 * dt; b.vy *= 1 - 2 * dt;
        const r = b.r * (1.6 - k * .6) * 1.5;
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = k * .2; g.drawImage(this.puff, b.x - r, b.y - r, r * 2, r * 2); g.globalAlpha = 1;
      } else if (b.kind === 'rock') {
        b.vy += 1300 * dt; b.spin += dt * 7;
        g.globalCompositeOperation = 'source-over'; g.fillStyle = `rgb(150 150 152/${Math.min(1, k * 2)})`;
        g.beginPath(); for (let i = 0; i < 5; i++) { const a = b.spin + i * 1.256, r = b.r * (i % 2 ? .7 : 1); g.lineTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r); } g.fill();
      } else {
        b.vy += 700 * dt;
        const blue = b.kind === 'volt';
        g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
        for (const [w, a] of [[5, .22], [1, 1]]) {
          g.lineWidth = b.r * w; g.strokeStyle = blue ? `rgb(${w > 1 ? '60 130 255' : '205 230 255'}/${k * a})` : `rgb(${w > 1 ? '255 150 30' : '255 226 150'}/${k * a})`;
          g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - b.vx * .035, b.y - b.vy * .035); g.stroke();
        }
      }
    }
    this.rings = this.rings.filter(r => (r.t += dt * 2.2) < 1);
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      const e = 1 - (1 - r.t) ** 3;
      g.lineWidth = 14 * (1 - r.t) + 1; g.strokeStyle = `rgb(${r.color}/${(1 - r.t) * .7})`;
      g.beginPath(); g.arc(r.x, r.y, r.size * e, 0, 7); g.stroke();
    }
    g.restore();
  }
}
