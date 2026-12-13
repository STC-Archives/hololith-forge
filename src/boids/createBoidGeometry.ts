import * as THREE from 'three/webgpu';

/**
 * 构造流线型低多边形 3D 翼形滑翔体几何（朝向 +Z，翼展沿 X，背脊沿 +Y）：
 * 仅 8 个三角面、24 个顶点（独立面法线带来锐利的金属折面高光），
 * 在 GPU 顶点着色器中按速度向量构造正交朝向基并叠加翼尖扑动动画。
 */
export function createBoidGeometry(): THREE.BufferGeometry {
  // 关键顶点坐标（+Z 为机头，-Z 为机尾，±X 为左右翼尖）
  const nose = [0, 0, 1.0];
  const tailTop = [0, 0.24, -0.72];
  const tailBottom = [0, -0.1, -0.58];
  const leftWing = [-0.88, -0.02, -0.45];
  const rightWing = [0.88, -0.02, -0.45];
  const centerTop = [0, 0.22, 0.02];

  const triangles: number[][][] = [
    // 左上主翼
    [nose, centerTop, leftWing],
    [centerTop, tailTop, leftWing],
    // 右上主翼
    [nose, rightWing, centerTop],
    [centerTop, rightWing, tailTop],
    // 左下腹面
    [nose, leftWing, tailBottom],
    [leftWing, tailTop, tailBottom],
    // 右下腹面
    [nose, tailBottom, rightWing],
    [rightWing, tailBottom, tailTop],
  ];

  const positions = new Float32Array(triangles.length * 3 * 3);
  let offset = 0;
  for (const tri of triangles) {
    for (const v of tri) {
      positions[offset++] = v[0];
      positions[offset++] = v[1];
      positions[offset++] = v[2];
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}
