// 협곡 지형, 설산, 바위, 아치, 절벽 폭포
import * as THREE from 'three';
import { LEN, DROPS } from './river.js';
import { clamp, lerp, smooth, rng, noise3, fbm3, ridge3 } from './util.js';
import { mat, U } from './gfx.js';

const NB = 19, NK = 8, NC = 40, NTOP = 26, SIDE = NK + NC + NTOP, ROWS = NB + 2 * SIDE, CH = 40;

// 바위/흙/자갈/이끼를 경사와 높이로 섞는 공용 지표 셰이더
export const GROUND = /* glsl */`
uniform sampler2D uRock,uGnd,uPeb,uWat;
vec4 tri(sampler2D t,vec3 p,vec3 w,out vec3 dn){
  vec4 a=texture(t,p.zy),b=texture(t,p.xz),c=texture(t,p.xy);vec2 A=a.gb*4.-2.,B=b.gb*4.-2.,C=c.gb*4.-2.;
  dn=vec3(0.,A.y,A.x)*w.x+vec3(B.x,0.,B.y)*w.y+vec3(C.x,C.y,0.)*w.z;return a*w.x+b*w.y+c*w.z;}
vec3 ground(vec3 p,vec3 n,vec3 v,float hy,float vis,float sh,float moss,vec2 fc){
  float dist=length(uCamP-p);vec3 w=pow(abs(n),vec3(4.));w/=w.x+w.y+w.z;vec3 d1,d2,d3;
  float mac=vn(p*.045)*.6+vn(p*.13)*.4,mac2=vn(p*.021+7.);
  vec4 r1=tri(uRock,p*vec3(.075,.075,.075),w,d1),r2=tri(uRock,p*.40+.37,w,d2);
  float near=1.-smoothstep(35.,120.,dist);
  vec3 nr=normalize(n+d1*.80+d2*.80*near);
  float band=sin(p.y*.42+mac*5.)*.5+.5;
  vec3 c1=mix(vec3(.43,.33,.235),vec3(.33,.315,.30),smoothstep(.3,.75,mac2)),c2=mix(vec3(.60,.46,.31),vec3(.235,.215,.21),mac);
  vec3 rock=mix(c1,c2,band*.55)*(.22+.72*r1.r+.66*mix(.5,r2.r,near));rock*=mix(.55,1.14,sat(r1.a*1.3+.12))*mix(1.,mix(.66,1.12,sat(r2.a*1.4)),near);
  rock=mix(rock,vec3(.20,.17,.15),.55*smoothstep(.55,.8,vn(vec3(p.x*.5,p.y*.035,p.z*.5)))*(1.-abs(n.y))); // 물때 줄무늬
  // 이끼와 풀
  vec4 g1=texture(uGnd,p.xz*.17),g2=texture(uGnd,p.xz*.55+.3);
  float up=nr.y*.55+n.y*.45,gk=smoothstep(.50,.70,up+(r1.a-.5)*.30+(mac-.5)*.35+(moss-.5)*.4)*smoothstep(.5,1.9,hy+mac*1.2);
  vec3 grass=mix(vec3(.10,.17,.035),vec3(.26,.30,.065),g1.r*.8+mac*.35);grass=mix(grass,vec3(.40,.29,.09),smoothstep(.55,.85,mac2+g1.a*.2)*.55);grass*=.55+.75*g2.a;
  vec3 ng=normalize(n+vec3(g1.g-.5,0.,g1.b-.5)*1.4+vec3(g2.g-.5,0.,g2.b-.5)*1.5*near);
  // 강가와 바닥 자갈
  vec4 b1=texture(uPeb,p.xz*.22),b2=texture(uPeb,p.xz*.71+.2);
  float pk=(1.-smoothstep(.5,1.7,hy+mac*1.1))*smoothstep(.45,.72,n.y);
  vec3 peb=mix(vec3(.29,.265,.235),vec3(.58,.53,.46),b1.r)*(.55+.7*b2.r);vec3 np=normalize(n+vec3(b1.g-.5,0.,b1.b-.5)*2.2+vec3(b2.g-.5,0.,b2.b-.5)*1.4*near);
  vec3 alb=mix(rock,grass,gk);vec3 N=normalize(mix(nr,ng,gk));alb=mix(alb,peb,pk);N=normalize(mix(N,np,pk));
  float wet=1.-smoothstep(.25,1.25,hy+mac*.7-.3);alb*=mix(1.,.42,wet);
  vec3 c=lit(alb,N,v,mix(.85,.28,wet),mix(.35,1.3,wet),vis*(.55+.45*r1.a+.2*gk),sh);
  if(hy<0.){ // 물속 일렁이는 빛
    vec2 q=p.xz*.16;float k=min(texture(uWat,q+uT*.035).a,texture(uWat,q*1.13-uT*.029+.4).a);c+=alb*uSunC*sh*smoothstep(.40,.72,k)*1.3*smoothstep(0.,-.4,hy)*exp(hy*.35);}
  return c;}
`;
const VS_G = 'in vec2 aux;out vec3 vW,vN;out vec2 vA;void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vN=mat3(modelMatrix)*normal;vA=aux;gl_Position=projectionMatrix*viewMatrix*w;}';
const FS_G = 'in vec3 vW,vN;in vec2 vA;void main(){vec3 n=normalize(vN),v=normalize(uCamP-vW);float sh=dot(n,uSun)>-.25?shadow(vW,n,gl_FragCoord.xy):0.;O=vec4(fog(ground(vW,n,v,vA.y,vA.x,sh,.5,gl_FragCoord.xy),vW),1.);}';
const NOOUT = 'void main(){O=vec4(1.);}';
export const depthOf = (vs, o = {}) => mat({ vs, fs: NOOUT, side: THREE.DoubleSide, ...o });

export class World {
  constructor(R) { this.R = R; this.group = new THREE.Group(); this.P = new Float32Array((LEN + 1) * ROWS * 3); this.N = new Float32Array(this.P.length); this.A = new Float32Array((LEN + 1) * ROWS * 2); }

  *build() {
    const R = this.R, P = this.P, es = new Float32Array(LEN + 1);
    for (let s = 0; s <= LEN; s++) { let a = 0, n = 0; for (let k = -30; k <= 30; k += 3) { a += R.elevAt(s + k); n++; } es[s] = a / n; }
    this.es = es; const o = {};
    for (let s = 0; s <= LEN; s++) {
      const h = R.hw[s], e = R.elevAt(s), v = R.spd[s]; let hole = 0, fall = 0;
      for (const d of DROPS) { const q = s - d.s - d.len; hole = Math.max(hole, Math.exp(-((q / 9) ** 2)) * Math.sqrt(d.h)); fall = Math.max(fall, smooth(-6, 0, s - d.s) * (1 - smooth(0, 3, q))); }
      const put = (row, t, y) => { R.pos(s, t, o); const k = (s * ROWS + row) * 3; P[k] = o.x; P[k + 1] = y; P[k + 2] = o.z; this.A[(s * ROWS + row) * 2 + 1] = y - e; };
      for (let b = 0; b < NB; b++) { const a = (b / (NB - 1)) * 2 - 1, t = a * h; put(SIDE + b, t, e - R.sample(R.Dp, s, clamp(t, -31, 31)) * (1 - fall * .8) * (1 + (h > 34 ? smooth(1, .6, Math.abs(a)) * 2 : 0)) - hole * (1 - a * a) * .9 - .05); }
      for (const side of [-1, 1]) {
        const wall = side < 0 ? R.wallL[s] : R.wallR[s], bank = side < 0 ? R.bankL[s] : R.bankR[s], outer = Math.max(86, h + 62);
        for (let i = 0; i < SIDE; i++) {
          const row = side < 0 ? SIDE - 1 - i : SIDE + NB + i; let d, y, cm = 0;
          const by = .5 + bank * .11, cx = bank + wall * .13 + 5.5;
          if (i < NK) { const k = (i + 1) / NK; d = bank * k; y = by * k * k + .1 * k; cm = k * .35; }
          else if (i < NK + NC) { const k = (i - NK + 1) / NC; d = bank + wall * .13 * k + 5.5 * (smooth(.40, .47, k) * .55 + smooth(.72, .78, k) * .45); y = by + wall * (k < .47 && k > .40 ? .40 + (k - .40) * .25 : k <= .40 ? k : .4175 + (k - .47) * 1.099); cm = Math.min(1, k * 5) * (1 - .4 * k ** 6); }
          else { const k = (i - NK - NC + 1) / NTOP, q = k * k * .6 + k * .4; d = lerp(cx, outer - h, q); y = by + wall + (d - cx) * (.42 + .25 * noise3(s / 70, side * 3, 4)) + 7 * noise3(s / 26, d / 24, side * 9) * q; cm = .5 * (1 - k); }
          const hi = smooth(3, 16, y), t0 = side * (h + d); R.pos(s, t0, o);
          const base = lerp(e, es[s], hi); let yy = base + y;
          const big = ridge3(o.x / 23, yy / 34, o.z / 23, 3) - .45, md = fbm3(o.x / 6.5, yy / 5.0, o.z / 6.5, 3), sm = noise3(o.x / 2.1, yy / 1.5, o.z / 2.1);
          const amp = cm * smooth(1.5, 10, wall); d += -(big * 7.5 + md * 3.0 + sm * .55) * amp * (i < NK ? .3 : 1);
          d = Math.max(d, i < NK ? .1 + .25 * i : Math.min(bank, 1.1) + .05 * i); yy += (md * 1.6 + sm * .4) * amp * .6 + (i < NK ? .35 * sm * (i / NK) : 0);
          put(row, side * (h + d), yy);
        }
      }
      if (s % 740 === 739) yield .5 * s / LEN;
    }
    // 법선
    const N = this.N;
    for (let s = 0; s <= LEN; s++) for (let r = 0; r < ROWS; r++) {
      const a = (Math.max(0, s - 1) * ROWS + r) * 3, b = (Math.min(LEN, s + 1) * ROWS + r) * 3, c = (s * ROWS + Math.max(0, r - 1)) * 3, d = (s * ROWS + Math.min(ROWS - 1, r + 1)) * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[c], vy = P[d + 1] - P[c + 1], vz = P[d + 2] - P[c + 2];
      let x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux; const l = Math.hypot(x, y, z) || 1, k = (s * ROWS + r) * 3; N[k] = x / l; N[k + 1] = y / l; N[k + 2] = z / l;
    }
    yield .6;
    // 단면 기준 하늘 가시도
    const lat = new Float32Array(ROWS), hh = new Float32Array(ROWS), ST = 4, vis = this.vis = new Float32Array((LEN / ST + 1 | 0) * ROWS);
    for (let q = 0; q * ST <= LEN; q++) {
      const s = q * ST; for (let r = 0; r < ROWS; r++) { const k = (s * ROWS + r) * 3; lat[r] = (P[k] - R.cx[s]) * -R.tz[s] + (P[k + 2] - R.cz[s]) * R.tx[s]; hh[r] = P[k + 1]; }
      for (let r = 0; r < ROWS; r++) {
        let ml = 0, mr = 0; for (let j = 0; j < ROWS; j += 2) { if (Math.abs(j - r) < 2) continue; const dx = lat[j] - lat[r], dy = hh[j] - hh[r] - .3; if (dy <= 0) continue; const a = dy / (Math.abs(dx) + .3); if (dx < 0 || (dx === 0 && j < r)) { if (a > ml) ml = a; } else if (a > mr) mr = a; }
        vis[q * ROWS + r] = clamp((1 / Math.sqrt(1 + ml * ml) + 1 / Math.sqrt(1 + mr * mr)) / 2 * 1.12 + .05);
      }
    }
    for (let s = 0; s <= LEN; s++) { const f = s / ST, i = Math.min(f | 0, (LEN / ST | 0) - 1), k = f - i; for (let r = 0; r < ROWS; r++) this.A[(s * ROWS + r) * 2] = lerp(vis[i * ROWS + r], vis[(i + 1) * ROWS + r], k); }
    yield .75;
    this.chunks();
    this.far(); yield .85;
    this.rocks(); this.arch(); yield .93; this.falls();
  }
  skyvis(s, t) { s = clamp(s, 0, LEN); const h = this.R.at(this.R.hw, s), r = SIDE + clamp((t / h + 1) / 2) * (NB - 1); return this.A[((s | 0) * ROWS + (r | 0)) * 2]; }
  // 지형 위의 한 점. q: 강 가장자리에서 바깥쪽 0..1
  spot(s, side, q, out) {
    const i = s | 0, f = q * (SIDE - 1), j = f | 0, k = f - j, a = side < 0 ? SIDE - 1 - j : SIDE + NB + j, b = side < 0 ? a - 1 : a + 1, A = (i * ROWS + a) * 3, B = (i * ROWS + clamp(b, 0, ROWS - 1)) * 3, P = this.P, N = this.N;
    out.x = lerp(P[A], P[B], k); out.y = lerp(P[A + 1], P[B + 1], k); out.z = lerp(P[A + 2], P[B + 2], k); out.ny = N[A + 1]; out.nx = N[A]; out.nz = N[A + 2]; out.hy = this.A[(i * ROWS + a) * 2 + 1]; out.vis = this.A[(i * ROWS + a) * 2]; return out;
  }
  chunks() {
    this.mat = mat({ head: GROUND, vs: VS_G, fs: FS_G });
    this.sm = depthOf('void main(){gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}');
    const idx = st => { const a = []; for (let s = 0; s < CH; s += st) for (let r = 0; r < ROWS - 1; r++) { const p = s * ROWS + r, q = (s + st) * ROWS + r; a.push(p, p + 1, q, q, p + 1, q + 1); } return new THREE.BufferAttribute(new Uint16Array(a), 1); };
    this.idx = [idx(1), idx(2), idx(5)]; this.ch = [];
    for (let c = 0; c * CH < LEN; c++) {
      const a = c * CH * ROWS, n = (CH + 1) * ROWS, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.P.subarray(a * 3, (a + n) * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.N.subarray(a * 3, (a + n) * 3), 3)); g.setAttribute('aux', new THREE.BufferAttribute(this.A.subarray(a * 2, (a + n) * 2), 2));
      g.setIndex(this.idx[0]); g.computeBoundingSphere(); const m = new THREE.Mesh(g, this.mat); m.userData = { sm: this.sm, s: c * CH + CH / 2 }; this.ch.push(m); this.group.add(m);
    }
  }
  update(s) {
    for (const m of this.ch) { const d = m.userData.s - s; m.visible = d > -110 && d < 760; m.geometry.setIndex(this.idx[Math.abs(d) < 90 ? 0 : Math.abs(d) < 230 ? 1 : 2]); }
    for (const m of this.rockM) { const u = m.userData, k = u.sorted; let a = 0; while (a < k.length && k[a] < s + u.from) a += 1; let b = a; const mx = s + u.range; while (b < k.length && k[b] < mx) b++; if (u.a !== a || u.b !== b) { u.a = a; u.b = b; for (const [n, src] of Object.entries(u.src)) { const at = m.geometry.attributes[n]; at.array.set(src.subarray(a * 4, Math.min(b, a + u.cap) * 4)); at.needsUpdate = true; } m.geometry.instanceCount = Math.min(b - a, u.cap); } m.visible = b > a; }
    for (const m of this.fallM) m.visible = m.userData.s > s - 60 && m.userData.s < s + 420;
  }

  far() {
    const R = this.R, n = 220, S = 11000, g = new THREE.PlaneGeometry(S, S, n, n); g.rotateX(-Math.PI / 2); const p = g.attributes.position, cx = 60, cz = -1500, ex = R.cx[LEN], ez = R.cz[LEN];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + cx, z = p.getZ(i) + cz; let d = 1e9; for (let s = 0; s <= LEN; s += 40) d = Math.min(d, Math.hypot(x - R.cx[s], z - R.cz[s]));
      const lk = Math.hypot((x - ex) / .9, (z - (ez - 700)) / 1.05), k = clamp(-z / 2700), base = lerp(20, -80, k);
      const m = smooth(260, 2100, d) * smooth(760, 1900, lk), r = ridge3(x / 2100 + 3.1, 0, z / 2100, 5), f = fbm3(x / 420, 3, z / 420, 4);
      let y = base + 40 * smooth(120, 400, d) + (r * 1500 - 120 + ridge3(x / 620, 9, z / 620, 3) * 260 - 90) * m + f * 130 * smooth(200, 700, d) * smooth(700, 1100, lk);
      if (d < 170) y = base - 60; y = lk < 900 ? lerp(R.lakeY - 30, y, smooth(640, 900, lk)) : y;
      p.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat({
      vs: 'out vec3 vW,vN;void main(){vW=position;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}',
      fs: `in vec3 vW,vN;float F(vec3 p){return vn(p)*.5+vn(p*2.1)*.25+vn(p*4.3)*.13+vn(p*9.1)*.07;}
      void main(){vec3 n=normalize(vN),v=normalize(uCamP-vW);vec3 q=vW*vec3(.011,.006,.011);float f=F(q),e=.05;vec3 q2=vW*vec3(.052,.030,.052);float f2=F(q2);vec3 g2=vec3(F(q2+vec3(e,0,0))-f2,F(q2+vec3(0,e,0))-f2,F(q2+vec3(0,0,e))-f2)/e;vec3 gd=vec3(F(q+vec3(e,0,0))-f,F(q+vec3(0,e,0))-f,F(q+vec3(0,0,e))-f)/e;gd=gd*.80+g2*.42;n=normalize(n-(gd-n*dot(gd,n)));
      float y=vW.y+f*220.-110.;vec3 rock=mix(vec3(.30,.27,.26),vec3(.46,.40,.35),f);vec3 a=mix(rock,vec3(.075,.125,.05)*(.6+f),smoothstep(290.,60.,y)*smoothstep(.45,.72,n.y+.12));
      float sn=smoothstep(300.,520.,y)*smoothstep(.46,.60,n.y+.22*(f2-.45));a=mix(a,vec3(.92,.94,1.),sn);
      vec3 c=lit(a,n,v,.8,.2,1.,1.);float L=length(vW-uCamP);vec3 rd=-v;float k=1.-exp(-L*.000165);vec3 fc=mix(fogCol(rd),sky(normalize(vec3(rd.x,.02,rd.z)),3.),.55);O=vec4(mix(c,fc,k),1.);}`,
    })); m.frustumCulled = false; this.group.add(m);
  }

  rocks() {
    const R = this.R, r = rng(9), V = 5, big = Array.from({ length: V }, () => []), small = Array.from({ length: 3 }, () => []), o = {};
    for (const k of R.rocks) { const w = R.pos(k.s, k.t, {}), e = R.elevAt(k.s); k.vis = this.skyvis(k.s, k.t); if (k.kind) { this.pillars ||= []; this.pillars.push({ ...k, x: w.x, z: w.z, y: e }); continue; } big[(k.seed * V) | 0].push([k.s, w.x, e - k.r * .35, w.z, k.r, k.top + k.r * .35, k.seed * 6.28, e, k.vis]); }
    for (let s = 6; s < LEN - 10; s += .55) { // 강변의 장식 바위
      const side = r() < .5 ? -1 : 1, bank = side < 0 ? R.at(R.bankL, s) : R.at(R.bankR, s); this.spot(s, side, (r() ** 1.5) * NK / SIDE * 1.15, o); if (o.hy < -.1) continue;
      const q = .22 + 1.5 * r() ** 4 * Math.min(1.3, bank / 4); (q > .75 ? big[(r() * V) | 0] : small[(r() * 3) | 0]).push([s, o.x, o.y - q * .15, o.z, q, q * (.6 + .4 * r()), r() * 6.28, o.y - o.hy, o.vis]);
    }
    for (let s = 10; s < 2520; s += 1.4) { const side = r() < .5 ? -1 : 1; this.spot(s, side, (NK + NC * (.42 + .06 * r())) / SIDE, o); const q = .4 + 1.4 * r() ** 3; big[(r() * V) | 0].push([s, o.x, o.y, o.z, q, q * .8, r() * 6.28, o.y - o.hy, o.vis]); }
    const vs = `in vec4 iA,iB;out vec3 vW,vN;out vec2 vA;void main(){float c=cos(iB.z),s=sin(iB.z);mat3 m=mat3(c,0,-s,0,1,0,s,0,c);vec3 S=vec3(iA.w,iB.x,iA.w);vec3 p=m*(position*S)+iA.xyz;vW=p;vN=normalize(m*(normal/S));vA=vec2(iB.w,p.y-iB.y);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`;
    const M = mat({ head: GROUND, vs, fs: FS_G }), D = depthOf(vs); this.rockM = [];
    const geo = (seed, det) => {
      const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = fbm3(v.x * 1.1 + seed * 9, v.y * 1.1, v.z * 1.1, 2), cut = Math.max(0, noise3(v.x * 1.7 + seed * 3, v.y * 1.7 + 5, v.z * 1.7) - .05), f = noise3(v.x * 4.5, v.y * 4.5 + seed, v.z * 4.5); v.multiplyScalar(1.02 + a * .30 - cut * .26 + f * .05); p.setXYZ(i, v.x, v.y, v.z); }
      return smoothN(g);
    };
    const mk = (list, g, cap, range, from, kind) => {
      if (!list.length) return; list.sort((a, b) => a[0] - b[0]); const ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; ig.setAttribute('position', g.attributes.position); ig.setAttribute('normal', g.attributes.normal);
      const A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 4); list.forEach((k, i) => { A.set([k[1], k[2], k[3], k[4]], i * 4); B.set([k[5], k[7], k[6], k[8]], i * 4); });
      ig.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4)); ig.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4));
      const m = new THREE.Mesh(ig, M); m.frustumCulled = false; m.userData = { sm: kind === 'off' ? null : D, [kind]: true, sorted: Float32Array.from(list, k => k[0]), src: { iA: A, iB: B }, cap, range, from }; this.rockM.push(m); this.group.add(m);
    };
    big.forEach((l, i) => { mk(l, geo(i + 1, 6), 110, 62, -40, 'near'); mk(l, geo(i + 1, 3), 420, 400, 62, 'far'); }); small.forEach((l, i) => mk(l, geo(i + 7, 2), 420, 90, -22, 'off'));
    // 섬 바위기둥
    for (const k of this.pillars) {
      const g = new THREE.CylinderGeometry(1, 1, 1, 56, 34, false), p = g.attributes.position, ax = new Float32Array(p.count * 2), v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i); const cap = Math.abs(v.x) + Math.abs(v.z) < .01, f = v.y + .5, a = Math.atan2(v.z, v.x), y = lerp(-4, k.top, f); let rr = cap ? 0 : Math.hypot(v.x, v.z) * k.r * (f > .97 ? .62 : 1.02 - .16 * f * f);
        const wx = k.x + Math.cos(a) * rr, wz = k.z + Math.sin(a) * rr; rr += (ridge3(wx / 7, y / 9, wz / 7, 3) - .5) * 1.5 * (cap ? 0 : 1) + fbm3(wx / 2.2, y / 1.6, wz / 2.2, 2) * .8 * (cap ? 0 : 1);
        p.setXYZ(i, k.x + Math.cos(a) * rr, k.y + y + (f > .95 ? noise3(wx, 0, wz) * .5 : 0), k.z + Math.sin(a) * rr); ax[i * 2] = clamp(k.vis + .25 * f); ax[i * 2 + 1] = y;
      }
      g.setAttribute('aux', new THREE.BufferAttribute(ax, 2)); smoothN(g); const m = new THREE.Mesh(g, this.mat); m.userData.sm = this.sm; this.group.add(m);
    }
  }

  arch() {
    const R = this.R;
    for (const [s, y0, th, wd] of [[822, 19, 3.6, 6], [2142, 27, 4.2, 9]]) {
      const n = 48, m = 28, pos = [], ax = [], ix = [], e = R.elevAt(s), h = R.at(R.hw, s) + 17;
      for (let i = 0; i <= n; i++) for (let j = 0; j < m; j++) {
        const u = i / n * 2 - 1, a = j / m * 6.2832, t = u * h, r = 1 + .75 * u * u, yc = y0 - 6.5 * u * u, o = R.pos(s + Math.sin(a) * wd * r * .5, t, {}); let y = e + yc + Math.cos(a) * th * r;
        const nx = ridge3(o.x / 9, y / 9, o.z / 9, 3) - .5, k = fbm3(o.x / 3, y / 2.4, o.z / 3, 2); o.x += Math.sin(a) * R.tx[s] * (nx * 2.6 + k * 1.4); o.z += Math.sin(a) * R.tz[s] * (nx * 2.6 + k * 1.4); y += Math.cos(a) * (nx * 2.2 + k * 1.2);
        pos.push(o.x, y, o.z); ax.push(clamp(.45 + .35 * Math.cos(a)), y - e);
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m, c = a + m, d = b + m; ix.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aux', new THREE.Float32BufferAttribute(ax, 2)); g.setIndex(ix); g.computeVertexNormals();
      const mm = new THREE.Mesh(g, mat({ head: GROUND, vs: VS_G, fs: FS_G, side: THREE.DoubleSide })); mm.userData.sm = this.sm; this.group.add(mm);
    }
  }

  falls() { // 절벽에서 떨어지는 가는 폭포
    const R = this.R, o = {}; this.fallM = []; this.fallSpots = [];
    const M = mat({
      side: THREE.DoubleSide, blend: 'premul', depthWrite: false, head: 'uniform sampler2D uFoam,uWat;', vs: 'in vec3 aU;out vec3 vW,vU;void main(){vec3 p=position;vU=aU;vW=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
      fs: `in vec3 vW,vU;void main(){float y=vU.y,t=uT;vec2 q=vec2(vU.x*.55+sin(y*.3)*.04,sqrt(y+.6)*1.25-t*.95);float a=texture(uFoam,q*vec2(.42,.22)).a,b=texture(uWat,q*vec2(1.15,.26)+.3).a,c=texture(uFoam,q*vec2(1.5,.38)+.2).a;
      float e=1.-abs(vU.x*2.-1.);float d=smoothstep(.0,.5,e+(b-.5)*.55)*(.42+.9*smoothstep(.25,.8,a*.6+b*.55+c*.25));d*=smoothstep(0.,.03,vU.z)*(1.-.35*vU.z);d=sat(d);
      float sh=shadow1(vW);vec3 rd=normalize(vW-uCamP);vec3 l=uSunC*(.14+.42*sh)*(.7+1.6*hg(dot(rd,uSun),.5)*2.)+uAmbU*.62;vec3 c2=mix(vec3(.55,.85,.88),vec3(.97),d)*l*.85;O=vec4(fog(c2,vW)*d,d);}`,
    });
    for (const [s, side, w] of [[742, 1, 3], [792, -1, 4.2], [1468, -1, 3.4], [1640, 1, 3], [2088, -1, 4], [2118, 1, 2.6], [2176, 1, 4.6], [2345, -1, 3.4], [2578, -1, 7], [2596, 1, 5], [905, 1, 3.4], [620, -1, 3]]) {
      this.spot(s, side, (NK + NC - 1) / SIDE, o); const top = { ...o }, h = R.at(R.hw, s), e = R.elevAt(s), n = 40, pos = [], u = [], ix = [], bx = R.pos(s, side * (h - .6), {}), H = top.y - e; if (H < 8) continue;
      for (let i = 0; i <= n; i++) { const k = i / n, y = H * k, f = Math.min(1, Math.sqrt(k) * 1.06); const cx = lerp(top.x, bx.x, f), cz = lerp(top.z, bx.z, f); for (let j = 0; j <= 6; j++) { const a = j / 6 - .5, ww = w * (.8 + .7 * k), bow = (1 - 4 * a * a) * .7; pos.push(cx + R.at(R.tx, s) * a * ww + R.at(R.tz, s) * side * bow, top.y + .3 - y - (i === n ? .4 : 0), cz + R.at(R.tz, s) * a * ww - R.at(R.tx, s) * side * bow); u.push(j / 6, y, k); } }
      for (let i = 0; i < n; i++) for (let j = 0; j < 6; j++) { const a = i * 7 + j; ix.push(a, a + 1, a + 7, a + 7, a + 1, a + 8); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aU', new THREE.Float32BufferAttribute(u, 3)); g.setIndex(ix); g.computeBoundingSphere(); const m = new THREE.Mesh(g, M); m.userData = { s, layer: 'fx' }; this.fallM.push(m); this.fallSpots.push({ s, x: bx.x, y: e, z: bx.z, w, h: H, t: side * (h - .6) });
    }
  }
}
export function smoothN(g) { // 위치가 같은 정점의 법선을 합친다
  const p = g.attributes.position, m = new Map(), id = [], np = [], ix = [], src = g.index, ax = g.attributes.aux, na = [];
  for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; if (!m.has(k)) { m.set(k, np.length / 3); np.push(p.getX(i), p.getY(i), p.getZ(i)); if (ax) na.push(ax.getX(i), ax.getY(i)); } id.push(m.get(k)); }
  const c = src ? src.count : p.count; for (let i = 0; i < c; i += 3) { const a = id[src ? src.getX(i) : i], b = id[src ? src.getX(i + 1) : i + 1], d = id[src ? src.getX(i + 2) : i + 2]; if (a !== b && b !== d && a !== d) ix.push(a, b, d); }
  for (const k of Object.keys(g.attributes)) g.deleteAttribute(k); g.setAttribute('position', new THREE.Float32BufferAttribute(np, 3)); if (ax) g.setAttribute('aux', new THREE.Float32BufferAttribute(na, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
