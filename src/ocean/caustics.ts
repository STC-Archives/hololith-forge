import * as THREE from 'three/webgpu';
import { abs, dFdx, dFdy, float, int, normalize, positionGeometry, refract, texture, varying, vec3 } from 'three/tsl';
import { LENGTHS } from './spectrum';
import type { Sky } from './weather';

export const BOTTOM_DEPTH = 2.45;

/**
 * Forward-map the sun rays through the wind-wave tile onto a shallow floor.
 * Folded triangles add their flux. The ratio of source area to footprint
 * brightens convergent rays without a singularity at a focus.
 */
export function createCaustics(sky: Sky, surface: THREE.Texture, size: number) {
  const length = LENGTHS[1], resolution = size * 3;
  const target = new THREE.RenderTarget(resolution, resolution, {
    type: THREE.HalfFloatType, depthBuffer: false, samples: size > 64 ? 4 : 0, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
  });
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, depthWrite: false, depthTest: false, transparent: true,
    blending: THREE.AdditiveBlending, forceSinglePass: true,
  });
  // Overscan by a quarter tile to retain light arriving across the seam.
  const span = length * 1.5;
  const plane = new THREE.PlaneGeometry(span, span, size * 1.5, size * 1.5);
  const src = positionGeometry.xy;
  const wave = texture(surface, src.div(length).add(0.5 / size)).depth(int(1)).level(float(0));
  const normal = normalize(vec3(wave.x, 1, wave.y));
  const ray = refract(sky.sun.negate(), normal, 1 / 1.333);
  const hit = src.add(ray.xz.mul(BOTTOM_DEPTH).div(ray.y.negate().max(0.5)));
  // World z grows towards the bottom of the render target.
  material.positionNode = vec3(hit.x, hit.y.negate(), 0);

  const before = varying(src).mul(resolution / length);
  const a = dFdx(before), b = dFdy(before);
  const density = abs(a.x.mul(b.y).sub(a.y.mul(b.x)));
  material.colorNode = vec3(density.min(float(5)));

  const mesh = new THREE.Mesh(plane, material);
  const camera = new THREE.OrthographicCamera(-length / 2, length / 2, length / 2, -length / 2, 0.1, 2);
  camera.position.z = 1;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0);
  scene.add(mesh);
  return {
    map: target.texture,
    render(renderer: THREE.WebGPURenderer) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
    },
    dispose() {
      plane.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
