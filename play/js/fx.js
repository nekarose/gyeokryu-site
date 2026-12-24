// 물보라/물안개/낙엽 입자. 움직임은 전부 정점 셰이더에서 계산한다.
import * as THREE from 'three';
import { DROPS } from './river.js';
import { rng, clamp } from './util.js';
import { mat, full, VS_FULL } from './gfx.js';

// type 0 물안개, 1 물보라 덩어리, 2 물방울 줄기, 3 낙엽
const VS = `in vec4 a0,a1,a2;out vec3 vW;out vec4 vC;out vec2 vU;flat out float vT;out float vZ;
void main(){float life=a1.w,t,al=1.;vec3 p0=a0.xyz,v0=a1.xyz;int ty=int(a2.z+.5);float seed=fract(a0.x*.37+a0.z*.71+a1.x*3.1);
 if(a0.w<0.){float c=(uT-a0.w)/life,n=floor(c);t=fract(c)*life;vec3 h=vec3(hash12(vec2(n,seed*91.)),hash12(vec2(n+7.,seed*57.)),hash12(vec2(n+3.,seed*33.)));p0+=(h-.5)*vec3(a2.x,a2.x*.3,a2.x)*1.3;v0*=.65+.7*h.y;v0.xz+=(h.xz-.5)*length(v0)*.55;seed=h.x;}
 else t=uT-a0.w;
 float k=t/life;if(k<0.||k>=1.){gl_Position=vec4(2.,2.,2.,1.);vU=vec2(0);vC=vec4(0);vT=0.;vW=vec3(0);vZ=1.;return;}
 float dr=ty==0?1.1:ty==1?1.25:ty==2?.25:.6,gr=ty==0?-.25:ty==1?5.2:ty==2?9.8:1.1;float e=(1.-exp(-dr*t))/dr;vec3 p=p0+v0*e-vec3(0,gr*.5*t*t/(1.+dr*t*.6),0);vec3 vel=v0*exp(-dr*t)-vec3(0,gr*t/(1.+dr*t),0);
 if(ty==0)p+=vec3(.5,.1,.25)*t;if(ty==3){p.x+=sin(t*1.7+seed*9.)*.9;p.z+=cos(t*1.3+seed*5.)*.8;}
 float sz=mix(a2.x,a2.y,ty==0?sqrt(k):sqrt(k)*.9+.1);vec4 c=viewMatrix*vec4(p,1.);vec2 q=position.xy;float an=seed*6.283+(ty==3?t*3.:t*.35*(seed-.5));
 if(ty==2){vec2 d=(viewMatrix*vec4(vel,0.)).xy;float L=length(d);d=L>.01?d/L:vec2(0,1);q=d*q.y*(1.+L*.10)+vec2(-d.y,d.x)*q.x*.75;}else q=mat2(cos(an),sin(an),-sin(an),cos(an))*q*(ty==3?vec2(1.,abs(cos(t*4.+seed*7.))+.15):vec2(1));
 c.xy+=q*sz;vZ=-c.z;gl_Position=projectionMatrix*c;vW=p;vU=position.xy+.5;vT=float(ty);
 float fd=smoothstep(0.,ty==0?.25:.04,k)*(1.-smoothstep(ty==0?.35:.45,1.,k));al*=a2.w*fd*smoothstep(ty==0?1.5:.5,ty==0?6.:1.6,vZ);float sh=shadow1(p+uSun*.3);vC=vec4(sh,k,al,seed);}`;
const FS = `in vec3 vW;in vec4 vC;in vec2 vU;flat in float vT;in float vZ;uniform sampler2D tS,tDep;uniform vec2 uRes,uNF;
void main(){int ty=int(vT+.5);vec2 u=vU;if(ty<3){if(fract(vC.w*13.)>.5)u.x=1.-u.x;}vec4 t=texture(tS,vec2((u.x*.98+.01+float(ty))*.25,u.y));float a=ty==3?t.r:smoothstep(vC.y*.55,vC.y*.55+(ty==0?.85:ty==1?.80:.42),t.r);
 float d=texture(tDep,gl_FragCoord.xy/uRes).r;d=uNF.x*uNF.y/(uNF.y-d*(uNF.y-uNF.x));a*=sat((d-vZ)/(ty==0?2.5:.5))*vC.z;if(a<.004)discard;
 vec3 rd=normalize(vW-uCamP);float c=dot(rd,uSun),ph=.55+2.6*hg(c,.55)*1.6;vec3 col;
 if(ty==3)col=mix(vec3(.75,.38,.05),vec3(.95,.66,.12),vC.w)*(uSunC*.35*vC.x*(.5+.8*sat(c))+uAmbU*.5);else col=vec3(.93,.965,.97)*(uSunC*(.05+.95*vC.x)*.27*ph*mix(.70,1.12,t.g)+uAmbU*.60);
 O=vec4(fog(col,vW)*a,a);}`;

export class FX {
  constructor(R, W, q) {
    this.R = R; this.r = rng(4); this.uni = { tS: { value: null }, tDep: { value: null }, uRes: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2(.4, 14000) } };
    this.mat = mat({ vs: VS, fs: FS, uniforms: this.uni, blend: 'premul', depthWrite: false, side: THREE.DoubleSide });
    this.group = new THREE.Group(); this.sCap = q.fx; this.dCap = Math.round(q.fx * .6); this.S = this.mesh(this.sCap); this.D = this.mesh(this.dCap); this.D.geometry.instanceCount = this.dCap; this.D.geometry.attributes.a1.array.fill(1); this.D.geometry.attributes.a0.array.fill(1e6); this.di = 0; this.lo = 1e9; this.hi = -1; this.emitters(W); this.last = -999;
  }
  mesh(n) { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, -.5, .5, 0, .5, .5, 0], 3)); g.setIndex([0, 1, 2, 2, 1, 3]); for (const a of ['a0', 'a1', 'a2']) { const b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); b.setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, b); } g.instanceCount = 0; const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; m.userData.layer = 'fx'; this.group.add(m); return m; }
  sprites(rd) {
    const rt = new THREE.WebGLRenderTarget(1024, 256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false });
    full(rd, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS_FULL, depthTest: false, fragmentShader: `precision highp float;in vec2 vU;out vec4 O;float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}float F(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*n(p);p=p*2.03+7.;a*=.5;}return s;}
    void main(){float k=floor(vU.x*4.);vec2 u=vec2(fract(vU.x*4.),vU.y),c=u*2.-1.;float r=length(c),a=0.,l=1.;
      if(k<.5){a=smoothstep(1.,.05,r+(F(u*5.)-.5)*.75)*.85;l=.75+.5*F(u*4.+3.);}
      else if(k<1.5){float f=F(u*7.+20.),g=n(u*34.);a=smoothstep(1.,.0,r+(f-.5)*1.7)*(.35+.95*f);a+=smoothstep(.74,.92,g)*smoothstep(1.,.35,r)*.5;l=.55+.9*F(u*6.+9.);}
      else if(k<2.5){for(int i=0;i<16;i++){vec2 q=vec2(h(vec2(i,1.)),h(vec2(i,2.)))*1.5-.75;float s=.035+.10*h(vec2(i,3.))*h(vec2(i,5.));a=max(a,smoothstep(s,s*.35,length((c-q)*vec2(1.,.55))));}a*=smoothstep(1.,.75,r);l=1.15;}
      else a=smoothstep(.06,-.03,length(c*vec2(1.6,.75))-.5+c.y*c.y*.2);
      O=vec4(clamp(a,0.,1.),clamp(l*.6,0.,1.),0.,1.);}` }), rt); this.uni.tS.value = rt.texture;
  }
  emitters(W) {
    const R = this.R, r = this.r, L = this.list = [], o = {}; const E = (s, t, dy, v, sz, sz2, ty, al, life) => { R.pos(s, t, o); const tx = R.at(R.tx, s), tz = R.at(R.tz, s); L.push([s, o.x, R.height(s, t, 0) + dy, o.z, -(r() * 60 + 1), tx * v[0] - tz * v[2], v[1], tz * v[0] + tx * v[2], life, sz, sz2, ty, al]); };
    for (const d of DROPS) {
      const e = d.s + d.len, h = R.at(R.hw, d.s), q = Math.sqrt(d.h), n = Math.round(26 * q), m = Math.round(20 * q);
      for (let i = 0; i < n; i++) E(e + 1 + r() * 5 * q * .6, (r() * 2 - 1) * h * .9, .2, [1 + r() * 2.5, 1.0 + 1.1 * q * r(), (r() - .5) * 2], 1.6 + q * .6, 4 + 2.4 * q, 0, .16 + .10 * r(), 2.6 + 2.2 * r());
      for (let i = 0; i < m * 2; i++) E(e + r() * 4, (r() * 2 - 1) * h * .92, .1, [2 + 4 * r(), 2.2 + 1.5 * q * r(), (r() - .5) * 4], .7, 1.6 + .5 * q, r() < .7 ? 1 : 2, .75, .7 + .6 * r());
      for (let i = 0; i < m; i++) { const k = r(); E(d.s + d.len * k, (r() * 2 - 1) * h * .9, .1, [5, -1 - 5 * k, 0], .7, 1.7, 1, .6, .55 + .3 * r()); }
    }
    for (const w of R.waves) if (w.a > .7) { const n = Math.round(8 + w.a * 13); for (let i = 0; i < n; i++) { const t = w.t + (r() * 2 - 1) * w.b * .75; E(w.s + w.skew * (t - w.t) + .3, t, .05, [-.5 + 4.5 * r(), 1.2 + 2.3 * r() * w.a, (r() - .5) * 2], .25, .75 + .3 * w.a, r() < .55 ? 1 : 2, .62, .4 + .5 * r()); } }
    for (const k of R.rocks) { const g = clamp(R.at(R.spd, k.s) / 11, 0, 1.2) * (k.kind ? .5 : 1), n = Math.round((7 + k.r * 7) * g); for (let i = 0; i < n; i++) { const a = Math.PI * (.55 + .9 * r()), c = Math.cos(a), sn = Math.sin(a); E(k.s + c * k.r * 1.08, k.t + sn * k.r * 1.05, .05, [c * 1.2 + 1.5, 1.6 + 2.8 * r() * g, sn * 2.4], .22, .8, r() < .55 ? 1 : 2, .62, .4 + .45 * r()); } }
    for (const f of W.fallSpots) { const n = 16; for (let i = 0; i < n; i++) E(f.s + (r() - .5) * f.w, f.t - Math.sign(f.t) * r() * 2, .1, [(r() - .5) * 2, 1 + 2 * r(), -Math.sign(f.t) * (1 + 2 * r())], i < 7 ? 1.4 : .5, i < 7 ? 5 : 1.6, i < 7 ? 0 : 1, i < 7 ? .20 : .55, i < 7 ? 3.4 : .8); }
    for (let s = 20; s < 2700; s += 3.2) { const t = (r() * 2 - 1) * 18; R.pos(s, t, o); L.push([s, o.x, R.elevAt(s) + 6 + 9 * r(), o.z, -(r() * 60 + 1), (r() - .5) * 1.5, -.8, (r() - .5) * 1.5, 7 + 4 * r(), .16, .16, 3, 1]); }
    L.sort((a, b) => a[0] - b[0]);
  }
  put(g, i, e) { g.attributes.a0.array.set([e[1], e[2], e[3], e[4]], i * 4); g.attributes.a1.array.set([e[5], e[6], e[7], e[8]], i * 4); g.attributes.a2.array.set([e[9], e[10], e[11], e[12]], i * 4); }
  // 동적 방출
  spawn(T, x, y, z, vx, vy, vz, sz, sz2, ty, al, life) { const i = this.di; this.di = (i + 1) % this.dCap; this.put(this.D.geometry, i, [0, x, y, z, T, vx, vy, vz, life, sz, sz2, ty, al]); this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i); }
  burst(T, p, v, n, pow, spread = 1.2) { const r = this.r; for (let i = 0; i < n; i++) { const a = r() * 6.283, q = pow * (.35 + .85 * r()), up = pow * (.45 + .9 * r()), ty = r() < .22 ? 0 : r() < .62 ? 1 : 2; this.spawn(T + r() * .06, p.x + Math.cos(a) * spread * r(), p.y + .1, p.z + Math.sin(a) * spread * r(), v.x * .55 + Math.cos(a) * q, up * (ty ? 1 : .35), v.z * .55 + Math.sin(a) * q, ty === 0 ? 1. : .45, ty === 0 ? 3.2 + pow * .25 : 1.3 + pow * .10, ty, ty === 0 ? .22 : .85, ty === 0 ? 1.7 + r() : .6 + .6 * r()); } }
  update(s) {
    if (Math.abs(s - this.last) > 6) { this.last = s; const L = this.list, g = this.S.geometry; let n = 0, a = 0, b = L.length; while (a < b) { const m = (a + b) >> 1; if (L[m][0] < s - 26) a = m + 1; else b = m; } const span = []; for (let i = a; i < L.length && L[i][0] < s + 170; i++) span.push(L[i]); const st = Math.max(1, span.length / this.sCap); for (let i = 0; i < span.length && n < this.sCap; i += st) this.put(g, n++, span[i | 0]); g.instanceCount = n; for (const k of ['a0', 'a1', 'a2']) { g.attributes[k].clearUpdateRanges(); g.attributes[k].addUpdateRange(0, n * 4); g.attributes[k].needsUpdate = true; } }
    if (this.hi >= 0) { for (const k of ['a0', 'a1', 'a2']) { const at = this.D.geometry.attributes[k]; at.clearUpdateRanges(); at.addUpdateRange(this.lo * 4, (this.hi - this.lo + 1) * 4); at.needsUpdate = true; } this.lo = 1e9; this.hi = -1; }
  }
}
