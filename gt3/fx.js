/* Dust Yard GT3 RS — post: planar water reflection, HDR bloom, volumetric sun rays, lens glare, speed blur, colour grading */
'use strict';
const FX = (() => {
  const HF = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const opt = { type:HF, format:THREE.RGBAFormat, minFilter:THREE.LinearFilter, magFilter:THREE.LinearFilter, depthBuffer:false };
  const sceneRT = renderer.capabilities.isWebGL2 ? new THREE.WebGLMultisampleRenderTarget(4, 4, { type:HF }) : new THREE.WebGLRenderTarget(4, 4, { type:HF });
  if(sceneRT.samples !== undefined) sceneRT.samples = 4;
  const reflRT = new THREE.WebGLRenderTarget(4, 4, { type:HF });
  const MIPS = 6, mips = []; for(let i = 0; i < MIPS; i++) mips.push(new THREE.WebGLRenderTarget(4, 4, opt));
  const raysA = new THREE.WebGLRenderTarget(4, 4, opt), raysB = new THREE.WebGLRenderTarget(4, 4, opt);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.frustumCulled = false;
  const fxScene = new THREE.Scene(); fxScene.add(quad); const fxCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const mk = (fs, u, extra) => new THREE.ShaderMaterial(Object.assign({ uniforms:u, vertexShader:VS, fragmentShader:fs, depthTest:false, depthWrite:false }, extra || {}));
  const DOWN13 = `vec3 down(sampler2D t, vec2 uv, vec2 ts){
      vec3 a = texture2D(t, uv + ts*vec2(-2.0, -2.0)).rgb, b = texture2D(t, uv + ts*vec2(0.0, -2.0)).rgb, c = texture2D(t, uv + ts*vec2(2.0, -2.0)).rgb;
      vec3 d = texture2D(t, uv + ts*vec2(-2.0, 0.0)).rgb, e = texture2D(t, uv).rgb, f = texture2D(t, uv + ts*vec2(2.0, 0.0)).rgb;
      vec3 g = texture2D(t, uv + ts*vec2(-2.0, 2.0)).rgb, h = texture2D(t, uv + ts*vec2(0.0, 2.0)).rgb, i = texture2D(t, uv + ts*vec2(2.0, 2.0)).rgb;
      vec3 j = texture2D(t, uv + ts*vec2(-1.0, -1.0)).rgb, k = texture2D(t, uv + ts*vec2(1.0, -1.0)).rgb, l = texture2D(t, uv + ts*vec2(-1.0, 1.0)).rgb, m = texture2D(t, uv + ts*vec2(1.0, 1.0)).rgb;
      return e*0.125 + (a + c + g + i)*0.03125 + (b + d + f + h)*0.0625 + (j + k + l + m)*0.125; }`;
  // bloom prefilter: soft threshold, luminance-weighted so single bright pixels don't flicker
  const preM = mk(`uniform sampler2D tSrc; uniform vec2 ts; uniform float thr; varying vec2 vUv;
    vec3 kt(vec2 uv){ vec3 c = min(texture2D(tSrc, uv).rgb, vec3(60.0)); return c/(1.0 + max(c.r, max(c.g, c.b))); }
    void main(){ vec3 a = kt(vUv + ts*vec2(-1.0, -1.0)) + kt(vUv + ts*vec2(1.0, -1.0)) + kt(vUv + ts*vec2(-1.0, 1.0)) + kt(vUv + ts*vec2(1.0, 1.0));
      vec3 b = kt(vUv + ts*vec2(-2.0, 0.0)) + kt(vUv + ts*vec2(2.0, 0.0)) + kt(vUv + ts*vec2(0.0, -2.0)) + kt(vUv + ts*vec2(0.0, 2.0)) + kt(vUv)*2.0;
      vec3 c = a*0.125 + b*(0.5/6.0); c = c/(1.0 - min(max(c.r, max(c.g, c.b)), 0.97));
      float br = max(c.r, max(c.g, c.b)); float knee = thr*0.6; float soft = clamp(br - thr + knee, 0.0, 2.0*knee); soft = soft*soft/(4.0*knee + 1e-4);
      gl_FragColor = vec4(c*max(soft, br - thr)/max(br, 1e-4), 1.0); }`, { tSrc:{ value:null }, ts:{ value:new THREE.Vector2() }, thr:{ value:1.6 } });
  const downM = mk(DOWN13 + `uniform sampler2D tSrc; uniform vec2 ts; varying vec2 vUv; void main(){ gl_FragColor = vec4(down(tSrc, vUv, ts), 1.0); }`, { tSrc:{ value:null }, ts:{ value:new THREE.Vector2() } });
  const upM = mk(`uniform sampler2D tSrc; uniform vec2 ts; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tSrc, vUv).rgb*4.0;
      c += (texture2D(tSrc, vUv + ts*vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + ts*vec2(1.0, 0.0)).rgb + texture2D(tSrc, vUv + ts*vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + ts*vec2(0.0, 1.0)).rgb)*2.0;
      c += texture2D(tSrc, vUv + ts*vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + ts*vec2(1.0, -1.0)).rgb + texture2D(tSrc, vUv + ts*vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + ts*vec2(1.0, 1.0)).rgb;
      gl_FragColor = vec4(c/16.0, 1.0); }`, { tSrc:{ value:null }, ts:{ value:new THREE.Vector2() } }, { blending:THREE.AdditiveBlending, transparent:true });
  // volumetric sun rays: the bright sky around the sun, smeared outward from it (trees, stands and cars block it)
  const rayMaskM = mk(`uniform sampler2D tSrc; uniform vec2 sunUV; uniform float aspect; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tSrc, vUv).rgb; float l = max(c.r, max(c.g, c.b)); vec2 d = (vUv - sunUV)*vec2(aspect, 1.0);
      float near = exp(-dot(d, d)*7.0); gl_FragColor = vec4(vec3(max(l - 1.25, 0.0)*near), 1.0); }`, { tSrc:{ value:null }, sunUV:{ value:new THREE.Vector2() }, aspect:{ value:1 } });
  const rayBlurM = mk(`uniform sampler2D tSrc; uniform vec2 sunUV; uniform float decay; varying vec2 vUv;
    void main(){ vec2 d = (vUv - sunUV)/48.0*0.92; vec2 uv = vUv; float w = 1.0; vec3 c = vec3(0.0);
      for(int i = 0; i < 48; i++){ c += texture2D(tSrc, uv).rgb*w; w *= decay; uv -= d; } gl_FragColor = vec4(c/18.0, 1.0); }`, { tSrc:{ value:null }, sunUV:{ value:new THREE.Vector2() }, decay:{ value:0.968 } });
  // final: speed blur, bloom, rays, lens ghosts, exposure, ACES, summer grade, vignette, grain, sRGB
  const finM = mk(`uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tRays; uniform sampler2D tBright;
    uniform float amt; uniform float time; uniform float bloomK; uniform float expo; uniform vec2 res; uniform vec2 sunUV; uniform float sunVis; varying vec2 vUv;
    vec3 aces(vec3 x){ x *= 0.6; return clamp((x*(2.51*x + 0.03))/(x*(2.43*x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 c0 = vec2(0.5, 0.5), d = vUv - c0;
      float side = smoothstep(0.1, 0.5, length(d*vec2(1.0, 0.7))), kz = amt*side;
      vec3 col = vec3(0.0); float ws = 0.0;
      for(int i = 0; i < 10; i++){ float t = float(i)/9.0; float w = 1.0 - t*0.6; vec2 uv = vUv - d*t*kz*0.09; col += texture2D(tScene, uv).rgb*w; ws += w; if(kz < 0.002){ ws = w; break; } }
      col /= ws;
      col += texture2D(tBloom, vUv).rgb*bloomK;
      col += texture2D(tRays, vUv).rgb*vec3(1.0, 0.82, 0.58)*0.55*sunVis;
      // lens ghosts along the line through the sun and the centre
      vec2 gv = c0 - sunUV; vec3 gh = vec3(0.0);
      for(int k = 1; k < 5; k++){ float f = float(k)*0.32; vec2 gp = sunUV + gv*f*1.5; float r = length((vUv - gp)*vec2(res.x/res.y, 1.0));
        gh += texture2D(tBright, gp).rgb*smoothstep(0.06 + 0.02*float(k), 0.0, r)*vec3(0.5 + 0.2*float(k), 0.7, 1.0 - 0.15*float(k)); }
      col += gh*0.02*sunVis;
      col *= expo; col = aces(col);
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += vec3(-0.01, 0.004, 0.02)*(1.0 - smoothstep(0.0, 0.4, lum));    // cool shadows
      col += vec3(0.04, 0.02, -0.02)*smoothstep(0.4, 1.0, lum);           // warm sunny highlights
      col = mix(vec3(lum), col, 1.1);
      col = clamp((col - 0.5)*1.05 + 0.5, 0.0, 1.0);
      vec2 vq = (vUv - 0.5)*vec2(res.x/res.y, 1.0); col *= 1.0 - 0.3*smoothstep(0.45, 1.15, length(vq));
      col = toSRGB(col);
      float gr = fract(sin(dot(vUv*res + fract(time)*91.7, vec2(12.9898, 78.233)))*43758.5453); col += (gr - 0.5)*0.018;
      gl_FragColor = vec4(col, 1.0); }`,
    { tScene:{ value:sceneRT.texture }, tBloom:{ value:mips[0].texture }, tRays:{ value:raysB.texture }, tBright:{ value:mips[2].texture }, amt:{ value:0 }, time:{ value:0 }, bloomK:{ value:0.35 }, expo:{ value:0.92 },
      res:{ value:new THREE.Vector2(1, 1) }, sunUV:{ value:new THREE.Vector2(0.5, 0.5) }, sunVis:{ value:0 } });
  const size = new THREE.Vector2(), clip = new THREE.Plane(new V3(0, 1, 0), 1e7);
  renderer.clippingPlanes = [clip];
  const rCam = new THREE.PerspectiveCamera(), _p = new V3(), _t = new V3(), _u = new V3(), _dir = new V3(), _s = new V3();
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const waterU = { tRefl:{ value:reflRT.texture }, rMat:{ value:new THREE.Matrix4() }, tN:{ value:null }, time:{ value:0 }, sd:{ value:SUN_DIR } };
  function setupWater(){
    if(!WORLD.water) return; waterU.tN.value = TEX.water;
    WORLD.water.material = new THREE.ShaderMaterial({ uniforms:Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), waterU), fog:true,
      vertexShader:`uniform mat4 rMat; varying vec4 vR; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){ vec4 w = modelMatrix*vec4(position, 1.0); vW = w.xyz; vR = rMat*w; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader:`uniform sampler2D tRefl; uniform sampler2D tN; uniform float time; uniform vec3 sd; varying vec4 vR; varying vec3 vW;
        #include <fog_pars_fragment>
        void main(){ vec2 uvA = vW.xz*0.045 + vec2(time*0.012, time*0.008), uvB = vW.xz*0.09 - vec2(time*0.018, -time*0.011);
          vec3 n = normalize((texture2D(tN, uvA).xzy + texture2D(tN, uvB).xzy)*2.0 - 2.0 + vec3(0.0, 1.0, 0.0)*0.0); n = normalize(vec3(n.x, 3.0, n.z));
          vec3 V = normalize(cameraPosition - vW); float fr = 0.03 + 0.97*pow(1.0 - max(dot(V, n), 0.0), 5.0);
          vec2 ruv = vR.xy/vR.w + n.xz*0.035; vec3 refl = texture2D(tRefl, ruv).rgb;
          vec3 deep = vec3(0.03, 0.08, 0.09); vec3 col = mix(deep, refl, clamp(fr*1.2 + 0.15, 0.0, 1.0));
          vec3 H = normalize(sd + V); col += vec3(1.0, 0.9, 0.75)*pow(max(dot(n, H), 0.0), 400.0)*12.0;
          gl_FragColor = vec4(col, 1.0);
          #include <fog_fragment>
        }` });
  }
  function resize(){
    renderer.getDrawingBufferSize(size);
    sceneRT.setSize(size.x, size.y); reflRT.setSize(Math.max(4, size.x >> 1), Math.max(4, size.y >> 1));
    let w = size.x >> 1, h = size.y >> 1; for(const m of mips){ m.setSize(Math.max(2, w), Math.max(2, h)); w >>= 1; h >>= 1; }
    raysA.setSize(Math.max(2, size.x >> 2), Math.max(2, size.y >> 2)); raysB.setSize(Math.max(2, size.x >> 2), Math.max(2, size.y >> 2));
    finM.uniforms.res.value.copy(size);
  }
  const pass = (m, tgt, clear) => { quad.material = m; renderer.setRenderTarget(tgt); if(clear !== false) renderer.clear(); renderer.render(fxScene, fxCam); };
  const _fr = new THREE.Frustum(), _pm = new THREE.Matrix4(), _bs = new THREE.Sphere();
  function reflectWater(){
    const W = WORLD.water; if(!W || camera.position.distanceTo(W.position) > 900) return;
    // only when the lake is actually on screen
    if(!W.geometry.boundingSphere) W.geometry.computeBoundingSphere();
    _fr.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    _bs.copy(W.geometry.boundingSphere).applyMatrix4(W.matrixWorld); if(!_fr.intersectsSphere(_bs)) return;
    const h = W.position.y; camera.updateMatrixWorld();
    _p.setFromMatrixPosition(camera.matrixWorld); camera.getWorldDirection(_dir); _t.copy(_p).add(_dir);
    _u.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new Q4()));
    rCam.position.set(_p.x, 2*h - _p.y, _p.z); _t.y = 2*h - _t.y; _u.y = -_u.y; rCam.up.copy(_u); rCam.lookAt(_t);
    rCam.projectionMatrix.copy(camera.projectionMatrix); rCam.updateMatrixWorld(); rCam.matrixWorldInverse.copy(rCam.matrixWorld).invert();
    waterU.rMat.value.copy(bias).multiply(rCam.projectionMatrix).multiply(rCam.matrixWorldInverse);
    clip.constant = -h + 0.05; W.visible = false; const sm = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(reflRT); renderer.clear(); renderer.render(scene, rCam);
    renderer.shadowMap.autoUpdate = sm; W.visible = true; clip.constant = 1e7;
  }
  let ema = 1/60, dynT = 0, pr = renderer.getPixelRatio(); const prMax = pr;
  function render(dt, speedAmt){
    ema += (dt - ema)*0.05; dynT += dt;
    if(dynT > 2.5 && !FIXED_DT){ dynT = 0; const np = ema > 1/40 ? Math.max(0.6, pr - 0.15) : ema < 1/56 ? Math.min(prMax, pr + 0.1) : pr;
      if(Math.abs(np - pr) > 0.01){ pr = np; renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); resize(); } }
    waterU.time.value = performance.now()/1000;
    reflectWater();
    renderer.setRenderTarget(sceneRT); renderer.clear(); renderer.render(scene, camera);
    preM.uniforms.tSrc.value = sceneRT.texture; preM.uniforms.ts.value.set(1/size.x, 1/size.y); pass(preM, mips[0]);
    for(let i = 1; i < MIPS; i++){ downM.uniforms.tSrc.value = mips[i - 1].texture; downM.uniforms.ts.value.set(1/mips[i - 1].width, 1/mips[i - 1].height); pass(downM, mips[i]); }
    for(let i = MIPS - 1; i > 0; i--){ upM.uniforms.tSrc.value = mips[i].texture; upM.uniforms.ts.value.set(1/mips[i].width, 1/mips[i].height); pass(upM, mips[i - 1], false); }
    // where the sun is on screen, and whether it is in front of us
    _s.copy(SUN_DIR).multiplyScalar(4000).add(camera.position).project(camera);
    camera.getWorldDirection(_dir); const facing = _dir.dot(SUN_DIR);
    const sx = _s.x*0.5 + 0.5, sy = _s.y*0.5 + 0.5, onScreen = smooth(1 - Math.max(Math.abs(_s.x), Math.abs(_s.y)) + 0.6);
    const vis = facing > 0 ? smooth(facing*2.2)*onScreen : 0;
    finM.uniforms.sunUV.value.set(sx, sy); finM.uniforms.sunVis.value = vis;
    if(vis > 0.01){
      rayMaskM.uniforms.tSrc.value = sceneRT.texture; rayMaskM.uniforms.sunUV.value.set(sx, sy); rayMaskM.uniforms.aspect.value = size.x/size.y; pass(rayMaskM, raysA);
      rayBlurM.uniforms.tSrc.value = raysA.texture; rayBlurM.uniforms.sunUV.value.set(sx, sy); pass(rayBlurM, raysB);
    } else { renderer.setRenderTarget(raysB); renderer.clear(); }
    finM.uniforms.amt.value = speedAmt; finM.uniforms.time.value = performance.now()/1000; pass(finM, null);
  }
  resize();
  return { render, resize, setupWater };
})();
