/* Dust Yard GT3 RS — core: renderer, scene, sky, sun, shared helpers and procedural PBR textures */
'use strict';
const V3 = THREE.Vector3, Q4 = THREE.Quaternion, DEG = Math.PI/180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a)*t;
const smooth = t => { t = clamp(t, 0, 1); return t*t*(3 - 2*t); };
const $ = id => document.getElementById(id);
const QS = new URLSearchParams(location.search);
const FIXED_DT = QS.has('fixed') ? 1/30 : 0;
const TOUCH = QS.get('touch') === '1' || (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches);

// seeded random so the circuit and its scenery are the same for everyone
let SEED = 20270101;
const rnd = () => { SEED = (SEED*16807) % 2147483647; return (SEED - 1)/2147483646; };
function hash2(x, y){ const s = Math.sin(x*127.1 + y*311.7)*43758.5453; return s - Math.floor(s); }
function vnoise(x, y){ const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf*xf*(3 - 2*xf), v = yf*yf*(3 - 2*yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v); }
function fbm(x, y, o){ let a = 0, f = 1, w = 0.5, t = 0; for(let i = 0; i < (o || 4); i++){ a += vnoise(x*f, y*f)*w; t += w; f *= 2.03; w *= 0.5; } return a/t; }

/* ---------- renderer: linear HDR, our own tone mapping at the end ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias:false, powerPreference:'high-performance', logarithmicDepthBuffer:false });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, TOUCH ? 1.2 : 1.6));
renderer.outputEncoding = THREE.LinearEncoding;         // the post pass encodes to sRGB
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.physicallyCorrectLights = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.08, 9000);

/* ---------- sun + sky (afternoon, warm, a few clouds) ---------- */
const SUN_DIR = new V3(-0.42, 0.52, -0.74).normalize();
const sun = new THREE.DirectionalLight(0xfff0d8, 3.1);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left:-55, right:55, top:55, bottom:-55, near:1, far:420 });
sun.shadow.bias = -0.00025; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xb9d4ff, 0x5a5a3c, 0.9); scene.add(hemi);
scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(0.62, 0.72, 0.86), 0.00042);

const skyMat = new THREE.ShaderMaterial({
  uniforms:{ sd:{ value:SUN_DIR }, time:{ value:0 }, discK:{ value:1 } }, side:THREE.BackSide, depthWrite:false, fog:false,
  vertexShader:`varying vec3 vp; void main(){ vp = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position, 1.0); gl_Position = p.xyww; }`,
  fragmentShader:`uniform vec3 sd; uniform float time; uniform float discK; varying vec3 vp;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
    float fb(vec2 p){ float a = 0.0, w = 0.5; for(int i = 0; i < 5; i++){ a += n(p)*w; p *= 2.07; w *= 0.5; } return a; }
    void main(){
      vec3 rd = normalize(vp); float y = max(rd.y, 0.0);
      // linear HDR sky: deep blue up high, hazy pale at the horizon, warm glow around the sun
      vec3 zen = vec3(0.10, 0.26, 0.62), hor = vec3(0.62, 0.74, 0.88);
      vec3 c = mix(hor, zen, pow(y, 0.45));
      float mu = max(dot(rd, sd), 0.0);
      c += vec3(1.0, 0.72, 0.42)*(pow(mu, 8.0)*0.35 + pow(mu, 64.0)*0.9);
      c += vec3(1.0, 0.95, 0.85)*smoothstep(0.99955, 0.99975, mu)*60.0*discK;           // the disc: far brighter than anything, for bloom and the rays
      // clouds: a thin layer of soft cumulus
      if(rd.y > 0.0){ vec2 uv = rd.xz/(rd.y + 0.12)*1.6 + vec2(time*0.004, time*0.002);
        float cl = smoothstep(0.52, 0.78, fb(uv)); float lit = 0.75 + 0.25*pow(mu, 3.0);
        c = mix(c, vec3(1.0, 0.97, 0.93)*lit*1.15, cl*smoothstep(0.0, 0.18, rd.y)*0.85); }
      if(rd.y < 0.0) c = mix(hor, vec3(0.35, 0.38, 0.33), clamp(-rd.y*4.0, 0.0, 1.0));
      gl_FragColor = vec4(c, 1.0); }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 16), skyMat); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);

/* ---------- environment for reflections: a cube camera that follows the player's car ---------- */
const envRT = new THREE.WebGLCubeRenderTarget(256, { type:THREE.HalfFloatType, generateMipmaps:true, minFilter:THREE.LinearMipmapLinearFilter });
const cubeCam = new THREE.CubeCamera(0.5, 3000, envRT); scene.add(cubeCam);
const pmrem = new THREE.PMREMGenerator(renderer); let pmremRT = null;
// the environment is rendered from the car's spot, then prefiltered (PMREM) so rough surfaces get a soft, correct reflection
function updateEnv(pos){ const env = scene.environment; scene.environment = null; skyMat.uniforms.discK.value = 0; const cp = renderer.clippingPlanes; renderer.clippingPlanes = [];
  cubeCam.position.copy(pos); cubeCam.update(renderer, scene); renderer.clippingPlanes = cp; skyMat.uniforms.discK.value = 1;
  const old = pmremRT; pmremRT = pmrem.fromCubemap(envRT.texture); scene.environment = pmremRT.texture; if(old) old.dispose(); }

/* ---------- procedural PBR textures (albedo + roughness + normal from canvas) ---------- */
function canvasTex(w, h, draw, opts){
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); draw(x, w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if(!opts || !opts.linear) t.encoding = THREE.sRGBEncoding;
  t.userData = t.userData || {}; t.userData.canvas = c; return t;
}
// a normal map from a height canvas (Sobel)
function normalFromCanvas(src, strength){
  const w = src.width, h = src.height, d = src.getContext('2d').getImageData(0, 0, w, h).data;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); const o = x.createImageData(w, h);
  const L = (i, j) => d[(((j + h) % h)*w + ((i + w) % w))*4]/255;
  for(let j = 0; j < h; j++) for(let i = 0; i < w; i++){
    const dx = (L(i + 1, j - 1) + 2*L(i + 1, j) + L(i + 1, j + 1)) - (L(i - 1, j - 1) + 2*L(i - 1, j) + L(i - 1, j + 1));
    const dy = (L(i - 1, j + 1) + 2*L(i, j + 1) + L(i + 1, j + 1)) - (L(i - 1, j - 1) + 2*L(i, j - 1) + L(i + 1, j - 1));
    const nx = -dx*strength, ny = -dy*strength, nz = 1, l = Math.hypot(nx, ny, nz), k = (j*w + i)*4;
    o.data[k] = (nx/l*0.5 + 0.5)*255; o.data[k + 1] = (ny/l*0.5 + 0.5)*255; o.data[k + 2] = (nz/l*0.5 + 0.5)*255; o.data[k + 3] = 255;
  }
  x.putImageData(o, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function speckle(x, w, h, n, cols, smin, smax){ for(let i = 0; i < n; i++){ x.fillStyle = cols[(Math.random()*cols.length)|0]; const s = smin + Math.random()*(smax - smin); x.fillRect(Math.random()*w, Math.random()*h, s, s); } }
const TEX = {};
function buildTextures(){
  // asphalt: dark aggregate with lighter stones; height drives the normal map, the stones are rougher
  TEX.asphalt = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#3b3c3e'; x.fillRect(0, 0, w, h);
    speckle(x, w, h, 60000, ['#2c2d2f', '#46474a', '#525356', '#38393b', '#5e5f62'], 1, 2.4); speckle(x, w, h, 2500, ['#6d6e70', '#7a7b7d'], 1.5, 3); });
  TEX.asphaltH = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#777'; x.fillRect(0, 0, w, h); speckle(x, w, h, 50000, ['#444', '#999', '#bbb', '#666'], 1, 2.6); }, { linear:true });
  TEX.asphaltN = normalFromCanvas(TEX.asphaltH.userData.canvas, 2.2);
  TEX.grass = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#4d7431'; x.fillRect(0, 0, w, h);
    speckle(x, w, h, 70000, ['#3f6428', '#5a8238', '#4a6e2e', '#63893c', '#36571f', '#6e9446'], 1, 2.2);
    for(let i = 0; i < 4000; i++){ x.strokeStyle = ['#2f4f1c', '#6f9a45', '#557d33'][i % 3]; x.beginPath(); const a = Math.random()*w, b = Math.random()*h; x.moveTo(a, b); x.lineTo(a + (Math.random() - 0.5)*3, b - 3 - Math.random()*4); x.stroke(); } });
  TEX.grassN = normalFromCanvas(TEX.grass.userData.canvas, 1.4);
  TEX.gravel = canvasTex(512, 512, (x, w, h) => { x.fillStyle = '#b59e7d'; x.fillRect(0, 0, w, h);
    speckle(x, w, h, 40000, ['#9c8665', '#c8b291', '#a8916f', '#d3c1a2', '#8d7758', '#e0d2b6'], 1.5, 4.5); });
  TEX.gravelN = normalFromCanvas(TEX.gravel.userData.canvas, 3.0);
  TEX.concrete = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#a9a7a1'; x.fillRect(0, 0, w, h); speckle(x, w, h, 12000, ['#9d9b95', '#b6b4ae', '#8f8d88'], 1, 2);
    x.strokeStyle = 'rgba(60,60,58,0.5)'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 0); x.lineTo(w, 0); x.moveTo(0, 0); x.lineTo(0, h); x.stroke(); });
  TEX.concreteN = normalFromCanvas(TEX.concrete.userData.canvas, 1.2);
  TEX.bark = canvasTex(64, 128, (x, w, h) => { x.fillStyle = '#4a3a2c'; x.fillRect(0, 0, w, h); for(let i = 0; i < 60; i++){ x.fillStyle = ['#3a2c20', '#5a4838', '#2e241a'][i % 3]; x.fillRect(Math.random()*w, 0, 1 + Math.random()*3, h); } });
  TEX.fence = canvasTex(128, 128, (x, w, h) => { x.clearRect(0, 0, w, h); x.strokeStyle = 'rgba(190,195,200,0.9)'; x.lineWidth = 2;
    for(let i = -w; i < w*2; i += 16){ x.beginPath(); x.moveTo(i, 0); x.lineTo(i + h, h); x.stroke(); x.beginPath(); x.moveTo(i, h); x.lineTo(i + h, 0); x.stroke(); } });
  TEX.fence.encoding = THREE.sRGBEncoding;
  TEX.water = normalFromCanvas(canvasTex(256, 256, (x, w, h) => { const d = x.createImageData(w, h); for(let j = 0; j < h; j++) for(let i = 0; i < w; i++){ const v = fbm(i/32, j/32, 4)*255; const k = (j*w + i)*4; d.data[k] = d.data[k + 1] = d.data[k + 2] = v; d.data[k + 3] = 255; } x.putImageData(d, 0, 0); }, { linear:true }).userData.canvas, 3.0);
}
// a texture of text for banners and LED boards
function textTex(lines, bg, fg, w, h, font){
  return canvasTex(w || 1024, h || 128, (x, W, H) => { x.fillStyle = bg; x.fillRect(0, 0, W, H); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.font = font || ('900 ' + Math.floor(H*0.62) + 'px "Saira Condensed", Impact, sans-serif');
    if(Array.isArray(lines)){ const n = lines.length; lines.forEach((l, i) => x.fillText(l, W*(i + 0.5)/n, H/2)); } else x.fillText(lines, W/2, H/2); });
}
