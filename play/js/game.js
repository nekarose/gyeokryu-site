// 보트 물리 + 게임 규칙. 렌더링을 모르며, 일어난 일은 events 로만 알린다.
import { Vector3, Quaternion } from 'three';
import { clamp, lerp, smooth, damp } from './util.js';
import { FINISH, DROPS, SECTIONS } from './river.js';

const G = 9.81, L = 4.9, W = 2.5;
export const RAFT = { L, W, R: 0.34 };
const PTS = [];
for (const z of [-1, -.5, 0, .5, 1]) for (const x of [-1, 1]) PTS.push(new Vector3(x * W / 2 * (Math.abs(z) > .9 ? .72 : 1), Math.abs(z) > .9 ? .26 : 0, z * L / 2 * .94));
PTS.push(new Vector3(0, .3, L / 2), new Vector3(0, .3, -L / 2));
const UP = new Vector3(0, 1, 0), INV_I = new Vector3(1 / 2.1, 1 / 2.4, 1 / 1.15);
const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), F = new Vector3(), Tq = new Vector3(), r = new Vector3(), qi = new Quaternion(), dq = new Quaternion();

export class Game {
  constructor(river) {
    this.river = river; this.T = 0;
    this.p = new Vector3(); this.v = new Vector3(); this.q = new Quaternion(); this.w = new Vector3();
    this.fwd = new Vector3(); this.right = new Vector3(); this.up = new Vector3();
    this.input = { steer: 0, drive: 0, jump: false, boost: false };
    for (const o of river.rocks) { const w = river.pos(o.s, o.t, {}); o.x = w.x; o.z = w.z; o.y = river.elevAt(o.s); }
    this.rocks = [...river.rocks].sort((p, q) => p.s - q.s);
    for (const g of river.gates) { const w = river.pos(g.s, g.t, {}); g.x = w.x; g.z = w.z; g.y = river.elevAt(g.s); }
    this.reset();
  }

  reset() {
    this.events = []; this.state = 'ready'; this.time = 0; this.score = 0; this.combo = 0; this.comboT = 0; this.bestCombo = 0;
    this.flow = 0.35; this.crew = [true, true, true, true]; this.swimmers = []; this.lost = 0; this.rescued = 0;
    this.air = 0; this.airT = 0; this.maxAir = 0; this.totalAir = 0; this.topSpeed = 0; this.charge = 0; this.prevJump = false; this.jumpCd = 0;
    this.rot = new Vector3(); this.wipe = 0; this.stuck = 0; this.section = -1; this.gateI = 0; this.gatesHit = 0; this.nearMiss = 0; this.perfect = 0; this.tricks = 0;
    this.boosting = false; this.boostK = 0; this.contact = 1; this.dropI = 0; this.hitCd = 0; this.lean = 0; this.impact = 0; this.landBoost = 0; this.wipes = 0;
    for (const o of this.rocks) o.near = false;
    for (const g of this.river.gates) g.done = 0;
    this.place(14, 0, 0);
  }
  emit(type, d = {}) { this.events.push({ type, ...d }); }

  place(s, t, speed = null) {
    const R = this.river, w = R.pos(s, t, {});
    this.s = s; this.t = t;
    this.p.set(w.x, R.height(s, t, this.T) + .2, w.z);
    const tx = R.at(R.tx, s), tz = R.at(R.tz, s), u = speed ?? R.sample(R.U, s, t);
    this.v.set(tx * u, 0, tz * u); this.w.set(0, 0, 0);
    this.q.setFromAxisAngle(UP, Math.atan2(tx, tz));
    this.axes();
  }
  axes() { this.fwd.set(0, 0, 1).applyQuaternion(this.q); this.up.set(0, 1, 0).applyQuaternion(this.q); this.right.set(-1, 0, 0).applyQuaternion(this.q); }

  start() { if (this.state === 'ready') { this.state = 'run'; this.emit('start'); } }
  get crewCount() { return this.crew.filter(Boolean).length; }
  get speed() { return Math.hypot(this.v.x, this.v.z); }

  add(points, label, big = false) {
    if (this.state !== 'run') return;
    this.combo++; this.comboT = 5; this.bestCombo = Math.max(this.bestCombo, this.combo);
    const m = Math.min(8, 1 + Math.floor((this.combo - 1) / 2) * .5), got = Math.round(points * m / 10) * 10;
    this.score += got; this.flow = clamp(this.flow + points / 2600);
    this.emit('score', { label, points: got, mult: m, big });
  }

  update(dt) { // 가변 dt -> 고정 스텝
    this.acc = Math.min((this.acc || 0) + dt, .1);
    const h = 1 / 120;
    while (this.acc >= h) { this.step(h); this.acc -= h; }
  }

  step(h) {
    const R = this.river, I = this.input;
    this.T += h;
    if (this.state === 'run') this.time += h;
    const loc = R.locate(this.p.x, this.p.z, this.s); this.s = loc.s; this.t = loc.t;
    const tx = R.at(R.tx, this.s), tz = R.at(R.tz, this.s), nx = -tz, nz = tx; // n: 오른쪽
    this.axes();
    const live = this.state === 'run' && this.wipe <= 0, steer = live ? I.steer : 0, drive = live ? I.drive : 0;
    const crewK = .55 + .45 * this.crewCount / 4;

    F.set(0, this.air && this.v.y < 0 ? -G * 1.22 : -G, 0); Tq.set(0, 0, 0);
    let wet = 0, surfVy = 0, slopeS = 0;
    n.set(0, 0, 0);
    const wn = this.surfN || (this.surfN = new Vector3()); wn.set(0, 0, 0);
    for (let i = 0; i < PTS.length; i++) {
      r.copy(PTS[i]).applyQuaternion(this.q);
      const px = this.p.x + r.x, py = this.p.y + r.y, pz = this.p.z + r.z;
      const dx = r.x, dz = r.z, ps = this.s + dx * tx + dz * tz, pt = this.t + dx * nx + dz * nz;
      const hh = R.height(ps, pt, this.T), e = .35;
      const gs = clamp((R.height(ps + e, pt, this.T) - R.height(ps - e, pt, this.T)) / (2 * e), -1.1, 1.1);
      const gt = clamp((R.height(ps, pt + e, this.T) - R.height(ps, pt - e, this.T)) / (2 * e), -.9, .9);
      n.set(-gs * tx - gt * nx, 1, -gs * tz - gt * nz).normalize(); wn.add(n);
      const U = R.sample(R.U, ps, pt), V = R.sample(R.V, ps, pt), sub = clamp(hh - (py - .18), 0, 1);
      const wy = clamp(U * gs + V * gt, -9, 9); surfVy += wy / PTS.length; slopeS += gs / PTS.length;
      if (sub <= 0) continue;
      const k = Math.min(1, sub / .16); wet += k;
      // 점의 속도 - 물의 속도
      a.set(this.w.x, this.w.y, this.w.z).cross(r).add(this.v);
      a.x -= U * tx + V * nx; a.z -= U * tz + V * nz; a.y -= wy;
      const vn = a.dot(n);
      const fn = 5.6 * Math.min(sub, .75) - vn * (vn < 0 ? .52 : .16) * k;
      b.copy(n).multiplyScalar(fn);
      // 접선 저항: 옆으로 미끄러질 때 더 크다
      a.addScaledVector(n, -vn);
      const lat = a.dot(this.right); c.copy(this.right).multiplyScalar(lat); a.sub(c);
      const cut = this.wipe > 0 ? .5 : 1;
      b.addScaledVector(a, -.055 * k * cut).addScaledVector(c, -.135 * k * cut);
      F.add(b); Tq.add(c.copy(r).cross(b));
    }
    wn.normalize();
    const con = wet / PTS.length; this.contact = con;
    const grip = clamp(con * 1.8);

    // 노 젓기
    if (live) {
      b.set(this.fwd.x, 0, this.fwd.z).normalize();
      const boost = I.boost && this.flow > .01 && this.wipe <= 0;
      if (boost && !this.boosting) this.emit('boost');
      this.boosting = boost; if (boost) this.flow = Math.max(0, this.flow - h * .24);
      this.boostK = damp(this.boostK, boost ? 1 : 0, 5, h);
      this.landBoost = Math.max(0, this.landBoost - h);
      F.addScaledVector(b, grip * ((drive > 0 ? 3.6 * drive : 2.8 * drive) * crewK + 6.2 * this.boostK + (this.landBoost > 0 ? 6 : 0)));
      c.set(-b.z, 0, b.x); F.addScaledVector(c, grip * steer * 6.4 * crewK); // 게걸음 이동(페리 글라이드)
      Tq.y += -steer * 9.5 * grip * crewK;
      if (Math.abs(steer) < .1) { // 입력이 없으면 물살 방향으로 천천히 정렬
        const fx = tx + nx * .0, fz = tz; const cr = b.x * fz - b.z * fx; Tq.y += -cr * 3.2 * grip;
      }
    } else { this.boosting = false; this.boostK = damp(this.boostK, 0, 5, h); }
    this.lean = damp(this.lean, steer, 6, h);

    // 점프: 누르고 있으면 웅크리고, 파도를 오르는 순간 놓으면 높이 뜬다
    this.jumpCd -= h;
    if (live) {
      if (I.jump && con > .05) this.charge = clamp(this.charge + h / .55);
      if (!I.jump && this.prevJump && con > .02 && this.jumpCd <= 0) {
        const crest = clamp((Math.max(this.v.y, surfVy * .7) - .2) / 2.3), k = this.charge;
        const up = (1.5 + 1.7 * k) + crest * (2.0 + 2.6 * k);
        this.v.y = Math.max(this.v.y, 0) * .8 + up; this.jumpCd = .5; this.charge = 0;
        this.w.multiplyScalar(.4);
        this.emit('jump', { crest, k }); this.jumpTm = this.T; if (crest > .72 && k > .5) this.add(150, '완벽한 타이밍');
      }
      if (!I.jump) this.charge = Math.max(0, this.charge - h * 4);
      this.prevJump = I.jump;
    }

    // 공중
    const gap = this.p.y - R.height(this.s, this.t, this.T);
    this.gap = gap;
    if (con < .02) {
      this.airT += h;
      if (live && this.airT > .08) {
        const trick = I.jump;
        const sp = trick ? 0 : steer;
        a.copy(this.up).multiplyScalar(-sp * 17);
        if (trick) { a.addScaledVector(this.fwd, steer * 26); a.addScaledVector(this.right, -drive * 22); }
        const idle = Math.abs(sp) < .1 && !(trick && (Math.abs(steer) > .1 || Math.abs(drive) > .1));
        if (idle) { // 착지 자세 보조
          c.copy(this.up).cross(wn); const ang = Math.acos(clamp(this.up.dot(wn), -1, 1));
          if (c.lengthSq() < 1e-6) c.copy(this.right); c.normalize();
          const k = smooth(4.5, .5, gap) * 22 + 9;
          a.addScaledVector(c, ang * k).addScaledVector(this.w, -5.2);
          // 가까운 진행 방향(앞/뒤)으로 요 정렬
          b.set(this.v.x, 0, this.v.z).normalize(); const cr = this.fwd.x * b.z - this.fwd.z * b.x, d = this.fwd.x * b.x + this.fwd.z * b.z;
          a.y += -cr * (d < -.5 ? -10 : 10);
        } else a.addScaledVector(this.w, -1.7);
        this.w.addScaledVector(a, h);
        this.rot.y += this.w.dot(this.up) * h; this.rot.x += this.w.dot(this.right) * h; this.rot.z += this.w.dot(this.fwd) * h;
      }
      if (this.airT > .14 && !this.air) { this.air = 1; this.rot.set(0, 0, 0); this.apex = 0; this.jumped = this.T - (this.jumpTm ?? -9) < .9; this.emit('air'); }
      if (this.air) { this.apex = Math.max(this.apex, gap); }
    } else {
      if (this.air) this.land(wn);
      this.airT = 0; this.air = 0;
    }

    // 적분
    const tot = F.length(); if (tot > 62) F.multiplyScalar(62 / tot);
    this.v.addScaledVector(F, h);
    qi.copy(this.q).invert(); Tq.applyQuaternion(qi).multiply(INV_I).applyQuaternion(this.q);
    const tl = Tq.length(); if (tl > 60) Tq.multiplyScalar(60 / tl);
    this.w.addScaledVector(Tq, h);
    if (con > .02) this.w.multiplyScalar(Math.exp(-h * (1.2 + 3.4 * con)));
    if (this.w.length() > 9) this.w.setLength(9);
    if (this.v.length() > 34) this.v.setLength(34);
    if (con > .1 && this.wipe <= 0 && this.up.y < .25) { c.copy(this.up).cross(UP); this.w.addScaledVector(c, 24 * h); } // 물 위에서 뒤집힘 방지 보조

    this.collide(h);
    this.p.addScaledVector(this.v, h);
    dq.set(this.w.x * h / 2, this.w.y * h / 2, this.w.z * h / 2, 0).multiply(this.q);
    this.q.set(this.q.x + dq.x, this.q.y + dq.y, this.q.z + dq.z, this.q.w + dq.w).normalize();
    const floor = R.height(this.s, this.t, this.T) - .8; if (this.p.y < floor) { this.p.y = floor; if (this.v.y < 0) this.v.y *= .3; }
    this.topSpeed = Math.max(this.topSpeed, this.speed); this.impact = Math.max(0, this.impact - h * 2.5); this.hitCd -= h;
    if (this.state === 'run' || this.state === 'done') this.rules(h);
  }

  land(wn) {
    const T = this.airT; const vy = this.v.dot(wn), hit = Math.max(0, -vy);
    this.impact = clamp(hit / 11);
    const upk = this.up.dot(wn), d = (this.fwd.x * this.v.x + this.fwd.z * this.v.z) / Math.max(.1, this.speed);
    this.emit('land', { hit, air: T, up: upk });
    this.w.multiplyScalar(.45);
    if (this.state !== 'run') return;
    this.maxAir = Math.max(this.maxAir, T); this.totalAir += T;
    if (upk < .3) { this.wipeout('flip'); return; }
    const deg = 180 / Math.PI, y = Math.abs(this.rot.y) * deg, p = this.rot.x * deg, ro = Math.abs(this.rot.z) * deg;
    const names = []; let pts = 0;
    const ny = Math.floor((y + 45) / 180) * 180, np = Math.floor((Math.abs(p) + 70) / 360), nr = Math.floor((ro + 70) / 360);
    if (np) { names.push((np > 1 ? '더블 ' : '') + (p < 0 ? '앞돌기' : '뒤돌기')); pts += 900 * np * np; }
    if (nr) { names.push((nr > 1 ? '더블 ' : '') + '옆돌기'); pts += 800 * nr * nr; }
    if (ny >= 180) { names.push(ny + '도 회전'); pts += ny * 1.7; }
    if (names.length) { this.tricks++; this.add(pts, names.join(' + '), true); }
    const act = this.jumped || names.length; if (T > 1) this.add(T * (act ? 220 : 90), `체공 ${T.toFixed(1)}초`, T > 1.8);
    if (upk > .9 && Math.abs(d) > .86 && T > .5) { this.perfect++; this.landBoost = .9; if (act || T > 1.2) { this.add(act ? 220 : 60, '깔끔한 착지'); this.emit('perfect'); } }
    else if (hit > 13 && upk < .75) this.eject();
  }

  collide(h) {
    const R = this.river, hit = (px, pz, py, nx, ny, nz, depth, e, mu, soft) => {
      this.p.x += nx * depth * .6; this.p.y += ny * depth * .6; this.p.z += nz * depth * .6;
      r.set(px - this.p.x, py - this.p.y, pz - this.p.z); n.set(nx, ny, nz);
      a.copy(this.w).cross(r).add(this.v); const vn = a.dot(n); if (vn >= 0) return 0;
      b.copy(r).cross(n); qi.copy(this.q).invert(); c.copy(b).applyQuaternion(qi).multiply(INV_I).applyQuaternion(this.q);
      const j = -(1 + e) * vn / (1 + c.dot(b));
      this.v.addScaledVector(n, j); this.w.addScaledVector(c, j * .8);
      a.addScaledVector(n, -vn); const l = a.length(); if (l > .01) this.v.addScaledVector(a, -Math.min(mu * j, l) / l);
      return -vn;
    };
    let worst = 0, wx = 0, wy = 0, wz = 0;
    for (const o of this.rocks) {
      if (o.s < this.s - 14) continue; if (o.s > this.s + 14) break;
      const dx = this.p.x - o.x, dz = this.p.z - o.z, D = Math.hypot(dx, dz);
      if (D > o.r + 3.4) { if (o.near && this.s > o.s + o.r && !o.hit && this.wipe <= 0) { o.near = false; this.nearMiss++; this.add(120, '아슬아슬'); this.emit('near'); } continue; }
      if (D < o.r + 2.1 && this.speed > 7 && !o.done) { o.near = true; o.done = true; o.hit = false; }
      const yc = o.y - o.r * .35, ry = o.top + o.r * .35;
      for (let i = 0; i < PTS.length; i++) {
        r.copy(PTS[i]).applyQuaternion(this.q); const px = this.p.x + r.x, py = this.p.y + r.y, pz = this.p.z + r.z;
        const ex = px - o.x, ez = pz - o.z, ey = o.kind ? Math.max(0, py - (o.y + o.top - 1)) : Math.max(0, py - yc), rr = o.r + .22, q2 = (ex * ex + ez * ez) / (rr * rr) + (ey * ey) / ((ry + .2) ** 2);
        if (q2 >= 1) continue;
        const q = Math.sqrt(q2); let nx = ex / (rr * rr), ny = ey / ((ry + .2) ** 2), nz = ez / (rr * rr); const nl = Math.hypot(nx, ny, nz) || 1;
        const v = hit(px, pz, py, nx / nl, ny / nl, nz / nl, (1 - q) * rr * .5, .38, .12);
        if (v > worst) { worst = v; wx = px; wy = py; wz = pz; } if (v > 1) o.hit = true, o.near = false;
      }
    }
    // 강변
    const hw = R.at(R.hw, this.s);
    if (Math.abs(this.t) > hw - 3.4) {
      const tx = R.at(R.tx, this.s), tz = R.at(R.tz, this.s), nx = -tz, nz = tx;
      for (let i = 0; i < PTS.length; i++) {
        r.copy(PTS[i]).applyQuaternion(this.q); const t = this.t + r.x * nx + r.z * nz, k = Math.sign(t), lim = R.at(R.hw, this.s + r.x * tx + r.z * tz) - .35;
        if (Math.abs(t) > lim) { const v = hit(this.p.x + r.x, this.p.z + r.z, this.p.y + r.y, -k * nx, .0, -k * nz, Math.min(.5, Math.abs(t) - lim), .3, .10); if (v > worst) { worst = v; wx = this.p.x + r.x; wy = this.p.y + r.y; wz = this.p.z + r.z; } }
      }
    }
    if (worst > 1.6 && this.hitCd <= 0) {
      this.hitCd = .3; this.impact = Math.max(this.impact, clamp(worst / 12)); this.emit('hit', { v: worst, x: wx, y: wy, z: wz });
      if (this.state === 'run' && this.wipe <= 0) { if (worst > 11) this.eject(); if (worst > 5.5) this.breakCombo(); }
    }
  }
  breakCombo() { if (this.combo > 1) this.emit('comboLost'); this.combo = 0; this.comboT = 0; }

  eject() {
    const alive = this.crew.map((v, i) => v ? i : -1).filter(i => i >= 0); if (!alive.length) return;
    const i = alive[(this.T * 997 | 0) % alive.length]; this.crew[i] = false; this.lost++;
    const side = i % 2 ? 1 : -1;
    this.swimmers.push({ i, s: this.s + 5, t: clamp(this.t + side * 2.2, -7, 7), age: 0, x: this.p.x, y: this.p.y + 1, z: this.p.z, vy: 4 });
    this.breakCombo(); this.emit('overboard', { i });
  }
  wipeout() {
    if (this.wipe > 0) return; this.wipe = 2.1; this.wipes++; this.breakCombo(); this.eject(); this.flow *= .5; this.emit('wipeout');
  }
  respawn() {
    const s = Math.min(this.s + 2, FINISH - 4); let t = this.river.line(s);
    this.place(s, t); this.wipe = 0; this.stuck = 0; this.charge = 0; this.emit('respawn');
  }

  rules(h) {
    const R = this.river;
    if (this.wipe > 0) { this.wipe -= h; if (this.wipe <= 0) this.respawn(); }
    if (this.comboT > 0) { this.comboT -= h; if (this.comboT <= 0) this.combo = 0; }
    this.flow = clamp(this.flow + h * .012);
    if (this.state !== 'run') return;
    let sec = 0; while (sec < SECTIONS.length - 1 && SECTIONS[sec + 1].s <= this.s) sec++;
    if (sec > this.section) { this.section = sec; this.emit('section', { i: sec }); }
    const D = DROPS[this.dropI]; if (D && this.s > D.s - 2) { this.dropI++; this.emit('drop', { h: D.h }); }
    const gs = R.gates; while (this.gateI < gs.length && this.s > gs[this.gateI].s) {
      const g = gs[this.gateI++], ok = Math.abs(this.t - g.t) < g.w && this.wipe <= 0;
      g.done = ok ? 1 : -1; if (ok) { this.gatesHit++; this.add(150, '게이트'); } this.emit('gate', { ok, x: g.x, y: g.y, z: g.z });
    }
    for (const w of this.swimmers) {
      w.age += h; const u = R.sample(R.U, w.s, w.t); w.s += u * h * (w.s > this.s + 26 ? .35 : w.s < this.s ? .98 : .72);
      w.t = damp(w.t, clamp(R.line(w.s) * .9, -8, 8), .25, h); const g = R.pos(w.s, w.t, {}), y = R.height(w.s, w.t, this.T) + .05;
      const k = clamp(w.age / .8); w.x = lerp(w.x, g.x, k); w.z = lerp(w.z, g.z, k); w.vy -= G * h; w.y = Math.max(y, w.y + w.vy * h); if (w.y === y) w.vy = 0;
      if (w.age > 1 && this.wipe <= 0 && Math.hypot(w.x - this.p.x, w.z - this.p.z) < 3.4 && Math.abs(w.y - this.p.y) < 2) { w.gone = true; this.crew[w.i] = true; this.rescued++; this.add(500, '구조 성공', true); this.emit('rescue', { i: w.i }); }
      else if (w.s < this.s - 45) { w.gone = true; this.emit('left', { i: w.i }); }
    }
    this.swimmers = this.swimmers.filter(w => !w.gone);
    if (this.speed < 1.1 && this.s > 40) { this.stuck += h; if (this.stuck > 2.6) this.respawn(); } else this.stuck = 0;
    if (this.s > FINISH) this.finish();
  }

  finish() {
    this.state = 'done';
    const crew = this.crewCount * 800, par = 235, tb = Math.max(0, Math.round((par - this.time) * 60 / 10) * 10);
    this.result = { time: this.time, base: this.score, crew, timeBonus: tb, total: this.score + crew + tb };
    const t = this.result.total; this.result.grade = t > 80000 ? 'S' : t > 55000 ? 'A' : t > 32000 ? 'B' : t > 16000 ? 'C' : 'D';
    this.emit('finish', this.result);
  }
}

// 시연/검증용 조종사. skill 0(초보) ~ 1(숙련)
export class Bot {
  constructor(game, skill = 1) { this.g = game; this.skill = skill; this.hold = 0; }
  update(dt) {
    const g = this.g, R = g.river, I = g.input, la = 9 + g.speed * .55, ss = Math.min(g.s + la, FINISH + 40);
    let t = R.line(ss);
    for (const o of g.rocks) if (o.s > g.s + 2 && o.s < g.s + la + 8 && Math.abs(o.t - t) < o.r + 2.2) t = o.t + Math.sign(t - o.t || 1) * (o.r + 2.8);
    const w = R.pos(ss, t, {}), dx = w.x - g.p.x, dz = w.z - g.p.z, d = Math.hypot(dx, dz);
    const vx = g.v.x * .5 + g.fwd.x * g.speed * .5, vz = g.v.z * .5 + g.fwd.z * g.speed * .5, l = Math.hypot(vx, vz) || 1;
    const cr = (vx * dz - vz * dx) / (l * d);
    I.steer = g.air ? 0 : clamp(cr * 4.5, -1, 1) * this.skill; I.drive = 1; I.boost = this.skill > .9 && g.flow > .6 || (g.boosting && g.flow > .1 && this.skill > .9);
    if (g.air) { I.jump = false; if (this.trick && g.airT > .15 && g.airT < this.trickT) { if (this.trick === 1) I.steer = 1; else { I.jump = true; I.drive = this.trick === 2 ? 1 : -1; } } else if (I.jump) I.jump = false; }
    else { this.trick = 0; const ahead = R.height(g.s + 7, g.t, g.T) - R.elevAt(g.s + 7) - (R.height(g.s, g.t, g.T) - R.elevAt(g.s));
      if (!I.jump && ahead > .45 && this.skill > .5) { I.jump = true; this.hold = 0; } else if (I.jump) { this.hold += dt; if ((g.v.y > 1.5 && this.hold > .25) || this.hold > 1.4) { I.jump = false; } }
    }
  }
}
