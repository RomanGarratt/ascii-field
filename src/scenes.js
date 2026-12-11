// Procedural sources. Each scene is a small fragment shader that outputs luminance only.
// They render at twice the character grid resolution (a few thousand pixels) and are read back,
// so the GPU cost is tiny and the read back is a few kilobytes per frame.

/** @type {{id: string, label: string, note: string}[]} */
export const SCENES = [
  { id: "clouds", label: "Clouds", note: "Domain warped fractal noise, lit by a finite difference along the warp." },
  { id: "cloth", label: "Cloth", note: "A length of cloth drops, swings and settles; folds are a sum of sheared waves." },
  { id: "sea", label: "Sea", note: "Low sun on moving water: a ray hits a plane, waves bend the normal, Fresnel mixes sky." },
  { id: "forms", label: "Forms", note: "A raymarched signed distance field: a torus and a sphere in a smooth union, with soft shadows." },
];

const VERT = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

const FRAG = `precision highp float;
uniform vec2 uRes; uniform float uT; uniform float uAspect; uniform int uScene;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x), mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),u.x), u.y); }
float fbm(vec2 p){ float v=0., a=.5; mat2 m=mat2(1.6,1.2,-1.2,1.6); for(int i=0;i<5;i++){ v+=a*noise(p); p=m*p; a*=.5; } return v; }
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }

// ---------- clouds: domain warping ----------
float clouds(vec2 p, float t){
  vec2 q = p*1.15 + vec2(t*0.045, 0.);
  vec2 w = vec2(fbm(q + vec2(0., t*0.02)), fbm(q + vec2(5.2, 1.3 - t*0.012)));
  vec2 r = q + 1.6*w;
  float d = fbm(r);
  float d2 = fbm(r + vec2(0.05, 0.07));
  float cover = smoothstep(0.38, 0.55, d + 0.22*(0.1 - p.y));
  float lit = clamp((d - d2)*9. + 0.45, 0., 1.);
  float sky = mix(0.0, 0.10, smoothstep(0.5, -0.5, p.y));
  float body = 0.12 + 0.88*pow(lit, 1.3);
  float rimL = smoothstep(0.47, 0.52, d)*(1. - smoothstep(0.52, 0.6, d))*0.35;
  return clamp(mix(sky, body, cover) + rimL, 0., 1.);
}

// ---------- cloth: falls, swings and settles ----------
float cloth(vec2 p, float t){
  float fall = 1. - exp(-t*0.42);
  float swing = sin(t*0.9)*exp(-t*0.25);
  float hem = mix(0.9, -0.28, fall) + 0.06*sin(p.x*4.5 + t*0.8 + swing*2.) + 0.03*sin(p.x*11. - t*1.2);
  float halfW = 0.62 + 0.05*sin(p.y*3. + t*0.6) - 0.08*smoothstep(0.5, -0.3, p.y)*fall;
  float x = p.x + swing*0.08*(0.5 - p.y);
  float comp = mix(1.7, 1.0, fall);
  vec2 g = vec2(0.);
  for (int i=0; i<5; i++){
    float fi = float(i);
    float f = (3.2 + fi*2.1)*comp;
    float ky = 0.5 + fi*0.45;
    float ph = x*f + fi*1.9 + p.y*ky + t*(0.25 + fi*0.07);
    float amp = (0.10/(1.+fi*0.8))*(0.5 + 0.8*smoothstep(0.7, -0.4, p.y));
    g.x += amp*f*cos(ph);
    g.y += amp*ky*cos(ph);
  }
  vec3 n = normalize(vec3(-g.x, -g.y, 1.));
  vec3 L = normalize(vec3(-0.9, 0.3, 0.4));
  float lit = pow(max(dot(n, L), 0.), 2.2);
  float c = 0.02 + 0.98*lit;
  float inside = smoothstep(hem - 0.01, hem + 0.01, p.y) * (1. - smoothstep(halfW - 0.01, halfW + 0.01, abs(x)));
  return mix(0.0, c, inside);
}

// ---------- sea: low sun on moving water ----------
float sea(vec2 p, float t){
  float hz = 0.14;
  vec3 ro = vec3(0., 1., 0.);
  vec3 rd = normalize(vec3(p.x, p.y - hz, 1.1));
  vec3 S = normalize(vec3(0.22, 0.10, 1.));
  if (rd.y >= 0.) {
    float sun = pow(max(dot(rd, S), 0.), 900.)*2.0 + pow(max(dot(rd, S), 0.), 30.)*0.35;
    return clamp(0.04 + 0.30*exp(-rd.y*7.) + sun, 0., 1.);
  }
  float tp = -ro.y/rd.y;
  vec2 w = (ro + rd*tp).xz;
  vec2 g = vec2(0.);
  for (int i=0; i<7; i++){
    float fi = float(i);
    float ang = fi*1.37 + 0.3;
    vec2 dir = vec2(cos(ang), sin(ang));
    float f = 0.9*pow(1.55, fi);
    float a = 0.22/pow(1.75, fi);
    float k = exp(-tp*f*0.012);
    float ph = dot(dir, w)*f + t*(0.8 + 0.35*fi);
    g += dir*a*f*cos(ph)*k;
  }
  vec3 n = normalize(vec3(-g.x*0.5, 1., -g.y*0.5));
  vec3 r = reflect(rd, n);
  float fres = 0.04 + 0.96*pow(1. - max(dot(n, -rd), 0.), 5.);
  float skyc = 0.04 + 0.30*exp(-max(r.y, 0.)*7.);
  float sun = pow(max(dot(r, S), 0.), 260.)*3.0;
  return clamp(mix(0.035, skyc, fres) + sun, 0., 1.);
}

// ---------- forms: a raymarched signed distance field ----------
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5*(b - a)/k, 0., 1.); return mix(b, a, h) - k*h*(1. - h); }
float sdTorus(vec3 p, vec2 r){ return length(vec2(length(p.xz) - r.x, p.y)) - r.y; }
float fMap(vec3 p, float t){
  vec3 q = p - vec3(0., 0.05, 0.);
  q.xz *= rot(t*0.35); q.xy *= rot(0.55 + 0.25*sin(t*0.3));
  float torus = sdTorus(q, vec2(0.42, 0.13));
  float ball = length(p - vec3(0.32*sin(t*0.5), 0.05 + 0.12*cos(t*0.7), 0.18*cos(t*0.5))) - 0.2;
  float shape = smin(torus, ball, 0.16);
  return min(shape, p.y + 0.55);
}
vec3 fNorm(vec3 p, float t){ vec2 e = vec2(0.002, 0.);
  return normalize(vec3(fMap(p+e.xyy,t)-fMap(p-e.xyy,t), fMap(p+e.yxy,t)-fMap(p-e.yxy,t), fMap(p+e.yyx,t)-fMap(p-e.yyx,t))); }
float softShadow(vec3 ro, vec3 rd, float t){
  float res = 1., d = 0.02;
  for (int i=0; i<28; i++){ float h = fMap(ro + rd*d, t); res = min(res, 10.*h/d); d += clamp(h, 0.02, 0.2); if (res < 0.01 || d > 3.) break; }
  return clamp(res, 0., 1.);
}
float forms(vec2 p, float t){
  vec3 ro = vec3(0., 0.25, 2.1);
  vec3 rd = normalize(vec3(p, -1.6));
  rd.yz *= rot(-0.1);
  float d = 0.;
  for (int i=0; i<80; i++){ float h = fMap(ro + rd*d, t); if (h < 0.001 || d > 6.) break; d += h; }
  if (d > 6.) return 0.02;
  vec3 pos = ro + rd*d;
  vec3 n = fNorm(pos, t);
  vec3 L = normalize(vec3(-0.6, 0.8, 0.4));
  float dif = max(dot(n, L), 0.)*softShadow(pos + n*0.01, L, t);
  float ao = clamp(fMap(pos + n*0.08, t)/0.08, 0., 1.);
  float spec = pow(max(dot(reflect(-L, n), -rd), 0.), 24.)*0.5;
  float rim = pow(1. - max(dot(n, -rd), 0.), 3.)*0.35;
  float floorFade = pos.y < -0.54 ? exp(-dot(pos.xz, pos.xz)*0.9) : 1.;
  return clamp((0.05 + 0.95*dif + spec + rim)*mix(0.5, 1., ao)*floorFade, 0., 1.);
}

void main(){
  vec2 uv = gl_FragCoord.xy/uRes;
  vec2 p = (uv - 0.5)*vec2(uAspect, 1.);
  if (uAspect < 1.) p *= 0.92/uAspect; // portrait: fit the subject to the width
  float v;
  if (uScene == 0) v = clouds(p, uT);
  else if (uScene == 1) v = cloth(p, uT);
  else if (uScene == 2) v = sea(p, uT);
  else v = forms(p, uT);
  gl_FragColor = vec4(v, v, v, 1.);
}`;

/**
 * @typedef {object} SceneRenderer
 * @property {(scene: number, t: number, w: number, h: number, aspect: number, out: Float32Array) => void} render
 * @property {() => void} dispose
 */

/**
 * One WebGL context and one program for every scene. Returns null when WebGL or the shader is unavailable.
 * @returns {SceneRenderer | null}
 */
export function createSceneRenderer() {
  const c = document.createElement("canvas");
  const gl = c.getContext("webgl", { antialias: false, depth: false, stencil: false, alpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const compile = (type, src) => {
    const s = /** @type {WebGLShader} */ (gl.createShader(type));
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader compile failed");
    return s;
  };
  let prog;
  try {
    prog = /** @type {WebGLProgram} */ (gl.createProgram());
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link failed");
  } catch (e) {
    console.warn("ascii-field: scene shader unavailable, using the fallback source", e);
    return null;
  }
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); // one triangle covers the screen
  const loc = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = { res: gl.getUniformLocation(prog, "uRes"), t: gl.getUniformLocation(prog, "uT"), aspect: gl.getUniformLocation(prog, "uAspect"), scene: gl.getUniformLocation(prog, "uScene") };
  let px = new Uint8Array(4);
  return {
    render(scene, t, w, h, aspect, out) {
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; gl.viewport(0, 0, w, h); }
      if (px.length !== w * h * 4) px = new Uint8Array(w * h * 4);
      gl.uniform2f(U.res, w, h);
      gl.uniform1f(U.t, t);
      gl.uniform1f(U.aspect, aspect);
      gl.uniform1i(U.scene, scene);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      // GL rows run bottom up; the grid runs top down.
      for (let y = 0; y < h; y++) {
        const src = (h - 1 - y) * w * 4, dst = y * w;
        for (let x = 0; x < w; x++) out[dst + x] = px[src + x * 4] / 255;
      }
    },
    dispose() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

/**
 * Without WebGL: slow drifting light and dark masses, cheap enough for any device. Pure.
 * @param {number} t seconds
 * @param {number} w
 * @param {number} h
 * @param {number} aspect
 * @param {Float32Array} out
 */
export function fallbackScene(t, w, h, aspect, out) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x / w - 0.5) * aspect, v = y / h - 0.5;
    const a = Math.sin(u * 3.1 + t * 0.3) * Math.cos(v * 4.3 - t * 0.21) + Math.sin((u + v) * 5.7 + t * 0.17) * 0.5;
    out[y * w + x] = Math.max(0, Math.min(1, 0.35 + a * 0.35 - v * 0.3));
  }
}
