/* Dust Yard GT3 RS — sound: a synthesized 4.0 flat-six (firing harmonics + intake + exhaust rasp), crackles, tyres, wind, impacts */
'use strict';
const SFX = (() => {
  let ctx = null, master, eng = null, tyre, wind, crackT = 0, lastThr = 0, aiVoices = [];
  function noiseBuf(sec){ const b = ctx.createBuffer(1, ctx.sampleRate*sec, ctx.sampleRate), d = b.getChannelData(0); for(let i = 0; i < d.length; i++) d[i] = Math.random()*2 - 1; return b; }
  function loopNoise(){ const s = ctx.createBufferSource(); s.buffer = noiseBuf(2); s.loop = true; s.start(); return s; }
  function shaper(k){ const n = 1024, c = new Float32Array(n); for(let i = 0; i < n; i++){ const x = i*2/n - 1; c[i] = (1 + k)*x/(1 + k*Math.abs(x)); } const w = ctx.createWaveShaper(); w.curve = c; w.oversample = '2x'; return w; }
  function makeEngine(out, level){
    const E = { oscs:[], gains:[] };
    // a flat-six fires three times per crank turn: the firing note and its harmonics, a low rumble and a raspy top end
    const parts = [[0.5, 'sine', 0.35], [1, 'sawtooth', 0.55], [1.5, 'triangle', 0.18], [2, 'sawtooth', 0.32], [3, 'square', 0.08], [4, 'sawtooth', 0.09]];
    E.mix = ctx.createGain(); E.mix.gain.value = 0.0;
    E.drive = shaper(2.5); E.lp = ctx.createBiquadFilter(); E.lp.type = 'lowpass'; E.lp.Q.value = 0.9;
    E.body = ctx.createBiquadFilter(); E.body.type = 'peaking'; E.body.Q.value = 1.4; E.body.gain.value = 7;
    for(const [mul, type, g] of parts){ const o = ctx.createOscillator(); o.type = type; const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(E.mix); o.start(); E.oscs.push([o, mul]); E.gains.push(gg); }
    // intake / induction roar: filtered noise that opens with the throttle
    E.noise = loopNoise(); E.nf = ctx.createBiquadFilter(); E.nf.type = 'bandpass'; E.nf.Q.value = 1.2; E.ng = ctx.createGain(); E.ng.gain.value = 0;
    E.noise.connect(E.nf); E.nf.connect(E.ng); E.ng.connect(E.drive);
    E.mix.connect(E.drive); E.drive.connect(E.body); E.body.connect(E.lp);
    E.out = ctx.createGain(); E.out.gain.value = level; E.lp.connect(E.out); E.out.connect(out);
    return E;
  }
  function setEngine(E, rpm, thr, load){
    const t = ctx.currentTime, f = rpm/60*3;
    for(const [o, mul] of E.oscs) o.frequency.setTargetAtTime(f*mul*(1 + (Math.random() - 0.5)*0.004), t, 0.012);
    E.mix.gain.setTargetAtTime(0.16 + thr*0.22, t, 0.03);
    E.lp.frequency.setTargetAtTime(700 + rpm*0.55 + thr*2600, t, 0.03);
    E.body.frequency.setTargetAtTime(f*2, t, 0.03);
    E.nf.frequency.setTargetAtTime(500 + rpm*0.35, t, 0.05); E.ng.gain.setTargetAtTime(thr*0.22*(0.4 + rpm/9000), t, 0.05);
    E.gains[5].gain.setTargetAtTime(0.03 + thr*0.12*(rpm/9000), t, 0.05);
  }
  function init(){
    if(ctx){ if(ctx.state === "suspended") ctx.resume(); return; } ctx = new (window.AudioContext || window.webkitAudioContext)();
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = 0.8; master.connect(comp);
    eng = makeEngine(master, 0.55);
    // tyres: a squeal band that rises with slip
    const tn = loopNoise(); const tf = ctx.createBiquadFilter(); tf.type = 'bandpass'; tf.frequency.value = 1350; tf.Q.value = 7; const tf2 = ctx.createBiquadFilter(); tf2.type = 'bandpass'; tf2.frequency.value = 2100; tf2.Q.value = 9;
    tyre = ctx.createGain(); tyre.gain.value = 0; tn.connect(tf); tn.connect(tf2); tf.connect(tyre); tf2.connect(tyre); tyre.connect(master);
    const wn = loopNoise(); const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 700; wind = ctx.createGain(); wind.gain.value = 0; wn.connect(wf); wf.connect(wind); wind.connect(master);
    for(let k = 0; k < 2; k++){ const p = ctx.createStereoPanner(); p.connect(master); aiVoices.push({ E:makeEngine(p, 0), pan:p }); }
  }
  function burst(dur, freq, gain, type){ if(!ctx) return; const s = ctx.createBufferSource(); s.buffer = noiseBuf(dur); const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = 1.5; const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur); s.connect(f); f.connect(g); g.connect(master); s.start(); }
  function update(dt, car, others, camPos){
    if(!ctx) return;
    const t = ctx.currentTime, thr = car.limiterT > 0 ? 0 : car.thr*(car.shiftT > 0 ? 0.2 : 1);
    setEngine(eng, car.rpm, thr, 0);
    // lift-off crackle and pops from the exhaust
    if(lastThr > 0.6 && car.thr < 0.2 && car.rpm > 5200) crackT = 0.7;
    lastThr = car.thr;
    if(crackT > 0){ crackT -= dt; if(Math.random() < dt*26) burst(0.03 + Math.random()*0.04, 300 + Math.random()*900, 0.35 + Math.random()*0.35, 'lowpass'); }
    const sp = car.speed;
    tyre.gain.setTargetAtTime(clamp((car.slip - 0.09)*2.2, 0, 0.5)*smooth(sp/6)*(car.surf[0] + car.surf[1] < 2 ? 1 : 0.2), t, 0.05);
    wind.gain.setTargetAtTime(clamp(sp*sp/6400, 0, 1)*0.3, t, 0.1);
    if(car.hit > 0.05){ burst(0.25, 180, car.hit*1.2, 'lowpass'); burst(0.12, 2500, car.hit*0.5); car.hit = 0; }
    // the two nearest rivals
    const near = others.map(o => [o, o.rig.root.position.distanceTo(camPos)]).sort((a, b) => a[1] - b[1]).slice(0, 2);
    aiVoices.forEach((vo, k) => { const e = near[k]; if(!e){ vo.E.out.gain.setTargetAtTime(0, t, 0.2); return; }
      const [o, d] = e; setEngine(vo.E, o.rpm, o.thr, 0); vo.E.out.gain.setTargetAtTime(0.32/(1 + d*d/90), t, 0.1);
      const rel = o.rig.root.position.clone().sub(camPos), right = new V3().crossVectors(camera.getWorldDirection(new V3()), new V3(0, 1, 0)).normalize();
      vo.pan.pan.setTargetAtTime(clamp(rel.normalize().dot(right), -0.9, 0.9), t, 0.1); });
  }
  function beep(f, d){ if(!ctx) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = f; g.gain.setValueAtTime(0.18, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + d); o.connect(g); g.connect(master); o.start(); o.stop(ctx.currentTime + d); }
  function shift(){ burst(0.05, 900, 0.25, 'lowpass'); }
  return { init, update, beep, shift, get ctx(){ return ctx; } };
})();
