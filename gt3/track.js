/* Dust Yard GT3 RS — the circuit: layout, racing line, road/kerbs/runoff/barriers, queries */
'use strict';
const TRK = { P:[], N:0, L:0, ds:2, W:13, S0:0, grid:[], zones:[] };

// the layout, in metres: long pit straight, a hard hairpin, esses, a fast sweeper, a back straight, a chicane, a long left and the final corner
const LAYOUT = [
  [-650, 0], [-320, 0], [40, 0], [360, 4],
  [470, 24], [518, 80], [494, 140], [430, 160],                  // T1: heavy braking, tight right
  [350, 168], [296, 204], [268, 262],                             // T2-T3 kinks
  [286, 336], [352, 380], [452, 388],                             // T4 long right
  [560, 404], [622, 472], [612, 560],                             // T5 fast left
  [548, 622], [430, 646], [260, 650],                             // T6 onto the back straight
  [40, 650], [-150, 646],
  [-250, 636], [-284, 598], [-252, 566], [-288, 528], [-360, 514], // T7-T8 chicane
  [-480, 522], [-584, 484], [-644, 404],                          // T9 long left
  [-646, 304], [-604, 226], [-646, 150],                          // T10-T11 esses
  [-724, 112], [-770, 52], [-740, 8]                              // T12 final corner
];

function buildTrackPath(){
  const C = LAYOUT.map(p => new V3(p[0], 0, p[1]));
  const curve = new THREE.CatmullRomCurve3(C, true, 'centripetal', 0.5);
  const dense = curve.getSpacedPoints(6000);  // evenly spaced along the length
  let L = 0; for(let i = 1; i < dense.length; i++) L += dense[i].distanceTo(dense[i - 1]);
  const N = Math.round(L/TRK.ds); TRK.N = N; TRK.L = N*TRK.ds; TRK.ds = TRK.L/N;
  const pts = curve.getSpacedPoints(N).slice(0, N);
  const P = TRK.P = pts.map((p, i) => ({ x:p.x, z:p.z, y:0, h:0, k:0, s:i*TRK.ds, bank:0, rl:0, vmax:0, brake:0 }));
  for(let i = 0; i < N; i++){ const a = P[(i - 1 + N) % N], b = P[(i + 1) % N]; P[i].h = Math.atan2(b.x - a.x, b.z - a.z); }
  // curvature (signed: + is a left turn), smoothed
  const kr = P.map((p, i) => { let dh = P[(i + 1) % N].h - P[(i - 1 + N) % N].h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); return dh/(2*TRK.ds); });
  for(let pass = 0; pass < 3; pass++) for(let i = 0; i < N; i++){ let a = 0; for(let j = -3; j <= 3; j++) a += kr[(i + j + N) % N]; P[i].k = a/7; }
  // elevation: rolling hills, the same height where the loop closes
  P.forEach(p => { const u = p.s/TRK.L*Math.PI*2; p.y = 7*Math.sin(u*2 + 0.6) + 3.2*Math.sin(u*5 + 1.9) + 1.5*Math.sin(u*9 + 0.3); });
  P.forEach(p => { p.bank = clamp(-p.k*160, -1, 1)*3.5*DEG; });  // a little banking into the corners
  // start/finish on the pit straight
  TRK.S0 = 700; TRK.i0 = Math.round(TRK.S0/TRK.ds);
  buildGrid(); buildLookup(); computeRacingLine(); computeSpeedProfile(); computeRunoff();
}
const rightOf = h => new V3(-Math.cos(h), 0, Math.sin(h)), fwdOf = h => new V3(Math.sin(h), 0, Math.cos(h));
function trackPoint(i, d, out){ const p = TRK.P[((i % TRK.N) + TRK.N) % TRK.N]; out = out || new V3();
  return out.set(p.x - Math.cos(p.h)*d, p.y + Math.tan(p.bank)*d, p.z + Math.sin(p.h)*d); }

// racing line: relax the line toward the straightest path inside the track edges (minimum curvature)
function computeRacingLine(){
  const P = TRK.P, N = TRK.N, lim = TRK.W/2 - 1.9; const e = new Float32Array(N);
  const cx = P.map(p => p.x), cz = P.map(p => p.z), rx = P.map(p => -Math.cos(p.h)), rz = P.map(p => Math.sin(p.h));
  for(const m of [24, 14, 8, 5]) for(let it = 0; it < 90; it++) for(let i = 0; i < N; i++){
    const a = (i - m + N) % N, b = (i + m) % N;
    const mx = (cx[a] + rx[a]*e[a] + cx[b] + rx[b]*e[b])/2, mz = (cz[a] + rz[a]*e[a] + cz[b] + rz[b]*e[b])/2;
    const t = (mx - cx[i])*rx[i] + (mz - cz[i])*rz[i]; e[i] = clamp(lerp(e[i], t, 0.55), -lim, lim);
  }
  P.forEach((p, i) => { p.rl = e[i]; });
  // curvature of the racing line itself
  const lx = P.map((p, i) => cx[i] + rx[i]*e[i]), lz = P.map((p, i) => cz[i] + rz[i]*e[i]);
  const kk = new Float32Array(N);
  for(let i = 0; i < N; i++){ const a = (i - 4 + N) % N, b = (i + 4) % N;
    const h1 = Math.atan2(lx[i] - lx[a], lz[i] - lz[a]), h2 = Math.atan2(lx[b] - lx[i], lz[b] - lz[i]);
    let dh = Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)); const sl = Math.hypot(lx[b] - lx[a], lz[b] - lz[a])/2; kk[i] = dh/Math.max(1, sl); }
  for(let pass = 0; pass < 2; pass++){ const c = kk.slice(); for(let i = 0; i < N; i++){ let a = 0; for(let j = -2; j <= 2; j++) a += c[(i + j + N) % N]; kk[i] = a/5; } }
  P.forEach((p, i) => { p.kl = kk[i]; p.lx = lx[i]; p.lz = lz[i]; });
}
// the fastest speed the car can hold at each point of the line, then braking and acceleration limits
function computeSpeedProfile(){
  const P = TRK.P, N = TRK.N, g = 9.81;
  const vmax = P.map(p => { const k = Math.abs(p.kl); let v = 90; for(let it = 0; it < 6; it++){ const mu = 1.42 + 0.0115*Math.min(v, 85)*0.55; v = Math.min(90, Math.sqrt(mu*g/Math.max(k, 1e-5))); } return v; });
  const v = vmax.slice();
  for(let rep = 0; rep < 3; rep++){
    for(let i = N - 1; i >= 0 + (rep ? -N : 0); i--){ const a = (i % N + N) % N, b = (a + 1) % N; const dec = 11.5 + 0.0016*v[b]*v[b]; v[a] = Math.min(v[a], Math.sqrt(v[b]*v[b] + 2*dec*TRK.ds)); }
    for(let i = 0; i < N*2; i++){ const a = i % N, b = (a + 1) % N; const acc = Math.max(1.2, 9.0 - 0.00105*v[a]*v[a]); v[b] = Math.min(v[b], Math.sqrt(v[a]*v[a] + 2*acc*TRK.ds)); }
  }
  P.forEach((p, i) => { p.vmax = v[i]; });
  // braking zones: where the line speed drops fast (skid marks, distance boards)
  for(let i = 0; i < N; i++){ const d = v[(i + 1) % N] - v[i]; P[i].brake = clamp(-d/0.18, 0, 1); }
  const br = P.map(p => p.brake); for(let i = 0; i < N; i++){ let a = 0; for(let j = -10; j <= 10; j++) a += br[(i + j + N) % N]; P[i].brake = Math.min(1, a/8); }
  // corners, for kerbs, gravel, boards
  TRK.zones = [];
  let inB = false, st = 0;
  for(let i = 0; i < N*1; i++){ const b = P[i].brake > 0.35; if(b && !inB){ inB = true; st = i; } if(!b && inB){ inB = false; TRK.zones.push({ a:st, b:i, vIn:v[st], vOut:Math.min(...v.slice(st, i + 1)) }); } }
}
// what lies beside the road at each point: kerbs, grass, gravel traps, and how far away the barrier is
function computeRunoff(){
  const P = TRK.P, N = TRK.N;
  P.forEach((p, i) => {
    const ak = Math.abs(p.k); p.kerbL = 0; p.kerbR = 0;
    let kmax = 0; for(let j = -14; j <= 14; j++) kmax = Math.max(kmax, Math.abs(P[(i + j + N) % N].k));
    if(kmax > 1/260){ p.kerbL = 1; p.kerbR = 1; }
    // outside of a corner: the side away from the turn (left turn: right side is outside)
    let kw = 0; for(let j = 0; j < 40; j++) kw += P[(i + j) % N].k;  // what is coming: run-off is needed past the corner
    const outside = kw > 0 ? 1 : -1, sharp = Math.abs(kw)/40;
    const gravel = sharp > 1/140 && P[i].brake > 0.05 || sharp > 1/90;
    p.gravelOut = gravel ? outside : 0;
    const base = 11 + fbm(p.s*0.01, 3.3, 2)*8;
    const out = gravel ? 26 + sharp*1800 : base, inn = 8 + fbm(p.s*0.013, 7.1, 2)*6;
    p.bR = TRK.W/2 + (outside > 0 ? out : inn); p.bL = TRK.W/2 + (outside < 0 ? out : inn);
    const onPit = inPitStraight(p.s);
    if(onPit){ p.bL = TRK.W/2 + 1.6; p.bR = TRK.W/2 + 9; p.gravelOut = 0; p.pit = 1; }
  });
  // smooth the barrier lines so they run in clean curves
  for(const key of ['bL', 'bR']) for(let pass = 0; pass < 6; pass++){ const c = P.map(p => p[key]); for(let i = 0; i < N; i++){ let a = 0; for(let j = -6; j <= 6; j++) a += c[(i + j + N) % N]; P[i][key] = Math.max(TRK.W/2 + 1.6, a/13); } }
  // barriers must not cut across the track where it doubles back: cap by distance to other parts of the circuit
  P.forEach((p, i) => { for(const side of [-1, 1]){ const key = side < 0 ? 'bL' : 'bR'; let d = p[key];
      for(let t = TRK.W/2 + 2; t < d; t += 2){ const q = trackPoint(i, side*t); const hit = trackQueryRaw(q.x, q.z); if(hit && Math.abs(hit.i - i) > 40 && Math.abs(hit.i - i) < N - 40 && Math.abs(hit.d) < hit.p[hit.d < 0 ? 'bL' : 'bR'] + 2){ d = Math.max(TRK.W/2 + 1.6, t - 4); break; } }
      p[key] = d; } });
}
function inPitStraight(s){ return s > 80 && s < 1060; }
function buildGrid(){
  TRK.grid = [];
  for(let k = 0; k < 6; k++){ const s = TRK.S0 - 14 - k*9; TRK.grid.push({ i:Math.round(s/TRK.ds), d:(k % 2 ? 3.1 : -3.1) }); }
}

/* ---------- spatial lookup: nearest centreline sample, lateral offset, height ---------- */
const GRID = new Map(); const GC = 24;
function buildLookup(){ GRID.clear(); TRK.P.forEach((p, i) => { const k = Math.floor(p.x/GC) + ',' + Math.floor(p.z/GC); if(!GRID.has(k)) GRID.set(k, []); GRID.get(k).push(i); }); }
function trackQueryRaw(x, z, hint){
  let best = -1, bd = 1e18; const gx = Math.floor(x/GC), gz = Math.floor(z/GC);
  for(let r = 1; r <= 4 && best < 0; r++){ for(let a = -r; a <= r; a++) for(let b = -r; b <= r; b++){ const l = GRID.get((gx + a) + ',' + (gz + b)); if(!l) continue;
      for(const i of l){ const p = TRK.P[i], d = (p.x - x)*(p.x - x) + (p.z - z)*(p.z - z); if(d < bd){ bd = d; best = i; } } } if(best >= 0 && r >= 2) break; }
  if(best < 0) return null;
  const p = TRK.P[best]; const d = (x - p.x)*(-Math.cos(p.h)) + (z - p.z)*Math.sin(p.h); const f = (x - p.x)*Math.sin(p.h) + (z - p.z)*Math.cos(p.h);
  return { i:best, p, d, s:p.s + f, f };
}
// height of the ground anywhere: the road surface (with banking) near the circuit, rolling land far away
function landHeight(x, z){ return 14*fbm(x/700 + 40, z/700 - 20, 4) - 7 + 5*fbm(x/180, z/180, 3); }
function groundHeight(x, z, q){
  q = q || trackQueryRaw(x, z);
  if(!q) return landHeight(x, z);
  const ad = Math.abs(q.d), p = q.p, road = p.y + Math.tan(p.bank)*clamp(q.d, -TRK.W/2, TRK.W/2);
  if(ad <= TRK.W/2) return road;
  const kerb = ad < TRK.W/2 + 1.25 && (q.d < 0 ? p.kerbL : p.kerbR) ? 0.05*(1 - (ad - TRK.W/2)/1.25) : 0;
  const edge = p.y + Math.tan(p.bank)*Math.sign(q.d)*TRK.W/2 - 0.04;
  const w = smooth((ad - TRK.W/2 - 2)/90);
  return lerp(edge, landHeight(x, z), w) + kerb;
}
// what is under a wheel: 0 asphalt, 1 kerb, 2 grass, 3 gravel
function surfaceAt(q){
  const ad = Math.abs(q.d), p = q.p;
  if(ad <= TRK.W/2) return 0;
  if(ad < TRK.W/2 + 1.25 && (q.d < 0 ? p.kerbL : p.kerbR)) return 1;
  if(p.gravelOut && Math.sign(q.d) === p.gravelOut && ad > TRK.W/2 + 3 && ad < (q.d < 0 ? p.bL : p.bR) - 2) return 3;
  return p.pit && q.d > 0 && ad < TRK.W/2 + 8 ? 0 : 2;
}
