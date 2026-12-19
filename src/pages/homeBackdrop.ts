/// <reference types="@webgpu/types" />

export interface HomeBackdropHandle {
  isWebGPU: boolean;
  dispose: () => void;
}

const wgslCode = `
struct Uniforms {
  resolution: vec2f,
  pointer: vec2f,
  time: f32,
  _pad0: f32,
  _pad1: f32,
  _pad2: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return vec4f(p * 2.0 - 1.0, 0.0, 1.0);
}

fn hash3(p: vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

fn noise3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let n000 = hash3(i);
  let n100 = hash3(i + vec3f(1.0, 0.0, 0.0));
  let n010 = hash3(i + vec3f(0.0, 1.0, 0.0));
  let n110 = hash3(i + vec3f(1.0, 1.0, 0.0));
  let n001 = hash3(i + vec3f(0.0, 0.0, 1.0));
  let n101 = hash3(i + vec3f(1.0, 0.0, 1.0));
  let n011 = hash3(i + vec3f(0.0, 1.0, 1.0));
  let n111 = hash3(i + vec3f(1.0, 1.0, 1.0));
  let nx00 = mix(n000, n100, s.x);
  let nx10 = mix(n010, n110, s.x);
  let nx01 = mix(n001, n101, s.x);
  let nx11 = mix(n011, n111, s.x);
  return mix(mix(nx00, nx10, s.y), mix(nx01, nx11, s.y), s.z) * 2.0 - 1.0;
}

@fragment fn fragment(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let screenUv = vec2f(pos.x / u.resolution.x, 1.0 - pos.y / u.resolution.y);
  let aspect = u.resolution.x / max(1.0, u.resolution.y);
  let p = vec2f((screenUv.x - 0.5) * aspect, screenUv.y - 0.5);
  let mouseOffset = (u.pointer - 0.5) * 0.22;

  let field = noise3(vec3f(p * 2.4 + mouseOffset, u.time * 0.085)) * 0.7
            + noise3(vec3f(p * 4.8 - mouseOffset * 0.6, u.time * 0.12 + 11.3)) * 0.3;

  let contourWave = abs(fract(field * 6.0) - 0.5);
  let contourLine = smoothstep(0.042, 0.0, contourWave);

  let distToMouse = length(screenUv - u.pointer);
  let mouseGlow = smoothstep(0.55, 0.0, distToMouse);
  let vignette = smoothstep(1.18, 0.15, length(p));

  let bgBase = vec3f(0.0157, 0.0235, 0.0510);
  let nebulaDeep = vec3f(0.0471, 0.0902, 0.1961);
  let cyanAccent = vec3f(0.1333, 0.8275, 0.9333);
  let amberAccent = vec3f(0.9608, 0.6196, 0.0431);

  let waveMix = sin(field * 4.0 + u.time * 0.35) * 0.5 + 0.5;
  let lineColor = mix(cyanAccent, amberAccent, waveMix * 0.28);

  let baseTone = mix(bgBase, nebulaDeep, clamp(field * 0.5 + 0.5, 0.0, 1.0) * 0.75);
  let withContours = baseTone
    + lineColor * (contourLine * (0.14 + mouseGlow * 0.24))
    + cyanAccent * (mouseGlow * 0.055);

  return vec4f(withContours * (0.55 + vignette * 0.45), 1.0);
}
`;

const glVert = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

const glFrag = `#version 300 es
precision mediump float;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uTime;
out vec4 fragColor;

float hash3(vec3 p) {
  vec3 q = fract(p * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 s = f * f * (3.0 - 2.0 * f);
  float nx00 = mix(hash3(i), hash3(i + vec3(1.0, 0.0, 0.0)), s.x);
  float nx10 = mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), s.x);
  float nx01 = mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), s.x);
  float nx11 = mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), s.x);
  return mix(mix(nx00, nx10, s.y), mix(nx01, nx11, s.y), s.z) * 2.0 - 1.0;
}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = vec2((screenUv.x - 0.5) * aspect, screenUv.y - 0.5);
  vec2 mouseOffset = (uPointer - 0.5) * 0.22;
  float field = noise3(vec3(p * 2.4 + mouseOffset, uTime * 0.085)) * 0.7
              + noise3(vec3(p * 4.8 - mouseOffset * 0.6, uTime * 0.12 + 11.3)) * 0.3;
  float contourLine = smoothstep(0.042, 0.0, abs(fract(field * 6.0) - 0.5));
  float mouseGlow = smoothstep(0.55, 0.0, length(screenUv - uPointer));
  float vignette = smoothstep(1.18, 0.15, length(p));
  vec3 bgBase = vec3(0.0157, 0.0235, 0.0510);
  vec3 nebulaDeep = vec3(0.0471, 0.0902, 0.1961);
  vec3 cyanAccent = vec3(0.1333, 0.8275, 0.9333);
  vec3 amberAccent = vec3(0.9608, 0.6196, 0.0431);
  vec3 lineColor = mix(cyanAccent, amberAccent, (sin(field * 4.0 + uTime * 0.35) * 0.5 + 0.5) * 0.28);
  vec3 baseTone = mix(bgBase, nebulaDeep, clamp(field * 0.5 + 0.5, 0.0, 1.0) * 0.75);
  vec3 col = baseTone + lineColor * (contourLine * (0.14 + mouseGlow * 0.24)) + cyanAccent * (mouseGlow * 0.055);
  fragColor = vec4(col * (0.55 + vignette * 0.45), 1.0);
}
`;

/**
 * 零 Three.js 依赖的原生 WebGPU（及 WebGL2 回退）主页动态等高线背景：
 * 避免在首页首屏引入 Three.js 运行时与 TSL 节点编译器，单次 draw(3) 极低显存与帧耗时。
 */
export async function mountHomeBackdrop(
  container: HTMLElement,
  onFrame: (now: number) => void,
): Promise<HomeBackdropHandle> {
  let disposed = false;
  let rafId = 0;

  const canvas = document.createElement('canvas');
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  container.appendChild(canvas);

  const syncSize = () => {
    // Render ambient contours at 1x CSS resolution for minimal fill-rate cost.
    const w = Math.max(1, Math.round(window.innerWidth));
    const h = Math.max(1, Math.round(window.innerHeight));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return [w, h] as const;
  };
  syncSize();

  let targetX = 0.5, targetY = 0.5;
  let smoothX = 0.5, smoothY = 0.5;
  const onPointerMove = (e: PointerEvent) => {
    targetX = e.clientX / Math.max(1, window.innerWidth);
    targetY = 1 - e.clientY / Math.max(1, window.innerHeight);
  };
  const onResize = () => { syncSize(); };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });

  const cleanupListeners = () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', onResize);
    canvas.remove();
  };

  // --- Path A: Native WebGPU ---
  if (navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'low-power' });
      const device = adapter ? await adapter.requestDevice() : null;
      const context = device ? canvas.getContext('webgpu') : null;
      if (disposed) {
        device?.destroy();
        return { isWebGPU: false, dispose: () => {} };
      }
      if (device && context) {
        const format = navigator.gpu.getPreferredCanvasFormat();
        context.configure({ device, format, alphaMode: 'opaque' });
        const module = device.createShaderModule({ label: 'home · contour', code: wgslCode });
        const pipeline = device.createRenderPipeline({
          label: 'home · contour',
          layout: 'auto',
          vertex: { module, entryPoint: 'vertex' },
          fragment: { module, entryPoint: 'fragment', targets: [{ format }] },
        });
        const uniformBuf = device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        const bindGroup = device.createBindGroup({
          layout: pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: uniformBuf } }],
        });
        const data = new Float32Array(8);
        const start = performance.now();

        const loop = (now: number) => {
          if (disposed) return;
          rafId = requestAnimationFrame(loop);
          if (document.hidden) return;
          smoothX += (targetX - smoothX) * 0.06;
          smoothY += (targetY - smoothY) * 0.06;
          data[0] = canvas.width;
          data[1] = canvas.height;
          data[2] = smoothX;
          data[3] = smoothY;
          data[4] = (now - start) * 0.001;
          device.queue.writeBuffer(uniformBuf, 0, data);

          const encoder = device.createCommandEncoder();
          const pass = encoder.beginRenderPass({
            colorAttachments: [{
              view: context.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: [0.0157, 0.0235, 0.051, 1],
            }],
          });
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, bindGroup);
          pass.draw(3);
          pass.end();
          device.queue.submit([encoder.finish()]);
          onFrame(now);
        };
        rafId = requestAnimationFrame(loop);

        return {
          isWebGPU: true,
          dispose: () => {
            cleanupListeners();
            uniformBuf.destroy();
            device.destroy();
          },
        };
      }
    } catch {
      // Fall through to WebGL2
    }
  }

  // --- Path B: Lightweight WebGL2 Fallback ---
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false });
  if (!gl) {
    cleanupListeners();
    throw new Error('No WebGPU or WebGL2 context available');
  }
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, glVert);
  const fs = compile(gl.FRAGMENT_SHADER, glFrag);
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  const locRes = gl.getUniformLocation(prog, 'uResolution');
  const locPtr = gl.getUniformLocation(prog, 'uPointer');
  const locTime = gl.getUniformLocation(prog, 'uTime');
  const vao = gl.createVertexArray();
  const start = performance.now();

  const loop = (now: number) => {
    if (disposed) return;
    rafId = requestAnimationFrame(loop);
    if (document.hidden) return;
    smoothX += (targetX - smoothX) * 0.06;
    smoothY += (targetY - smoothY) * 0.06;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.uniform2f(locRes, canvas.width, canvas.height);
    gl.uniform2f(locPtr, smoothX, smoothY);
    gl.uniform1f(locTime, (now - start) * 0.001);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    onFrame(now);
  };
  rafId = requestAnimationFrame(loop);

  return {
    isWebGPU: false,
    dispose: () => {
      cleanupListeners();
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}
