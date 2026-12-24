// 고무보트와 승무원의 움직임. 승무원 모델은 people.js, 여기서는 2본 IK 로 노를 쥐고 젓는 자세를 만든다.
import * as THREE from 'three';
import { RAFT } from './game.js';
import { clamp, lerp, smooth, damp } from './util.js';
import { mat } from './gfx.js';
import { UA, FA, TH, SHN, NECK, GRIP, GRIPZ, bone, ik, buildBodies, makePerson } from './people.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), M4 = THREE.Matrix4;
class B { // 정점 병합기 (색, 재질, 뼈 번호 포함)
  constructor() { this.p = []; this.n = []; this.c = []; this.m = []; this.i = []; }
  add(g, col, bone = 0, rough = .6, tint = 0) { g.computeVertexNormals(); const b = this.p.length / 3, P = g.attributes.position, N = g.attributes.normal, C = new THREE.Color(col); for (let i = 0; i < P.count; i++) { this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i)); this.c.push(C.r, C.g, C.b); this.m.push(bone, rough, tint); } const I = g.index; if (I) for (let i = 0; i < I.count; i++) this.i.push(b + I.getX(i)); else for (let i = 0; i < P.count; i++) this.i.push(b + i); return this; }
  done() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aM', new THREE.Float32BufferAttribute(this.m, 3)); g.setIndex(this.i); return g; }
}
const ell = (x, y, z, a, b, c, s = 18) => { const g = new THREE.SphereGeometry(1, s, Math.round(s * .7)); g.scale(a, b, c); g.translate(x, y, z); return g; };
function pillow(w, h, d, e = 4) { const g = new THREE.SphereGeometry(1, 22, 16), p = g.attributes.position, f = t => Math.sign(t) * Math.abs(t) ** (2 / e); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), q = (Math.abs(x) ** e + Math.abs(y) ** e + Math.abs(z) ** e) ** (-1 / e); p.setXYZ(i, x * q * w / 2, y * q * h / 2, z * q * d / 2); } return g; }

const HEAD_P = 'in vec3 aC,aM;out vec3 vW,vN,vC;out vec2 vM;';
const FS_P = `in vec3 vW,vN,vC;in vec2 vM;uniform float uVis;void main(){vec3 n=normalize(vN),v=normalize(uCamP-vW);if(!gl_FrontFacing)n=-n;float sh=shadow(vW,n,gl_FragCoord.xy);vec3 c=lit(vC,n,v,vM.x,1.1-vM.x*.6,uVis,sh);float rim=pow(1.-sat(dot(n,v)),3.);c+=vC*uSunC*sh*rim*.35*pow(sat(dot(-v,uSun)*.5+.5),2.);O=vec4(fog(c,vW),0.);}`;

const CAST = [ // 앞왼, 앞오른, 뒤왼, 뒤오른, 가이드
  { fem: 0, skin: '#d09a78', suit: '#1b2530', acc: '#e8e2d2', vest: '#f0ab08', helm: '#ece8de', hair: '#2a1a10', sleeve: 1.93, leg: 2.2, shades: '#15171a', blade: '#f4efe2' },
  { fem: 0, skin: '#7d4d31', suit: '#22303c', acc: '#f0641c', vest: '#0f94a8', helm: '#ee5f16', hair: '#0d0907', sleeve: .74, leg: 2.2, beard: .9, blade: '#f7c52b' },
  { fem: 1, skin: '#e2ae8c', suit: '#18222e', acc: '#2b7fd0', vest: '#c4d420', helm: '#1c50a8', hair: '#4a2814', sleeve: 1.93, leg: 2.2, shades: '#e8e4da', tail: 1, blade: '#f4efe2' },
  { fem: 1, skin: '#c98e68', suit: '#2a2433', acc: '#f3c93a', vest: '#ec4f2c', helm: '#f0c428', hair: '#17100c', sleeve: .70, leg: 2.2, tail: 1, blade: '#f7c52b' },
  { fem: 0, skin: '#bd8259', suit: '#26313c', acc: '#e63a22', vest: '#24507c', helm: '#d8301a', hair: '#3a2415', sleeve: .66, leg: 1.12, beard: .75, shades: '#d8301a', blade: '#f4efe2' },
];
export class RaftView {
  constructor() {
    this.root = new THREE.Group(); this.vis = { value: .8 }; this.flex = { value: new THREE.Vector3() };
    this.root.matrixAutoUpdate = false; this.buildRaft(); this.crew = [];
    this.ph = 0; this.k = { drive: 0, crouch: 0, air: 0, steer: 0, back: 0 };
  }
  buildRaft() {
    const { L, W, R } = RAFT, hw = W / 2 - R, hl = L / 2 - R, n = 128, m = 22, pos = [], nor = [], uv = [], ix = [], path = [];
    const rc = .72, per = [];
    for (let i = 0; i < n; i++) { const a = i / n * 6.28318, e = 3.6, c = Math.cos(a), s = Math.sin(a), q = (Math.abs(c) ** e + Math.abs(s) ** e) ** (-1 / e), z = c * q * hl, x = s * q * hw * (1 - .10 * smooth(.55, 1, Math.abs(c * q))); path.push(V(x, .40 * smooth(.45, 1, Math.abs(z) / hl) ** 1.6, z)); }
    let len = 0; const acc = [0]; for (let i = 0; i < n; i++) { len += path[i].distanceTo(path[(i + 1) % n]); acc.push(len); }
    for (let i = 0; i <= n; i++) { const p = path[i % n], T = path[(i + 1) % n].clone().sub(path[(i + n - 1) % n]).normalize(), out = V(p.x, 0, p.z * .55).addScaledVector(T, 0).normalize(), nn = out.sub(T.clone().multiplyScalar(out.dot(T))).normalize(), b = T.clone().cross(nn).normalize(); if (b.y < 0) b.negate(); for (let j = 0; j <= m; j++) { const a = j / m * 6.28318, rr = R * (1 + .012 * Math.cos(i / n * 6.283 * 8)); v1.copy(nn).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a)); pos.push(p.x + v1.x * rr, p.y + v1.y * rr, p.z + v1.z * rr); nor.push(v1.x, v1.y, v1.z); uv.push(acc[i] / len, j / m); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j; ix.push(a, a + 1, a + m + 1, a + m + 1, a + 1, a + m + 2); }
    const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#e2401b'; g.fillRect(0, 0, 2048, 256); // v: 0=바깥, .25=위, .5=안쪽, .75=아래
    g.fillStyle = '#23262b'; g.fillRect(0, 256 * .60, 2048, 256 * .27); g.fillStyle = '#f7c52b'; g.fillRect(0, 256 * .135, 2048, 7); g.fillRect(0, 256 * .355, 2048, 5);
    g.fillStyle = 'rgba(0,0,0,.16)'; for (let i = 0; i < 16; i++) g.fillRect(i * 128 + 60, 0, 5, 256); g.fillStyle = 'rgba(255,255,255,.10)'; for (let i = 0; i < 16; i++) g.fillRect(i * 128 + 66, 0, 2, 256);
    g.fillStyle = '#fff4dc'; g.font = '400 46px "Black Han Sans",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const [u, f] of [[.25, 1], [.75, 1]]) { g.save(); g.translate(2048 * u, 16); g.scale(f, -1); g.fillText('RAFT RUSH', 0, 0); g.translate(0, -256); g.fillText('RAFT RUSH', 0, 0); g.restore(); }
    const t = this.tex = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.flipY = false; this.canvas = c;
    const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); gg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); gg.setIndex(ix);
    const BEND = 'uniform vec3 uFlex;vec3 bend(vec3 p){p.y+=uFlex.x*p.z*p.z*.16+uFlex.y*p.x*p.z*.22;return p;}', uni = { uVis: this.vis, uFlex: this.flex, tR: { value: t } };
    const tube = new THREE.Mesh(gg, mat({ side: THREE.DoubleSide, uniforms: uni, head: BEND, vs: 'out vec3 vW,vN;out vec2 vUv;void main(){vec4 w=modelMatrix*vec4(bend(position),1.);vW=w.xyz;vN=mat3(modelMatrix)*normal;vUv=uv;gl_Position=projectionMatrix*viewMatrix*w;}', fs: `in vec3 vW,vN;in vec2 vUv;uniform float uVis;uniform sampler2D tR;void main(){vec3 n=normalize(vN),v=normalize(uCamP-vW);if(dot(n,v)<-.2&&!gl_FrontFacing)n=-n;vec3 a=texture(tR,vUv).rgb;float w=vn(vW*3.)*.5+vn(vW*11.)*.5;float sh=shadow(vW,n,gl_FragCoord.xy);vec3 c=lit(a*mix(.8,1.,w),n,v,mix(.22,.42,w),1.5,uVis,sh);O=vec4(fog(c,vW),0.);}` }));
    const sv = `${''}void main(){gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(bend(position),1.);}`; tube.userData.sm = mat({ head: BEND, vs: sv, fs: 'void main(){O=vec4(1.);}', side: THREE.DoubleSide, uniforms: uni });
    const b = new B(), tubeX = (z, r) => { const q = new THREE.CapsuleGeometry(r, W - R * 2 - .1, 6, 20); q.rotateZ(Math.PI / 2); q.translate(0, .06, z); return q; };
    b.add(tubeX(1.0, .235), '#c93616', 0, .35).add(tubeX(-.25, .235), '#c93616', 0, .35).add(tubeX(-1.35, .22), '#c93616', 0, .35);
    const fl = new THREE.BoxGeometry(W - R * 2.2, .16, L - R * 2.2, 26, 1, 20), fp = fl.attributes.position; for (let i = 0; i < fp.count; i++) { const z = fp.getZ(i); fp.setY(i, fp.getY(i) - .16 + .05 * Math.abs(Math.sin(fp.getX(i) * 11)) * (fp.getY(i) > 0 ? 1 : 0) + .40 * smooth(.5, 1.1, Math.abs(z) / hl) ** 1.6); } b.add(fl, '#3c4148', 0, .5);
    const line = []; for (let i = 0; i <= n; i++) { const p = path[i % n], o = V(p.x, 0, p.z * .55).normalize(), k = Math.abs(Math.sin(i / n * Math.PI * 14)); line.push(V(p.x + o.x * R * 1.03, p.y + .02 - .10 * k + .06, p.z + o.z * R * 1.03)); }
    b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line, true), 260, .016, 5, true), '#f3ead2', 0, .7);
    for (let i = 0; i < 14; i++) { const p = line[Math.round(i / 14 * n)]; b.add(ell(p.x, p.y, p.z, .055, .055, .055, 8), '#1d2024', 0, .4); }
    for (const z of [.35, -.8]) { const q = pillow(.42, .26, .62, 5); q.translate(0, .12, z); b.add(q, z > 0 ? '#1f7f8e' : '#e0a92c', 0, .55); } // 방수 가방
    const det = new THREE.Mesh(b.done(), mat({ side: THREE.DoubleSide, uniforms: uni, head: BEND, vs: HEAD_P + 'void main(){vec4 w=modelMatrix*vec4(bend(position),1.);vW=w.xyz;vN=mat3(modelMatrix)*normal;vC=aC;vM=aM.yz;gl_Position=projectionMatrix*viewMatrix*w;}', fs: FS_P })); det.userData.sm = tube.userData.sm;
    for (const m of [tube, det]) { m.frustumCulled = false; m.matrixAutoUpdate = false; this.root.add(m); } this.parts = [tube, det];
  }
  *build() { // 몸을 조각하는 동안 진행률을 돌려준다
    let r; const g = buildBodies(); while (!(r = g.next()).done) yield r.value; this.crew = CAST.map((o, i) => { const guide = i === 4, side = guide ? 1 : i % 2 ? -1 : 1, pl = guide ? 2.05 : 1.52; return { i, ...makePerson(r.value[o.fem], o, this.vis, pl), side, guide, pl, seat: guide ? V(0, .66, -1.90) : V(side * .90, .44, i < 2 ? 1.18 : -.14), root: new M4(), blade: V(0, 0, 0), wet: 0 }; });
  }
  // 손이 막대를 쥐는 자세. axis: 엄지 방향, pal: 손바닥 방향 부호. 아래팔이 뻗은 방향에 맞춰 손목을 꺾지 않는다
  grab(B, q, sh, grip, axis, pole) {
    const x = q ? 1 : -1; let f = grip.clone().sub(sh), W, r; for (let i = 0; i < 3; i++) { f.addScaledVector(axis, -f.dot(axis)).normalize(); const n = q ? f.clone().cross(axis) : axis.clone().cross(f); W = grip.clone().addScaledVector(f, -GRIP).addScaledVector(n, -GRIPZ); r = ik(sh, W, UA, FA, pole); if (i < 2) f = r[1].clone().sub(r[0]); }
    this.arm(B, q, sh, r); bone(B[12 + q], r[1], f, axis);
  }
  arm(B, q, sh, r) { bone(B[3 + q * 2], sh, r[0].clone().sub(sh), r[2]); bone(B[4 + q * 2], r[0], r[1].clone().sub(r[0]), r[2]); }

  update(g, dt, time) {
    const k = this.k, I = g.input, run = g.state !== 'done'; k.drive = damp(k.drive, g.wipe > 0 || g.air ? 0 : I.drive > 0 || g.boosting ? 1 : 0, 6, dt); k.back = damp(k.back, I.drive < 0 ? 1 : 0, 6, dt); k.crouch = damp(k.crouch, g.charge, 14, dt); k.air = damp(k.air, g.air && g.airT > .3 ? 1 : 0, 7, dt); k.steer = damp(k.steer, I.steer, 7, dt); k.hit = damp(k.hit || 0, g.impact, 9, dt); k.win = damp(k.win || 0, run ? 0 : 1, 2, dt);
    this.ph += dt * (3.6 + 2.6 * k.drive + 3.4 * g.boostK) * (k.back > .5 ? -1 : 1);
    this.root.matrix.compose(g.p, g.q, v1.set(1, 1, 1)); this.root.updateMatrixWorld(true); const RM = this.root.matrix;
    const act = Math.max(k.drive, k.back, Math.abs(k.steer) * .8);
    for (const c of this.crew) {
      const on = c.guide || g.crew[c.i], sw = !on && g.swimmers.find(w => w.i === c.i); c.me.visible = !!(on || sw); if (!c.me.visible) continue; c.on = on;
      const s = c.side, B0 = c.bones, ph = this.ph + (c.guide ? 0 : (c.i > 1 ? .25 : 0) + (s > 0 ? .1 : 0)), cs = Math.cos(ph), sn = Math.sin(ph), pull = sn > 0 ? 1 : 0;
      let work = act; if (!c.guide && Math.abs(k.steer) > .3) work = Math.max(k.drive * .5, k.steer * s < 0 ? .15 : 1); // 도는 바깥쪽이 더 세게 젓는다
      const root = c.root, pel = c.seat.clone(); let pitch = .10 + .30 * cs * work + .42 * k.crouch - .16 * k.air + .25 * k.hit, roll = -s * (.06 + .15 * work * pull) - k.steer * .14, yaw = s * .34 * cs * work, top, bld;
      pel.y += -.04 * k.crouch + .05 * k.air + .012 * Math.sin(time * 7 + c.i * 2) * clamp(g.speed / 20);
      if (c.guide) { pitch = .10 + .15 * k.crouch - .1 * k.air; roll = -k.steer * .2; yaw = .18 - k.steer * .2; top = V(.10 + k.steer * .16, 1.13 + .02 * Math.sin(time * 2.2), -1.50); bld = V(-.46 + k.steer * .75, -.30 + .5 * k.air, -3.20); }
      else {
        const z0 = c.seat.z, T1 = V(s * (1.05 + .04 * sn), 1.03 - .11 * pull * sn, z0 + .42 + .17 * cs), B1 = V(s * 1.58, sn > 0 ? -.36 - .10 * sn : -.14 - .50 * sn, z0 + .30 + .74 * cs), T0 = V(s * .60, .86, z0 + .34), Bq = V(s * 1.72, .44, z0 + .66), Ta = V(s * .62, 1.44 + .1 * Math.sin(time * 9 + c.i), z0 + .20), Ba = V(s * 1.45, 1.92, z0 + .42);
        top = T0.lerp(T1, work); bld = Bq.lerp(B1, work); top.lerp(V(s * .64, .80, z0 + .44), k.crouch * .8); bld.lerp(V(s * 1.6, .24, z0 + .95), k.crouch * .8); const cel = Math.max(k.air * (c.i % 3 === 0 ? .9 : .25), k.win * (.6 + .4 * Math.sin(time * 6 + c.i * 1.7))); top.lerp(Ta, cel); bld.lerp(Ba, cel);
      }
      if (sw) { root.makeRotationY(time * .8 + c.i); root.setPosition(sw.x, sw.y - .55, sw.z); pel.set(0, 0, 0); pitch = -.25; roll = .15 * Math.sin(time * 3); yaw = 0; top = V(s * .30, .62 + .05 * Math.sin(time * 3), .34); bld = V(s * -.9, .50, .62); } else root.copy(RM);
      const rot = (p, y, r) => new M4().makeRotationFromEuler(new THREE.Euler(p, y, r, 'YXZ')), tor = rot(pitch, yaw, roll).setPosition(pel); B0[0].copy(rot(pitch * .25, yaw * .3, roll * .3)).setPosition(pel); B0[1].copy(tor);
      B0[2].copy(rot(.02 + pitch * .22 - .15 * k.air, -k.steer * .45 + yaw * .25 + (c.guide ? 0 : -s * .10) + .13 * Math.sin(time * .7 + c.i * 2), roll * .35)).setPosition(V(0, NECK, 0).applyMatrix4(tor));
      const dir = bld.clone().sub(top).normalize(), low = top.clone().addScaledVector(dir, .58); bone(B0[11], top, dir, V(1, 0, 0)); c.blade.copy(top).addScaledVector(dir, c.pl - .15).applyMatrix4(root); const tee = V(0, 0, 0).setFromMatrixColumn(B0[11], 0), inner = c.guide ? 1 : -s;
      for (const q of [0, 1]) {
        const x = q ? 1 : -1, sh = V(x * c.sx, .455, -.005).applyMatrix4(tor), pole = V(x * .75, -.75, -.40).transformDirection(tor);
        if (x === inner) { const f = top.clone().sub(sh), n = q ? f.clone().cross(tee) : tee.clone().cross(f); this.grab(B0, q, sh, top, n.dot(dir) < 0 ? tee.clone().negate() : tee, pole); }
        else if (sw) { const r = ik(sh, V(x * .42, .86 + .10 * Math.sin(time * 6), .20), UA, FA, pole); this.arm(B0, q, sh, r); bone(B0[12 + q], r[1], r[1].clone().sub(r[0]), V(-x, 0, .3)); }
        else this.grab(B0, q, sh, low, dir.clone().negate(), pole);
      }
      for (const q of [0, 1]) { const x = q ? 1 : -1, hp = V(x * .092, .02, 0).applyMatrix4(B0[0]); let ft; if (sw) ft = V(x * .15, -.72 + .08 * Math.sin(time * 6 + q * 3), -.25); else if (c.guide) ft = V(x * .20, .335, -1.31); else ft = V(s * (.50 + .13 * x * s), .03, c.seat.z + (x === s ? .44 : .30)); const r = ik(hp, ft, TH, SHN, V(x * .22, 1, .55)); bone(B0[7 + q * 2], hp, r[0].clone().sub(hp), r[2]); bone(B0[8 + q * 2], r[0], r[1].clone().sub(r[0]), r[2]); }
      B0.forEach((m, j) => m.premultiply(root).multiply(c.inv[j])); c.pull = pull * work;
    }
    this.flex.value.x = damp(this.flex.value.x, clamp(-(g.w.dot(g.right)) * .10 + g.impact * .35 - k.crouch * .15, -.35, .5), 10, dt); this.flex.value.y = damp(this.flex.value.y, clamp(g.w.dot(g.fwd) * .10, -.3, .3), 8, dt);
  }
}
