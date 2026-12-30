// Shared GLSL: single-scattering atmosphere in kilometres, exact for a spherical earth.
export const ATMOS = /* glsl */`
const float RE = 6371.0;
const float GAIN = 0.52;
const vec3 BR = vec3(5.8e-3, 13.5e-3, 33.1e-3);
const float BM = 1.1e-3;
const float HR = 8.0, HM = 1.1, TOP = 95.0;
uniform vec3 uSun; uniform float uCamH;      // km
float hAt(float t, float mu) { float a = uCamH * (2.0 * RE + uCamH) + 2.0 * (RE + uCamH) * t * mu + t * t; return a / (sqrt(RE * RE + a) + RE); }
vec3 sunTrans(float h) { float m = 1.0 / max(uSun.y, 0.12); return exp(-(BR * HR * exp(-max(h, 0.0) / HR) + BM * 1.1 * HM * exp(-max(h, 0.0) / HM)) * m); }
void segment(float ta, float tb, bool denseAtA, int n, float mu, inout vec3 od, inout vec3 R, inout vec3 M) {
  float prev = ta;
  for (int i = 1; i <= 14; i++) {
    if (i > n) break;
    float s = float(i) / float(n);
    float t = denseAtA ? ta + (tb - ta) * s * s : ta + (tb - ta) * (1.0 - (1.0 - s) * (1.0 - s));
    float dt = t - prev, h = hAt(0.5 * (t + prev), mu); prev = t;
    float dr = exp(-h / HR) * dt, dm = exp(-h / HM) * dt;
    vec3 o = BR * dr + vec3(BM * 1.1 * dm);
    vec3 T = exp(-od - 0.5 * o) * sunTrans(h);
    R += T * dr; M += T * dm; od += o;
  }
}
vec3 inscatter(vec3 rd, float tEnd, out vec3 trans) {
  float mu = rd.y, tp = -(RE + uCamH) * mu, t0 = 0.0, t1 = tEnd;
  vec3 od = vec3(0.0), R = vec3(0.0), M = vec3(0.0);
  float b2 = (RE + uCamH) * (RE + uCamH) * (1.0 - mu * mu), top2 = (RE + TOP) * (RE + TOP);
  trans = vec3(1.0);
  if (b2 >= top2) return vec3(0.0);
  float half_ = sqrt(top2 - b2);
  t0 = max(0.0, tp - half_); t1 = min(tEnd, tp + half_);
  if (t1 <= t0) return vec3(0.0);
  if (tp > t0 && tp < t1) { segment(t0, tp, false, 10, mu, od, R, M); segment(tp, t1, true, 10, mu, od, R, M); }
  else segment(t0, t1, tp <= t0, 14, mu, od, R, M);
  trans = exp(-od);
  float c = dot(rd, uSun), g = 0.76;
  float pr = 0.0597 * (1.0 + c * c), pm = 0.1194 * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
  return 20.0 * (R * BR * (pr + 0.028) + M * BM * (pm + 0.02));
}`;

export const SKY_VERT = /* glsl */`
varying vec2 vNdc; void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;
export const SKY_FRAG = /* glsl */`
precision highp float; varying vec2 vNdc; uniform mat4 uInvProj; uniform mat3 uCamRot;
${ATMOS}
float hash(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  vec4 v = uInvProj * vec4(vNdc, -1.0, 1.0);   // near plane: at the far plane w cancels to zero in float32
  vec3 rd = normalize(uCamRot * (v.xyz / v.w));
  vec3 T; float mu = rd.y;
  float b = (RE + uCamH) * sqrt(max(0.0, 1.0 - mu * mu)); bool hit = mu < 0.0 && b < RE;
  float tEnd = hit ? -(RE + uCamH) * mu - sqrt(RE * RE - b * b) : 1.0e5;
  vec3 L = inscatter(rd, tEnd, T);
  if (hit) L += T * vec3(0.55, 0.50, 0.44);
  else {
    float c = dot(rd, uSun);
    L += T * (smoothstep(0.999955, 0.999968, c) * 500.0 + pow(max(c, 0.0), 6000.0) * 14.0 + pow(max(c, 0.0), 500.0) * 0.8);
    float st = hash(rd * 420.0); L += T * step(0.9992, st) * 0.05 * smoothstep(45.0, 100.0, uCamH);
  }
  gl_FragColor = vec4(L * GAIN, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export const GROUND_VERT = /* glsl */`
#include <common>
#include <logdepthbuf_pars_vertex>
uniform sampler2D uA, uB; uniform vec4 uGridA, uGridB;    // n0-half, e0-half, span (km), texel uv
uniform vec2 uCam;                                          // camera N,E in km
uniform float uCamHm, uCell, uLevel; uniform vec2 uOff;     // grid origin relative to camera, m (E, -N)
varying vec2 vRel; varying vec3 vPos; varying float vH;
float edgeB(vec2 ne) { vec2 q = abs((ne - uGridB.xy) / uGridB.z * 2.0 - 1.0); return smoothstep(0.86, 0.97, max(q.x, q.y)); }
float heightAt(vec2 ne) {
  float w = edgeB(ne), h = 0.0;
  if (w < 1.0) h = textureLod(uB, ((ne - uGridB.xy) / uGridB.z).yx, 0.0).r;
  if (w > 0.0) h = mix(h, textureLod(uA, ((ne - uGridA.xy) / uGridA.z).yx, 0.0).r, w);
  return h;
}
void main() {
  // geomorph odd vertices onto the next coarser grid toward the rim so neighbouring levels meet exactly
  vec2 g = position.xz; float r = max(abs(g.x), abs(g.y)) / 64.0, a = smoothstep(0.72, 0.94, r);
  vec2 odd = mod(g, 2.0); g -= odd * a;
  vec2 rel = uOff + g * uCell;                              // x = east, y = south
  vRel = rel; vec2 ne = uCam + vec2(-rel.y, rel.x) * 0.001;
  float h = heightAt(ne); vH = h;
  const float R = 6371000.0; float s = length(rel), th = s / R, k = sin(th * 0.5);
  float sc = s > 1.0 ? sin(th) / th : 1.0;
  vec3 p = vec3(rel.x * sc * (1.0 + h / R), h * cos(th) - 2.0 * R * k * k - uCamHm, rel.y * sc * (1.0 + h / R));
  vPos = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}`;
export const GROUND_FRAG = /* glsl */`
precision highp float;
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D uA, uB, uNoise; uniform vec4 uGridA, uGridB; uniform vec2 uCam;
uniform vec2 uModA, uModB, uModC, uModD;                     // camera position modulo each noise period
uniform vec4 uHole; uniform vec2 uRwyCam; uniform vec2 uRwyDir;
uniform vec3 uShip; uniform vec3 uShipF; uniform vec3 uShipR; uniform float uShadow;
varying vec2 vRel; varying vec3 vPos; varying float vH;
${ATMOS}
vec4 map(vec2 ne, out float w) {
  vec2 q = abs((ne - uGridB.xy) / uGridB.z * 2.0 - 1.0); w = smoothstep(0.86, 0.97, max(q.x, q.y));
  vec4 a = vec4(0.0), b = vec4(0.0);
  if (w > 0.0) a = textureLod(uA, ((ne - uGridA.xy) / uGridA.z).yx, 0.0);
  if (w < 1.0) b = textureLod(uB, ((ne - uGridB.xy) / uGridB.z).yx, 0.0);
  return mix(b, a, w);
}
float n4(vec2 rel, vec2 m, float L) { return texture2D(uNoise, (m + rel) / L).r; }
float line(float d, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; float t = clamp(dot(p - a, d) / max(dot(d, d), 1e-4), 0.0, 1.0); return length(p - a - t * d); }
void main() {
  if (all(lessThan(abs(vRel - uHole.xy), uHole.zw))) discard;
  #include <logdepthbuf_fragment>
  vec2 ne = uCam + vec2(-vRel.y, vRel.x) * 0.001; float w; vec4 m = map(ne, w);
  float dist = length(vPos);
  float nA = n4(vRel, uModA, 480000.0), nB = n4(vRel, uModB, 61000.0), nC = n4(vRel, uModC, 5200.0), nD = n4(vRel, uModD, 97.0);
  float fine = mix(0.5, nD, exp(-dist / 500.0)), mid = mix(0.5, nC, exp(-dist / 60000.0));
  // slope from the height maps plus noise relief on rough ground
  float e = mix(0.17, 2.1, w); float wx;
  float hn = map(ne + vec2(e, 0.0), wx).r, hs = map(ne - vec2(e, 0.0), wx).r, he = map(ne + vec2(0.0, e), wx).r, hw = map(ne - vec2(0.0, e), wx).r;
  vec2 grad = vec2(he - hw, hs - hn) / (2000.0 * e);         // d/dEast, d/dSouth
  float edge = m.g + (mid - 0.5) * 0.35 * step(0.02, abs(m.g)) * sign(m.g);
  float playa = smoothstep(0.42, 0.56, edge), water = smoothstep(0.42, 0.52, -edge);
  float rough = clamp(length(grad) * 6.0 + 0.10, 0.0, 1.0) * (1.0 - playa) * (1.0 - water);
  float d1 = 900.0, d2 = 95.0;
  vec2 gB = vec2(n4(vRel + vec2(d1, 0.0), uModB, 61000.0) - nB, n4(vRel + vec2(0.0, d1), uModB, 61000.0) - nB) * 1.7;
  vec2 gC = vec2(n4(vRel + vec2(d2, 0.0), uModC, 5200.0) - nC, n4(vRel + vec2(0.0, d2), uModC, 5200.0) - nC) * 1.1 * exp(-dist / 40000.0);
  grad *= mix(1.15, 2.4, w);
  vec3 N = normalize(vec3(-(grad.x + (gB.x + gC.x) * rough), 1.0, -(grad.y + (gB.y + gC.y) * rough)));
  N = normalize(mix(N, vec3(0.0, 1.0, 0.0), max(playa, water)));   // lakes are level right up to the shore
  // ground cover
  float broad = nA * 0.6 + nB * 0.4;
  vec3 desert = mix(vec3(0.185, 0.125, 0.066), vec3(0.330, 0.245, 0.140), smoothstep(0.3, 0.7, broad + (mid - 0.5) * 0.5));
  desert = mix(desert, vec3(0.115, 0.080, 0.058), smoothstep(0.06, 0.30, length(grad)) * 0.85);
  desert = mix(desert, vec3(0.135, 0.115, 0.070), smoothstep(0.50, 0.68, mid) * 0.5);
  desert *= 0.86 + 0.28 * fine;
  vec3 col = mix(desert, vec3(0.065, 0.085, 0.045) * (0.7 + 0.8 * mid), clamp(m.b, 0.0, 1.0) * 0.88);
  float farm = clamp(m.a, 0.0, 1.0);
  if (farm > 0.01) { vec2 c = floor((uCam * vec2(1.0, 1.0) + vec2(-vRel.y, vRel.x) * 0.001) / vec2(0.8, 1.6)); float r = fract(sin(dot(c, vec2(12.98, 78.23))) * 4375.5);
    r = mix(r, 0.5, smoothstep(60000.0, 260000.0, dist)); col = mix(col, mix(vec3(0.10, 0.145, 0.05), vec3(0.34, 0.29, 0.17), r), farm); }
  float snow = smoothstep(3050.0, 3500.0, vH + (nB - 0.5) * 900.0 + N.z * -350.0) * smoothstep(0.9, 0.55, length(grad)); col = mix(col, vec3(0.80, 0.83, 0.88), snow);
  float salt = clamp(-m.a, 0.0, 1.0);
  vec3 lake = mix(vec3(0.47, 0.385, 0.275), vec3(0.62, 0.58, 0.52), salt); lake *= 0.90 + 0.16 * mid + 0.10 * (fine - 0.5);
  if (dist < 900.0 && playa > 0.5) {                         // polygonal mud cracks, only resolvable near the ground
    float cr = abs(n4(vRel * 2.3, uModD * 2.3, 97.0) - 0.5) * 2.0; lake *= 1.0 - 0.16 * smoothstep(0.10, 0.0, cr) * exp(-dist / 130.0);
  }
  // Tar-marked runways on Rogers Dry Lake
  vec2 rn = vec2(-vRel.y, vRel.x), rw = uRwyCam + vec2(rn.x * uRwyDir.x + rn.y * uRwyDir.y, -rn.x * uRwyDir.y + rn.y * uRwyDir.x);
  if (max(abs(rw.x), abs(rw.y)) < 12000.0) {
    float aa = max(0.15, fwidth(rw.y) + fwidth(rw.x) * 0.15), tar = 0.0;
    float on = step(-3500.0, rw.x) * step(rw.x, 8500.0);
    tar = max(tar, on * line(abs(rw.y) - 45.0, 1.4, aa));
    float bar = step(abs(rw.y), 45.0);
    tar = max(tar, bar * line(rw.x + 3500.0, 3.0, aa * 2.0)); tar = max(tar, bar * line(rw.x - 8500.0, 3.0, aa * 2.0));
    tar = max(tar, bar * step(20.0, abs(rw.y)) * (line(rw.x + 600.0, 4.0, aa * 2.0) + line(rw.x - 600.0, 4.0, aa * 2.0)));   // touchdown zone
    float ix = mod(rw.x + 3500.0, 1609.0) - 804.5; tar = max(tar, on * step(45.0, abs(rw.y)) * step(abs(rw.y), 75.0) * line(ix, 2.0, aa * 2.0));  // mile marks
    vec2 r2 = vec2(rw.x * 0.819 - (rw.y + 300.0) * 0.574 - 2600.0, rw.x * 0.574 + (rw.y + 300.0) * 0.819 - 1500.0);
    tar = max(tar, step(abs(r2.x), 3900.0) * line(abs(r2.y) - 45.0, 1.4, aa));
    tar *= mix(1.0, 0.0, smoothstep(2.0, 60.0, aa));
    lake = mix(lake, vec3(0.05, 0.045, 0.04), tar * 0.85);
    lake *= 1.0 - 0.10 * on * smoothstep(38.0, 8.0, abs(rw.y)) * (0.5 + mid);          // worn centre
  }
  col = mix(col, lake, playa);
  // sunlight, sky light and the aircraft's own shadow
  vec3 sunC = 20.0 * sunTrans(vH * 0.001);
  float sh = 1.0;
  if (uShadow > 0.0 && uShip.y > vPos.y) {                  // only ground below the aircraft can be shadowed
    vec2 c = uShip.xz - uSun.xz / uSun.y * (uShip.y - vPos.y); float soft = 0.25 + 0.0093 * (uShip.y - vPos.y) / uSun.y;
    vec2 f = uShipF.xz - uSun.xz / uSun.y * uShipF.y, r = uShipR.xz - uSun.xz / uSun.y * uShipR.y, p = vPos.xz - c;
    float d = min(seg(p, f * 8.5, f * -6.5) - 0.95, min(seg(p, f * -0.5 - r * 3.3, f * -0.5 + r * 3.3) - 1.0, seg(p, f * -5.6 - r * 2.7, f * -5.6 + r * 2.7) - 0.55));
    sh = 1.0 - uShadow * (1.0 - smoothstep(-soft, soft, d)) * min(1.0, 1.4 / soft);
  }
  float lam = max(dot(N, uSun), 0.0); vec3 sky = vec3(0.55, 0.78, 1.15) * 0.15;
  vec3 L = col / 3.14159 * (sunC * lam * sh * 1.05 + sky * 3.14159 * (0.6 + 0.4 * N.y));
  vec3 rd = vPos / dist;
  if (water > 0.0) {
    vec3 wn = normalize(vec3((nC - 0.5) * 0.05, 1.0, (nD - 0.5) * 0.05)), hv = normalize(uSun - rd); float fr = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, wn), 0.0), 5.0);
    vec3 wc = vec3(0.012, 0.035, 0.06) * sunC * 0.12 + fr * vec3(0.45, 0.65, 0.95) * 0.9 + sunC * pow(max(dot(wn, hv), 0.0), 260.0) * 0.55; L = mix(L, wc, water);
  }
  vec3 T; vec3 I = inscatter(rd, dist * 0.001, T) * vec3(0.92, 0.84, 0.74);
  gl_FragColor = vec4((L * T + I) * GAIN, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
