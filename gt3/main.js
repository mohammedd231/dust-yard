/* Dust Yard GT3 RS — game: menu, race, input, cameras, HUD, loop */
'use strict';
const G = { phase:'load', mode:'race', laps:3, t:0, cam:0, cars:[], player:null, lights:0, goT:0, raceT:0, frame:0, msgT:0, results:null, camPos:new V3(), camYaw:0, steerIn:0, best:+(localStorage.getItem('gt3_best') || 0) };
const AI_NAMES = ['K. Demir', 'L. Moreau', 'J. Tanaka', 'M. Silva', 'A. Novak'];
const AI_COLS = [0xc8102e, 0xf2c200, 0x1f5fd6, 0x141416, 0x2f8f3a];

/* ---------- input ---------- */
const K = {};
addEventListener('keydown', e => { if(e.repeat) return; K[e.code] = true; onKey(e.code); if(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); });
addEventListener('keyup', e => { K[e.code] = false; });
const GP = { on:false, steer:0, thr:0, brk:0, prev:[] };
function pollPad(){
  const pads = navigator.getGamepads ? navigator.getGamepads() : []; let gp = null; for(const p of pads) if(p && p.connected){ gp = p; break; }
  if(!gp){ GP.on = false; GP.steer = GP.thr = GP.brk = 0; return; }
  GP.on = true; const ax = gp.axes[0] || 0; GP.steer = Math.abs(ax) > 0.08 ? -Math.sign(ax)*Math.pow((Math.abs(ax) - 0.08)/0.92, 1.4) : 0;
  GP.thr = gp.buttons[7] ? gp.buttons[7].value : 0; GP.brk = gp.buttons[6] ? gp.buttons[6].value : 0;
  const pressed = i => gp.buttons[i] && gp.buttons[i].pressed && !GP.prev[i];
  if(!GP.was){ GP.was = true; toast('CONTROLLER CONNECTED', 'R2 gas · L2 brake · stick steer · R1/L1 gears · △ camera', 3); document.body.classList.add('pad'); }
  if(menuOpen()){ padMenu(gp, pressed); GP.prev = gp.buttons.map(b => b.pressed); GP.steer = GP.thr = GP.brk = 0; return; }
  if(pressed(5)) onKey('KeyE'); if(pressed(4)) onKey('KeyQ'); if(pressed(3)) onKey('KeyC'); if(pressed(1) || pressed(2)) onKey('KeyR'); if(pressed(9)) onKey('Escape');
  if(pressed(8)) onKey('KeyM'); if(pressed(12)) onKey('KeyT');
  GP.prev = gp.buttons.map(b => b.pressed);
}
const TC = { left:0, right:0, gas:0, brake:0, steer:0, thr:0 };
// browsers only start sound after a click, tap or key press (a controller button doesn't count)
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { try{ SFX.init(); }catch(e){} }, { passive:true }));
function setupTouch(){
  if(!TOUCH) return; document.body.classList.add('touch');
  const hold = (id, on, off) => { const el = $(id); const dn = e => { e.preventDefault(); try{ el.setPointerCapture(e.pointerId); }catch(_){} el.classList.add('on'); on(); };
    const up = e => { e.preventDefault(); el.classList.remove('on'); off && off(); };
    el.addEventListener('pointerdown', dn); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up); };
  hold('tLeft', () => TC.left = 1, () => TC.left = 0); hold('tRight', () => TC.right = 1, () => TC.right = 0);
  hold('tGas', () => TC.gas = 1, () => TC.gas = 0); hold('tBrake', () => TC.brake = 1, () => TC.brake = 0);
  hold('tCam', () => onKey('KeyC')); hold('tReset', () => onKey('KeyR'));
}
/* controller in the menus: d-pad / stick to move, ✕ to press, ○ back */
const menuOpen = () => !$('menu').classList.contains('hide') || !$('results').classList.contains('hide');
let padSel = 0, padMoveT = 0;
function padItems(){ const root = !$('results').classList.contains('hide') ? $('results') : $('menu');
  return [...root.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent !== null); }
function padMenu(gp, pressed){
  const items = padItems(); if(!items.length) return;
  padSel = clamp(padSel, 0, items.length - 1);
  const ay = gp.axes[1] || 0, ax = gp.axes[0] || 0; padMoveT -= 1/60;
  let mv = 0; if(pressed(13) || pressed(15)) mv = 1; if(pressed(12) || pressed(14)) mv = -1;
  if(!mv && padMoveT <= 0 && (Math.abs(ay) > 0.6 || Math.abs(ax) > 0.6)){ mv = (Math.abs(ay) > Math.abs(ax) ? ay : ax) > 0 ? 1 : -1; padMoveT = 0.22; }
  if(Math.abs(ay) < 0.3 && Math.abs(ax) < 0.3) padMoveT = 0;
  if(mv){ padSel = (padSel + mv + items.length) % items.length; }
  items.forEach((b, k) => b.classList.toggle('padfocus', k === padSel));
  if(pressed(0)){ const b = items[padSel]; b.click(); padSel = b.dataset.laps ? padSel : 0; }
  if(pressed(1) && !$('results').classList.contains('hide')) $('menuBtn').click();
}
function onKey(code){
  const P = G.player;
  if(code === 'KeyC'){ G.cam = (G.cam + 1) % 3; toast(['CHASE CAM', 'BONNET CAM', 'COCKPIT'][G.cam], '', 1); }
  if(!P) return;
  if(code === 'KeyE' && (G.phase === 'race' || G.phase === 'grid')){ P.auto = false; P.shift(1); }
  if(code === 'KeyQ' && (G.phase === 'race' || G.phase === 'grid')){ P.auto = false; P.shift(-1); }
  if(code === 'KeyM'){ P.auto = !P.auto; toast(P.auto ? 'AUTOMATIC' : 'MANUAL GEARS', P.auto ? '' : 'E up · Q down', 1.4); }
  if(code === 'KeyT'){ P.tc = !P.tc; toast('TRACTION CONTROL ' + (P.tc ? 'ON' : 'OFF'), '', 1.2); }
  if(code === 'KeyR' && G.phase === 'race'){ const q = P.q; P.place(q.i, clamp(q.d, -4, 4)); toast('BACK ON TRACK', '', 1); }
  if(code === 'Escape' && G.phase !== 'menu'){ showMenu(); }
}
function playerInput(dt){
  const P = G.player; pollPad();
  const kSteer = ((K.KeyA || K.ArrowLeft) ? 1 : 0) - ((K.KeyD || K.ArrowRight) ? 1 : 0) + (TC.left - TC.right);
  const tgt = clamp(kSteer + GP.steer, -1, 1), analog = Math.abs(GP.steer) > 0.02;
  G.steerIn = analog ? tgt : G.steerIn + clamp(tgt - G.steerIn, -dt*(tgt === 0 ? 5 : 3.2), dt*(tgt === 0 ? 5 : 3.2));
  TC.thr += ((TC.gas ? 1 : 0) - TC.thr)*Math.min(1, dt*6);
  const thr = Math.max((K.KeyW || K.ArrowUp) ? 1 : 0, GP.thr, TC.thr), brk = Math.max((K.KeyS || K.ArrowDown || K.Space) ? 1 : 0, GP.brk, TC.brake);
  // a touch of counter-steer help: catches a slide the way a driver would
  const assist = clamp(-Math.atan2(P.vy, Math.max(P.vx, 6))*0.55, -0.22, 0.22)*(G.steerIn === 0 || Math.sign(G.steerIn) !== Math.sign(P.vy) ? 1 : 0.5);
  return { steer:G.steerIn, thr, brk, assist, reverse:brk > 0.5 && P.vx < 0.5 };
}

/* ---------- setup ---------- */
function makeCars(){
  G.cars = [];
  const prig = rigModel(CAR_HI, { clone:false, color:null });
  prig.shadow = shadowProxy(); prig.body.add(prig.shadow);
  scene.add(prig.root);
  const player = new Car(prig, 'YOU', true); player.skill = 0.9; player.onShift = d => SFX.shift(); G.player = player; G.cars.push(player);
  AI_NAMES.forEach((nm, k) => { const rig = rigModel(CAR_LO, { clone:true, color:AI_COLS[k], lo:true }); rig.model.traverse(o => { if(o.isMesh) o.castShadow = true; }); scene.add(rig.root);
    const c = new Car(rig, nm, false); c.skill = 0.88 + k*0.014 + rnd()*0.01; c.auto = true; G.cars.push(c); });
}
function gridUp(){
  // player starts 4th on the grid in a race, alone for a time trial
  const order = G.mode === 'race' ? [3, 0, 1, 2, 4, 5] : [0];
  G.cars.forEach((c, k) => { const on = G.mode === 'race' || c.isPlayer; c.rig.root.visible = on; c.active = on; });
  const active = G.cars.filter(c => c.active);
  active.forEach((c, k) => { const slot = TRK.grid[G.mode === 'race' ? [3, 0, 1, 2, 4, 5][k] : 0]; c.place(slot.i, slot.d); c.lap = 0; c.finished = false; c.lapTimes = []; c.best = 0; c.dist = 0; c.lastProg = prog(c); c.dist = c.lastProg - TRK.L; c.finishT = 0; c.gear = 1; c.auto = c.isPlayer ? c.auto : true; });
}
const prog = c => ((c.s - TRK.S0) % TRK.L + TRK.L) % TRK.L;
function startRace(mode){
  SFX.init(); G.mode = mode; gridUp();
  G.envDirty = true; G.phase = 'grid'; G.lights = 0; G.lightT = 0; G.goT = 2.2 + 5*1 + 0.4 + rnd()*1.6; G.raceT = 0; G.results = null;
  $('menu').classList.add('hide'); $('hud').classList.remove('hide'); $('results').classList.add('hide'); padSel = 0; document.querySelectorAll('.padfocus').forEach(b => b.classList.remove('padfocus'));
  WORLD.startLights.forEach(m => m.emissiveIntensity = 0);
  if(mode === 'trial'){ G.phase = 'race'; G.raceT = 0; G.player.lapStart = 0; toast('TIME TRIAL', 'cross the line to start the lap · R back on track', 3); }
  else toast('RACE · ' + G.laps + ' LAPS', 'wait for the lights to go out', 3);
}
function showMenu(){ G.phase = 'menu'; $('menu').classList.remove('hide'); $('hud').classList.add('hide'); $('results').classList.add('hide'); }

/* ---------- race logic ---------- */
function raceStep(dt){
  if(G.phase === 'grid'){
    G.lightT += dt;
    const n = clamp(Math.floor((G.lightT - 2.2)/1.0) + 1, 0, 5);
    if(n !== G.lights && G.lightT < G.goT){ G.lights = n; if(n > 0) SFX.beep(440, 0.18); }
    WORLD.startLights.forEach((m, k) => m.emissiveIntensity = k < G.lights && G.lightT < G.goT ? 14 : 0);
    if(G.lightT >= G.goT){ G.phase = 'race'; G.raceT = 0; G.lights = 0; SFX.beep(880, 0.4); toast('GO GO GO', '', 1.2); G.cars.forEach(c => { c.lapStart = 0; }); }
  }
  if(G.phase === 'race' || G.phase === 'done'){
    G.raceT += dt;
    for(const c of G.cars){ if(!c.active) continue;
      const pr = prog(c);
      if(c.lastProg > TRK.L - 60 && pr < 60){ // crossed the line going forward
        if(c.lap > 0 || G.mode === 'trial'){ const lt = G.raceT - c.lapStart; if(c.lap > 0){ c.lapTimes.push(lt); if(!c.best || lt < c.best) c.best = lt;
            if(c.isPlayer){ toast('LAP ' + c.lap + '  ' + fmt(lt), c.best === lt ? 'best lap' : '', 2.4); if(!G.best || lt < G.best){ G.best = lt; try{ localStorage.setItem('gt3_best', lt); }catch(e){} } } } }
        c.lap++; c.lapStart = G.raceT;
        if(G.mode === 'race' && c.lap > G.laps && !c.finished){ c.finished = true; c.finishT = G.raceT; if(c.isPlayer) finishRace(); }
      }
      if(c.lastProg < 60 && pr > TRK.L - 60 && c.lap > 0) c.lap--;   // reversed over the line
      c.lastProg = pr; c.dist = (c.lap - 1)*TRK.L + pr;
    }
  }
}
function finishRace(){
  G.phase = 'done';
  setTimeout(() => { const order = positions(); const rows = order.map((c, k) => '<tr' + (c.isPlayer ? ' class="me"' : '') + '><td>' + (k + 1) + '</td><td>' + c.name + '</td><td>' + (c.finished ? fmt(c.finishT) : '—') + '</td><td>' + (c.best ? fmt(c.best) : '—') + '</td></tr>').join('');
    $('resTable').innerHTML = '<tr><th>POS</th><th>DRIVER</th><th>TIME</th><th>BEST LAP</th></tr>' + rows;
    $('resTitle').textContent = 'FINISHED P' + (order.indexOf(G.player) + 1); $('results').classList.remove('hide'); }, 2500);
}
function positions(){ return G.cars.filter(c => c.active).slice().sort((a, b) => (b.finished - a.finished) || (a.finished && b.finished ? a.finishT - b.finishT : b.dist - a.dist)); }
const fmt = t => { const m = Math.floor(t/60), s = t - m*60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3); };

/* ---------- camera ---------- */
const _cp = new V3(), _cl = new V3(), _tmp = new V3();
function cameraStep(dt){
  const P = G.player, rig = P.rig, f = fwdOf(P.h), sp = P.speed;
  if(G.cam === 0){
    let dy = P.h - G.camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); G.camYaw += dy*Math.min(1, dt*5.5);
    const cf = fwdOf(G.camYaw), dist = 5.9 + sp*0.012;
    _cp.set(P.x - cf.x*dist, P.y + 1.85 + sp*0.002, P.z - cf.z*dist);
    const gy = groundHeight(_cp.x, _cp.z); if(_cp.y < gy + 0.6) _cp.y = gy + 0.6;
    G.camPos.lerp(_cp, G.frame < 3 ? 1 : Math.min(1, dt*12)); camera.position.copy(G.camPos);
    _cl.set(P.x + f.x*2.2, P.y + 0.85, P.z + f.z*2.2); camera.lookAt(_cl);
    camera.fov = 58 + clamp(sp/85, 0, 1)*12; camera.near = 0.1;
  } else {
    const local = G.camDbg ? new V3().fromArray(G.camDbg) : G.cam === 1 ? new V3(0, 1.08, 1.35) : new V3(0.355, 1.03, -0.36);
    rig.root.updateMatrixWorld(true); camera.position.copy(rig.body.localToWorld(local.clone()));
    const ahead = rig.body.localToWorld(new V3(G.cam === 1 ? 0 : 0.34, G.cam === 1 ? 1.0 : 0.98, 12));
    camera.up.set(0, 1, 0); camera.lookAt(ahead);
    if(G.cam === 2){ camera.rotateZ(-P.roll*0.5); }
    camera.fov = G.cam === 1 ? 66 + clamp(sp/85, 0, 1)*8 : 68; camera.near = 0.04;
    G.camPos.copy(camera.position); G.camYaw = P.h;
  }
  camera.updateProjectionMatrix();
}

/* ---------- HUD ---------- */
let MM = null;
function setupMinimap(){
  const c = $('minimap'), x = c.getContext('2d'); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  TRK.P.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
  const W = c.width, H = c.height, s = Math.min((W - 30)/(x1 - x0), (H - 30)/(z1 - z0));
  const tx = px => W/2 + (px - (x0 + x1)/2)*s, tz = pz => H/2 + (pz - (z0 + z1)/2)*s;
  const bg = document.createElement('canvas'); bg.width = W; bg.height = H; const b = bg.getContext('2d');
  b.lineJoin = 'round'; b.strokeStyle = 'rgba(0,0,0,0.55)'; b.lineWidth = 9; b.beginPath(); TRK.P.forEach((p, i) => i ? b.lineTo(tx(p.x), tz(p.z)) : b.moveTo(tx(p.x), tz(p.z))); b.closePath(); b.stroke();
  b.strokeStyle = '#e9eef3'; b.lineWidth = 4; b.stroke();
  const s0 = TRK.P[TRK.i0]; b.fillStyle = '#ff3b30'; b.fillRect(tx(s0.x) - 2, tz(s0.z) - 7, 4, 14);
  MM = { x, bg, tx, tz };
}
function drawMinimap(){
  if(!MM) return; const { x, bg, tx, tz } = MM; x.clearRect(0, 0, bg.width, bg.height); x.drawImage(bg, 0, 0);
  for(const c of G.cars){ if(!c.active) continue; x.fillStyle = c.isPlayer ? '#ffd400' : '#' + new THREE.Color(AI_COLS[AI_NAMES.indexOf(c.name)] || 0xffffff).getHexString();
    x.beginPath(); x.arc(tx(c.x), tz(c.z), c.isPlayer ? 6 : 4.5, 0, 7); x.fill(); if(c.isPlayer){ x.strokeStyle = '#000'; x.lineWidth = 2; x.stroke(); } }
}
let hudT = 0;
function hudStep(dt){
  const P = G.player; hudT += dt;
  const kmh = Math.round(Math.abs(P.vx)*3.6);
  $('spd').textContent = kmh; $('gear').textContent = P.gear < 0 ? 'R' : P.gear; $('gmode').textContent = P.auto ? 'A' : 'M';
  const r = clamp((P.rpm - 1000)/(CARSPEC.redline - 1000), 0, 1); $('rpmbar').style.width = (r*100).toFixed(1) + '%';
  const leds = $('leds').children; const lit = Math.round(clamp((P.rpm - 6500)/2300, 0, 1)*leds.length);
  for(let i = 0; i < leds.length; i++) leds[i].className = i < lit ? (P.rpm > 8500 ? 'on blink' : 'on') : '';
  if(hudT > 0.08){ hudT = 0;
    const pos = positions(), me = pos.indexOf(P) + 1, n = pos.length;
    $('pos').textContent = G.mode === 'race' ? me + '/' + n : 'TT';
    $('lap').textContent = G.mode === 'race' ? Math.max(1, Math.min(G.laps, P.lap)) + '/' + G.laps : Math.max(0, P.lap);
    $('ltime').textContent = P.lap > 0 && G.phase !== 'grid' ? fmt(G.raceT - P.lapStart) : '0:00.000';
    $('lbest').textContent = P.best ? fmt(P.best) : (G.mode === 'trial' && G.best ? fmt(G.best) : '—');
    $('tower').innerHTML = G.mode === 'race' ? pos.map((c, k) => '<div' + (c.isPlayer ? ' class="me"' : '') + '><b>' + (k + 1) + '</b>' + c.name + '</div>').join('') : '';
    drawMinimap();
    const q = P.q, wrong = q && Math.cos(P.h - q.p.h) < -0.2 && P.speed > 4; $('wrong').style.display = wrong ? 'block' : 'none';
  }
  const L = $('lightsHud').children; for(let i = 0; i < 5; i++) L[i].className = G.phase === 'grid' && i < G.lights ? 'on' : '';
  $('lightsHud').style.opacity = G.phase === 'grid' ? 1 : 0;
  G.msgT -= dt; if(G.msgT <= 0) $('toast').style.opacity = 0;
}
function toast(a, b, t){ $('toast').innerHTML = '<b>' + a + '</b>' + (b ? '<small>' + b + '</small>' : ''); $('toast').style.opacity = 1; G.msgT = t || 2; }

/* ---------- loop ---------- */
let lastT = performance.now();
function frame(){
  requestAnimationFrame(frame);
  const now = performance.now(); let dt = Math.min(0.05, (now - lastT)/1000); lastT = now; if(FIXED_DT) dt = FIXED_DT;
  G.t += dt; G.frame++;
  skyMat.uniforms.time.value = G.t;
  if(G.phase === 'menu') pollPad();
  if(G.player && G.phase !== 'load'){
    const P = G.player;
    if(G.phase !== 'menu'){
      const pin = playerInput(dt);
      if(G.phase === 'grid'){ pin.brk = Math.max(pin.brk, 0.0); if(P.vx > 0.3) pin.thr = 0; pin.brk = 1; }
      const sub = 4, h = dt/sub;
      for(let s = 0; s < sub; s++){
        for(const c of G.cars){ if(!c.active) continue;
          let inp;
          if(c.isPlayer) inp = (G.phase === 'done') ? aiInput(c, G.cars, h) : pin;
          else { inp = G.phase === 'grid' ? { steer:0, thr:0, brk:1 } : aiInput(c, G.cars, h); if(c.finished && G.raceT - c.finishT > 4) inp = { steer:inp.steer, thr:0, brk:0.4 }; aiRecover(c, h); }
          if(c.isPlayer && G.phase === 'done'){ inp.thr *= 0.6; }
          c.step(h, inp);
        }
        collideCars();
      }
      raceStep(dt);
    } else {
      // menu: a slow orbit around the car on the grid
    }
    for(const c of G.cars) if(c.active || c.isPlayer) c.pose(dt);
    if(G.fly){ camera.position.fromArray(G.fly[0]); camera.lookAt(new V3().fromArray(G.fly[1])); camera.fov = G.fly[2] || 60; camera.near = 0.1; camera.updateProjectionMatrix(); }
    else if(G.phase === 'menu') menuCam(dt); else cameraStep(dt);
    // shadows follow the player; the environment cube refreshes now and then
    const sp = G.player.rig.root.position;
    sun.target.position.set(Math.round(sp.x), Math.round(sp.y), Math.round(sp.z)); sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 220);
    if(G.envDirty){ G.envDirty = false; G.player.rig.root.visible = false; updateEnv(new V3(sp.x, sp.y + 1.2, sp.z)); G.player.rig.root.visible = true; }
    G.player.rig.model.visible = true;
    if(G.phase !== 'menu'){ hudStep(dt); SFX.update(dt, G.player, G.cars.filter(c => !c.isPlayer && c.active), camera.position); }
    FX.render(dt, G.phase === 'menu' ? 0 : clamp((G.player.speed*3.6 - 170)/150, 0, 1)*0.9);
  }
}
// an AI car that is stuck (in a wall, facing the wrong way) is put back on the racing line, a little further back
function aiRecover(c, dt){
  if(G.phase !== 'race' || c.finished) return;
  const q = c.q, wrong = q && Math.cos(c.h - q.p.h) < 0;
  c.stuckT = (c.speed < 3 || (wrong && c.speed < 12)) ? (c.stuckT || 0) + dt : 0;
  if(c.stuckT > 2.2 && q){ c.stuckT = 0; const i = (q.i - 6 + TRK.N) % TRK.N; c.place(i, TRK.P[i].rl); c.vx = 8; c.gear = 1; }
}
function collideCars(){
  const act = G.cars.filter(c => c.active);
  for(let i = 0; i < act.length; i++) for(let j = i + 1; j < act.length; j++){ const a = act[i], b = act[j];
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if(d > 4.6 || d < 1e-3) continue;
    // each car as two circles (front / back)
    for(const sa of [-1.1, 1.1]) for(const sb of [-1.1, 1.1]){
      const fa = fwdOf(a.h), fb = fwdOf(b.h); const ax = a.x + fa.x*sa, az = a.z + fa.z*sa, bx = b.x + fb.x*sb, bz = b.z + fb.z*sb;
      const ex = bx - ax, ez = bz - az, e = Math.hypot(ex, ez), min = 1.95; if(e >= min || e < 1e-3) continue;
      const nx = ex/e, nz = ez/e, push = (min - e)/2; a.x -= nx*push; a.z -= nz*push; b.x += nx*push; b.z += nz*push;
      // exchange the velocity along the normal (soft)
      const wa = worldVel(a), wb = worldVel(b); const rel = (wb.x - wa.x)*nx + (wb.z - wa.z)*nz;
      if(rel < 0){ const imp = -rel*0.6; setWorldVel(a, wa.x - nx*imp, wa.z - nz*imp); setWorldVel(b, wb.x + nx*imp, wb.z + nz*imp); if(a.isPlayer || b.isPlayer) G.player.hit = Math.max(G.player.hit, Math.min(0.6, imp/10)); }
    } }
}
const worldVel = c => { const ch = Math.cos(c.h), sh = Math.sin(c.h); return { x:sh*c.vx + ch*c.vy, z:ch*c.vx - sh*c.vy }; };
const setWorldVel = (c, x, z) => { const ch = Math.cos(c.h), sh = Math.sin(c.h); c.vx = sh*x + ch*z; c.vy = ch*x - sh*z; };
let menuA = 0;
function menuCam(dt){
  const P = G.player; menuA += dt*0.12; const r = 7.5;
  camera.position.set(P.x + Math.sin(menuA)*r, P.y + 1.6, P.z + Math.cos(menuA)*r); camera.lookAt(P.x, P.y + 0.6, P.z); camera.fov = 45; camera.near = 0.1; camera.updateProjectionMatrix();
}
function resize(){ const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w/h; camera.updateProjectionMatrix(); FX.resize(); }
addEventListener('resize', resize);

/* ---------- boot ---------- */
async function boot(){
  resize();
  const t0 = performance.now();
  buildWorld(); FX.setupWater(); setupMinimap(); setupTouch();
  $('loadTxt').textContent = 'Circuit ready · ' + (TRK.L/1000).toFixed(2) + ' km · loading the cars…';
  await loadCars((url, f) => { $('loadBar').style.width = Math.round(f*100) + '%'; });
  makeCars(); gridUp(); G.cars.forEach(c => c.pose(0));
  G.envDirty = true; G.phase = 'menu'; $('loadWrap').style.display = 'none'; $('loadTxt').textContent = (TRK.L/1000).toFixed(2) + ' km · ' + (TRK.zones.length) + ' braking zones · best lap ' + (G.best ? fmt(G.best) : '—');
  document.querySelectorAll('[data-start]').forEach(b => { b.disabled = false; b.onclick = () => startRace(b.dataset.start); });
  document.querySelectorAll('[data-laps]').forEach(b => b.onclick = () => { G.laps = +b.dataset.laps; document.querySelectorAll('[data-laps]').forEach(x => x.classList.toggle('sel', x === b)); });
  $('againBtn').onclick = () => startRace(G.mode); $('menuBtn').onclick = () => showMenu();
  window.__gt3 = { G, TRK, CARSPEC, camera, scene, renderer, K };
  console.log('gt3 boot ' + Math.round(performance.now() - t0) + ' ms, track ' + TRK.L.toFixed(0) + ' m');
  frame();
  if(QS.has('auto')) startRace(QS.get('auto') === 'trial' ? 'trial' : 'race');
}
boot().catch(e => { console.error(e); $('loadTxt').textContent = 'Error: ' + e.message; });
