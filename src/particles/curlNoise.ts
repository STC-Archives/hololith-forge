import type { Node } from 'three/webgpu';
import { Fn, float, mx_noise_vec3, vec3 } from 'three/tsl';

/**
 * 3D Divergence-Free Curl Noise (无散度旋度噪声)
 *
 * 计算机图形学核心概念：
 * 直接用 3D 噪声作为速度场会产生“汇聚点(sink)”和“发散点(source)”，粒子容易聚成一团。
 * 对 3D 向量势场 Ψ(p) 求旋度 ∇ × Ψ，由于 ∇ · (∇ × Ψ) ≡ 0，
 * 得到的速度场在数学上严格无散，因此能呈现出类似流体/烟雾/星云的自然涡旋运动。
 */
export const curlNoise3D = Fn(([pos]: [Node<'vec3'>]) => {
  const eps = float(0.015);
  const invTwoEps = float(1.0).div(eps.mul(2.0));

  const dx = vec3(eps, 0.0, 0.0);
  const dy = vec3(0.0, eps, 0.0);
  const dz = vec3(0.0, 0.0, eps);

  const px0 = mx_noise_vec3(pos.sub(dx));
  const px1 = mx_noise_vec3(pos.add(dx));
  const py0 = mx_noise_vec3(pos.sub(dy));
  const py1 = mx_noise_vec3(pos.add(dy));
  const pz0 = mx_noise_vec3(pos.sub(dz));
  const pz1 = mx_noise_vec3(pos.add(dz));

  // (∂Ψz/∂y - ∂Ψy/∂z, ∂Ψx/∂z - ∂Ψz/∂x, ∂Ψy/∂x - ∂Ψx/∂y)
  const x = py1.z.sub(py0.z).sub(pz1.y.sub(pz0.y));
  const y = pz1.x.sub(pz0.x).sub(px1.z.sub(px0.z));
  const z = px1.y.sub(px0.y).sub(py1.x.sub(py0.x));

  return vec3(x, y, z).mul(invTwoEps);
});
