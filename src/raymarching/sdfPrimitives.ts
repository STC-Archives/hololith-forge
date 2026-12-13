import type { Node } from 'three/webgpu';
import {
  Fn,
  abs,
  clamp,
  cos,
  dot,
  float,
  length,
  max,
  min,
  mix,
  sin,
  vec2,
  vec3,
} from 'three/tsl';

/**
 * 2D 旋转辅助函数（用于 SDF 空间变换）
 */
export const rot2D = Fn(([p, angle]: [Node<'vec2'>, Node<'float'>]) => {
  const c = cos(angle);
  const s = sin(angle);
  return vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)));
});

/**
 * 球体 SDF: d = |p| - r
 */
export const sdSphere = Fn(([p, r]: [Node<'vec3'>, Node<'float'>]) => {
  return length(p).sub(r);
});

/**
 * 圆环面 SDF: t = (majorRadius, minorRadius)
 */
export const sdTorus = Fn(([p, t]: [Node<'vec3'>, Node<'vec2'>]) => {
  const q = vec2(length(vec2(p.x, p.z)).sub(t.x), p.y);
  return length(q).sub(t.y);
});

/**
 * 圆角立方体 SDF
 */
export const sdRoundBox = Fn(([p, b, r]: [Node<'vec3'>, Node<'vec3'>, Node<'float'>]) => {
  const q = abs(p).sub(b);
  const outside = length(max(q, vec3(0.0)));
  const inside = min(max(q.x, max(q.y, q.z)), float(0.0));
  return outside.add(inside).sub(r);
});

/**
 * 3D Gyroid 极小曲面隐式场: sin(x)cos(y) + sin(y)cos(z) + sin(z)cos(x)
 */
export const sdGyroid = Fn(([p, scale, thickness]: [Node<'vec3'>, Node<'float'>, Node<'float'>]) => {
  const sp = p.mul(scale);
  const g = dot(sin(sp), cos(vec3(sp.y, sp.z, sp.x)));
  return abs(g).div(scale).sub(thickness);
});

/**
 * 多项式平滑并集 (Polynomial Smooth Minimum, Inigo Quilez)
 * k > 0 控制过渡融合半径，产生液态融球/有机生物体质感。
 */
export const smin = Fn(([a, b, k]: [Node<'float'>, Node<'float'>, Node<'float'>]) => {
  const h = clamp(float(0.5).add(float(0.5).mul(b.sub(a)).div(max(k, 0.001))), 0.0, 1.0);
  return mix(b, a, h).sub(k.mul(h).mul(float(1.0).sub(h)));
});

/**
 * 多项式平滑差集 (Smooth Subtraction: 从 a 中平滑挖去 b)
 */
export const smax = Fn(([a, b, k]: [Node<'float'>, Node<'float'>, Node<'float'>]) => {
  return smin(a.negate(), b.negate(), k).negate();
});
