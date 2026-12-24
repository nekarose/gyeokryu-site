// 강 코스: 중심선, 수면 높이, 유속, 거품을 하나의 격자로 굽는다.
// 화면(셰이더)과 물리(보트)가 같은 데이터를 읽으므로 보트가 물에 뜨는 위치가 항상 일치한다.
import { clamp, lerp, smooth, rng, noise3, fbm3 } from './util.js';

export const LEN = 2960;          // 코스 전체 길이(m)
export const FINISH = 2640;       // 결승선
export const NS = LEN * 2, NT = 128, CELL = 0.5, TR = NT * CELL / 2; // 2D 격자
const G = 9.81;

// s, 반폭, 경사, 유속, 파도거칠기, 왼절벽, 오른절벽, 왼강변, 오른강변
const KEYS = [
  [-1, 15, .004, 5, .10, 26, 14, 9, 14],
  [110, 14, .006, 6.5, .25, 30, 16, 6, 12],
  [240, 12, .020, 9.5, .75, 38, 26, 4, 6],
  [430, 13, .014, 8.5, .55, 22, 40, 9, 4],
  [560, 11, .024, 10.5, .85, 40, 44, 3, 3],
  [690, 9, .028, 12.5, 1.0, 62, 58, 1.2, 1.2],
  [850, 9.5, .022, 12, .9, 64, 56, 1.2, 1.4],
  [955, 18, .005, 6, .25, 34, 20, 9, 15],
  [1080, 17, .018, 9, .7, 18, 36, 12, 6],
  [1310, 16, .020, 10, .8, 24, 40, 9, 5],
  [1410, 14.5, .026, 13, 1.1, 46, 30, 4, 6],
  [1720, 14.5, .024, 13, 1.1, 48, 26, 4, 8],
  [1790, 22, .006, 7, .3, 22, 30, 12, 9],
  [1960, 21, .012, 8.5, .5, 30, 26, 8, 10],
  [2060, 9.5, .032, 14, 1.0, 66, 66, 1, 1],
  [2215, 9, .030, 14, 1.0, 72, 68, 1, 1],
  [2290, 15, .010, 9, .5, 40, 34, 6, 6],
  [2410, 12.5, .028, 13.5, 1.05, 44, 50, 3, 3],
  [2510, 11.5, .024, 14, .8, 40, 46, 2, 2],
  [2560, 24, .001, 5, .25, 46, 48, 6, 6],
  [2640, 52, .0002, 2.2, .10, 26, 24, 16, 16],
  [2800, 96, .0001, 1.0, .06, 10, 9, 24, 24],
  [LEN + 9, 118, .0001, .7, .05, 6, 6, 26, 26],
];
export const DROPS = [
  { s: 478, h: 2.6, len: 3.4, name: '' },
  { s: 892, h: 5.5, len: 4.4, name: '' },
  { s: 1352, h: 3.6, len: 3.8, name: '' },
  { s: 2232, h: 8.5, len: 5.6, name: '' },
  { s: 2530, h: 19, len: 8.5, name: '' },
];
export const SECTIONS = [
  { s: 0, name: '고요한 상류', sub: '몸을 풀 시간' },
  { s: 225, name: '첫 여울', sub: '파도 꼭대기에서 뛰어오르기' },
  { s: 650, name: '좁은 문', sub: '절벽 사이로 물이 몰린다' },
  { s: 1040, name: '바위 정원', sub: '물길을 읽어라' },
  { s: 1392, name: '왕파도', sub: '연속 점프 구간' },
  { s: 1775, name: '쌍둥이 섬', sub: '숨 고르기' },
  { s: 2030, name: '용의 목구멍', sub: '돌아갈 길은 없다' },
  { s: 2400, name: '하늘 폭포', sub: '19미터 아래로' },
];

export class River {
  constructor() { this.time = 0; }

  key(s, c) {
    let i = 0; while (i < KEYS.length - 2 && KEYS[i + 1][0] < s) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    return lerp(a[c], b[c], smooth(a[0], b[0], s));
  }

  // 단계별 생성. yield 값은 진행률.
  *build() {
    const N = LEN + 1;
    this.cx = new Float32Array(N); this.cz = new Float32Array(N);
    this.tx = new Float32Array(N); this.tz = new Float32Array(N);
    this.curv = new Float32Array(N);
    this.elev = new Float32Array(N * 2); // 0.5m 간격
    this.arc = new Float32Array(N * 2);
    this.hw = new Float32Array(N); this.spd = new Float32Array(N); this.rgh = new Float32Array(N);
    this.wallL = new Float32Array(N); this.wallR = new Float32Array(N);
    this.bankL = new Float32Array(N); this.bankR = new Float32Array(N);
    let x = 0, z = 0;
    const heading = s => {
      const e = smooth(0, 160, s) * (1 - smooth(2330, 2520, s));
      return e * (0.62 * Math.sin(s / 104 + 0.4) + 0.16 * Math.sin(s / 47 + 1.7) + 0.2 * Math.sin(s / 231));
    };
    let ph = heading(0);
    for (let s = 0; s < N; s++) {
      const th = heading(s);
      this.tx[s] = Math.sin(th); this.tz[s] = -Math.cos(th);
      this.cx[s] = x; this.cz[s] = z; this.curv[s] = th - ph; ph = th;
      x += Math.sin(th); z -= Math.cos(th);
      this.hw[s] = this.key(s, 1) * (1 + 0.10 * noise3(s / 38, 3.3, 0) * (s > 60 ? 1 : 0));
      this.spd[s] = this.key(s, 3); this.rgh[s] = this.key(s, 4);
      this.wallL[s] = this.key(s, 5) * (1 + 0.45 * noise3(s / 60, 9.1, 0));
      this.wallR[s] = this.key(s, 6) * (1 + 0.45 * noise3(s / 60, 1.1, 5));
      this.bankL[s] = this.key(s, 7) * (1 + 0.5 * noise3(s / 30, 4.1, 2));
      this.bankR[s] = this.key(s, 8) * (1 + 0.5 * noise3(s / 30, 6.1, 8));
    }
    // 종단 높이
    let e = 0;
    for (let i = 0; i < N * 2; i++) { e -= this.key(i / 2, 2) * 0.5; this.elev[i] = e; }
    for (const d of DROPS) {
      const i0 = d.s * 2;
      for (let i = i0; i < N * 2; i++) {
        const k = clamp((i / 2 - d.s) / d.len);
        this.elev[i] -= d.h * (k * k * (1.9 - 0.9 * k)); // 시작은 완만, 끝은 가파르게
      }
    }
    this.lakeY = this.elev[N * 2 - 1];
    for (let i = 1; i < N * 2; i++) this.arc[i] = this.arc[i - 1] + Math.hypot(0.5, this.elev[i] - this.elev[i - 1]);
    yield 0.1;
    this.layout();
    yield* this.bake();
  }

  // 주행선(가장 좋은 물길)
  line(s) {
    const h = this.at(this.hw, s);
    return clamp(0.52 * h * Math.sin(s / 41 + 0.6 * Math.sin(s / 97)), -Math.max(0, h - 5), Math.max(0, h - 5)) * (1 - smooth(2440, 2520, s)) * smooth(20, 120, s);
  }
  at(a, s) { s = clamp(s, 0, LEN - 0.001); const i = s | 0; return lerp(a[i], a[i + 1], s - i); }
  elevAt(s) { s = clamp(s * 2, 0, LEN * 2 - 0.001); const i = s | 0; return lerp(this.elev[i], this.elev[i + 1], s - i); }

  layout() {
    const r = rng(77);
    const rocks = this.rocks = [], waves = this.waves = [], gates = this.gates = [];
    const nearDrop = s => DROPS.some(d => s > d.s - 26 && s < d.s + 24);
    const addRock = (s, t, rad, top, kind = 0) => { rocks.push({ s, t, r: rad, top, kind, seed: r() }); };
    const dens = s => s < 170 ? 0 : s < 420 ? .5 : s < 650 ? .7 : s < 860 ? .42 : s < 1040 ? .18 : s < 1330 ? 1.7 : s < 1392 ? .4 : s < 1740 ? .42 : s < 2030 ? .32 : s < 2210 ? .5 : s < 2400 ? .7 : s < 2490 ? .5 : 0;
    for (let s = 150; s < 2500; s += 7) {
      if (nearDrop(s)) continue;
      const n = dens(s), c = Math.floor(n) + (r() < n % 1 ? 1 : 0), h = this.at(this.hw, s);
      for (let k = 0; k < c; k++) {
        const ss = s + r() * 7, rad = 0.8 + 2.3 * r() ** 2.2, t = (r() * 2 - 1) * (h - 0.6);
        if (Math.abs(t - this.line(ss)) < 3.4 + rad) continue;
        if (rocks.some(o => Math.hypot(o.s - ss, o.t - t) < (o.r + rad) * 1.15 + 1.6)) continue;
        addRock(ss, t, rad, rad * (0.35 + 0.75 * r()));
      }
    }
    // 섬(대형 바위기둥)
    for (const [s, t, rad, top] of [[1846, 4, 6.2, 11], [1866, 1.5, 5.2, 7], [1932, -5, 6.6, 13], [1951, -2.5, 4.6, 6]]) {
      for (let i = rocks.length - 1; i >= 0; i--) if (Math.hypot(rocks[i].s - s, rocks[i].t - t) < rad + 7) rocks.splice(i, 1);
      addRock(s, t, rad, top, 1);
    }
    // 폭포 입구 양옆의 문기둥 바위
    for (const d of DROPS) { const h = this.at(this.hw, d.s); addRock(d.s - 1, -h * .86, 2.3, 2.4); addRock(d.s - .4, h * .88, 2.1, 1.9); }

    // 제자리 파도. a:높이 w:길이 b:좌우폭
    const wave = (s, a, w, b, t, skew = 0) => waves.push({ s, a, w, b, t, skew });
    const train = (s0, n, a, w, b, off = 0) => { for (let i = 0; i < n; i++) { const s = s0 + i * w * (1.02 + .1 * r()); wave(s, a * (i % 2 ? .82 : 1) * (.9 + .2 * r()), w, b, this.line(s) + off, (r() - .5) * .5); } };
    train(248, 5, 1.05, 18, 7);
    train(350, 3, 1.35, 20, 7.5);
    wave(466, .75, 16, 9, this.line(466));
    train(520, 5, 1.4, 20, 7.5);
    train(670, 4, 1.6, 22, 8);
    train(775, 4, 1.75, 23, 8);
    wave(880, .9, 17, 10, 0);
    train(1060, 3, .9, 18, 6);
    train(1190, 3, 1.0, 19, 6);
    wave(1340, 1.0, 17, 10, this.line(1340));
    train(1420, 10, 3.3, 31, 10);
    wave(1806, .9, 18, 7, this.line(1806)); wave(1900, 1.35, 21, 8, this.line(1900));
    train(1985, 2, 1.0, 19, 8);
    train(2070, 6, 2.1, 25, 9);
    wave(2219, 1.2, 18, 10, 0);
    train(2320, 5, 1.65, 22, 8);
    train(2436, 3, 2.0, 25, 9);
    wave(2516, 1.5, 21, 12, 0);
    // 잔파도
    for (let s = 200; s < 2500; s += 4.2) {
      if (nearDrop(s)) continue;
      const h = this.at(this.hw, s), g = this.at(this.rgh, s);
      wave(s + r() * 6, g * (.22 + .42 * r()), 6 + 7 * r(), 2.5 + 4 * r(), (r() * 2 - 1) * h, (r() - .5) * 1.6);
    }
    // 게이트: 통과하면 콤보
    for (const s of [150, 205, 300, 395, 540, 610, 730, 835, 985, 1055, 1115, 1175, 1235, 1295, 1450, 1560, 1670, 1800, 1890, 1985, 2100, 2170, 2330, 2400, 2470])
      gates.push({ s, t: this.line(s), w: 3.6 });
  }

  *bake() {
    const n = NS * NT;
    const H = this.H = new Float32Array(n), U = this.U = new Float32Array(n), V = this.V = new Float32Array(n);
    const R = this.Rg = new Float32Array(n), D = this.Dp = new Float32Array(n), S = new Float32Array(n);
    this.F = new Float32Array(n);
    // 1) 바탕 흐름
    for (let i = 0; i < NS; i++) {
      const s = i * CELL, h = this.at(this.hw, s), v = this.at(this.spd, s), g = this.at(this.rgh, s);
      const e0 = this.elev[i], dh = (this.at(this.hw, s + 4) - this.at(this.hw, s - 4)) / 8, cv = this.at(this.curv, s);
      let fall = 0, bend = 0;
      for (const d of DROPS) {
        const q = s - d.s;
        if (q > -14 && q < d.len + 10) bend = Math.max(bend, 1 - Math.abs(q - 2) / 16);
        if (q > -6 && q < d.len + 1) fall = Math.max(fall, smooth(-6, 0, q));
      }
      for (let j = 0; j < NT; j++) {
        const k = i * NT + j, t = (j + .5) * CELL - TR, a = t / h, a2 = Math.min(1, a * a);
        let e = e0;
        if (bend > 0) e = this.elevAt(s + bend * ((1 - a2) * -1.6 + 1.2 + 1.3 * noise3(t * .33, s * .02, 7)));
        H[k] = e - e0 - cv * a * v * v * .10;                        // 굽이에서 바깥쪽 수면 상승
        const prof = 1.12 * (1 - a2 * a2 * a2 * .9) * (1 + a * cv * 18);
        U[k] = v * Math.max(.05, prof) * (1 + fall * .25); V[k] = U[k] * a * dh * (Math.abs(a) < 1.1 ? 1 : 0);
        R[k] = g * (.5 + .5 * (1 - a2)) + fall * .4;
        const dn = fbm3(s * .11, t * .11, 4.2, 3);
        D[k] = Math.max(.02, (1 - a2) * (2.1 + 1.2 * dn + (v < 7.5 ? 1.2 : 0)) + .12 * noise3(s * .5, t * .5, 1));
        S[k] = fall * (.9 + .8 * noise3(t * 1.1, s * .06, 2)) + smooth(.86, 1.02, Math.abs(a)) * g * .3 * (1 - smooth(2540, 2600, s));
      }
    }
    yield .3;
    const stamp = (s0, s1, t0, t1, fn) => {
      const i0 = Math.max(0, Math.ceil(s0 / CELL)), i1 = Math.min(NS - 1, Math.floor(s1 / CELL));
      const j0 = Math.max(0, Math.ceil((t0 + TR) / CELL - .5)), j1 = Math.min(NT - 1, Math.floor((t1 + TR) / CELL - .5));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) fn(i * NT + j, i * CELL, (j + .5) * CELL - TR);
    };
    // 2) 폭포 아래 소용돌이와 끓는 물
    for (const d of DROPS) {
      const e = d.s + d.len, h = this.at(this.hw, d.s) + 4, A = .28 * Math.sqrt(d.h) + .1;
      stamp(e - 3, e + 46, -h, h, (k, s, t) => {
        const q = s - e, m = 1 - smooth(h * .75, h, Math.abs(t));
        H[k] += m * (-A * 1.1 * Math.exp(-(((q - .5) / 2.4) ** 2)) + A * 1.25 * Math.exp(-(((q - 6.5) / 3.6) ** 2)) + A * .55 * Math.cos((q - 6.5) * .55) * Math.exp(-q / 13) * smooth(8, 13, q));
        S[k] += m * 1.7 * Math.exp(-Math.max(0, q - 3) / 7) * smooth(-3, 0, q) * (.85 + .3 * noise3(s * .3, t * .3, 9));
        U[k] *= 1 - .35 * Math.exp(-(((q - 4) / 4) ** 2)); R[k] += m * .9 * Math.exp(-Math.max(0, q) / 12);
      });
    }
    // 3) 제자리 파도
    for (const w of this.waves) {
      const L = w.w;
      stamp(w.s - L, w.s + L, w.t - w.b * 1.9, w.t + w.b * 1.9, (k, s, t) => {
        const y = (t - w.t) / w.b, x = (s - w.s - w.skew * (t - w.t) + .035 * (t - w.t) ** 2 * (w.b > 6 ? .8 : 0)) / L;
        const lat = Math.exp(-y * y * y * y * .9 - y * y * .5), q = x < 0 ? x * 1.0 : x * 1.18; // 하류쪽을 더 가파르게
        const env = Math.exp(-((q * 2.3) ** 2)); let c = Math.cos(q * Math.PI * 2);
        c = c > 0 ? c ** 1.35 : c * .8;
        H[k] += w.a * env * c * lat;
        S[k] += clamp(w.a - .12, 0, 1.6) * (w.a > .6 ? 1.9 : 1.5) * lat * Math.exp(-(((x + .012) / .085) ** 2)) * Math.max(0, .72 + 1.1 * noise3(t * .7, w.s, 3));
      });
    }
    yield .4;
    // 4) 바위: 앞쪽 물 베개, 뒤쪽 구멍과 소용돌이
    for (const o of this.rocks) {
      const u0 = this.at(this.spd, o.s), r = o.r, pw = Math.min(1.1, u0 * u0 / (2 * G) * .16) * Math.min(1.4, r * .7);
      stamp(o.s - r * 4 - 2, o.s + r * 12 + 4, o.t - r * 4 - 1, o.t + r * 4 + 1, (k, s, t) => {
        const x = s - o.s, y = t - o.t, d2 = x * x + y * y, d = Math.sqrt(d2), u = U[k];
        if (d > r * .8) { const r2 = r * r / (d2 * d2); U[k] += -u * r2 * (x * x - y * y); V[k] += -2 * u * r2 * x * y; } else U[k] *= .1;
        const wake = Math.exp(-((y / (r * .95)) ** 2)) * smooth(0, r, x) * Math.exp(-Math.max(0, x) / (r * 4.5));
        U[k] *= 1 - 1.08 * wake; V[k] -= y * wake * .5;
        const ring = Math.exp(-(((d - r * 1.12) / (r * .42)) ** 2));
        H[k] += pw * (1.15 * ring * smooth(r * .3, -r * .8, x) - .8 * Math.exp(-(((x - r * 1.35) / (r * .8)) ** 2) - (y / (r * .9)) ** 2) + .55 * Math.exp(-(((x - r * 3) / (r * .9)) ** 2) - (y / r) ** 2));
        const arm = Math.abs(Math.abs(y) - r * .9 - Math.max(0, x) * .27);
        H[k] += pw * .42 * Math.exp(-((arm / (.55 + .1 * r)) ** 2)) * smooth(-r * .4, r, x) * Math.exp(-Math.max(0, x) / (r * 4));
        const g = clamp(u0 / 9);
        S[k] += g * (1.1 * ring * smooth(-r * 1.3, r * .3, x) * smooth(r * 3, r, x) + .5 * ring + .9 * Math.exp(-((arm / .6) ** 2)) * smooth(0, r, x) * Math.exp(-Math.max(0, x) / (r * 3)));
        R[k] += .5 * g * Math.exp(-Math.max(0, d - r) / (r * 1.6));
      });
    }
    yield .5;
    // 5) 거품을 물살을 따라 흘려보낸다
    const F = this.F, st = .16, STEPS = 26;
    for (let i = 0; i < NS; i++) {
      for (let j = 0; j < NT; j += 1) {
        let a = i, b = j, f = 0, w = 1;
        for (let q = 0; q < STEPS; q++) {
          const ii = a | 0, jj = b | 0; if (ii < 0 || jj < 0 || jj >= NT) break;
          const k = ii * NT + jj; f += Math.max(0, S[k]) * w;
          a -= U[k] * st / CELL; b -= V[k] * st / CELL; w *= .905;
          if (a < 0) break;
        }
        F[i * NT + j] = clamp(f * .34, 0, 1.5);
      }
      if (i % 1500 === 1499) yield .5 + .4 * i / NS;
    }
    // 약한 평활화로 계단 제거
    const blur = (A, m) => { const B = A.slice(); for (let i = 1; i < NS - 1; i++) for (let j = 1; j < NT - 1; j++) { const k = i * NT + j; A[k] = B[k] * (1 - m) + m * .25 * (B[k - 1] + B[k + 1] + B[k - NT] + B[k + NT]); } };
    blur(H, .5); blur(F, .6); blur(U, .6); blur(V, .6);
    yield .95;
  }

  sample(A, s, t) {
    let a = clamp(s / CELL, 0, NS - 1.001), b = clamp((t + TR) / CELL - .5, 0, NT - 1.001);
    const i = a | 0, j = b | 0; a -= i; b -= j; const k = i * NT + j;
    return (A[k] * (1 - b) + A[k + 1] * b) * (1 - a) + (A[k + NT] * (1 - b) + A[k + NT + 1] * b) * a;
  }
  chop(s, t, T, g) { // water.js 의 GLSL chop() 과 같은 식
    return g * (.105 * Math.sin(.62 * s + .35 * t - 2.6 * T) + .085 * Math.sin(.41 * s - .72 * t - 2.1 * T + 1.3) + .060 * Math.sin(1.13 * s + .80 * t - 4.1 * T + 4.0) + .045 * Math.sin(-.33 * s + 1.27 * t - 2.9 * T + 2.2));
  }
  height(s, t, T) { return this.elevAt(s) + this.sample(this.H, s, t) + this.chop(s, t, T, this.sample(this.Rg, s, t)); }

  // 월드 <-> 강 좌표
  pos(s, t, out) {
    const x = this.at(this.cx, s), z = this.at(this.cz, s), tx = this.at(this.tx, s), tz = this.at(this.tz, s);
    out.x = x - tz * t; out.z = z + tx * t; return out;     // 오른쪽이 +t
  }
  locate(x, z, s) {
    for (let k = 0; k < 3; k++) {
      const dx = x - this.at(this.cx, s), dz = z - this.at(this.cz, s), tx = this.at(this.tx, s), tz = this.at(this.tz, s);
      s = clamp(s + dx * tx + dz * tz, 0, LEN - 1);
    }
    const dx = x - this.at(this.cx, s), dz = z - this.at(this.cz, s);
    return { s, t: -dx * this.at(this.tz, s) + dz * this.at(this.tx, s) };
  }
}
