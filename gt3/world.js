/* Dust Yard GT3 RS — building the circuit: road, kerbs, verges, gravel, barriers, stands, pits, gantry, trees, lake */
'use strict';
const WORLD = { group:new THREE.Group(), startLights:[], lake:null, water:null };
scene.add(WORLD.group);

// ribbon along the circuit: for each sample row, a list of [lateral offset, height] pairs; returns a BufferGeometry
function ribbon(iA, iB, rowFn, opts){
  opts = opts || {}; const N = TRK.N, pos = [], uv = [], sd = [], extra = [], idx = [];
  let cols = 0, rows = 0;
  for(let ii = iA; ii <= iB; ii++){
    const i = ((ii % N) + N) % N, p = TRK.P[i], s = ii*TRK.ds, row = rowFn(i, p);
    cols = row.length; rows++;
    const rx = -Math.cos(p.h), rz = Math.sin(p.h);
    let acc = 0;
    row.forEach((c, k) => { const d = c[0]; if(k) acc += Math.hypot(d - row[k - 1][0], c[1] - row[k - 1][1]);
      pos.push(p.x + rx*d, c[1], p.z + rz*d); uv.push(opts.uAcross ? acc/(opts.uScale || 4) : d/(opts.uScale || 4), s/(opts.vScale || 4)); sd.push(s, d);
      if(opts.extra) extra.push(...opts.extra(i, p, d)); });
  }
  for(let r = 0; r < rows - 1; r++) for(let k = 0; k < cols - 1; k++){ const a = r*cols + k, b = a + 1, c = a + cols, d = c + 1; if(opts.flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSD', new THREE.Float32BufferAttribute(sd, 2));
  if(opts.extra) g.setAttribute('aX', new THREE.Float32BufferAttribute(extra, opts.extraSize || 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}
const roadY = (p, d) => p.y + Math.tan(p.bank)*d;
const edgeY = (p, side) => roadY(p, side*TRK.W/2) - 0.035;
function vergeY(i, p, d){ const side = Math.sign(d) || 1, ad = Math.abs(d); const x = p.x - Math.cos(p.h)*d, z = p.z + Math.sin(p.h)*d;
  return lerp(edgeY(p, side), landHeight(x, z), smooth((ad - TRK.W/2 - 2)/90)); }
// contiguous runs of samples where fn(i) is true (wrapping round the loop)
function runs(fn){ const N = TRK.N, out = []; let st = -1;
  for(let i = 0; i < N; i++){ const v = fn(i); if(v && st < 0) st = i; if(!v && st >= 0){ out.push([st, i - 1]); st = -1; } }
  if(st >= 0){ if(out.length && out[0][0] === 0){ out[0][0] = st - N; } else out.push([st, N - 1]); }
  return out; }

function buildRoad(){
  const W = TRK.W, N = TRK.N;
  const mat = new THREE.MeshStandardMaterial({ map:TEX.asphalt, roughnessMap:TEX.asphaltH, normalMap:TEX.asphaltN, normalScale:new THREE.Vector2(0.7, 0.7), roughness:1.0, metalness:0, envMapIntensity:0.45 });
  [TEX.asphalt, TEX.asphaltH, TEX.asphaltN].forEach(t => t.repeat.set(1, 1));
  const g = ribbon(0, N, (i, p) => { const r = []; for(let k = 0; k <= 10; k++){ const d = -W/2 + W*k/10; r.push([d, roadY(p, d)]); } return r; },
    { uScale:5, vScale:5, extra:(i, p) => [p.rl, p.brake] });
  const gridS = TRK.grid.map(g => [g.i*TRK.ds, g.d]);
  mat.onBeforeCompile = sh => {
    sh.uniforms.uW = { value:W }; sh.uniforms.uS0 = { value:TRK.S0 }; sh.uniforms.uL = { value:TRK.L };
    sh.uniforms.uGrid = { value:gridS.map(a => new THREE.Vector2(a[0], a[1])) };
    sh.vertexShader = 'attribute vec2 aSD; attribute vec2 aX; varying vec2 vSD; varying vec2 vX;\n' + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n vSD = aSD; vX = aX;');
    sh.fragmentShader = `uniform float uW, uS0, uL; uniform vec2 uGrid[6]; varying vec2 vSD; varying vec2 vX;
      float rh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
      float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(rh(i), rh(i + vec2(1, 0)), f.x), mix(rh(i + vec2(0, 1)), rh(i + vec2(1, 1)), f.x), f.y); }
      float paint = 0.0; float rub = 0.0;
` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float s = vSD.x, d = vSD.y, ad = abs(d);
        rub = exp(-pow(d - vX.x, 2.0)/5.5) + 0.5*exp(-pow(d - vX.x - 1.55, 2.0)/1.2) + 0.5*exp(-pow(d - vX.x + 1.55, 2.0)/1.2);
        rub *= 0.55 + 0.45*rn(vec2(s*0.05, d*0.4));
        diffuseColor.rgb *= 1.0 - 0.22*clamp(rub, 0.0, 1.3);                                  // the rubbered-in racing line
        float skid = vX.y*smoothstep(0.35, 0.9, rn(vec2(d*2.2, s*0.02)))*smoothstep(0.2, 1.0, rub);
        diffuseColor.rgb *= 1.0 - 0.45*skid;                                                   // brake marks
        paint = step(uW*0.5 - 0.62, ad)*step(ad, uW*0.5 - 0.3);                                // white edge lines
        float ds0 = s - uS0; if(ds0 < -uL*0.5) ds0 += uL; if(ds0 > uL*0.5) ds0 -= uL;
        paint = max(paint, step(abs(ds0), 0.3));                                              // start / finish line
        float chk = step(abs(ds0 - 1.9), 1.5)*mod(floor(d/0.75) + floor((ds0 - 0.4)/0.75), 2.0);
        for(int k = 0; k < 6; k++){ vec2 gp = uGrid[k]; float gs = s - gp.x, gd = d - gp.y;
          float box = step(abs(gd), 1.25)*step(abs(gs), 0.12) + step(abs(abs(gd) - 1.25), 0.1)*step(0.0, gs)*step(gs, 1.6);
          paint = max(paint, clamp(box, 0.0, 1.0)); }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.82, 0.8), paint*0.9);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04), chk*0.85*step(ad, uW*0.5 - 0.7));
      }`).replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor*0.95 + 0.12, 0.55, 0.98); roughnessFactor -= 0.12*clamp(rub, 0.0, 1.0) + 0.25*paint;`);
  };
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; WORLD.group.add(m); WORLD.road = m;
}

function buildKerbs(){
  const stripes = canvasTex(64, 256, (x, w, h) => { x.fillStyle = '#d8261d'; x.fillRect(0, 0, w, h/2); x.fillStyle = '#eeeeea'; x.fillRect(0, h/2, w, h/2);
    speckle(x, w, h, 900, ['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.1)'], 1, 2); });
  const mat = new THREE.MeshStandardMaterial({ map:stripes, roughness:0.55, metalness:0, envMapIntensity:0.6 });
  for(const side of [-1, 1]){
    for(const [a, b] of runs(i => TRK.P[i][side < 0 ? 'kerbL' : 'kerbR'])){
      const g = ribbon(a, b + 1, (i, p) => { const e = edgeY(p, side) + 0.035; return [[side*TRK.W/2 - side*0.02, e], [side*(TRK.W/2 + 0.35), e + 0.055], [side*(TRK.W/2 + 0.9), e + 0.05], [side*(TRK.W/2 + 1.25), e - 0.01]]; },
        { uScale:2, vScale:3.2, flip:side < 0 });
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; WORLD.group.add(m);
    }
  }
}

function buildVerges(){
  const grassMat = new THREE.MeshStandardMaterial({ map:TEX.grass, normalMap:TEX.grassN, vertexColors:true, normalScale:new THREE.Vector2(0.6, 0.6), roughness:0.95, metalness:0, envMapIntensity:0.3 });
  TEX.grass.repeat.set(1, 1);
  for(const side of [-1, 1]){
    const key = side < 0 ? 'bL' : 'bR';
    const g = ribbon(0, TRK.N, (i, p) => { const r = []; const b = p[key] + 6;
      for(let k = 0; k <= 7; k++){ const d = side*(TRK.W/2 + (b - TRK.W/2)*Math.pow(k/7, 1.4)); r.push([d, vergeY(i, p, d) - (k ? 0.02 : 0.0)]); } return r; },
      { uScale:6, vScale:6, flip:side < 0 });
    // mown stripes along the track and big soft patches, so the grass isn't one flat green
    const pos = g.attributes.position, sd = g.attributes.aSD, col = new Float32Array(pos.count*3);
    for(let v = 0; v < pos.count; v++){ const x = pos.getX(v), z = pos.getZ(v), sv = sd.getX(v), dv = Math.abs(sd.getY(v));
      const f = fbm(x/90, z/90, 3), stripe = (Math.floor(sv/9) % 2 ? 0.9 : 1.0), k = lerp(stripe, 1, smooth((dv - 30)/20));
      col[v*3] = (0.66 + f*0.3)*k; col[v*3 + 1] = (0.6 + f*0.2)*k; col[v*3 + 2] = (0.42 + f*0.12)*k; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, grassMat); m.receiveShadow = true; WORLD.group.add(m);
  }
  // gravel traps on the outside of the heavy corners
  const gMat = new THREE.MeshStandardMaterial({ map:TEX.gravel, normalMap:TEX.gravelN, roughness:1, metalness:0, envMapIntensity:0.25 });
  for(const side of [-1, 1]){
    const key = side < 0 ? 'bL' : 'bR';
    for(const [a, b] of runs(i => TRK.P[i].gravelOut === side && !TRK.P[i].pit)){
      if(b - a < 8) continue;
      const g = ribbon(a, b, (i, p) => { const r = []; const from = TRK.W/2 + 3, to = Math.max(from + 2, p[key] - 2); const t = smooth(Math.min(i - a, b - i)/8);
        const to2 = lerp(from + 1, to, t);
        for(let k = 0; k <= 5; k++){ const d = side*lerp(from, to2, k/5); r.push([d, vergeY(i, p, d) + 0.03]); } return r; },
        { uScale:4, vScale:4, flip:side < 0 });
      const m = new THREE.Mesh(g, gMat); m.receiveShadow = true; WORLD.group.add(m);
    }
  }
  // pit lane and its apron (left of the pit straight), plain asphalt
  const aMat = new THREE.MeshStandardMaterial({ map:TEX.asphalt, normalMap:TEX.asphaltN, roughness:0.85, metalness:0, color:0xd8d8d8 });
  for(const [a, b] of runs(i => TRK.P[i].pit)){
    const g = ribbon(a, b, (i, p) => [[-(TRK.W/2 + 1.7), edgeY(p, -1) + 0.02], [-(TRK.W/2 + 17), edgeY(p, -1) + 0.02]], { uScale:5, vScale:5, flip:true });
    WORLD.group.add(Object.assign(new THREE.Mesh(g, aMat), { receiveShadow:true }));
    const g2 = ribbon(a, b, (i, p) => [[TRK.W/2 + 0.02, edgeY(p, 1) + 0.005], [TRK.W/2 + 8.5, edgeY(p, 1) + 0.005]], { uScale:5, vScale:5 });
    WORLD.group.add(Object.assign(new THREE.Mesh(g2, aMat), { receiveShadow:true }));
  }
}

function buildTerrain(){
  // fine terrain around the circuit, pushed below the verges near the track, and a coarse ring out to the horizon
  const cx = -75, cz = 325, S = 2600, n = 260;
  const g = new THREE.PlaneGeometry(S, S, n, n); g.rotateX(-Math.PI/2);
  const pos = g.attributes.position, col = new Float32Array(pos.count*3), c = new THREE.Color();
  for(let v = 0; v < pos.count; v++){
    const x = pos.getX(v) + cx, z = pos.getZ(v) + cz; const q = trackQueryRaw(x, z);
    let y = landHeight(x, z);
    if(q){ const b = Math.max(q.p.bL, q.p.bR) + 8; const ad = Math.abs(q.d); const near = q.p.y - 1.4;
      y = ad < b ? Math.min(near, groundHeight(x, z, q) - 1.2) : lerp(groundHeight(x, z, q) - 0.6, y, smooth((ad - b)/40)); }
    if(WORLD.lake){ const L = WORLD.lake, dl = Math.hypot((x - L.x)/L.rx, (z - L.z)/L.rz); if(dl < 1.25) y = Math.min(y, lerp(L.y - 3.5, y, smooth((dl - 0.85)/0.4))); }
    pos.setY(v, y);
    const f = fbm(x/90, z/90, 3); c.setRGB(0.66 + f*0.3, 0.6 + f*0.2, 0.42 + f*0.12); col[v*3] = c.r; col[v*3 + 1] = c.g; col[v*3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  TEX.grassFar = TEX.grass.clone(); TEX.grassFar.needsUpdate = true; TEX.grassFar.repeat.set(S/7, S/7);
  const grassN = TEX.grassN.clone(); grassN.needsUpdate = true; grassN.repeat.set(S/7, S/7);
  const mat = new THREE.MeshStandardMaterial({ map:TEX.grassFar, normalMap:grassN, vertexColors:true, roughness:0.96, metalness:0, envMapIntensity:0.3 });
  const m = new THREE.Mesh(g, mat); m.position.set(cx, 0, cz); m.receiveShadow = true; WORLD.group.add(m);
  // far land: a big disc with hills, fading into the haze
  const gf = new THREE.RingGeometry(1250, 7000, 64, 12); gf.rotateX(-Math.PI/2);
  const pf = gf.attributes.position; for(let v = 0; v < pf.count; v++){ const x = pf.getX(v) + cx, z = pf.getZ(v) + cz, r = Math.hypot(pf.getX(v), pf.getZ(v));
    pf.setY(v, landHeight(x, z) - 1 + smooth((r - 1800)/3000)*(60*fbm(x/1500, z/1500, 3) + 20)); }
  gf.computeVertexNormals();
  const mf = new THREE.Mesh(gf, new THREE.MeshStandardMaterial({ color:0x6f8a4e, roughness:1, metalness:0 })); mf.position.set(cx, 0, cz); WORLD.group.add(mf);
}

function buildBarriers(){
  const steel = new THREE.MeshStandardMaterial({ color:0xc9cdd1, metalness:0.85, roughness:0.32 });
  const concrete = new THREE.MeshStandardMaterial({ map:TEX.concrete, normalMap:TEX.concreteN, color:0xf0f0ec, roughness:0.85 });
  const fenceMat = new THREE.MeshStandardMaterial({ map:TEX.fence, alphaTest:0.5, transparent:false, side:THREE.DoubleSide, metalness:0.6, roughness:0.5 });
  TEX.fence.repeat.set(1, 1);
  const posts = [], tyres = [], fposts = [];
  for(const side of [-1, 1]){
    const key = side < 0 ? 'bL' : 'bR';
    const type = i => { const p = TRK.P[i]; if(p.pit) return 'wall'; if(p.gravelOut === side) return 'tyre'; return 'armco'; };
    // armco: a double steel rail, posts every 4 m
    for(const [a, b] of runs(i => type(i) === 'armco')){
      const g = ribbon(a, b + 1, (i, p) => { const d = side*p[key], y = vergeY(i, p, d); return [[d, y + 0.3], [d, y + 0.52], [d + side*0.08, y + 0.6], [d, y + 0.68], [d, y + 0.82]]; }, { uScale:1, vScale:4, uAcross:true });
      const m = new THREE.Mesh(g, Object.assign(steel.clone(), { side:THREE.DoubleSide })); m.castShadow = true; m.receiveShadow = true; WORLD.group.add(m);
      for(let i = a; i <= b; i += 2){ const ii = ((i % TRK.N) + TRK.N) % TRK.N, p = TRK.P[ii]; const d = side*(p[key] + 0.12); posts.push([trackPointY(ii, d, vergeY(ii, p, d)), p.h]); }
    }
    // tyre walls: stacks of three, red / white / blue bands
    for(const [a, b] of runs(i => type(i) === 'tyre')){
      for(let ii = a; ii <= b; ii++){ const i = ((ii % TRK.N) + TRK.N) % TRK.N, p = TRK.P[i];
        for(let t = 0; t < 3; t++){ const d = side*(p[key] + 0.35), pt = trackPointY(i, d, vergeY(i, p, d)); tyres.push([pt, ii]);
          const d2 = side*(p[key] + 0.35), pt2 = trackPointY(i, d2, vergeY(i, p, d2)); pt2.addScaledVector(fwdOf(p.h), TRK.ds*0.5); tyres.push([pt2, ii + 0.5]); break; } }
    }
    // concrete walls with catch fencing along the pit straight
    for(const [a, b] of runs(i => type(i) === 'wall')){
      const g = ribbon(a, b + 1, (i, p) => { const d = side*p[key], y = vergeY(i, p, d); return [[d, y - 0.2], [d, y + 1.05], [d + side*0.35, y + 1.05], [d + side*0.35, y - 0.2]]; }, { uScale:1.5, vScale:3, uAcross:true, flip:side < 0 });
      const m = new THREE.Mesh(g, concrete); m.castShadow = true; m.receiveShadow = true; WORLD.group.add(m);
      const gf = ribbon(a, b + 1, (i, p) => { const d = side*(p[key] + 0.2), y = vergeY(i, p, d); return [[d, y + 1.05], [d, y + 4.2]]; }, { uScale:1.6, vScale:1.6, uAcross:true });
      WORLD.group.add(new THREE.Mesh(gf, fenceMat));
      for(let i = a; i <= b; i += 3){ const ii = ((i % TRK.N) + TRK.N) % TRK.N, p = TRK.P[ii], d = side*(p[key] + 0.2); fposts.push([trackPointY(ii, d, vergeY(ii, p, d) + 1.05), p.h]); }
    }
  }
  const m4 = new THREE.Matrix4(), q = new Q4(), up = new V3(0, 1, 0), one = new V3(1, 1, 1);
  const postG = new THREE.BoxGeometry(0.1, 0.9, 0.1); postG.translate(0, 0.45, 0);
  const P1 = new THREE.InstancedMesh(postG, steel, posts.length); posts.forEach(([p, h], k) => { q.setFromAxisAngle(up, h); m4.compose(p, q, one); P1.setMatrixAt(k, m4); }); P1.castShadow = true; WORLD.group.add(P1);
  const fpG = new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6); fpG.translate(0, 1.6, 0);
  const P2 = new THREE.InstancedMesh(fpG, steel, fposts.length); fposts.forEach(([p, h], k) => { m4.compose(p, q.identity(), one); P2.setMatrixAt(k, m4); }); WORLD.group.add(P2);
  const tyG = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 14, 1, false); tyG.translate(0, 0.13, 0);
  const tyM = new THREE.MeshStandardMaterial({ roughness:0.75, metalness:0 });
  const T = new THREE.InstancedMesh(tyG, tyM, tyres.length*3); const cc = new THREE.Color(); let n = 0;
  const bands = [0xd8261d, 0xeeeeea, 0x1d4fd8];
  tyres.forEach(([p, ii]) => { for(let t = 0; t < 3; t++){ m4.compose(new V3(p.x, p.y + t*0.26, p.z), q.identity(), one); T.setMatrixAt(n, m4); cc.setHex(bands[Math.floor(ii/3) % 3]).multiplyScalar(t === 1 ? 0.55 : 0.85); T.setColorAt(n, cc); n++; } });
  T.count = n; T.castShadow = true; T.receiveShadow = true; WORLD.group.add(T);
}
function trackPointY(i, d, y){ const p = TRK.P[i]; return new V3(p.x - Math.cos(p.h)*d, y, p.z + Math.sin(p.h)*d); }

/* ---------- grandstands with crowds ---------- */
function buildStands(){
  const m4 = new THREE.Matrix4(), q = new Q4(), up = new V3(0, 1, 0), one = new V3(1, 1, 1), c = new THREE.Color();
  const standMat = new THREE.MeshStandardMaterial({ map:TEX.concrete, color:0xbfc4c9, roughness:0.8 });
  const seatMat = new THREE.MeshStandardMaterial({ color:0x1f4da8, roughness:0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color:0xe8e8e8, roughness:0.45, metalness:0.3, side:THREE.DoubleSide });
  const people = [], cols = [];
  const stands = [];
  // main grandstand opposite the pits, and stands at the outside of the three biggest braking zones
  stands.push({ a:Math.round((TRK.S0 - 330)/TRK.ds), b:Math.round((TRK.S0 + 240)/TRK.ds), side:1, gap:2, tiers:16 });
  TRK.zones.slice().sort((x, y) => (y.vIn - y.vOut) - (x.vIn - x.vOut)).slice(0, 3).forEach(z => {
    const P = TRK.P[z.b]; let k = 0; for(let j = 0; j < 30; j++) k += TRK.P[(z.b + j) % TRK.N].k; const side = k > 0 ? 1 : -1;
    stands.push({ a:z.a - 20, b:z.a + 70, side, gap:4, tiers:11 }); });
  for(const st of stands){
    const key = st.side < 0 ? 'bL' : 'bR';
    const base = i => TRK.P[i][key] + st.gap;
    const g = ribbon(st.a, st.b, (i, p) => { const r = []; const b0 = base(i), y0 = vergeY(i, p, st.side*b0);
      for(let t = 0; t < st.tiers; t++){ const d = st.side*(b0 + t*0.95), y = y0 + 0.6 + t*0.55; r.push([d, y], [d + st.side*0.95, y]); }
      r.push([st.side*(b0 + st.tiers*0.95), y0 - 0.5]); return r; }, { uScale:2, vScale:2, uAcross:true, flip:st.side < 0 });
    WORLD.group.add(Object.assign(new THREE.Mesh(g, standMat), { castShadow:true, receiveShadow:true }));
    const gr = ribbon(st.a, st.b, (i, p) => { const b0 = base(i), y0 = vergeY(i, p, st.side*b0); return [[st.side*(b0 - 1.5), y0 + 0.6 + st.tiers*0.55 + 3.2], [st.side*(b0 + st.tiers*0.95 + 0.5), y0 + 0.6 + st.tiers*0.55 + 4.6]]; }, { uScale:3, vScale:3 });
    WORLD.group.add(Object.assign(new THREE.Mesh(gr, roofMat), { castShadow:true, receiveShadow:true }));
    for(let ii = st.a; ii <= st.b; ii++){ const i = ((ii % TRK.N) + TRK.N) % TRK.N, p = TRK.P[i];
      for(let t = 0; t < st.tiers; t++) for(const sub of [0, 0.5]){ if(rnd() < 0.2) continue;
        const d = st.side*(base(i) + t*0.95 + 0.45), y = vergeY(i, p, st.side*base(i)) + 0.6 + t*0.55; const pt = trackPointY(i, d, y).addScaledVector(fwdOf(p.h), sub*TRK.ds);
        people.push([pt, p.h + (st.side > 0 ? -Math.PI/2 : Math.PI/2)]); } }
  }
  // crowd: little figures in random shirt colours
  const bodyG = new THREE.BoxGeometry(0.36, 0.75, 0.26); bodyG.translate(0, 0.37, 0);
  const headG = new THREE.BoxGeometry(0.19, 0.22, 0.2); headG.translate(0, 0.86, 0);
  const merged = THREE.BufferGeometryUtils ? THREE.BufferGeometryUtils.mergeBufferGeometries([bodyG, headG]) : bodyG;
  const crowd = new THREE.InstancedMesh(merged, new THREE.MeshStandardMaterial({ roughness:0.8 }), people.length);
  const shirts = [0xd62828, 0xf2f2f2, 0x1d3557, 0xffb703, 0x2a9d8f, 0xe76f51, 0x111111, 0x8ecae6, 0xfb8500, 0x6a4c93];
  people.forEach(([p, h], k) => { q.setFromAxisAngle(up, h + (rnd() - 0.5)*0.6); m4.compose(p, q, one); crowd.setMatrixAt(k, m4); c.setHex(shirts[(rnd()*shirts.length)|0]); crowd.setColorAt(k, c); });
  crowd.castShadow = false; crowd.receiveShadow = true; WORLD.group.add(crowd);
  WORLD.stands = stands;
}

/* ---------- pit building, start gantry, LED boards, bridge, boards, marshal posts ---------- */
function buildPits(){
  const a = TRK.P[Math.round(140/TRK.ds)], b = TRK.P[Math.round(1020/TRK.ds)];
  const A = trackPoint(Math.round(140/TRK.ds), -(TRK.W/2 + 25)), B = trackPoint(Math.round(1020/TRK.ds), -(TRK.W/2 + 25));
  const len = A.distanceTo(B), mid = A.clone().add(B).multiplyScalar(0.5), h = Math.atan2(B.x - A.x, B.z - A.z);
  const grp = new THREE.Group(); grp.position.copy(mid); grp.position.y = (a.y + b.y)/2 - 0.2; grp.rotation.y = h; WORLD.group.add(grp);
  const garageTex = canvasTex(1024, 128, (x, w, h2) => { x.fillStyle = '#dfe2e6'; x.fillRect(0, 0, w, h2);
    for(let i = 0; i < 16; i++){ const gx = i*64 + 6; x.fillStyle = '#1a1d22'; x.fillRect(gx, 20, 52, 108); x.fillStyle = ['#c8102e', '#003da5', '#ffcc00', '#222', '#00843d'][i % 5]; x.fillRect(gx, 8, 52, 10); } });
  garageTex.repeat.set(len/160, 1);
  const lower = new THREE.Mesh(new THREE.BoxGeometry(16, 6, len), [0, 1, 2, 3, 4, 5].map(k => new THREE.MeshStandardMaterial(k === 0 ? { map:garageTex, roughness:0.6 } : { color:0xd6d9dd, roughness:0.7 })));
  lower.position.set(-8 + 8, 3, 0); grp.add(lower);
  // upper level: dark glass all along (reflects the sky and the cars), roof with a thin overhang
  const glass = new THREE.MeshPhysicalMaterial({ color:0x18222c, metalness:0.9, roughness:0.05, envMapIntensity:1.6, clearcoat:1, clearcoatRoughness:0.03 });
  const upper = new THREE.Mesh(new THREE.BoxGeometry(14, 5, len), glass); upper.position.set(1, 8.5, 0); grp.add(upper);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(20, 0.6, len + 4), new THREE.MeshStandardMaterial({ color:0xf2f2f2, roughness:0.4, metalness:0.2 })); roof.position.set(0, 11.3, 0); grp.add(roof);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(60, 3.4), new THREE.MeshStandardMaterial({ map:textTex('DUST YARD · GT3 RS CUP', '#0b0d10', '#ffffff', 2048, 128), emissive:0xffffff, emissiveMap:textTex('DUST YARD · GT3 RS CUP', '#000000', '#ffffff', 2048, 128), emissiveIntensity:1.6, roughness:0.4 }));
  sign.position.set(8.05, 13.4, 0); sign.rotation.y = Math.PI/2; grp.add(sign);
  [lower, upper, roof].forEach(o => { o.castShadow = true; o.receiveShadow = true; });
  // control tower near the line
  const tw = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, 26, 16), new THREE.MeshStandardMaterial({ color:0xe9ecef, roughness:0.5 }));
  const S0p = trackPoint(TRK.i0, -(TRK.W/2 + 40)); tw.position.set(S0p.x, S0p.y + 13, S0p.z); tw.castShadow = true; WORLD.group.add(tw);
  const twg = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 6, 5, 16), glass); twg.position.set(S0p.x, S0p.y + 28, S0p.z); WORLD.group.add(twg);

  // LED boards along the pit wall and the grandstand wall: bright panels that bloom
  const ledT = textTex(['DUST YARD', 'GT3 RS', 'DUST YARD', 'RACE DAY'], '#000000', '#ffffff', 2048, 128);
  const ledCols = [0xff2d55, 0x2f7dff, 0xffffff];
  for(const side of [-1, 1]){
    const key = side < 0 ? 'bL' : 'bR';
    for(const [ra, rb] of runs(i => TRK.P[i].pit)){
      for(let i0 = ra; i0 < rb - 20; i0 += 24){
        const g = ribbon(i0, i0 + 20, (i, p) => { const d = side*(p[key] - 0.05), y = vergeY(i, p, d); return [[d, y + 0.25], [d, y + 0.98]]; }, { uScale:0.7, vScale:40, uAcross:true, flip:side < 0 });
        const uv = g.attributes.uv; for(let k = 0; k < uv.count; k++){ const v = uv.getY(k); uv.setXY(k, v - Math.floor(i0*TRK.ds/40), uv.getX(k)*1.35); }
        const col = new THREE.Color(ledCols[(i0/24|0) % 3]);
        WORLD.group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color:0x050505, emissive:col, emissiveMap:ledT, emissiveIntensity:2.6, roughness:0.35 })));
      }
    }
  }
}
function buildGantry(){
  const i = TRK.i0 + 6, p = TRK.P[i], grp = new THREE.Group(); const c = trackPoint(i, 0); grp.position.copy(c); grp.rotation.y = p.h; WORLD.group.add(grp);
  const steel = new THREE.MeshStandardMaterial({ color:0x2a2d31, roughness:0.45, metalness:0.7 });
  for(const s of [-1, 1]){ const col = new THREE.Mesh(new THREE.BoxGeometry(0.7, 8.2, 0.7), steel); col.position.set(s*(TRK.W/2 + 1.9), 4.1, 0); col.castShadow = true; grp.add(col); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(TRK.W + 4.5, 1.5, 0.9), steel); beam.position.set(0, 7.4, 0); beam.castShadow = true; grp.add(beam);
  const ban = new THREE.Mesh(new THREE.PlaneGeometry(TRK.W + 4.4, 1.2), new THREE.MeshStandardMaterial({ map:textTex('DUST YARD', '#c8102e', '#ffffff', 1024, 96), roughness:0.5 }));
  ban.position.set(0, 7.4, -0.46); ban.rotation.y = Math.PI; grp.add(ban);
  // five light pods, two red lamps each, facing the grid
  WORLD.startLights = [];
  for(let k = 0; k < 5; k++){
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.5), steel); pod.position.set((k - 2)*1.3, 6.1, -0.2); grp.add(pod);
    const mat = new THREE.MeshStandardMaterial({ color:0x220000, emissive:0xff1a0a, emissiveIntensity:0.0, roughness:0.3 });
    for(const yy of [0.22, -0.24]){ const l = new THREE.Mesh(new THREE.CircleGeometry(0.19, 16), mat); l.position.set(0, yy, -0.26); l.rotation.y = Math.PI; pod.add(l); }
    WORLD.startLights.push(mat);
  }
}
function buildBridge(){
  // footbridge over the back straight, with a banner
  const i = Math.round((TRK.L*0.53)/TRK.ds), p = TRK.P[i], c = trackPoint(i, 0);
  const grp = new THREE.Group(); grp.position.copy(c); grp.rotation.y = p.h; WORLD.group.add(grp);
  const w = Math.max(p.bL, p.bR)*2 + 6;
  const mat = new THREE.MeshStandardMaterial({ map:TEX.concrete, color:0xdedede, roughness:0.75 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 1.0, 3.6), mat); deck.position.set((p.bL - p.bR)/2*0, 7.2, 0); deck.castShadow = true; deck.receiveShadow = true; grp.add(deck);
  for(const s of [-1, 1]){ const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 3), mat); leg.position.set(s*(w/2 - 0.6), 3, 0); leg.castShadow = true; grp.add(leg); }
  const bt = textTex('DUST YARD  ·  RACE DAY  ·  GT3 RS', '#ffcc00', '#111111', 2048, 128);
  for(const sgn of [-1, 1]){ const b = new THREE.Mesh(new THREE.PlaneGeometry(TRK.W + 10, 1.5), new THREE.MeshStandardMaterial({ map:bt, roughness:0.55 })); b.position.set(0, 7.2, sgn*1.82); if(sgn < 0) b.rotation.y = Math.PI; grp.add(b); }
}
function buildBoards(){
  // 300 / 200 / 100 m boards before the big braking zones, and orange marshal posts round the lap
  const texs = { 300:textTex('300', '#ffffff', '#111111', 256, 128), 200:textTex('200', '#ffffff', '#111111', 256, 128), 100:textTex('100', '#ffffff', '#111111', 256, 128) };
  const post = new THREE.MeshStandardMaterial({ color:0x444444, roughness:0.6 });
  TRK.zones.filter(z => z.vIn - z.vOut > 14).forEach(z => {
    let k = 0; for(let j = 0; j < 30; j++) k += TRK.P[(z.b + j) % TRK.N].k; const side = k > 0 ? 1 : -1;
    [300, 200, 100].forEach(dist => { const i = ((z.a - Math.round(dist/TRK.ds)*0.6 + TRK.N) % TRK.N) | 0, p = TRK.P[i], d = side*(TRK.W/2 + 3.2);
      const pt = trackPointY(i, d, vergeY(i, p, d)); const b = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshStandardMaterial({ map:texs[dist], roughness:0.6, side:THREE.DoubleSide }));
      b.position.set(pt.x, pt.y + 1.2, pt.z); b.rotation.y = p.h + Math.PI; WORLD.group.add(b);
      const pp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.0, 0.08), post); pp.position.set(pt.x, pt.y + 0.5, pt.z); WORLD.group.add(pp); });
  });
  const hutG = new THREE.BoxGeometry(2.2, 2.4, 2.2); hutG.translate(0, 1.2, 0);
  const huts = []; for(let s = 150; s < TRK.L; s += 380){ const i = Math.round(s/TRK.ds), p = TRK.P[i]; if(p.pit) continue; const side = p.gravelOut ? -p.gravelOut : (i % 2 ? 1 : -1); const d = side*(p[side < 0 ? 'bL' : 'bR'] + 2.5); huts.push([trackPointY(i, d, vergeY(i, p, d)), p.h]); }
  const H = new THREE.InstancedMesh(hutG, new THREE.MeshStandardMaterial({ color:0xf47b20, roughness:0.6 }), huts.length); const m4 = new THREE.Matrix4(), q = new Q4();
  huts.forEach(([pt, h], k) => { m4.compose(pt, q.setFromAxisAngle(new V3(0, 1, 0), h), new V3(1, 1, 1)); H.setMatrixAt(k, m4); }); H.castShadow = true; WORLD.group.add(H);
}

/* ---------- trees: procedural, instanced, in woods and clumps ---------- */
function buildTrees(){
  const pts = []; const lake = WORLD.lake;
  for(let t = 0; t < 26000 && pts.length < 5200; t++){
    const x = -1350 + rnd()*2550, z = -950 + rnd()*2550;
    if(fbm(x/260 + 5, z/260 - 3, 3) < 0.47) continue;
    const q = trackQueryRaw(x, z); if(q){ const b = Math.max(q.p.bL, q.p.bR); if(Math.abs(q.d) < b + 14) continue; if(q.p.pit && Math.abs(q.d) < 70) continue; }
    if(lake && Math.hypot((x - lake.x)/(lake.rx + 18), (z - lake.z)/(lake.rz + 18)) < 1) continue;
    if(WORLD.stands && WORLD.stands.some(st => { const a = TRK.P[((st.a % TRK.N) + TRK.N) % TRK.N], b = TRK.P[((st.b % TRK.N) + TRK.N) % TRK.N]; const mx = (a.x + b.x)/2, mz = (a.z + b.z)/2; return Math.hypot(x - mx, z - mz) < Math.hypot(a.x - b.x, a.z - b.z)/2 + 45; })) continue;
    pts.push([x, z]);
  }
  const crownG = new THREE.IcosahedronGeometry(1, 1); const cp = crownG.attributes.position;
  for(let v = 0; v < cp.count; v++){ const x = cp.getX(v), y = cp.getY(v), z = cp.getZ(v), n = 0.82 + 0.3*fbm(x*1.7 + 3, z*1.7 + y, 2); cp.setXYZ(v, x*n, y*n*1.15, z*n); }
  { const nrm = crownG.attributes.normal, t = new V3(); for(let v = 0; v < cp.count; v++){ t.set(cp.getX(v), cp.getY(v)/1.3, cp.getZ(v)).normalize(); nrm.setXYZ(v, t.x, t.y, t.z); } }   // soft, rounded shading
  // foliage: clumps of light and dark leaves, with a matching bumpy normal map
  const leafT = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#5d7f3c'; x.fillRect(0, 0, w, h);
    for(let i = 0; i < 2600; i++){ const a = Math.random()*w, b = Math.random()*h, r = 2 + Math.random()*7; x.fillStyle = ['#3e5c26', '#4b6d2f', '#6f9446', '#80a552', '#34501f'][i % 5]; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); } });
  leafT.repeat.set(3, 2); const leafN = normalFromCanvas(leafT.userData.canvas, 2.5); leafN.repeat.set(3, 2);
  const trunkG = new THREE.CylinderGeometry(0.16, 0.28, 1, 6); trunkG.translate(0, 0.5, 0);
  const coneG = new THREE.ConeGeometry(1, 1, 8, 3); coneG.translate(0, 0.5, 0); // pines
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ map:leafT, normalMap:leafN, roughness:0.9, metalness:0 }), pts.length);
  const pines = new THREE.InstancedMesh(coneG, new THREE.MeshStandardMaterial({ roughness:0.9, metalness:0 }), pts.length);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ map:TEX.bark, roughness:0.95 }), pts.length);
  const m4 = new THREE.Matrix4(), q = new Q4(), c = new THREE.Color(); let nc = 0, np = 0;
  pts.forEach(([x, z], k) => { const y = landHeightAt(x, z), ht = 7 + rnd()*10, pine = fbm(x/400, z/400, 2) > 0.55;
    m4.compose(new V3(x, y - 0.3, z), q.identity(), new V3(1, ht*(pine ? 0.35 : 0.42), 1)); trunks.setMatrixAt(k, m4);
    if(pine){ const r = 1.8 + rnd()*1.6; m4.compose(new V3(x, y + ht*0.22, z), q.setFromAxisAngle(new V3(0, 1, 0), rnd()*6), new V3(r, ht*0.95, r)); pines.setMatrixAt(np, m4); c.setRGB(0.1 + rnd()*0.05, 0.22 + rnd()*0.08, 0.1 + rnd()*0.04); pines.setColorAt(np++, c); }
    else { const r = 2.6 + rnd()*2.8; m4.compose(new V3(x, y + ht*0.62, z), q.setFromAxisAngle(new V3(0, 1, 0), rnd()*6), new V3(r, r*(0.85 + rnd()*0.4), r)); crowns.setMatrixAt(nc, m4);
      const f = rnd(); c.setRGB(1.1 + f*0.5, 1.15 + f*0.4, 0.8 + f*0.3); crowns.setColorAt(nc++, c); } });
  crowns.count = nc; pines.count = np;
  [crowns, pines, trunks].forEach(o => { o.castShadow = true; o.receiveShadow = true; WORLD.group.add(o); });
}
function landHeightAt(x, z){ const q = trackQueryRaw(x, z); if(!q) return landHeight(x, z); const b = Math.max(q.p.bL, q.p.bR) + 8, ad = Math.abs(q.d);
  let y = landHeight(x, z); y = ad < b ? groundHeight(x, z, q) : lerp(groundHeight(x, z, q) - 0.6, y, smooth((ad - b)/40));
  if(WORLD.lake){ const L = WORLD.lake, dl = Math.hypot((x - L.x)/L.rx, (z - L.z)/L.rz); if(dl < 1.25) y = Math.min(y, lerp(L.y - 3.5, y, smooth((dl - 0.85)/0.4))); }
  return y; }

/* ---------- the lake in the infield ---------- */
function placeLake(){
  // find the infield spot furthest from the track
  let best = null, bd = 0;
  for(let x = -500; x <= 450; x += 20) for(let z = 120; z <= 560; z += 20){ const q = trackQueryRaw(x, z); if(!q) continue; const d = Math.abs(q.d) - Math.max(q.p.bL, q.p.bR); if(d > bd){ bd = d; best = [x, z]; } }
  if(!best || bd < 40) return;
  const r = Math.min(110, bd - 25);
  WORLD.lake = { x:best[0], z:best[1], rx:r, rz:r*0.62, y:landHeight(best[0], best[1]) - 1.2 };
}
function buildLake(){
  const L = WORLD.lake; if(!L) return;
  const shape = new THREE.Shape(); for(let k = 0; k <= 48; k++){ const a = k/48*Math.PI*2, n = 0.88 + 0.18*fbm(Math.cos(a)*2 + 9, Math.sin(a)*2, 2); const x = Math.cos(a)*L.rx*n, z = Math.sin(a)*L.rz*n; k ? shape.lineTo(x, z) : shape.moveTo(x, z); }
  const g = new THREE.ShapeGeometry(shape, 24); g.rotateX(-Math.PI/2);
  WORLD.water = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color:0x2a4a5a })); WORLD.water.position.set(L.x, L.y, L.z); WORLD.group.add(WORLD.water);
}

function buildWorld(){
  buildTextures(); buildTrackPath(); placeLake();
  buildRoad(); buildKerbs(); buildVerges(); buildTerrain(); buildBarriers(); buildStands(); buildPits(); buildGantry(); buildBridge(); buildBoards(); buildTrees(); buildLake();
  chunkInstances(140);
}
// splits every instanced mesh into spatial cells with honest bounding spheres, so the camera and the sun's shadow camera
// only draw the trees, posts and crowds near them (one big instanced mesh is always drawn whole)
function chunkInstances(cell){
  const list = []; WORLD.group.traverse(o => { if(o.isInstancedMesh && o.count > 64) list.push(o); });
  const m4 = new THREE.Matrix4(), p = new V3(), q = new Q4(), sc = new V3(), col = new THREE.Color();
  for(const im of list){
    im.geometry.computeBoundingSphere(); const gr = im.geometry.boundingSphere.radius + im.geometry.boundingSphere.center.length();
    const cells = new Map();
    for(let k = 0; k < im.count; k++){ im.getMatrixAt(k, m4); m4.decompose(p, q, sc);
      const key = Math.floor(p.x/cell) + ',' + Math.floor(p.z/cell); if(!cells.has(key)) cells.set(key, []); cells.get(key).push(k); }
    for(const ids of cells.values()){
      const g = im.geometry.clone(), c = new THREE.InstancedMesh(g, im.material, ids.length);
      const box = new THREE.Box3(); let smax = 0;
      ids.forEach((k, j) => { im.getMatrixAt(k, m4); c.setMatrixAt(j, m4); m4.decompose(p, q, sc); box.expandByPoint(p); smax = Math.max(smax, sc.x, sc.y, sc.z);
        if(im.instanceColor){ im.getColorAt(k, col); c.setColorAt(j, col); } });
      g.boundingSphere = new THREE.Sphere(box.getCenter(new V3()), box.getSize(new V3()).length()/2 + gr*smax);
      g.boundingBox = null;
      c.castShadow = im.castShadow; c.receiveShadow = im.receiveShadow; c.frustumCulled = true; im.parent.add(c);
    }
    im.parent.remove(im); im.geometry.dispose();
  }
}
