// 승무원 몸과 장비. 거리함수(SDF)로 조각한 뒤 surface nets 로 메시를 뽑고, 관절은 부드러운 스키닝으로 휜다.
// 좌표: 골반이 원점, +Y 위, +Z 앞. 뼈 0 골반 1 몸통 2 머리 3/5 위팔 4/6 아래팔 7/9 허벅지 8/10 정강이 11 노 12/13 손
import * as THREE from 'three';
import { clamp, lerp, smooth, noise3 } from './util.js';
import { mat } from './gfx.js';

export const UA = .29, FA = .262, TH = .43, SHN = .42, NECK = .57, GRIP = .080, GRIPZ = .024, BONES = 14;
const V = (x, y, z) => new THREE.Vector3(x, y, z), hyp = Math.hypot;

// ---------- 거리함수 ----------
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const ell = (x, y, z, cx, cy, cz, a, b, c) => { x -= cx; y -= cy; z -= cz; const k0 = hyp(x / a, y / b, z / c), k1 = hyp(x / (a * a), y / (b * b), z / (c * c)); return k1 < 1e-6 ? -Math.min(a, b, c) : k0 * (k0 - 1) / k1; };
const cone = (x, y, z, A, B, r0, r1) => { const bx = B.x - A.x, by = B.y - A.y, bz = B.z - A.z; x -= A.x; y -= A.y; z -= A.z; const t = clamp((x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz)); return hyp(x - bx * t, y - by * t, z - bz * t) - lerp(r0, r1, t); };
const box = (x, y, z, cx, cy, cz, a, b, c, r) => { x = Math.abs(x - cx) - a + r; y = Math.abs(y - cy) - b + r; z = Math.abs(z - cz) - c + r; return hyp(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - r; };
const bell = (x, w) => Math.exp(-(x / w) * (x / w));

function nets(f, lo, hi, h) { // surface nets. 표면에서 먼 덩어리는 건너뛴다
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h) + 1), [X, Y, Z] = n, D = new Float32Array(X * Y * Z), at = (i, j, k) => i + X * (j + Y * k), S = 4, far = h * S * 1.3;
  for (let k = 0; k < Z; k += S) for (let j = 0; j < Y; j += S) for (let i = 0; i < X; i += S) {
    const c = f(lo[0] + (i + 1.5) * h, lo[1] + (j + 1.5) * h, lo[2] + (k + 1.5) * h), skip = Math.abs(c) > far;
    for (let q = k; q < Math.min(Z, k + S); q++) for (let p = j; p < Math.min(Y, j + S); p++) for (let o = i; o < Math.min(X, i + S); o++) D[at(o, p, q)] = skip ? c : f(lo[0] + o * h, lo[1] + p * h, lo[2] + q * h);
  }
  const id = new Int32Array(X * Y * Z).fill(-1), P = [], N = [], I = [], e = h * .35;
  for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) {
    let m = 0, x = 0, y = 0, z = 0, c = 0; for (let q = 0; q < 8; q++) if (D[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))] < 0) m |= 1 << q; if (m === 0 || m === 255) continue;
    for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) { if (q & b) continue; const w = q | b; if ((m >> q & 1) === (m >> w & 1)) continue; const a = D[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))], d = D[at(i + (w & 1), j + (w >> 1 & 1), k + (w >> 2))], t = a / (a - d); x += (q & 1) + (b === 1 ? t : 0); y += (q >> 1 & 1) + (b === 2 ? t : 0); z += (q >> 2) + (b === 4 ? t : 0); c++; }
    x = lo[0] + (i + x / c) * h; y = lo[1] + (j + y / c) * h; z = lo[2] + (k + z / c) * h; let gx, gy, gz, l;
    for (let s = 0; s < 2; s++) { gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e); l = hyp(gx, gy, gz) || 1; if (s) break; const d = clamp(f(x, y, z) / Math.max(.4, l / (2 * e)), -h * .22, h * .22); x -= gx / l * d; y -= gy / l * d; z -= gz / l * d; }
    id[at(i, j, k)] = P.length / 3; P.push(x, y, z); N.push(gx / l, gy / l, gz / l);
  }
  const quad = (a, b, c, d, s) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; s ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) {
    const s = D[at(i, j, k)] < 0;
    if (s !== D[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], s);
    if (s !== D[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], s);
    if (s !== D[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], s);
  }
  return { P, N, I };
}

// ---------- 뼈 ----------
const by = V(0, 0, 0), bx = V(0, 0, 0), bz = V(0, 0, 0);
export function bone(m, at, dir, hinge) { // -Y 가 dir, X 가 관절 축에 가깝게
  by.copy(dir).negate().normalize(); bx.copy(hinge).addScaledVector(by, -hinge.dot(by)); if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0).addScaledVector(by, -by.x); bx.normalize(); bz.copy(bx).cross(by); return m.makeBasis(bx, by, bz).setPosition(at);
}
export function ik(a, b, l1, l2, pole) { // 2본 IK. [팔꿈치, 끝, 관절 축]
  const d = b.clone().sub(a), L = clamp(d.length(), Math.abs(l1 - l2) + .03, l1 + l2 - .003); d.normalize(); const c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L), -1, 1), s = Math.sqrt(1 - c * c), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return [a.clone().addScaledVector(d, c * l1).addScaledVector(p, s * l1), a.clone().addScaledVector(d, L), p.cross(d)];
}

// ---------- 몸 (남/여 두 벌) ----------
export function shape(fem) {
  const sx = fem ? .165 : .188, S = V(sx, .455, -.005), E = S.clone().addScaledVector(V(.55, -.45, .62).normalize(), UA), W = E.clone().addScaledVector(V(-.12, .25, 1).normalize(), FA);
  const H = V(.092, .02, 0), K = H.clone().addScaledVector(V(.20, .35, 1).normalize(), TH), F = K.clone().addScaledVector(V(-.05, -1, .10).normalize(), SHN), bind = Array.from({ length: BONES }, () => new THREE.Matrix4());
  bind[2].makeTranslation(0, NECK, 0);
  for (const q of [0, 1]) { const s = q ? 1 : -1, m = v => V(v.x * s, v.y, v.z), pair = (a, b, c, i) => { a = m(a); b = m(b); c = m(c); const d = c.clone().sub(a).normalize(), p = b.clone().sub(a); p.addScaledVector(d, -p.dot(d)).normalize(); const h = p.cross(d); bone(bind[i], a, b.clone().sub(a), h); bone(bind[i + 1], b, c.clone().sub(b), h); }; pair(S, E, W, 3 + q * 2); pair(H, K, F, 7 + q * 2); }
  const g = fem ? .84 : 1, lg = fem ? .94 : 1, bi = S.clone().lerp(E, .45).add(V(0, .010, .012)), fo = E.clone().lerp(W, .28), ca = K.clone().lerp(F, .30).add(V(0, 0, -.016)), qd = H.clone().lerp(K, .5).add(V(0, .012, 0));
  const core = fem // 몸통 (조끼도 이 위에 얹는다)
    ? (x, y, z) => smin(smin(smin(ell(x, y, z, 0, .335, -.004, .136, .165, .096), ell(x, y, z, 0, .16, .002, .116, .17, .086), .05), ell(x, y, z, .058, .325, .070, .052, .052, .042), .03), cone(x, y, z, T0, T1, .038, .034), .045)
    : (x, y, z) => smin(smin(smin(ell(x, y, z, 0, .34, -.004, .160, .17, .110), ell(x, y, z, 0, .16, .004, .136, .17, .100), .05), ell(x, y, z, .072, .375, .066, .070, .050, .038), .035), cone(x, y, z, T0, T1, .047, .044), .045);
  const T0 = V(sx - .035, .458, -.014), T1 = V(.032, .535, -.020);
  const hips = (x, y, z) => smin(ell(x, y, z, 0, .015, -.008, fem ? .165 : .160, .120, .118), ell(x, y, z, .070, -.012, -.030, .098, .092, .094), .07);
  const ua = (x, y, z) => smin(cone(x, y, z, S, E, .058 * g, .042 * g), ell(x, y, z, bi.x, bi.y, bi.z, .050 * g, .062 * g, .062 * g), .03), fa = (x, y, z) => smin(cone(x, y, z, E, W, .041 * g, .0285 * g), ell(x, y, z, fo.x, fo.y, fo.z, .042 * g, .040 * g, .072 * g), .025);
  const th = (x, y, z) => smin(cone(x, y, z, H, K, .088 * lg, .058 * lg), ell(x, y, z, qd.x, qd.y, qd.z, .072 * lg, .070 * lg, .15), .03), sh = (x, y, z) => smin(cone(x, y, z, K, F, .054 * lg, .037 * lg), ell(x, y, z, ca.x, ca.y, ca.z, .050 * lg, .105, .052 * lg), .025);
  const suit = (x, y, z) => { x = Math.abs(x); let d = smin(core(x, y, z), hips(x, y, z), .06); const a = smin(ua(x, y, z), fa(x, y, z), .018), l = smin(th(x, y, z), sh(x, y, z), .020); d = smin(d, a, .045); d = smin(d, l, .035); return d - .004 - .0022 * noise3(x * 26 + 3, y * 34, z * 26); };
  const vest = (x, y, z) => {
    x = Math.abs(x); let d = core(x, y, z) - lerp(.049, .024, smooth(.40, .50, y)); d = smax(d, .070 - y, .016); d = smax(d, -ell(x, y, z, sx + .040, .405, .002, .084, .118, .092), .016); d = smax(d, -ell(x, y, z, 0, .555, .040, fem ? .062 : .070, .135, .105), .014);
    const f = smooth(.01, .05, z), b = smooth(-.01, -.05, z), low = 1 - smooth(.33, .38, y); d += .008 * bell(x, .009) * f + .008 * low * (bell(y - .155, .013) + bell(y - .255, .013)) + .009 * bell(z + .002, .016) * low + .006 * bell(y - .36, .010) * b;
    return d - .011 * f * smooth(.043, .034, Math.abs(x - .076)) * smooth(.037, .029, Math.abs(y - .318));
  };
  return { fem, sx, S, E, W, H, K, F, bind, core, hips, ua, fa, th, sh, suit, vest };
}
// 머리 (목뼈 기준)
export function headShape(fem) {
  const j = fem ? .90 : 1, A = V(0, -.05, -.018), B = V(0, .085, -.012), n0 = V(0, .140, .0885), n1 = V(0, .108, fem ? .109 : .113), b0 = V(.011, .1475, .0865), b1 = V(.043, .1465, .069);
  return (x, y, z) => {
    x = Math.abs(x); let d = ell(x, y, z, 0, .168, -.014, .0765, .098, .097); d = smin(d, ell(x, y, z, 0, .115, .026, .060, .088, .067), .03); d = smin(d, ell(x, y, z, 0, .073, .034, .053 * j, .036, .050), .03); d = smin(d, ell(x, y, z, .044 * j, .072, .006, .014, .028, .026), .035);
    d = smin(d, ell(x, y, z, .006, .0475, .073, .017 * j, .013, .014), .024); d = smin(d, ell(x, y, z, .041, .113, .060, .018, .014, .017), .026); d = smin(d, cone(x, y, z, b0, b1, fem ? .006 : .009, .006), .016);
    d = smax(d, -ell(x, y, z, .031, .131, .1035, .018, .0125, .0165), .014); d = smin(d, ell(x, y, z, .031, .1305, .0745, .0145, .0125, .0135), .005);
    d = smin(d, cone(x, y, z, n0, n1, .0065, .0105), .013); d = smin(d, ell(x, y, z, .0105, .1035, .1035, .0075, .0072, .0095), .008); d = smin(d, ell(x, y, z, 0, .0855, .0855, .024, .017, .014), .016);
    d = smin(d, ell(x, y, z, 0, .0795, .0955, .0205, .0048, .0085), .006); d = smin(d, ell(x, y, z, 0, .0712, .0945, .0175, .0056, .0085), .006); d += .0022 * bell(y - .0757, .0022) * smooth(.026, .015, x) * smooth(.07, .09, z);
    const ex = x - .0775 - (y - .12) * .12, ear = smax(ell(ex, y, z, 0, .122, -.010, .0085, .031, .0185), -ell(ex, y, z, .010, .124, -.006, .0075, .020, .011), .005); d = smin(d, ear, .007);
    return smin(d, cone(x, y, z, A, B, fem ? .050 : .061, fem ? .046 : .056), .028);
  };
}
const vent = (x, z) => { x = Math.abs(x); const a = hyp(Math.max(Math.abs(x - .026) - .001, 0), Math.max(Math.abs(z - .040) - .020, 0)) - .0075, b = hyp(Math.max(Math.abs(x - .030) - .001, 0), Math.max(Math.abs(z + .035) - .026, 0)) - .0085, c = hyp(Math.max(Math.abs(x - .066) - .001, 0), Math.max(Math.abs(z + .014) - .022, 0)) - .0070; return Math.min(a, b, c); };
const helmet = (x, y, z) => {
  x = Math.abs(x); const o = ell(x, y, z, 0, .172, -.014, .0985, .118, .120), rim = lerp(.080, .172, smooth(.012, .060, z)) + .010 * smooth(-.05, -.11, z); let d = o; d -= .0045 * bell(x, .011) * smooth(.20, .24, y); d = smax(d, rim - y, .006); d += .010 * smooth(.003, -.003, vent(x, z)) * smooth(.205, .222, y);
  d = smax(d, -ell(x, y, z, 0, .166, -.014, .0840, .106, .1055), .003); const br = smax(smax(ell(x, y, z, 0, .172, -.006, .101, .118, .136), Math.abs(y - .1775 + (z - .09) * .26 + x * x * .9) - .0062, .006), .035 - z, .006); return smin(smax(br, -ell(x, y, z, 0, .166, -.014, .084, .106, .1055), .003), d, .006);
};
// 손: -Y 손가락, +X 엄지, 손바닥은 +Z(왼손) / -Z(오른손). 막대 중심은 (y -GRIP, z GRIPZ)
const FP = [[-.074, -.006], [-.103, .010], [-.100, .040], [-.071, .0465]], fist = s => (x, y, z) => {
  z *= s; let d = smin(box(x, y, z, 0, -.044, -.004, .040, .036, .0145, .013), cone(x, y, z, V0, V1, .0375, .029), .02);
  for (let i = 0; i < 4; i++) { const fx = .030 - i * .0202, k = i === 3 ? .86 : i === 1 ? 1.03 : 1, q = x - fx; let f = 9; for (let j = 0; j < 3; j++) { A0.set(0, FP[j][0] * (j ? k : 1), FP[j][1]); A1.set(0, FP[j + 1][0] * k, FP[j + 1][1]); f = Math.min(f, cone(q, y, z, A0, A1, .0098 - j * .0005, .0093 - j * .0005)); } d = smin(d, f, .004); }
  return smin(d, Math.min(cone(x, y, z, Q0, Q1, .0135, .0115), cone(x, y, z, Q1, Q2, .0112, .0095)), .007);
}, V0 = V(0, .034, 0), V1 = V(0, -.02, 0), A0 = V(0, 0, 0), A1 = V(0, 0, 0), Q0 = V(.030, -.028, .006), Q1 = V(.043, -.058, .032), Q2 = V(.024, -.084, .0535);
const boot = (x, y, z) => { y += SHN; const d = smin(smin(cone(x, y, z, B0, B1, .064, .050), cone(x, y, z, B2, B3, .040, .037), .03), cone(x, y, z, B3, B4, .037, .029), .02); return smax(smax(d - .0025 * bell(y - .098, .006), y - .108, .006), -.052 - y, .008); }, B0 = V(0, .16, -.004), B1 = V(0, .01, -.001), B2 = V(0, -.022, -.030), B3 = V(0, -.030, .085), B4 = V(0, -.034, .145);

// ---------- 메시 묶음 ----------
class Pack { // id: 0 피부 1 옷 2 조끼 3 헬멧 4 장갑 5 장화 6 단색 7 렌즈 8 머리카락
  constructor() { this.p = []; this.n = []; this.b = []; this.w = []; this.m = []; this.c = []; this.i = []; }
  add(g, id, skin, par = () => 0, M = null, col = null) {
    const o = this.p.length / 3, v = V(0, 0, 0), C = new THREE.Color(col || '#fff'), r = M && new THREE.Matrix3().setFromMatrix4(M);
    for (let i = 0; i < g.P.length; i += 3) { const k = par(g.P[i], g.P[i + 1], g.P[i + 2]); v.set(g.P[i], g.P[i + 1], g.P[i + 2]); if (M) v.applyMatrix4(M); const s = typeof skin === 'number' ? [skin, 0, 0, 0, 1, 0, 0, 0] : skin(v.x, v.y, v.z); this.p.push(v.x, v.y, v.z); v.set(g.N[i], g.N[i + 1], g.N[i + 2]); if (r) v.applyMatrix3(r).normalize(); this.n.push(v.x, v.y, v.z); this.b.push(s[0], s[1], s[2], s[3]); this.w.push(s[4], s[5], s[6], s[7]); this.m.push(id, k, 1); this.c.push(C.r, C.g, C.b); }
    for (const i of g.I) this.i.push(o + i); return this;
  }
  geo(g, col, b, M, rough = .5) { if (!g.attributes.normal) g.computeVertexNormals(); return this.add({ P: g.attributes.position.array, N: g.attributes.normal.array, I: g.index ? g.index.array : Array.from({ length: g.attributes.position.count }, (_, i) => i) }, 6, b, () => rough, M, col); }
  join(q) { const o = this.p.length / 3; for (const k of ['p', 'n', 'b', 'w', 'm', 'c']) { const a = this[k], s = q[k]; for (let i = 0; i < s.length; i++) a.push(s[i]); } for (const i of q.i) this.i.push(o + i); return this; }
  done() { const g = new THREE.BufferGeometry(), F = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); F('position', this.p, 3); F('normal', this.n, 3); F('aM', this.m, 3); F('aC', this.c, 3); F('aW', this.w, 4); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4)); g.setIndex(this.i); return g; }
}
const skinTo = parts => (x, y, z) => { // 부위별 거리의 소프트맥스 = 관절에서 부드럽게 섞이는 가중치
  const l = parts(Math.abs(x), y, z, x > 0 ? 1 : 0); let m = 9; for (const a of l) m = Math.min(m, a[1]); for (const a of l) a[1] = Math.exp(-(a[1] - m) / .016); l.sort((a, b) => b[1] - a[1]); l.length = Math.min(4, l.length); let s = 0; for (const a of l) s += a[1]; const r = [0, 0, 0, 0, 0, 0, 0, 0]; l.forEach((a, i) => { r[i] = a[0]; r[i + 4] = a[1] / s; }); return r;
};

export function* buildBodies() {
  const out = [], hv = fist(1), hr = fist(-1), hands = [nets(hr, [-.062, -.128, -.068], [.066, .080, .048], .0044), nets(hv, [-.062, -.128, -.048], [.066, .080, .068], .0044)], bt = nets(boot, [-.062, -SHN - .066, -.088], [.062, -SHN + .148, .188], .0080), hm = nets(helmet, [-.112, .055, -.146], [.112, .305, .146], .0062); yield .2;
  for (const fem of [0, 1]) {
    const s = shape(fem), hd = headShape(fem), P = new Pack(), up = new THREE.Matrix4().makeTranslation(0, NECK, 0);
    const along = (x, y, z) => { x = Math.abs(x); const a = Math.min(s.ua(x, y, z), s.fa(x, y, z)), l = Math.min(s.th(x, y, z), s.sh(x, y, z)), b = Math.min(s.core(x, y, z), s.hips(x, y, z)), T = (A, B) => ((x - A.x) * (B.x - A.x) + (y - A.y) * (B.y - A.y) + (z - A.z) * (B.z - A.z)) / A.distanceToSquared(B); if (a < Math.min(l, b + .02)) { return s.fa(x, y, z) < s.ua(x, y, z) ? 1 + clamp(T(s.E, s.W), 0, 1.2) : clamp(T(s.S, s.E), 0, 1); } if (l < b) return -(s.sh(x, y, z) < s.th(x, y, z) ? 1 + clamp(T(s.K, s.F), 0, 1.2) : clamp(T(s.H, s.K), 0, 1)); return 0; };
    const body = nets(s.suit, [-.50, -.46, -.17], [.50, .595, .66], .0145); yield .3 + fem * .4;
    P.add(body, 1, skinTo((x, y, z, q) => [[0, s.hips(x, y, z)], [1, s.core(x, y, z)], [3 + q * 2, s.ua(x, y, z)], [4 + q * 2, s.fa(x, y, z)], [7 + q * 2, s.th(x, y, z)], [8 + q * 2, s.sh(x, y, z)]]), along);
    P.add(nets(s.vest, [-.25, .045, -.20], [.25, .60, .20], .0095), 2, 1); yield .4 + fem * .4;
    P.add(nets(hd, [-.098, -.060, -.125], [.098, .285, .135], .0050), 0, (x, y, z) => { const k = smooth(NECK + .055, NECK - .03, y); return [2, 1, 0, 0, 1 - k, k, 0, 0]; }, () => 0, up); P.add(hm, 3, 2, () => 0, up); yield .5 + fem * .4;
    for (const q of [0, 1]) { P.add(bt, 5, 8 + q * 2, (x, y) => y + SHN, s.bind[8 + q * 2]); const w = q ? s.W : V(-s.W.x, s.W.y, s.W.z), e = q ? s.E : V(-s.E.x, s.E.y, s.E.z); bone(s.bind[12 + q], w, w.clone().sub(e), V(0, 1, 0)); P.add(hands[q], 4, 12 + q, (x, y) => y, s.bind[12 + q]); }
    // 턱끈: 머리 표면에 붙인다
    const stick = (x, y, z) => { for (let i = 0; i < 5; i++) { const e = .002, d = hd(x, y, z) - .0022, gx = hd(x + e, y, z) - hd(x - e, y, z), gy = hd(x, y + e, z) - hd(x, y - e, z), gz = hd(x, y, z + e) - hd(x, y, z - e), l = hyp(gx, gy, gz) || 1; x -= gx / l * d; y -= gy / l * d; z -= gz / l * d; } return V(x, y, z); };
    const strap = pts => { const c = new THREE.CatmullRomCurve3(pts.map(p => V(...p))), q = []; for (let i = 0; i <= 16; i++) { const p = c.getPoint(i / 16); q.push(stick(p.x, p.y, p.z)); } P.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(q), 26, .0042, 6), '#17191c', 2, up, .7); };
    for (const x of [-1, 1]) { strap([[x * .080, .118, .020], [x * .070, .080, .022], [x * .040, .044, .040], [0, .032, .054]]); strap([[x * .078, .085, -.040], [x * .070, .074, -.012], [x * .066, .072, .022]]); }
    const bk = new THREE.BoxGeometry(.012, .020, .007, 1, 1, 1); bk.rotateY(1.0); const bp = stick(.062, .062, .028); bk.translate(bp.x + .002, bp.y, bp.z + .001); P.geo(bk, '#2b2f34', 2, up, .35);
    // 주변 가림(AO)
    const all = (x, y, z) => { let d = Math.min(s.suit(x, y, z), s.vest(x, y, z)); if (y > NECK - .08) d = Math.min(d, hd(x, y - NECK, z), helmet(x, y - NECK, z)); return d; };
    for (let i = 0, k = 0; i < P.p.length; i += 3) { const b = P.b[k += i ? 4 : 0]; if (b > 11) continue; let o = 0; for (const [h, w] of [[.018, .9], [.045, .7], [.10, .5]]) o += w * clamp(1 - Math.max(0, all(P.p[i] + P.n[i] * h, P.p[i + 1] + P.n[i + 1] * h, P.p[i + 2] + P.n[i + 2] * h)) / h); P.m[i + 2] = clamp(1.06 - o * .52, .12, 1); }
    out.push({ s, P, hd, up }); yield .6 + fem * .4;
  }
  return out;
}

// ---------- 개인 장비 ----------
function shades(P, up, frame) { // 얼굴을 감싸는 스포츠 선글라스
  const nx = 40, ny = 8, p = [], n = [], ix = [], edge = [[], []], pt = (a, v) => { const top = .0185 - .004 * a * a, k = Math.abs(a), bot = -.0215 * smooth(1.32, .75, k) * (1 - .62 * bell(k, .13)) - .002, y = lerp(bot, top, v), b = 1 - .03 * (v - .5) ** 2 * 4; return V(Math.sin(a) * .0800 * b, .1325 + y, .0160 + Math.cos(a) * .0920 * b - y * .10); };
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) { const a = (i / nx * 2 - 1) * 1.28, v = j / ny, q = pt(a, v); p.push(q.x, q.y, q.z); const m = V(Math.sin(a) * 1.05, (v - .5) * .35, Math.cos(a)).normalize(); n.push(m.x, m.y, m.z); if (j === 0) edge[0].push(q); if (j === ny) edge[1].push(q); if (i && j) { const k = i * (ny + 1) + j; ix.push(k - ny - 2, k - 1, k - ny - 1, k - 1, k, k - ny - 1); } }
  P.add({ P: p, N: n, I: ix }, 7, 2, () => 0, up); for (const e of edge) P.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(e), 48, e === edge[1] ? .0024 : .0015, 5), frame, 2, up, .3);
  for (const x of [-1, 1]) P.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(x * .0765, .144, .042), V(x * .0815, .142, .015), V(x * .083, .138, -.03)]), 8, .0030, 5), frame, 2, up, .3);
}
function tail(P, up) { // 묶은 머리
  const c = [[0, .098, -.098, .020], [0, .078, -.126, .022], [.004, .030, -.146, .026], [.006, -.030, -.148, .025], [.004, -.085, -.138, .017], [0, -.125, -.128, .005]].map(a => ({ v: V(a[0], a[1], a[2]), r: a[3] })), f = (x, y, z) => { let d = 9; for (let i = 0; i < c.length - 1; i++) d = smin(d, cone(x * 1.0, y, z, c[i].v, c[i + 1].v, c[i].r, c[i + 1].r), .006); return d - .0018 * Math.sin(Math.atan2(x, z + .14) * 9 + y * 60); };
  P.add(nets(f, [-.05, -.145, -.19], [.05, .13, -.07], .0068), 8, (x, y) => { const k = smooth(NECK - .01, NECK - .12, y) * .5; return [2, 1, 0, 0, 1 - k, k, 0, 0]; }, () => 0, up);
}
function paddle(P, len, blade) {
  const st = '#17191d', cy = (r0, r1, a, b) => { const g = new THREE.CylinderGeometry(r0, r1, b - a, 12); g.translate(0, -(a + b) / 2, 0); return g; }; P.geo(cy(.0155, .0155, .0, len - .38), st, 11, null, .32); P.geo(cy(.0172, .0172, .50, .66), '#2a2d32', 11, null, .75); P.geo(cy(.0170, .0150, len - .47, len - .36), blade, 11, null, .4);
  const t = nets((x, y, z) => { const a = V0t, b = V1t; return smin(cone(x, y, z, a, b, .0165, .0165), cone(x, y, z, C0, C1, .0145, .0170), .022); }, [-.075, -.075, -.03], [.075, .03, .03], .0065); P.add(t, 6, 11, () => .45, null, blade);
  const nv = 22, na = 16, p = [], ix = [], L = .47; for (let i = 0; i <= nv; i++) { const v = i / nv, w = .102 * Math.pow(Math.max(0, smooth(-.04, .42, v)), .8) * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, (v - .72) / .28), 2.6)), .5) + .0145 * (1 - smooth(0, .25, v)) + .001, h = lerp(.0145, .0042, smooth(0, .30, v)); for (let j = 0; j < na; j++) { const a = j / na * 6.28318, c = Math.cos(a), s = Math.sin(a); p.push(c * w, -(len - L) - v * L, s * h + .0075 * Math.exp(-((c * w / .014) ** 2)) * Math.sign(s) * (1 - v) + .034 * v * v - .020 * (c * w / .1) ** 2 * v); if (i) { const k = i * na + j, q = i * na + (j + 1) % na; ix.push(k - na, q - na, k, k, q - na, q); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); P.geo(g, blade, 11, null, .33);
}
const V0t = V(-.045, 0, 0), V1t = V(.045, 0, 0), C0 = V(0, 0, 0), C1 = V(0, -.06, 0);

// ---------- 셰이더 ----------
const HD = `uniform mat4 uB[${BONES}];`, SK = 'mat4 m=uB[int(aB.x+.5)]*aW.x;if(aW.y>.002)m+=uB[int(aB.y+.5)]*aW.y;if(aW.z>.002)m+=uB[int(aB.z+.5)]*aW.z;if(aW.w>.002)m+=uB[int(aB.w+.5)]*aW.w;';
const VS = 'in vec3 aM,aC;in vec4 aB,aW;out vec3 vW,vN,vP,vM,vC,vR;void main(){' + SK + 'vec4 w=m*vec4(position,1.);vW=w.xyz;vR=vW-uCamP;vN=mat3(m)*normal;vP=position;vM=aM;vC=aC;gl_Position=projectionMatrix*viewMatrix*w;}';
const FS = /* glsl */`in vec3 vW,vN,vP,vM,vC,vR;uniform float uVis;uniform vec3 uSkin,uSuit,uAcc,uVest,uHelm,uHair;uniform vec4 uSty;
#define ss smoothstep
vec3 bump(vec3 n,float h){vec3 a=dFdx(vR),b=dFdy(vR),r=cross(b,n),s=cross(n,a);float d=dot(a,r),k=length(cross(a,b));vec3 g=sign(d)*(dFdx(h)*r+dFdy(h)*s);return k<1e-14?n:normalize(n-clamp(g/max(abs(d),k*.6),-1.,1.));}
float seg(vec2 p,vec2 a,vec2 b){p-=a;b-=a;return length(p-b*sat(dot(p,b)/dot(b,b)));}
float ln(float d,float w){float f=fwidth(d)+1e-5;return 1.-ss(w-f,w+f,abs(d));}
float vent(vec2 p){p.x=abs(p.x);return min(min(seg(p,vec2(.026,.020),vec2(.026,.060))-.0085,seg(p,vec2(.030,-.061),vec2(.030,-.009))-.0095),seg(p,vec2(.066,-.036),vec2(.066,.008))-.008);}
void main(){
  int id=int(vM.x+.5);vec3 n=normalize(vN),v=normalize(uCamP-vW),a;float ro=.6,sp=.6,H=0.,sss=0.,ao=vM.z,cl=0.,dist=length(uCamP-vW),nr=1.-ss(14.,34.,dist);
  if(id==1){float s=vM.y;bool arm=s>0.;float cut=arm?s-uSty.x:-s-uSty.y;float f=fwidth(cut)+1e-4;
    if(cut>0.&&s!=0.)id=0;else{a=uSuit;float w=vn(vP*vec3(30.,46.,30.)),w2=vn(vP*vec3(64.,80.,64.));H=(w*.0040+w2*.0005*(1.-ss(3.,7.,dist)))*nr;
      float pn=arm?ss(.0,.02,vP.y-(.455-.10*s)-.0)*0.:0.;a=mix(a,uAcc,arm?ln(s-.40,.055)*step(.0,s):ln(-s-.62,.03));a*=.86+.22*w;float hem=ln(cut+.03,.030);a*=1.-.35*hem;H+=hem*.0012;ro=.46;sp=.85;}}
  if(id==0){a=uSkin;vec3 q=vP-vec3(0.,${NECK.toFixed(2)},0.);bool head=vM.x<.5;float w=vn(vP*70.);a*=.93+.12*w;ro=.44;sp=.75;sss=1.;H=(vn(vP*420.)*.00016)*(1.-ss(3.,9.,dist));
    if(head){float x=abs(q.x),y=q.y,z=q.z,fr=ss(.035,.06,z);
      a=mix(a,a*vec3(1.16,.80,.74),fr*(ss(.030,.0,length(vec2(x-.040,y-.108)))*.55+ss(.018,.0,length(vec2(x,y-.104)))*.5));a*=1.-.16*fr*ss(.020,.004,length(vec2(x-.031,(y-.131)*1.3)));
      float hl=ss(.0,.012,(.062-.55*ss(.09,.19,y)*.02)-z-.030+(y-.14)*.12)*ss(.052,.066,y+z*.35);float st=vn(vec3(q.x*260.,q.y*60.,q.z*260.));a=mix(a,uHair*(.6+.7*st),hl*.96);
      float bd=uSty.z*ss(-.012,.016,z+.02-(y-.05)*.35)*ss(.112,.080,y+x*.12-ss(.03,.06,x)*.030)*ss(.026,.040,y+.2*z*.0+.002)*(1.-.0);bd*=1.-ss(.0135,.010,abs(y-.0752)+max(0.,x-.012)*.7)*fr;a=mix(a,uHair*(.65+.8*vn(q*480.)),bd*(.55+.45*vn(q*300.)));H+=bd*vn(q*480.)*.0009;
      // 눈썹, 눈, 입술
      float bx=x-.031,by=y-(.1495+.0035*(1.-bx*bx*4200.)-.02*max(0.,bx));float br=ss(.0036,.0012,abs(by)+max(0.,-bx-.012)*.0)*ss(.0205,.0150,abs(bx))*fr;a=mix(a,uHair*.8,br*(.72+.28*vn(q*vec3(700.,300.,300.))));
      float ex=(x-.0310)/.0148,e2=1.-ex*ex,ey=y-.1312-.0010*ex;float up=.0064*e2,lo=-.0046*e2,fw=fwidth(y)*.8+.0002;float eye=ss(-fw,fw,up-ey)*ss(-fw,fw,ey-lo)*step(0.,e2)*fr;
      if(eye>.001){float lk=uSty.w*.0;vec2 ir=vec2(q.x-sign(q.x)*.0305-lk,ey-.0004);float r=length(ir);vec3 ec=mix(vec3(.70,.67,.63),vec3(.045,.020,.010)*(1.+2.*ss(.0025,.0052,r)),ss(.0060,.0054,r));ec=mix(ec,vec3(.004),ss(.0029,.0023,r));ec*=.45+.55*ss(0.,.0035,up-ey);a=mix(a,ec,eye);ro=mix(ro,.10,eye);sp=mix(sp,1.6,eye);sss*=1.-eye;ec=vec3(1.);a+=eye*vec3(.55)*ss(.0011,.0006,length(ir-vec2(.0018,.0020)));}
      float ls=ss(.0014,.0004,abs(ey-up)-.0003)*step(-.02,e2)*fr*(1.-ss(1.,1.12,abs(ex)));a=mix(a,vec3(.015,.010,.008),ls*(.75+.2*uSty.w));a*=1.-.35*fr*ln(ey-up-.0032,.0007)*step(0.,e2);
      float my=y-.0757,mx=x/.0245;float lu=.0062*(1.-mx*mx)*(1.-.22*bell_(x,.0035)),ld=-.0074*(1.-mx*mx);float lp=ss(-.0008,.0008,lu-my)*ss(-.0008,.0008,my-ld)*ss(.070,.078,z);a=mix(a,mix(a*vec3(.86,.55,.52),vec3(.42,.085,.075),.18+.32*uSty.w),lp*.85);ro=mix(ro,.34,lp);a*=1.-.72*ss(.0012,.0003,abs(my))*step(x,.0235)*ss(.075,.082,z);
    }else a=mix(a,uHair,.0);
  }else if(id==2){float x=abs(vP.x),y=vP.y,z=vP.z,F=ss(-.004,.004,z);a=uVest;float w=vn(vP*vec3(38.,30.,38.)),wv=sin(vP.x*1900.)*sin(vP.y*1900.);H=w*.0030*nr+wv*.00006*(1.-ss(2.,5.,dist));a*=.90+.16*w;
    float side=1.-ss(.018,.026,abs(z+.002));a=mix(a,vec3(.022,.025,.030),side*step(y,.40));
    float web=max(ln(y-.155,.0105),ln(y-.255,.0105));a=mix(a,vec3(.020,.022,.026),web);H+=web*(.0014+.0003*sin(y*2600.));
    float bk=F*web*step(x,.026);if(bk>.5){a=vec3(.055,.06,.066);ro=.3;H+=.002;}
    float zp=F*ln(x,.0040)*step(.07,y)*(1.-web);a=mix(a,vec3(.03),zp);H-=zp*.0012;
    vec2 pk=abs(vec2(x-.076,y-.318))-vec2(.0365,.0315);float pd=max(pk.x,pk.y);float stc=F*ln(pd,.0011);a=mix(a,uAcc,F*step(pd,0.)*.0+stc*.7);a=mix(a,vec3(.03),F*ln(y-.340,.0022)*step(pd,0.));
    float rf=ln(x-.100,.0115)*step(.405,y)+(1.-F)*ln(y-.335,.013)*step(x,.105);rf=sat(rf);a=mix(a,vec3(.62,.64,.63),rf*.92);ro=mix(.58,.30,rf);
    float hm=ss(.0062,.0,y-.078);a*=1.-.5*hm;sp=.65;
  }else if(id==3){vec3 q=vP-vec3(0.,${NECK.toFixed(2)},0.);a=uHelm;float dv=vent(q.xz),vt=ss(.0012,-.0012,dv)*ss(.205,.214,q.y);
    float stp=ln(abs(q.x)-.0125,.0028)*ss(.17,.18,q.y)*(1.-ss(.118,.122,q.z));a=mix(a,uAcc,stp*.9);float in_=ss(.935,.915,length((q-vec3(0.,.172,-.014))/vec3(.0985,.118,.120)))*step(q.z,.10);a=mix(a,vec3(.012),max(vt,in_));float rim=ss(.088,.083,q.y)*step(q.z,.02);a=mix(a,vec3(.02),rim);
    ro=mix(.24,.8,max(vt,in_));sp=1.5*(1.-max(vt,in_)*.8);cl=.55*(1.-max(vt,in_))*(1.-rim);H=vn(q*36.)*.0002;
  }else if(id==4){a=mix(vec3(.026,.029,.034),uAcc*.8,ss(.022,.028,vM.y)*ss(.046,.040,vM.y));H=(vn(vP*160.)*.0012)*nr;ro=.55;sp=.7;ao=mix(.55,1.,ss(-.13,-.02,vM.y));
  }else if(id==5){float y=vM.y;a=mix(vec3(.030,.033,.038),uAcc*.7,ln(y-.092,.009));float so=ss(-.036,-.040,y);a=mix(a,vec3(.075,.07,.065),so);H=vn(vP*vec3(60.))*.0016*nr*(1.-so);ro=.55;
  }else if(id==7){a=vec3(.008,.009,.012);ro=.06;sp=1.6;cl=1.;}
  else if(id==8){float s=vn(vec3(atan(vP.x,vP.z+.14)*14.,vP.y*7.,1.));a=uHair*(.55+.9*s);H=s*.003;ro=.38;sp=.9;}
  else if(id==6){a=vC;ro=vM.y;sp=1.1-ro*.6;}
  if(id==7&&!gl_FrontFacing)n=-n;n=bump(n,H);float sh=shadow(vW,normalize(vN),gl_FragCoord.xy);float vis=uVis*ao;vec3 c=lit(a,n,v,ro,sp,vis,sh);
  float nl=dot(n,uSun);c+=sss*a*uSunC*sh*(sat((nl+.32)/1.32)-sat(nl))*vec3(.42,.10,.05);c+=sss*a*vec3(.10,.03,.015)*ambient(-n,vis);
  if(cl>0.){vec3 r=reflect(-v,n);float fr=.045+.95*pow(1.-sat(dot(n,v)),5.);vec3 e=r.y>0.?sky(r,id==7?1.5:3.5):vec3(.06,.12,.12)*(uAmbU+uSunC*.15);if(id==7)fr=max(fr,.16);c+=min(e,vec3(6.))*fr*cl*mix(.35,1.,uVis)*ao;}
  float rim=pow(1.-sat(dot(n,v)),3.);c+=a*uSunC*sh*rim*.35*pow(sat(dot(-v,uSun)*.5+.5),2.);O=vec4(fog(c,vW),0.);}`.replace(/bell_\(x,\.0035\)/, 'exp(-x*x/.0000123)');

const col = h => { const c = new THREE.Color(h); return { value: new THREE.Vector3(c.r, c.g, c.b) }; };
export function makePerson(b, o, vis, len) { // o: 색과 개성
  const P = new Pack().join(b.P); if (o.shades) shades(P, b.up, o.shades); if (o.tail) tail(P, b.up); paddle(P, len, o.blade);
  const bones = Array.from({ length: BONES }, () => new THREE.Matrix4()), inv = b.s.bind.map(m => m.clone().invert()), uni = { uB: { value: bones }, uVis: vis, uSkin: col(o.skin), uSuit: col(o.suit), uAcc: col(o.acc), uVest: col(o.vest), uHelm: col(o.helm), uHair: col(o.hair), uSty: { value: new THREE.Vector4(o.sleeve, o.leg, o.beard || 0, b.s.fem) } };
  const me = new THREE.Mesh(P.done(), mat({ head: HD, vs: VS, fs: FS, uniforms: uni, side: THREE.DoubleSide })); me.frustumCulled = false; me.userData.sm = mat({ head: HD, vs: 'in vec4 aB,aW;void main(){' + SK + 'gl_Position=projectionMatrix*viewMatrix*m*vec4(position,1.);}', fs: 'void main(){O=vec4(1.);}', uniforms: uni, side: THREE.DoubleSide });
  return { me, bones, inv, sx: b.s.sx };
}
