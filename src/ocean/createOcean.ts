import * as THREE from 'three/webgpu';
import { createGpuWaves } from './gpuWaves';
import { createCpuWaves } from './cpuWaves';
import { createWeather, type OceanParams, type WeatherKey } from './weather';
import { makeNoise } from './noise';
import { createSky } from './sky';
import { createCaustics } from './caustics';
import { createGulls } from './gulls';
import { createCoast } from './coast';
import { createWater } from './water';

export function createOcean(renderer: THREE.WebGPURenderer) {
  const scene = new THREE.Scene();
  const gpu = renderer.backend instanceof THREE.WebGPUBackend;
  const waves = gpu ? createGpuWaves(renderer) : createCpuWaves();
  const noise = makeNoise();
  const sky = createWeather();
  const dome = createSky(sky, noise);
  const coast = createCoast(sky, noise);
  const flock = createGulls(sky);
  scene.add(coast.tower, coast.near, coast.distant, flock.group);
  const caustics = createCaustics(sky, waves.surface, waves.size);
  const { mesh, mirror } = createWater(sky, waves, noise, caustics.map);
  scene.add(dome, mesh, mirror.target);
  let seconds = 7;
  const previous = { speed: 0, direction: 0, chop: 0 };
  const causticSun = new THREE.Vector3();
  return {
    size: waves.size, gpu, layer: sky.layer,
    render(camera: THREE.PerspectiveCamera, key: WeatherKey, params: OceanParams, dt: number, blend: number) {
      seconds += dt;
      sky.sync(key, params, seconds, camera.aspect, blend);
      // A frozen field can be re-lit and inspected from any angle without
      // another transform. Editing its spectrum invalidates the old foam.
      if (dt > 0 || previous.speed !== params.speed || previous.direction !== params.direction || previous.chop !== params.chop) {
        waves.update(seconds, dt > 0 ? Math.exp(-dt * 1.55) : 0, params);
        previous.speed = params.speed;
        previous.direction = params.direction;
        previous.chop = params.chop;
        causticSun.setScalar(0);
      }
      if ((params.clarity > 0 || sky.layer.value === 3) && !causticSun.equals(sky.sun.value)) {
        caustics.render(renderer);
        causticSun.copy(sky.sun.value);
      }
      coast.update();
      flock.update(seconds);
      mesh.position.set(camera.position.x, 0, camera.position.z);
      renderer.render(scene, camera);
    },
    dispose() {
      mirror.dispose();
      coast.dispose();
      flock.dispose();
      for (const object of [mesh, dome]) {
        object.geometry.dispose();
        object.material.dispose();
      }
      caustics.dispose();
      noise.dispose();
      waves.dispose();
    },
  };
}
