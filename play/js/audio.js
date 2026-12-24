// 모든 소리를 WebAudio 로 합성한다: 물소리, 바람, 충돌, 물보라, 북 장단
import { clamp, rng } from './util.js';
export class Sound {
  constructor() { this.on = true; this.music = true; this.ready = false; }
  start(ctx) {
    if (this.ready) { this.c.resume?.(); return; } const c = this.c = ctx || new (window.AudioContext || window.webkitAudioContext)(); this.ready = true; const r = rng(3);
    const L = c.sampleRate * 4, mk = f => { const b = c.createBuffer(2, L, c.sampleRate); for (let k = 0; k < 2; k++) f(b.getChannelData(k)); return b; };
    this.white = mk(d => { for (let i = 0; i < L; i++) d[i] = r() * 2 - 1; }); this.brown = mk(d => { let v = 0; for (let i = 0; i < L; i++) { v = (v + .02 * (r() * 2 - 1)) / 1.02; d[i] = v * 3.2; } const n = 4000; for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[L - n + i] * (1 - k); } });
    this.out = c.createGain(); this.out.gain.value = this.on ? .8 : 0; const cp = c.createDynamicsCompressor(); cp.threshold.value = -14; cp.ratio.value = 5; this.out.connect(cp).connect(c.destination);
    const len = c.sampleRate * 2.2, ir = c.createBuffer(2, len, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.exp(-i / c.sampleRate * 2.8); } this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = .22; this.rev.connect(rg).connect(this.out);
    const loop = (b, type, f, q, rate = 1) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(0, r() * 3); return { g: g.gain, f: fl.frequency }; };
    this.low = loop(this.brown, 'lowpass', 260, .4); this.mid = loop(this.white, 'bandpass', 620, .5, .8); this.hi = loop(this.white, 'highpass', 2600, .3, .9); this.wind = loop(this.white, 'bandpass', 420, 1.2, .5);
    this.mg = c.createGain(); this.mg.gain.value = .5; this.mg.connect(this.out); this.mg.connect(this.rev); this.next = c.currentTime + .2; this.beat = 0;
  }
  noise(t, dur, f0, f1, vol, q = .7, type = 'bandpass', pan = 0) { const c = this.c, s = c.createBufferSource(); s.buffer = this.white; const f = c.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .012); g.gain.exponentialRampToValueAtTime(.001, t + dur); const p = c.createStereoPanner(); p.pan.value = pan; s.connect(f).connect(g).connect(p); p.connect(this.out); p.connect(this.rev); s.start(t, Math.random() * 3, dur + .05); }
  tone(t, f0, f1, dur, vol, type = 'sine', to = this.out) { const c = this.c, o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur * .6); const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .006); g.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(g).connect(to); o.start(t); o.stop(t + dur + .05); }
  set(k, v) { this[k] = v; if (!this.ready) return; const t = this.c.currentTime; if (k === 'on') this.out.gain.setTargetAtTime(v ? .8 : 0, t, .05); else this.mg.gain.setTargetAtTime(v ? .5 : 0, t, .1); }
  event(e) {
    if (!this.ready) return; const t = this.c.currentTime;
    switch (e.type) {
      case 'land': { const v = clamp(e.hit / 13, .12, 1); this.noise(t, .5 + v * .9, 1500, 220, .55 * v); this.noise(t + .03, .9 + v, 4200, 1200, .22 * v, .4, 'highpass'); this.tone(t, 110, 38, .35, .55 * v); break; }
      case 'hit': { const v = clamp(e.v / 11, .15, 1); this.tone(t, 170, 52, .24, .6 * v, 'triangle'); this.noise(t, .22, 700, 160, .5 * v); this.tone(t + .02, 320, 210, .16, .10 * v, 'square'); break; }
      case 'jump': this.noise(t, .4, 500, 2400, .20 + .2 * e.crest); break; case 'boost': this.noise(t, .9, 260, 1900, .20); break;
      case 'stroke': this.noise(t, .24, 1000, 380, .055, 1.1, 'bandpass', e.pan); break;
      case 'overboard': this.noise(t, .8, 900, 260, .45); this.tone(t, 620, 300, .4, .09, 'triangle'); break;
      case 'rescue': [523, 659, 784, 1047].forEach((f, i) => this.tone(t + i * .07, f, f, .5, .10, 'triangle', this.mg)); break;
      case 'gate': if (e.ok) { this.tone(t, 784, 784, .35, .09, 'triangle', this.mg); this.tone(t + .06, 1175, 1175, .45, .08, 'triangle', this.mg); } break;
      case 'perfect': this.tone(t, 988, 988, .5, .07, 'triangle', this.mg); this.tone(t + .05, 1319, 1319, .6, .06, 'triangle', this.mg); break;
      case 'wipeout': this.noise(t, 1.8, 900, 120, .6); break; case 'finish': [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(t + i * .11, f, f, 1.6, .10, 'triangle', this.mg)); break;
      case 'ui': this.tone(t, 520, 520, .10, .06, 'triangle'); break;
    }
  }
  update(st) { // st: {speed, foam, air, wet, energy, play, fall}
    if (!this.ready) return; const c = this.c, t = c.currentTime, k = .12, s = clamp(st.speed / 24), a = st.air ? .45 : 1; const S = (p, v, q = k) => p.setTargetAtTime(v, t, q);
    S(this.low.g, (.20 + .42 * st.foam + .4 * st.fall) * a); S(this.low.f, 200 + 340 * s + 260 * st.fall); S(this.mid.g, (.035 + .11 * s + .15 * st.foam + .2 * st.fall) * a); S(this.mid.f, 480 + 520 * s); S(this.hi.g, (.006 + .030 * s * s + .045 * st.foam + .05 * st.fall) * a); S(this.wind.g, .02 + .16 * s * s + (st.air ? .13 : 0)); S(this.wind.f, 320 + 620 * s);
    if (this.next < t - .5) this.next = t + .05;
    while (this.next < t + .12) { // 16분음표 북 장단: 급류가 거셀수록 촘촘해진다
      const T = this.next, b = this.beat % 16, bar = (this.beat / 16) | 0, E = st.play ? st.energy : .15, sp = 60 / 108 / 4; const drum = (f, v, d = .5) => { this.tone(T, f * 1.7, f, d, v, 'sine', this.mg); this.noise(T, .05, 900, 300, v * .22); };
      if (this.music) {
        if (b === 0) drum(58, .62, .8); if (E > .3 && (b === 6 || b === 10)) drum(74, .42); if (E > .5 && [3, 8, 14].includes(b)) drum(92, .26, .3); if (E > .68 && b % 2) this.noise(T, .05, 5200, 3000, .035, .8, 'highpass'); if (E > .75 && b >= 12) drum(112, .22, .25);
        const root = [146.8, 146.8, 174.6, 130.8][(bar >> 1) % 4]; if (b === 0 && bar % 2 === 0) for (const m of [1, 1.5, 2.0, 2.4]) { const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = root * m / 1 * (1 + (Math.random() - .5) * .004); f.type = 'lowpass'; f.frequency.value = 420 + 500 * E; g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(.020, T + 1.2); g.gain.linearRampToValueAtTime(0, T + sp * 33); o.connect(f).connect(g).connect(this.mg); o.start(T); o.stop(T + sp * 34); }
        if (E > .22 && [0, 3, 6, 8, 11, 14].includes(b)) { const sc = [1, 1.2, 1.334, 1.5, 1.8, 2, 2.4], n = sc[(this.beat * 5 + bar * 3 + (b > 7 ? 2 : 0)) % 7]; this.tone(T, root * 2 * n, root * 2 * n, .42, .045 + .02 * E, 'triangle', this.mg); }
      } this.beat++; this.next += sp;
    }
  }
}
