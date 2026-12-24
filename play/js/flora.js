// 숲: 가까운 나무는 가지 카드, 먼 나무는 미리 구운 임포스터
import * as THREE from 'three';
import { LEN } from './river.js';
import { clamp, lerp, rng, noise3, smooth } from './util.js';
import { mat, U, COMMON } from './gfx.js';

const NEAR = 62;
function tex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; return t; }
const needles = R => tex(256, 256, (g, w, h) => { // 전나무 가지 한 장
  g.lineCap = 'round'; const twig = (x, y, a, L, d) => { const n = L / 3.1; for (let i = 0; i < n; i++) { const k = i / n, px = x + Math.cos(a) * L * k, py = y + Math.sin(a) * L * k, l = 13 * (1 - k * .55) * (d ? .85 : 1); for (const s of [-1, 1]) { const b = a + s * (1.0 - .35 * k) + (R() - .5) * .35, v = 95 + 130 * R(); g.strokeStyle = `rgb(${v * .92 | 0},${v | 0},${v * .82 | 0})`; g.lineWidth = 2.3; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * l, py + Math.sin(b) * l); g.stroke(); } } };
  g.strokeStyle = 'rgb(70,50,36)'; g.lineWidth = 5; g.beginPath(); g.moveTo(128, 254); g.lineTo(128, 60); g.stroke();
  for (let i = 0; i < 13; i++) { const y = 240 - i * 16, L = 104 * Math.sin(Math.PI * (.24 + .70 * (1 - i / 13))) * .98; for (const s of [-1, 1]) twig(128, y, -Math.PI / 2 + s * (1.02 - i * .025), L, 1); } twig(128, 120, -Math.PI / 2, 112, 0);
});
const leaves = R => tex(256, 256, (g) => { for (let i = 0; i < 230; i++) { const a = R() * 6.28, r = 104 * Math.sqrt(R()), x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, q = 7 + 7 * R(), v = 120 + 135 * R(); g.save(); g.translate(x, y); g.rotate(R() * 6.28); g.fillStyle = `rgb(${v | 0},${v | 0},${v | 0})`; g.beginPath(); g.ellipse(0, 0, q * .62, q, 0, 0, 6.3); g.fill(); g.restore(); } });
const grassT = R => tex(256, 128, (g) => { g.lineCap = 'round'; for (let i = 0; i < 120; i++) { const x = 14 + 228 * R(), h = 45 + 72 * R() * Math.sin(Math.PI * x / 256), b = (R() - .5) * 44, v = 110 + 140 * R(); g.strokeStyle = `rgb(${v | 0},${v | 0},${v * .9 | 0})`; g.lineWidth = 2 + 2 * R(); g.beginPath(); g.moveTo(x, 128); g.quadraticCurveTo(x + b * .2, 128 - h * .6, x + b, 128 - h); g.stroke(); } });

class Geo { // 카드 모음
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  quad(o, ax, ay, w, h, nf, layer, tint, bend = 0) { const b = this.p.length / 3; for (let j = 0; j < 3; j++) for (let i = 0; i < 2; i++) { const v = j / 2, x = (i - .5) * w, y = v * h, q = o.clone().addScaledVector(ax, x).addScaledVector(ay, y); q.y -= bend * v * v * h; this.p.push(q.x, q.y, q.z); const n = nf(q); this.n.push(n.x, n.y, n.z); this.u.push(i, v, layer); this.c.push(tint, v); } for (let j = 0; j < 2; j++) { const k = b + j * 2; this.i.push(k, k + 1, k + 2, k + 2, k + 1, k + 3); } }
  trunk(h, r, lean = 0) { const b = this.p.length / 3, m = 7; for (let j = 0; j < 5; j++) for (let i = 0; i <= m; i++) { const v = j / 4, a = i / m * 6.283, q = r * (1 - v * .93) * (j ? 1 : 1.35); this.p.push(Math.cos(a) * q + lean * v * v, v * h - .4, Math.sin(a) * q); this.n.push(Math.cos(a), .1, Math.sin(a)); this.u.push(i / m, v * h * .5, 9); this.c.push(.5, .5); } for (let j = 0; j < 4; j++) for (let i = 0; i < m; i++) { const k = b + j * (m + 1) + i; this.i.push(k, k + m + 1, k + 1, k + 1, k + m + 1, k + m + 2); } }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(this.u, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 2)); g.setIndex(this.i); return g; }
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function conifer(R, H, W, gap) {
  const g = new Geo(); g.trunk(H * .97, .17 + H * .008); const N = Math.round(H * 1.55);
  for (let i = 0; i < N; i++) { const k = i / N, y = H * (gap + (1 - gap) * k), r = W * (1 - k) ** .82 * (.8 + .35 * R()) + .25, m = Math.round(lerp(8, 4, k)); for (let j = 0; j < m; j++) { const a = (j + R() * .7) / m * 6.283 + i * 1.7, d = V3(Math.cos(a), lerp(-.30, .5, k * k) + (R() - .5) * .16, Math.sin(a)).normalize(), side = V3(-Math.sin(a), (R() - .5) * .35, Math.cos(a)); g.quad(V3(Math.cos(a) * .05, y, Math.sin(a) * .05), side, d, r * .95, r * 1.12, q => V3(q.x, r * .42 + .2, q.z).normalize(), 0, .55 + .45 * R(), .20); } }
  g.quad(V3(0, H * .93, 0), V3(1, 0, 0), V3(0, 1, 0), .7, H * .1, () => V3(0, 1, 0), 0, 1); g.quad(V3(0, H * .93, 0), V3(0, 0, 1), V3(0, 1, 0), .7, H * .1, () => V3(0, 1, 0), 0, 1); return g.done();
}
function leafy(R, H, blobs, n, sz, trunk = true) {
  const g = new Geo(); if (trunk) g.trunk(H * .85, .10 + H * .012, .3); for (const [bx, by, bz, br, bh] of blobs) for (let i = 0; i < n * br * br / 4; i++) { const z = R() * 2 - 1, a = R() * 6.283, q = Math.sqrt(1 - z * z), d = V3(Math.cos(a) * q, z, Math.sin(a) * q), rr = .45 + .72 * R(), c = V3(bx + d.x * br * rr, by + d.y * bh * rr, bz + d.z * br * rr); const x = V3(R() - .5, R() - .5, R() - .5).normalize(), y = V3(R() - .5, R() - .5, R() - .5).cross(x).normalize(), s = sz * (.75 + .6 * R()); g.quad(c.addScaledVector(y, -s / 2), x, y, s, s, () => V3(d.x, d.y + .35, d.z).normalize(), 1, .5 + .5 * R()); } return g.done();
}

export class Flora {
  constructor(R, W) { this.R = R; this.W = W; this.group = new THREE.Group(); }
  *build(renderer) {
    const r = rng(21), kinds = this.kinds = [
      { g: conifer(r, 15, 2.7, .10), H: 15, w: 7, c: [[.045, .085, .030], [.12, .17, .055]] }, { g: conifer(r, 20, 3.0, .20), H: 20, w: 8, c: [[.040, .075, .032], [.10, .155, .055]] }, { g: conifer(r, 11, 2.7, .06), H: 11, w: 7, c: [[.050, .095, .032], [.15, .20, .06]] },
      { g: leafy(r, 12, [[0, 8.6, 0, 1.9, 3.3], [.9, 6.2, .5, 1.7, 1.9], [-1.0, 5.4, -.4, 1.6, 1.7], [.3, 4.2, -.9, 1.5, 1.2], [-.4, 10.6, .3, 1.1, 1.7]], 105, 1.0), H: 13, w: 8, c: [[.42, .22, .025], [.86, .52, .07]] }, { g: leafy(r, 9, [[0, 6.4, 0, 2.8, 2.5], [1.5, 5.0, .5, 1.7, 1.5], [-1.4, 5.3, -.6, 1.8, 1.6]], 100, 1.2), H: 10, w: 9, c: [[.13, .17, .025], [.34, .38, .07]] },
    ];
    const bush = { g: leafy(r, 1.6, [[0, .55, 0, 1.15, .75], [.8, .4, .3, .75, .55]], 90, .62, false), H: 2, w: 3, c: [[.10, .14, .025], [.30, .33, .07]] }, gg = new Geo();
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + r(); gg.quad(V3(Math.cos(a) * .15, -.05, Math.sin(a) * .15), V3(Math.cos(a), 0, Math.sin(a)), V3(-Math.sin(a) * .22, 1, Math.cos(a) * .22).normalize(), 1.15, .62, () => V3(0, 1, 0), 2, .6 + .4 * r()); } const tuft = { g: gg.done(), H: 1, w: 1, c: [[.16, .19, .035], [.42, .40, .12]] };
    this.tx = [needles(r), leaves(r), grassT(r)]; const T = { tN: { value: this.tx[0] }, tL: { value: this.tx[1] }, tG: { value: this.tx[2] } };
    const HEAD = 'uniform sampler2D tN,tL,tG;', wind = 'float g=sin(uT*1.3+i0.x*.13+i0.z*.11)*.5+sin(uT*2.9+i0.x*.37)*.25;p.xz+=vec2(.75,.5)*g*.018*p.y*p.y/9.;';
    const INST = `in vec3 aU;in vec2 aC;in vec4 i0,i1;out vec3 vW,vN,vU;out vec4 vC;void main(){float c=cos(i1.x),s=sin(i1.x);mat3 m=mat3(c,0,-s,0,1,0,s,0,c);vec3 p=m*(position*i0.w);${wind}`;
    const VS = INST + 'vW=p+i0.xyz;vN=m*normal;vU=aU;vC=vec4(aC,i1.y,i1.z);gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.);}';
    const ALPHA = 'float al(vec3 u){return u.z>8.?1.:u.z<.5?texture(tN,u.xy).a:u.z<1.5?texture(tL,u.xy).a:texture(tG,u.xy).a;}';
    const mk = (k, cap, fade) => {
      const FS = `in vec3 vW,vN,vU;in vec4 vC;uniform vec3 cA,cB;${ALPHA}void main(){vec4 t=vU.z>8.?vec4(.6,.6,.6,1.):vU.z<.5?texture(tN,vU.xy):vU.z<1.5?texture(tL,vU.xy):texture(tG,vU.xy);float d=length(vW-uCamP);${fade ? `if(ign(gl_FragCoord.xy)<smoothstep(${fade[0]}.,${fade[1]}.,d))discard;` : ''}
        float a=t.a*(1.+d*.012);a=sat((a-.42)/max(fwidth(a),.001)+.5);if(a<.12)discard;vec3 n=normalize(vN),v=normalize(uCamP-vW);
        vec3 al=vU.z>8.?mix(vec3(.10,.075,.055),vec3(.22,.18,.14),fract(vU.x*3.+vU.y)):mix(cA,cB,sat(t.r*.75+vC.x*.45+vC.z*.5-.35))*mix(.55,1.1,vC.y);float sh=shadow(vW,n*.2,gl_FragCoord.xy);
        vec3 c=lit(al,n,v,.7,.25,vC.w,sh);float tr=pow(sat(dot(-v,uSun)*.5+.5),4.);if(vU.z<8.)c+=al*uSunC*sh*(tr*.95+.10)*vec3(1.15,1.1,.6);O=vec4(fog(c,vW),${fade === 0 ? 'a' : 'a'});}`;
      const m = mat({ head: HEAD, vs: VS, fs: FS, side: THREE.DoubleSide, a2c: true, uniforms: { ...T, cA: { value: new THREE.Vector3(...k.c[0]) }, cB: { value: new THREE.Vector3(...k.c[1]) } } });
      const sm = mat({ head: HEAD, vs: VS, fs: `in vec3 vU;${ALPHA}void main(){if(al(vU)<.45)discard;O=vec4(1);}`, side: THREE.DoubleSide, uniforms: T });
      const g = new THREE.InstancedBufferGeometry(); g.index = k.g.index; for (const a of ['position', 'normal', 'aU', 'aC']) g.setAttribute(a, k.g.attributes[a]);
      for (const a of ['i0', 'i1']) { const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, b); } g.instanceCount = 0; const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.userData = { sm: fade[0] === 40 ? null : sm, cap, near: true }; this.group.add(me); return me;
    };
    this.near = kinds.map(k => mk(k, 420, [NEAR - 12, NEAR])); this.bush = mk(bush, 900, [90, 125]); this.tuft = mk(tuft, 2600, [40, 58]);
    yield .2; this.bake(renderer, kinds, T, HEAD, ALPHA); yield .4;
    // 임포스터
    const cap = 9000, q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.5, 1, 0, .5, 1, 0], 3)); q.setIndex([0, 1, 2, 2, 1, 3]); for (const a of ['i0', 'i1']) q.setAttribute(a, new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4)); q.setAttribute('i2', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1)); q.instanceCount = 0;
    const IV = `in vec4 i0,i1;in float i2;uniform vec2 uSz[5];out vec3 vW,vN,vR;out vec4 vC;out vec3 vU;void main(){int k=int(i2+.5);vec2 z=uSz[k]*i0.w;vec3 f=uShP>0.?vec3(uSun.x,0.,uSun.z):vec3(uCamP.x-i0.x,0.,uCamP.z-i0.z);f=normalize(f);vec3 r=vec3(f.z,0.,-f.x);float tw=fract(i1.x*7.)>.5?1.:-1.;vec3 p=i0.xyz+r*position.x*z.x*tw+vec3(0,position.y*z.y-.4*i0.w,0);if(uShP<1.)p+=f*.8;vW=p;vN=f;vR=r*tw;vU=vec3((float(k)+position.x+.5)/5.,position.y,i2);vC=vec4(0.,position.y,i1.y,i1.z);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`.replace(/uShP/g, 'uSP'), uS = { uSz: { value: kinds.map(k => new THREE.Vector2(k.w, k.H * 1.06)) }, tA: { value: this.imp[0].texture }, tB: { value: this.imp[1].texture }, cA: { value: kinds.map(k => new THREE.Vector3(...k.c[0])) }, cB: { value: kinds.map(k => new THREE.Vector3(...k.c[1])) } };
    const H2 = 'uniform float uSP;uniform sampler2D tA,tB;uniform vec3 cA[5],cB[5];';
    const im = mat({ head: H2, vs: IV, side: THREE.DoubleSide, a2c: true, uniforms: { ...uS, uSP: { value: 0 } }, fs: `in vec3 vW,vN,vR,vU;in vec4 vC;void main(){float d=length(vW-uCamP);if(ign(gl_FragCoord.xy)>smoothstep(${NEAR - 12}.,${NEAR}.,d))discard;vec4 t=texture(tA,vU.xy),b=texture(tB,vU.xy);float a=t.a*(1.+min(d*.0022,.8));a=sat((a-.40)/max(fwidth(a),.001)+.5);if(a<.12)discard;vec3 q=b.xyz/max(b.a,.01)*2.-1.;vec3 n=normalize(vR*q.x+vec3(0,1,0)*q.y+vN*q.z);int k=int(vU.z+.5);float l=t.r/max(t.a,.01);vec3 al=t.g/max(t.a,.01)>.5?vec3(.16,.13,.10):mix(cA[k],cB[k],sat(l*1.05+vC.z*.5-.35))*mix(.8,1.05,vC.y);vec3 v=normalize(uCamP-vW);float sh=shadow(vW+vN*.8,n*.3,gl_FragCoord.xy);
      vec3 c=lit(al,n,v,.7,.2,vC.w,sh);float tr=pow(sat(dot(-v,uSun)*.5+.5),4.);c+=al*uSunC*sh*(tr*.8+.10)*vec3(1.15,1.1,.6);O=vec4(fog(c,vW),a);}` });
    const is = mat({ head: H2, vs: IV, side: THREE.DoubleSide, uniforms: { ...uS, uSP: { value: 1 } }, fs: 'in vec3 vU;void main(){if(texture(tA,vU.xy).a<.45)discard;O=vec4(1);}' });
    this.far = new THREE.Mesh(q, im); this.far.frustumCulled = false; this.far.userData = { sm: is, cap, far: true }; this.group.add(this.far);
    this.scatter(r); yield 1;
  }
  bake(rd, kinds, T, HEAD, ALPHA) { // 나무마다 정면 색/법선을 아틀라스에 굽는다
    this.imp = [0, 1].map(() => new THREE.WebGLRenderTarget(256 * 5, 512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }));
    const id = new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4), i1 = new THREE.InstancedBufferAttribute(new Float32Array(4), 4);
    kinds.forEach((k, i) => { const g = new THREE.BufferGeometry(); g.index = k.g.index; for (const a of ['position', 'normal', 'aU', 'aC']) g.setAttribute(a, k.g.attributes[a]);
      const cam = new THREE.OrthographicCamera(-k.w / 2, k.w / 2, k.H * 1.06 - .4, -.4, -20, 20); cam.position.set(0, 0, 0); cam.lookAt(0, 0, -1); cam.updateMatrixWorld();
      for (let q = 0; q < 2; q++) { const m = mat({ head: HEAD, side: THREE.DoubleSide, uniforms: T, vs: 'in vec3 aU;in vec2 aC;out vec3 vN,vU;out vec2 vC;void main(){vU=aU;vN=normal;vC=aC;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fs: `in vec3 vN,vU;in vec2 vC;${ALPHA}void main(){if(al(vU)<.45)discard;${q ? 'O=vec4(normalize(vN)*.5+.5,1.);' : 'vec4 t=vU.z<.5?texture(tN,vU.xy):texture(tL,vU.xy);O=vU.z>8.?vec4(.5,1.,0.,1.):vec4(sat(t.r*.7+vC.x*.42)*mix(.55,1.05,vC.y),0.,0.,1.);'}}` });
        const s = new THREE.Scene(); s.add(new THREE.Mesh(g, m)); const rt = this.imp[q]; rt.viewport.set(i * 256, 0, 256, 512); rt.scissor.set(i * 256, 0, 256, 512); rt.scissorTest = true; rd.setRenderTarget(rt); rd.setClearColor(0, 0); rd.clear(); rd.render(s, cam); }
    }); rd.setRenderTarget(null);
  }
  scatter(r) {
    const o = {}, W = this.W, R = this.R, tr = [], bu = [], tu = []; const add = (l, s, k, sc) => l.push([s, o.x, o.y, o.z, sc, r() * 6.283, r(), clamp(o.vis * 1.1), k]);
    for (let s = 1; s < LEN - 2; s += .155) {
      const side = r() < .5 ? -1 : 1, q = .09 + .91 * r() ** .8; W.spot(s, side, q, o); if (o.ny < .70 || o.hy < 1.6) continue;
      const g = noise3(o.x / 38, 5, o.z / 38), gold = noise3(o.x / 55 + 9, 2, o.z / 55); if (r() > .62 + g * .9) continue;
      const k = gold > .16 && r() < .75 ? 3 : gold < -.30 && r() < .7 ? 4 : (r() * 3) | 0; add(tr, s, k, (.62 + .62 * r()) * (o.hy < 5 ? .72 : 1));
    }
    for (let s = 1; s < LEN - 2; s += .30) { const side = r() < .5 ? -1 : 1; W.spot(s, side, .03 + .75 * r(), o); if (o.ny > .55 && o.hy > .9) add(bu, s, 0, .5 + .9 * r()); }
    for (let s = 1; s < LEN - 2; s += .085) { const side = r() < .5 ? -1 : 1; W.spot(s, side, .02 + .62 * r() ** 1.6, o); if (o.ny > .62 && o.hy > .75) add(tu, s, 0, .7 + .9 * r()); }
    for (const p of W.pillars || []) for (let i = 0; i < p.r * 1.5; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * p.r * .5; o.x = p.x + Math.cos(a) * d; o.z = p.z + Math.sin(a) * d; o.y = p.y + p.top - .3; o.vis = .9; add(tr, p.s, (r() * 3) | 0, .32 + .3 * r()); add(bu, p.s, 0, .7); }
    for (const l of [tr, bu, tu]) l.sort((a, b) => a[0] - b[0]); this.tr = tr; this.bu = bu; this.tu = tu; this.last = -999;
  }
  update(s, cam) {
    if (Math.abs(s - this.last) < 5) return; this.last = s; const n = this.near.map(() => 0); let f = 0; const cx = cam.x, cz = cam.z, find = (l, v) => { let a = 0, b = l.length; while (a < b) { const m = (a + b) >> 1; if (l[m][0] < v) a = m + 1; else b = m; } return a; };
    const put = (g, i, e) => { g.attributes.i0.array.set([e[1], e[2], e[3], e[4]], i * 4); g.attributes.i1.array.set([e[5], e[6], e[7], 0], i * 4); }, fin = (m, c) => { const g = m.geometry; g.instanceCount = c; for (const a of ['i0', 'i1', 'i2']) if (g.attributes[a]) { g.attributes[a].clearUpdateRanges(); g.attributes[a].addUpdateRange(0, c * g.attributes[a].itemSize); g.attributes[a].needsUpdate = true; } m.visible = c > 0; };
    const F = this.far.geometry; for (let i = find(this.tr, s - 100), z = find(this.tr, s + 720); i < z; i++) { const e = this.tr[i], d = Math.hypot(e[1] - cx, e[3] - cz); if (d < NEAR + 7) { const k = e[8]; if (n[k] < 420) put(this.near[k].geometry, n[k]++, e); } if (f < 9000) { put(F, f, e); F.attributes.i2.array[f++] = e[8]; } }
    this.near.forEach((m, i) => fin(m, n[i])); fin(this.far, f);
    for (const [m, l, a, b] of [[this.bush, this.bu, -40, 130], [this.tuft, this.tu, -20, 66]]) { let c = 0; for (let i = find(l, s + a), z = find(l, s + b); i < z && c < m.userData.cap; i++) put(m.geometry, c++, l[i]); fin(m, c); }
  }
}
