/* Dust Yard GT3 RS — the car: model rig, physics (tyres, downforce, PDK gearbox), AI drivers */
'use strict';
const CARSPEC = {
  m:1450, Iz:2150, a:1.32, b:1.137, L:2.457, hcg:0.42, rw:0.345, trackW:1.6,
  mu:1.62, CdA:0.88, ClA:2.35, aeroFront:0.42,
  gears:[3.75, 2.38, 1.72, 1.34, 1.11, 0.96, 0.84], final:4.47, eff:0.9, idle:1100, redline:9000, limiter:9150,
  torque:[[800, 260], [2500, 360], [4000, 420], [6300, 465], [7500, 458], [8500, 432], [9000, 410], [9200, 380]],
  brakeMax:21000, brakeFront:0.66, steerMax:0.42
};
function engineTorque(rpm){ const T = CARSPEC.torque; if(rpm <= T[0][0]) return T[0][1]; for(let i = 1; i < T.length; i++) if(rpm <= T[i][0]){ const [r0, t0] = T[i - 1], [r1, t1] = T[i]; return lerp(t0, t1, (rpm - r0)/(r1 - r0)); } return T[T.length - 1][1]; }
const SURF = [ { mu:1.0, drag:0, name:'asphalt' }, { mu:0.94, drag:60, name:'kerb' }, { mu:0.5, drag:1100, name:'grass' }, { mu:0.42, drag:3600, name:'gravel' } ];

/* ---------- model rig ---------- */
let CAR_HI = null, CAR_LO = null;
function loadCars(onProgress){
  const L = new THREE.GLTFLoader(); L.setMeshoptDecoder(MeshoptDecoder);
  const get = url => new Promise((res, rej) => L.load(url, g => res(g.scene), e => onProgress && e.total && onProgress(url, e.loaded/e.total), rej));
  return Promise.all([get('models/gt3/car.glb'), get('models/gt3/car_lo.glb')]).then(([hi, lo]) => { CAR_HI = hi; CAR_LO = lo; });
}
function rigModel(src, opts){
  // src: a GLTF scene (model faces +z, left is +x, ground at y=0)
  const model = opts.clone ? src.clone(true) : src;
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); body.add(model);
  model.updateMatrixWorld(true);
  const find = re => { let f = null; model.traverse(o => { if(!f && re.test(o.name)) f = o; }); return f; };
  const pivotAt = (node, parent) => { const bb = new THREE.Box3().setFromObject(node), c = bb.getCenter(new V3()); const pv = new THREE.Group(); pv.position.copy(c); parent.add(pv); pv.updateMatrixWorld(true); pv.attach(node); return pv; };
  const wheels = [];
  for(const [key, front, left] of [['LF', 1, 1], ['RF', 1, 0], ['LR', 0, 1], ['RR', 0, 0]]){
    const w = find(new RegExp('^WHEEL_' + key)); if(!w) continue;
    const bb = new THREE.Box3().setFromObject(w), c = bb.getCenter(new V3());
    const steer = new THREE.Group(); steer.position.copy(c); body.add(steer); steer.updateMatrixWorld(true);
    const spin = new THREE.Group(); steer.add(spin); spin.updateMatrixWorld(true);
    spin.attach(w);
    const disc = find(new RegExp('^DISC_' + key)); if(disc) spin.attach(disc);
    const susp = find(new RegExp('^SUSP_' + key)); if(susp) steer.attach(susp);   // calipers turn with the wheel but don't spin
    wheels.push({ key, front:!!front, left:!!left, steer, spin, c });
  }
  const sw = find(/^STEER_HR/); let steerWheel = null;
  if(sw){ steerWheel = pivotAt(sw, body); }
  // per-car materials: paint colour, brake lights
  const brake = [], paint = [];
  model.traverse(o => {
    if(!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = !opts.lo;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const nm = mats.map(m => { let m2 = m;
      if(/Body_Paint|CarPaint|Wheel_paint/i.test(m.name) && opts.color != null){ m2 = m.clone(); m2.color = new THREE.Color(opts.color); paint.push(m2); }
      if(/TL_BRAKE|THIRD_BRAKE|Tailght_EMISSIVE|GLASS_RED/i.test(m.name) || /TL_BRAKE|THIRD_BRAKE/i.test(o.name)){ m2 = m2 === m ? m.clone() : m2; if(!m2.emissive) m2.emissive = new THREE.Color(0xff0000); m2.emissive.setRGB(1, 0.04, 0.02); m2.emissiveIntensity = 0.6; brake.push(m2); }
      if(m2.envMapIntensity !== undefined) m2.envMapIntensity = /GLASS|WINDOW/i.test(m.name) ? 1.4 : /Paint|flake|CHROME|Carbon/i.test(m.name) ? 1.25 : 0.9;
      return m2; });
    o.material = Array.isArray(o.material) ? nm : nm[0];
  });
  // soft contact shadow under the car (grounds it)
  const cs = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), new THREE.MeshBasicMaterial({ map:CONTACT_TEX(), transparent:true, depthWrite:false, opacity:0.85 }));
  cs.rotation.x = -Math.PI/2; cs.position.y = 0.02; cs.renderOrder = 2; root.add(cs);
  if(opts.lo && !QS.has("nomerge")){ mergeStatic(model, model); for(const w of wheels){ mergeStatic(w.spin, w.spin); } }
  return { root, body, model, wheels, steerWheel, brake, paint };
}
let _contact = null;
function CONTACT_TEX(){ if(_contact) return _contact; _contact = canvasTex(128, 256, (x, w, h) => { const g = x.createRadialGradient(w/2, h/2, 4, w/2, h/2, h/2);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.55, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.save(); x.scale(1, 1); x.fillRect(0, 0, w, h); x.restore(); }, { linear:true }); return _contact; }
// the player's car casts its shadow from the light model (invisible in the main view), so the detailed one stays cheap
// shadow-only stand-in for the detailed player car (invisible, casts the shadow)
function shadowProxy(){ const p = CAR_LO.clone(true); const m = new THREE.MeshBasicMaterial({ colorWrite:false, depthWrite:false });
  p.traverse(o => { if(o.isMesh){ o.material = m; o.castShadow = true; o.receiveShadow = false; } });
  mergeStatic(p, p); return p; }
// merges the non-moving meshes of a car by material (far fewer draw calls); quantized attributes are expanded to floats
function mergeStatic(model, under){
  model.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(under.matrixWorld).invert();
  const groups = new Map(), victims = [];
  under.traverse(o => { if(!o.isMesh || Array.isArray(o.material)) return; const g = o.geometry; if(!g.index) return;
    const sig = o.material.uuid + '|' + Object.keys(g.attributes).filter(k => k === 'position' || k === 'normal' || k === 'uv' || k === 'tangent').sort().join(',');
    if(!groups.has(sig)) groups.set(sig, { mat:o.material, list:[] }); groups.get(sig).list.push(o); });
  for(const { mat, list } of groups.values()){
    if(list.length < 2) continue;
    const geos = list.map(o => { const g = o.geometry, ng = new THREE.BufferGeometry();
      for(const k of ['position', 'normal', 'uv', 'tangent']){ const a = g.attributes[k]; if(!a) continue; const n = a.itemSize, arr = new Float32Array(a.count*n);
        const src = a.isInterleavedBufferAttribute ? a.data.array : a.array, dv = a.normalized ? (src instanceof Int8Array ? 127 : src instanceof Uint8Array ? 255 : src instanceof Int16Array ? 32767 : src instanceof Uint16Array ? 65535 : 1) : 1;
        for(let i = 0; i < a.count; i++){ arr[i*n] = a.getX(i)/dv; arr[i*n + 1] = a.getY(i)/dv; if(n > 2) arr[i*n + 2] = a.getZ(i)/dv; if(n > 3) arr[i*n + 3] = a.getW(i)/dv; }
        ng.setAttribute(k, new THREE.BufferAttribute(arr, n)); }
      ng.setIndex(Array.from(g.index.array)); const mm = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld); ng.applyMatrix4(mm);
      const tg = ng.attributes.tangent; if(tg){ const nm = new THREE.Matrix3().getNormalMatrix(mm), v = new V3(); for(let i = 0; i < tg.count; i++){ v.set(tg.getX(i), tg.getY(i), tg.getZ(i)).applyMatrix3(nm).normalize(); tg.setXYZ(i, v.x, v.y, v.z); } }
      return ng; });
    const merged = THREE.BufferGeometryUtils.mergeBufferGeometries(geos, false); if(!merged) continue;
    const m = new THREE.Mesh(merged, mat); m.castShadow = list[0].castShadow; m.receiveShadow = list[0].receiveShadow; under.add(m);
    victims.push(...list);
  }
  victims.forEach(o => o.parent && o.parent.remove(o));
}

/* ---------- physics ---------- */
class Car {
  constructor(rig, name, isPlayer){
    this.rig = rig; this.name = name; this.isPlayer = isPlayer;
    this.x = 0; this.z = 0; this.y = 0; this.h = 0; this.vx = 0; this.vy = 0; this.r = 0;
    this.steer = 0; this.thr = 0; this.brk = 0; this.gear = 1; this.rpm = CARSPEC.idle; this.shiftT = 0; this.auto = true;
    this.pitch = 0; this.roll = 0; this.pitchV = 0; this.rollV = 0; this.spin = 0; this.slip = 0; this.surf = [0, 0];
    this.q = null; this.s = 0; this.lap = 0; this.dist = 0; this.lastS = 0; this.lapStart = 0; this.best = 0; this.lapTimes = []; this.finished = false; this.hit = 0;
    this.ax = 0; this.ay = 0; this.tc = true; this.abs = true; this.limiterT = 0;
  }
  place(i, d, behind){ const p = TRK.P[i], pt = trackPoint(i, d); this.x = pt.x; this.z = pt.z; this.h = p.h; this.vx = this.vy = this.r = 0; this.gear = 1; this.rpm = CARSPEC.idle;
    this.q = trackQueryRaw(this.x, this.z); this.y = groundHeight(this.x, this.z, this.q); this.s = this.q ? this.q.s : 0; this.lastS = this.s; }
  get speed(){ return Math.hypot(this.vx, this.vy); }
  step(dt, inp){
    const C = CARSPEC, g = 9.81;
    // inputs (smoothed steering, speed-sensitive lock)
    const v = this.vx, av = Math.abs(v);
    const lock = C.steerMax/(1 + av/24);
    const target = inp.steer*lock + (inp.assist || 0);
    this.steer += clamp(target - this.steer, -dt*(2.4 + av*0.02), dt*(2.4 + av*0.02));
    this.thr = inp.thr; this.brk = inp.brk;
    // ground under the car
    this.q = trackQueryRaw(this.x, this.z) || this.q;
    const q = this.q; const sL = surfaceAt({ p:q.p, d:q.d - 0.8 }), sR = surfaceAt({ p:q.p, d:q.d + 0.8 });
    this.surf[0] = sL; this.surf[1] = sR;
    const muS = (SURF[sL].mu + SURF[sR].mu)/2, dragS = (SURF[sL].drag + SURF[sR].drag)/2;
    // loads: weight, aero downforce, longitudinal transfer
    const down = 0.5*1.2*C.ClA*v*v, drag = 0.5*1.2*C.CdA*v*v*Math.sign(v);
    const Fzf = C.m*g*C.b/C.L + down*C.aeroFront - C.m*this.ax*C.hcg/C.L;
    const Fzr = C.m*g*C.a/C.L + down*(1 - C.aeroFront) + C.m*this.ax*C.hcg/C.L;
    const mu = C.mu*muS;
    // gearbox + engine
    this.shiftT = Math.max(0, this.shiftT - dt);
    const ratio = C.gears[Math.max(0, this.gear - 1)]*C.final*(this.gear < 0 ? -1 : 1);
    const wheelRpm = Math.abs(v)/C.rw*60/(2*Math.PI);
    let rpm = wheelRpm*Math.abs(ratio);
    const slipClutch = rpm < 1800 && this.gear !== 0;
    if(slipClutch) rpm = Math.max(rpm, C.idle + this.thr*2400);
    rpm = Math.max(C.idle, rpm);
    let thrEff = this.thr;
    if(rpm > C.limiter){ this.limiterT = 0.06; }
    if(this.limiterT > 0){ this.limiterT -= dt; thrEff = 0; }
    if(this.shiftT > 0) thrEff *= 0.15;
    this.rpm += (rpm - this.rpm)*Math.min(1, dt*25);
    let Fx = 0;
    if(this.gear !== 0){
      const T = engineTorque(this.rpm)*thrEff - (1 - thrEff)*(22 + this.rpm*0.006);      // engine braking off throttle
      Fx = T*Math.abs(ratio)*C.eff/C.rw*(this.gear < 0 ? -1 : 1);
      if(slipClutch && v*Math.sign(ratio) < 0.3 && this.thr < 0.05) Fx = 0;
    }
    // traction control: keep the rear from lighting up
    const FxMaxR = mu*Fzr*0.98;
    if(this.tc && Math.abs(Fx) > FxMaxR*0.92 && Fx > 0) Fx = FxMaxR*0.92;
    Fx = clamp(Fx, -FxMaxR, FxMaxR*(this.tc ? 1 : 1.25));
    // brakes (ABS caps each axle at the grip it has)
    let Fbf = 0, Fbr = 0;
    if(this.brk > 0 && av > 0.2){ const B = C.brakeMax*this.brk; Fbf = Math.min(B*C.brakeFront, mu*Fzf*(this.abs ? 0.99 : 1.15)); Fbr = Math.min(B*(1 - C.brakeFront), mu*Fzr*(this.abs ? 0.99 : 1.15)); }
    const sgn = Math.sign(v) || 1;
    // tyre slip angles and lateral forces (a Pacejka-like curve; the rear shares grip with drive)
    const vxs = Math.max(av, 1.5);
    const af = Math.atan2(this.vy + C.a*this.r, vxs) - this.steer*sgn;
    const ar = Math.atan2(this.vy - C.b*this.r, vxs);
    const pac = a => Math.sin(1.35*Math.atan(9.5*a - 0.9*(9.5*a - Math.atan(9.5*a))));
    let Fyf = -mu*Fzf*pac(af);
    const FxR = Fx - Fbr*sgn, remR = Math.sqrt(Math.max(0.04*(mu*Fzr)**2, (mu*Fzr)**2 - FxR*FxR));
    let Fyr = -remR*pac(ar);
    const FxF = -Fbf*sgn, remF = Math.sqrt(Math.max(0.04*(mu*Fzf)**2, (mu*Fzf)**2 - FxF*FxF)); Fyf = clamp(Fyf, -remF, remF);
    this.slip = Math.max(Math.abs(af), Math.abs(ar))*smooth(av/8) + clamp((Math.abs(FxR) - mu*Fzr*0.9)/2000, 0, 1);
    // rolling + surface drag
    const roll = (140 + dragS*(0.6 + av*0.02))*Math.sign(v);
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    const fxBody = FxR + FxF*cs - Fyf*sn - drag - roll;
    const fyBody = Fyr + Fyf*cs + FxF*sn;
    let ax = fxBody/C.m + this.r*this.vy, ay = fyBody/C.m - this.r*this.vx;
    // slope along the track
    ax -= g*Math.sin(this.trackSlope || 0);
    let rAcc = (C.a*(Fyf*cs + FxF*sn) - C.b*Fyr)/C.Iz;
    // stability control (on with traction control): stops the yaw rate running past what the grip can hold, and reins in big slides
    if(this.tc && av > 6){ const cap = mu*g*1.08/av, beta = Math.atan2(this.vy, av);
      const over = this.r - clamp(this.r, -cap, cap); rAcc -= over*(this.esc || 7);
      if(Math.abs(beta) > 0.09 && Math.sign(this.r) === -Math.sign(beta)) rAcc -= this.r*Math.min(1, (Math.abs(beta) - 0.09)*6)*(this.esc || 7)*0.6; }
    this.vx += ax*dt; this.vy += ay*dt; this.r += rAcc*dt;
    // low speed: blend to a rolling (kinematic) model so the car doesn't jitter when nearly stopped
    const kin = 1 - smooth((av - 1.5)/5);
    if(kin > 0){ const rk = this.vx*Math.tan(this.steer)/C.L; this.r = lerp(this.r, rk, kin*Math.min(1, dt*12)); this.vy = lerp(this.vy, 0, kin*Math.min(1, dt*10)); }
    if(this.brk > 0 && av < 0.6 && this.gear > 0){ this.vx *= Math.max(0, 1 - dt*6); }
    this.ax = lerp(this.ax, fxBody/C.m, Math.min(1, dt*8)); this.ay = lerp(this.ay, fyBody/C.m, Math.min(1, dt*8));
    // integrate position
    this.h += this.r*dt;
    const ch = Math.cos(this.h), sh = Math.sin(this.h);
    // world velocity = forward*vx + left*vy (left = -right = (cos h, 0, -sin h))
    this.x += (sh*this.vx + ch*this.vy)*dt; this.z += (ch*this.vx - sh*this.vy)*dt;
    this.spin += this.vx/C.rw*dt;
    this.collideBarrier(dt);
    // automatic PDK
    if(this.auto && this.shiftT <= 0 && this.gear > 0){
      if(this.rpm > 8650 && this.gear < 7 && this.thr > 0.1) this.shift(1);
      else if(this.gear > 1 && (this.rpm < (this.brk > 0.1 ? 5200 : 3600))) this.shift(-1);
    }
    if(this.gear > 0 && this.brk > 0.5 && av < 0.4 && inp.reverse) this.gear = -1;
    if(this.gear < 0 && this.thr > 0.2 && !inp.reverse) this.gear = 1;
  }
  shift(d){ const ng = clamp(this.gear + d, 1, 7); if(ng !== this.gear){ this.gear = ng; this.shiftT = 0.09; if(this.onShift) this.onShift(d); } }
  collideBarrier(dt){
    const q = trackQueryRaw(this.x, this.z) || this.q; this.q = q; const p = q.p;
    const lim = q.d > 0 ? p.bR - 1.05 : -(p.bL - 1.05);
    if(Math.abs(q.d) > Math.abs(lim)){
      const rx = -Math.cos(p.h), rz = Math.sin(p.h), push = q.d - lim;
      this.x -= rx*push; this.z -= rz*push;
      // world velocity, remove the part going into the wall (with a little bounce), scrub speed
      const ch = Math.cos(this.h), sh = Math.sin(this.h);
      let wx = sh*this.vx + ch*this.vy, wz = ch*this.vx - sh*this.vy;
      const vn = (wx*rx + wz*rz)*Math.sign(q.d);
      if(vn > 0){ wx -= rx*Math.sign(q.d)*vn*1.3; wz -= rz*Math.sign(q.d)*vn*1.3; wx *= 0.86; wz *= 0.86; this.r *= 0.5; this.hit = Math.max(this.hit, Math.min(1, vn/14)); }
      this.vx = sh*wx + ch*wz; this.vy = ch*wx - sh*wz;
    }
    this.q = q; this.s = q.s;
  }
  // visual pose: height, pitch/roll from the ground plus body movement on the springs
  pose(dt){
    const rig = this.rig, C = CARSPEC, f = fwdOf(this.h);
    const yF = groundHeight(this.x + f.x*1.3, this.z + f.z*1.3), yB = groundHeight(this.x - f.x*1.2, this.z - f.z*1.2);
    const r = rightOf(this.h), yR = groundHeight(this.x + r.x*0.8, this.z + r.z*0.8), yL = groundHeight(this.x - r.x*0.8, this.z - r.z*0.8);
    this.y = (yF + yB + yL + yR)/4; const gp = Math.atan2(yF - yB, 2.5), gr = Math.atan2(yR - yL, 1.6);
    this.trackSlope = gp;
    const tp = -this.ax*0.0042, tr = this.ay*0.0048;
    this.pitchV += ((tp - this.pitch)*110 - this.pitchV*12)*dt; this.pitch += this.pitchV*dt;
    this.rollV += ((tr - this.roll)*95 - this.rollV*11)*dt; this.roll += this.rollV*dt;
    rig.root.position.set(this.x, this.y, this.z); rig.root.rotation.set(0, this.h, 0);
    rig.body.rotation.set(-gp + this.pitch, 0, -gr + this.roll, 'YXZ'); rig.body.position.y = 0.0;
    for(const w of rig.wheels){ w.spin.rotation.x = this.spin; if(w.front) w.steer.rotation.y = this.steer; }
    if(rig.steerWheel) rig.steerWheel.rotation.z = -this.steer*9;
    const bOn = this.brk > 0.05; for(const m of rig.brake) m.emissiveIntensity = bOn ? 7 : 0.9;
  }
}

/* ---------- AI driver: follows the racing line at a speed it can carry, brakes early enough ---------- */
function aiInput(car, cars, dt){
  const P = TRK.P, N = TRK.N, v = Math.max(car.vx, 0);
  const i = car.q.i;
  const look = Math.round(clamp(6 + v*0.5, 8, 36)/TRK.ds);
  const j = (i + look) % N, pj = P[j];
  let off = pj.rl + (car.aiOff || 0);
  // keep off cars just ahead: pick a side and pass
  car.aiOffT = (car.aiOffT || 0) - dt;
  for(const o of cars){ if(o === car) continue; let ds = o.dist - car.dist; if(ds > 0 && ds < 16){ const lat = (o.q ? o.q.d : 0) - (car.q ? car.q.d : 0); if(Math.abs(lat) < 2.6){ car.aiOff = (o.q.d > 0 ? -1 : 1)*3.2; car.aiOffT = 2.2; } } }
  if(car.aiOffT <= 0) car.aiOff = (car.aiOff || 0)*Math.max(0, 1 - dt*0.8);
  off = clamp(off, -TRK.W/2 + 1.7, TRK.W/2 - 1.7);
  const tp = trackPoint(j, off);
  const dx = tp.x - car.x, dz = tp.z - car.z;
  const ch = Math.cos(car.h), sh = Math.sin(car.h);
  const fwd = sh*dx + ch*dz, left = ch*dx - sh*dz;
  const alpha = Math.atan2(left, fwd), ld = Math.hypot(dx, dz);
  let steer = Math.atan(2*CARSPEC.L*Math.sin(alpha)/Math.max(ld, 4))/(CARSPEC.steerMax/(1 + Math.abs(car.vx)/24));
  steer *= 1 + v/45;                                                         // tyres slip: more lock than the geometry says
  const ct = (P[i].rl + (car.aiOff || 0)) - car.q.d; steer -= clamp(ct, -3, 3)*0.05;   // pull back onto the line
  steer += Math.atan2(car.vy, Math.max(v, 5))*1.6;                         // catch a slide: steer into it
  // speed: the slowest the line needs within braking distance, times this driver's pace
  let vt = 99; const brakeLook = Math.round((v*v/(2*10.5) + 10)/TRK.ds);
  for(let k = 0; k < brakeLook; k += 2){ const pk = P[(i + k) % N]; const dist = k*TRK.ds; const allowed = Math.sqrt(pk.vmax*pk.vmax*car.skill*car.skill + 2*10.5*dist); vt = Math.min(vt, allowed); }
  vt = Math.min(vt, P[i].vmax*car.skill + 2);
  const e = vt - v;
  const st = clamp(steer, -1, 1), turn = Math.abs(st);
  // brake in a straight line, ease off the pedal as the wheel turns; gentle on the throttle while still turning hard
  return { steer:st, thr:e > 0 ? clamp(e*0.35 + 0.35, 0, 1)*(1 - 0.45*smooth((turn - 0.35)/0.5)) : 0, brk:e < -0.6 ? clamp(-e*0.32, 0, 1)*(1 - 0.5*smooth(turn/0.7)) : 0 };
}
