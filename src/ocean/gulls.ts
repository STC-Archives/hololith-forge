import * as THREE from 'three/webgpu';
import { abs, instanceIndex, mix, positionGeometry, positionLocal, sin, smoothstep, vec3 } from 'three/tsl';
import type { Sky } from './weather';

// The wing root, wrist and swept tips flex by different amounts. The flock
// banks around the reef, alternating short strokes with longer glides.
export function createGulls(sky: Sky) {
  const geometry = new THREE.BufferGeometry();
  const points = [
    0, 0.05, -0.48,  -0.1, 0, 0,  0.1, 0, 0,  0, -0.09, 0.15,  0, 0.02, 0.55,
  ];
  const indices = [0, 1, 3, 0, 3, 2, 1, 3, 4, 2, 3, 4, 0, 2, 1, 1, 2, 4];
  for (const sign of [-1, 1]) {
    const i = points.length / 3;
    points.push(0, 0.065, -0.15, 0, -0.075, 0.24, sign * 0.47, 0.245, -0.19,
      sign * 0.51, 0.12, 0.085, sign * 1.16, -0.01, 0.25);
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i + 2, i + 3, i + 4);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const phase = instanceIndex.toFloat().mul(7.84);
  const beat = sin(sky.time.mul(11.4).add(phase));
  const glide = smoothstep(0.02, 0.76, sin(sky.time.mul(1.6).add(phase)));
  const flex = beat.mul(glide).mul(abs(positionGeometry.x).pow(1.65)).mul(0.32);
  mat.positionNode = positionLocal.add(vec3(0, flex, 0));
  mat.colorNode = mix(sky.zenith, sky.shadow, 0.7).mul(0.31);

  const group = new THREE.InstancedMesh(geometry, mat, 6);
  const dummy = new THREE.Object3D();
  group.frustumCulled = false;
  return {
    group,
    update(seconds: number) {
      group.visible = sky.night.value < 0.58 && sky.coverage.value < 0.72;
      if (!group.visible) return;
      for (let i = 0; i < group.count; i++) {
        const a = (seconds - 7) * 0.17 + 0.94 + i * 0.135;
        const radius = 40 + Math.cos(4.2 * i) * 11;
        dummy.position.set(-38 + radius * Math.sin(a), 20 + 3 * Math.sin(i * 8 + seconds * 0.41), -88 + radius * Math.cos(a));
        dummy.rotation.set(0.08, a - Math.PI / 2, 0.21 + Math.sin(seconds * 0.93 + i * 3.4) * 0.18, 'YXZ');
        dummy.scale.setScalar(1.38 + 0.31 * Math.cos(i * 2.6));
        dummy.updateMatrix();
        group.setMatrixAt(i, dummy.matrix);
      }
      group.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      group.dispose();
      mat.dispose();
      geometry.dispose();
    },
  };
}
