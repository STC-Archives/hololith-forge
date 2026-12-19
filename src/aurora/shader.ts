import { cachedNoise } from '../gpu/noiseTable';

export const auroraComputeCode = `
struct AuroraUniform {
  camera: vec4f,     // azimuth, elevation, fovTan, clock
  viewport: vec4f,   // width, height, steps, palette
  aurora: vec4f,     // intensity, activity, curtains, stars
  flags: vec4f,      // airglowEnabled, airglowPower, reflectionEnabled, glare
};

@group(0) @binding(0) var<uniform> u: AuroraUniform;
@group(0) @binding(1) var hdrOut: texture_storage_2d<rgba16float, write>;

${cachedNoise(2)}

const RE: f32 = 6371.0;
const H_MIN: f32 = 95.0;
const H_MAX: f32 = 305.0;

fn shellDist(sinEl: f32, alt: f32) -> f32 {
  let s = max(0.0, sinEl);
  let rs = RE * s;
  return -rs + sqrt(rs * rs + 2.0 * RE * alt + alt * alt);
}

fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

fn fbmFast(pIn: vec2f) -> f32 {
  var sum = 0.0;
  var p = pIn;
  var amp = 0.52;
  for (var i = 0; i < 4; i++) {
    sum += noise2(p) * amp;
    p = mat2x2f(1.62, 1.21, -1.21, 1.62) * p + vec2f(7.3, 4.1);
    amp *= 0.5;
  }
  return sum;
}

// Jagged sub-arctic fjord alpine horizon silhouette
fn ridgeHeight(az: f32) -> f32 {
  let a = az * 3.1;
  let broad = 0.042 + 0.036 * sin(a * 0.9 + 0.5) + 0.022 * cos(a * 1.7 - 0.8);
  let peaks = 0.045 * abs(noise2(vec2f(a * 2.6, 1.4)) - 0.45)
            + 0.022 * abs(noise2(vec2f(a * 6.4, 3.2)) - 0.48)
            + 0.008 * noise2(vec2f(a * 15.0, 5.1));
  // Carve a central fjord valley so lake reflection opens cleanly to the horizon
  let valley = 1.0 - 0.72 * exp(-pow(sin(az * 0.5) * 3.8, 2.0));
  return max(0.006, (broad + peaks) * valley);
}

fn auroraSpectrum(h: f32, activity: f32, palette: i32) -> vec3f {
  let quench = clamp((h - 92.0) / 14.0, 0.0, 1.0);
  let zn = (h - 102.0) / 10.0;
  let zg1 = (h - 124.0) / 24.0;
  let zg2 = (h - 152.0) / 34.0;
  let zr = (h - 218.0) / 48.0;

  let n2 = quench * exp(-0.5 * zn * zn) * (0.45 + 0.75 * activity);
  let oGreen = quench * (exp(-0.5 * zg1 * zg1) + 0.35 * exp(-0.5 * zg2 * zg2));
  let oRed = quench * exp(-0.5 * zr * zr) * (0.42 + 0.4 * activity);

  if (palette == 1) {
    // Arctic cyan-emerald palette
    return n2 * vec3f(0.28, 0.55, 1.35)
         + oGreen * vec3f(0.08, 1.35, 0.92)
         + oRed * vec3f(0.22, 0.45, 1.15);
  }
  if (palette == 2) {
    // Geomagnetic crimson-violet substorm palette
    return n2 * vec3f(1.35, 0.25, 0.92)
         + oGreen * vec3f(0.22, 1.18, 0.64)
         + oRed * vec3f(1.42, 0.16, 0.42);
  }
  // Classic physical O(557.7nm) / O(630.0nm) / N2+(427.8nm)
  return n2 * vec3f(0.88, 0.22, 1.08)
       + oGreen * vec3f(0.14, 1.32, 0.58)
       + oRed * vec3f(1.05, 0.16, 0.34);
}

fn evaluateSky(dir: vec3f, jitter: f32, stepCount: i32) -> vec3f {
  let sinEl = max(dir.y, 0.002);
  let clock = u.camera.w;
  let intensity = u.aurora.x;
  let activity = u.aurora.y;
  let curtains = u.aurora.z;
  let stars = u.aurora.w;
  let palette = i32(round(u.viewport.w));

  // Deep Arctic night zenith-to-horizon atmospheric background
  let horizonGlow = exp(-sinEl * 5.2);
  var col = mix(vec3f(0.006, 0.013, 0.032), vec3f(0.025, 0.056, 0.095), horizonGlow);

  // Subtle Milky Way / zodiacal dust arch
  let gal = exp(-pow(dot(dir, normalize(vec3f(0.55, 0.45, -0.7))), 2.0) * 18.0);
  let dust = fbmFast(dir.xz / (sinEl + 0.35) * 2.2 + vec2f(4.1, 2.7));
  col += vec3f(0.018, 0.026, 0.046) * gal * dust * stars;

  // Crisp procedural starfield projected onto sky dome
  if (stars > 0.01) {
    let skyUV = dir.xz / (sinEl + 0.42) * 58.0;
    let cell = floor(skyUV);
    let f = fract(skyUV) - 0.5;
    let rnd = hash12(cell);
    if (rnd > 0.962) {
      let off = vec2f(hash12(cell + 17.3) - 0.5, hash12(cell + 41.7) - 0.5) * 0.62;
      let d2 = dot(f - off, f - off);
      let twinkle = 0.72 + 0.28 * sin(clock * 2.4 + rnd * 90.0);
      let bright = exp(-d2 * 135.0) * pow((rnd - 0.962) / 0.038, 1.5) * twinkle * stars;
      let tint = mix(vec3f(0.75, 0.86, 1.0), vec3f(1.0, 0.86, 0.68), hash12(cell + 89.1));
      col += tint * bright * 2.4 * smoothstep(0.01, 0.14, sinEl);
    }
  }

  // Mesospheric Airglow layer (~91 km) with van Rhijn limb brightening & gravity-wave ripples
  if (u.flags.x > 0.5 && u.flags.y > 0.001) {
    let t0 = shellDist(sinEl, 86.0);
    let t1 = shellDist(sinEl, 97.0);
    let limb = clamp((t1 - t0) / 11.0, 1.0, 6.2);
    let pAir = dir * (0.5 * (t0 + t1));
    let airUV = pAir.xz * 0.0038 + vec2f(clock * 0.018, -clock * 0.011);
    let gravityWave = 0.65 + 0.35 * sin(dot(airUV, vec2f(9.2, 4.1)) + fbmFast(airUV * 1.4) * 3.0);
    let bandFade = smoothstep(0.0, 0.055, sinEl) * exp(-sinEl * 2.4);
    let greenAir = vec3f(0.24, 0.88, 0.44);
    let amberAir = vec3f(0.95, 0.62, 0.22);
    let airTint = mix(greenAir, amberAir, 0.32 + 0.35 * noise2(airUV * 1.8));
    col += airTint * (limb * 0.036 * gravityWave * (0.35 + 0.85 * bandFade) * u.flags.y);
  }

  // Volumetric raymarch through the spherical aurora shell [H_MIN, H_MAX]
  let tStart = shellDist(sinEl, H_MIN);
  let tEnd = shellDist(sinEl, H_MAX);
  let dt = (tEnd - tStart) / f32(stepCount);
  // Magnetic field inclination (~14 deg tilt toward local magnetic zenith)
  let magTilt = vec2f(0.08, -0.24);

  var acc = vec3f(0.0);
  var trans = 1.0;

  for (var i = 0; i < stepCount; i++) {
    let t = tStart + (f32(i) + jitter) * dt;
    let p = vec3f(0.0, RE, 0.0) + dir * t;
    let r = length(p);
    let h = r - RE;
    if (h < H_MIN - 2.0 || h > H_MAX + 2.0) { continue; }

    // Project sample along inclined magnetic field lines onto 100 km horizontal plane
    let fieldShift = (h - 100.0) * magTilt;
    let plane = (p.xz - fieldShift) * 0.0022;

    // Animated sweeping curtain ribbons via domain-warped ridge folding
    let drift = vec2f(clock * 0.085, -clock * 0.042);
    let w1 = fbmFast(plane * 0.85 + drift * 0.6);
    let w2 = fbmFast(plane * 1.65 - drift * 0.85 + vec2f(w1 * 1.4, -w1 * 1.1));
    let warped = plane + vec2f(w1 - 0.5, w2 - 0.5) * (0.85 + 0.45 * activity);

    // Three folded ribbon arcs sweeping east-west
    let arcA = sin(warped.y * 4.2 + warped.x * 1.1 + clock * 0.28 + w2 * 2.4);
    let arcB = sin(warped.y * 6.8 - warped.x * 1.7 - clock * 0.21 + w1 * 3.1);
    let sheetA = exp(-abs(arcA) * (5.2 - 1.4 * curtains));
    let sheetB = exp(-abs(arcB) * (6.5 - 1.5 * curtains)) * 0.72;
    let curtain = max(sheetA, sheetB);

    // Fine field-aligned vertical striations (rays shimmering along the curtain)
    let rayCoord = warped * vec2f(14.5, 4.5) + vec2f(clock * 0.42, 0.0);
    let rays = 0.52 + 0.48 * pow(noise2(rayCoord), 1.6)
             + 0.35 * sin(warped.x * 32.0 + w2 * 9.0 + clock * 1.8) * 0.5 + 0.18;

    // Subtle distance attenuation so distant horizon curtains stay rich without blowing out
    let distFade = exp(-t * 0.00055);
    let density = curtain * rays * distFade * (0.0085 * curtains);

    if (density > 0.0001) {
      let spec = auroraSpectrum(h, activity, palette);
      let emit = spec * density * dt * intensity;
      acc += trans * emit;
      trans *= exp(-density * dt * 0.032);
      if (trans < 0.04) { break; }
    }
  }

  col += acc;
  return col;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) p: vec3u) {
  let size = vec2u(u32(u.viewport.x), u32(u.viewport.y));
  if (p.x >= size.x || p.y >= size.y) { return; }

  let ndc = vec2f(
    (f32(p.x) + 0.5) / u.viewport.x * 2.0 - 1.0,
    1.0 - (f32(p.y) + 0.5) / u.viewport.y * 2.0,
  );
  let aspect = u.viewport.x / u.viewport.y;
  let fovTan = u.camera.z;
  let az = u.camera.x;
  let el = u.camera.y;

  // Orthonormal camera basis from (azimuth, elevation)
  let fwd = vec3f(cos(el) * sin(az), sin(el), -cos(el) * cos(az));
  let right = normalize(vec3f(cos(az), 0.0, sin(az)));
  let up = cross(right, fwd);
  let dir = normalize(fwd + right * (ndc.x * aspect * fovTan) + up * (ndc.y * fovTan));

  // Interleaved gradient noise jitter for smooth low-step volumetric integration
  let jitter = fract(52.9829189 * fract(dot(vec2f(p.xy), vec2f(0.06711056, 0.00583715))));
  let stepCount = clamp(i32(round(u.viewport.z)), 16, 72);

  let rayAz = atan2(dir.x, -dir.z);
  let ridge = ridgeHeight(rayAz);
  let reflectOn = u.flags.z > 0.5;
  var col = vec3f(0.0);

  if (dir.y >= ridge) {
    col = evaluateSky(dir, jitter, stepCount);
  } else if (dir.y >= 0.0 || !reflectOn) {
    // Snow-rimmed sub-arctic alpine mountains backlit by aurora skylight
    let ridgeDist = clamp((ridge - dir.y) / max(ridge, 0.01), 0.0, 1.0);
    let snow = smoothstep(0.55, 0.92, noise2(vec2f(rayAz * 18.0, dir.y * 42.0)));
    let ambient = mix(vec3f(0.012, 0.024, 0.042), vec3f(0.032, 0.085, 0.078), clamp(u.aurora.x * 0.45, 0.0, 1.0));
    let snowTint = ambient * (1.2 + 1.8 * snow) * (1.0 - 0.55 * ridgeDist);
    let rim = exp(-ridgeDist * 14.0) * vec3f(0.10, 0.28, 0.24) * u.aurora.x * 0.35;
    col = snowTint + rim;
  } else {
    // Rippled fjord water reflection of sky, aurora & mountains
    let depthY = max(0.002, -dir.y);
    let waterPlane = dir.xz / depthY;
    let clock = u.camera.w;
    let waveX = (noise2(waterPlane * vec2f(2.4, 9.5) + vec2f(clock * 0.35, clock * 0.18)) - 0.5) * 0.026;
    let waveY = (noise2(waterPlane * vec2f(4.8, 16.0) - vec2f(clock * 0.22, clock * 0.45)) - 0.5) * 0.016;
    let rDir = normalize(vec3f(dir.x + waveX, max(0.004, -dir.y + waveY), dir.z));
    let rAz = atan2(rDir.x, -rDir.z);
    let rRidge = ridgeHeight(rAz);
    let fresnel = 0.28 + 0.62 * pow(1.0 - clamp(depthY, 0.0, 1.0), 3.0);

    if (rDir.y >= rRidge) {
      // Half step count in water reflection for crisp high-FPS realism
      let reflSteps = max(16, stepCount / 2);
      let skyRefl = evaluateSky(rDir, jitter, reflSteps);
      col = mix(vec3f(0.006, 0.016, 0.028), skyRefl, fresnel * 0.84);
    } else {
      col = vec3f(0.007, 0.016, 0.026) * (1.0 + 0.3 * fresnel);
    }
    // Subtle dark shoreline contact transition
    col *= smoothstep(0.0, 0.012, depthY);
  }

  textureStore(hdrOut, p.xy, vec4f(max(col, vec3f(0.0)), 1.0));
}
`;

export const auroraTonemapFrag = `
struct AuroraUniform {
  camera: vec4f,
  viewport: vec4f,
  aurora: vec4f,
  flags: vec4f,
};
@group(0) @binding(0) var<uniform> u: AuroraUniform;
@group(0) @binding(1) var hdrTex: texture_2d<f32>;
@group(0) @binding(2) var bloomTex: texture_2d<f32>;
@group(0) @binding(3) var linearSampler: sampler;

fn aces(x: vec3f) -> vec3f {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3f(0.0), vec3f(1.0));
}

@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let uv = pos.xy / max(u.viewport.xy, vec2f(1.0));
  var col = textureSampleLevel(hdrTex, linearSampler, uv, 0.0).rgb;
  let glare = u.flags.w;
  if (glare > 0.001) {
    col += textureSampleLevel(bloomTex, linearSampler, uv, 0.0).rgb * glare;
  }
  // Gentle vignette
  let vig = 1.0 - 0.18 * dot(uv - 0.5, uv - 0.5);
  return vec4f(aces(col * vig), 1.0);
}
`;
