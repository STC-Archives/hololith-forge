import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  DEFAULT_CLOUDS_PARAMS,
  createVolumetricCloudsMaterial,
  type CloudsParams,
} from '../clouds/createVolumetricCloudsMaterial';
import { defineDemo } from '../ui/demoPage';

export const mountCloudsPage = defineDemo({
  title: '体积云海', subtitle: 'VOLUMETRIC SKY', settings: '云层调节',
  hint: '拖动环视天空', antialias: false, exposure: 1.08, requiresGPU: true,
  minAspect: 0.67,
}, (ui, renderer) => {
  const params: CloudsParams = { ...DEFAULT_CLOUDS_PARAMS };

  const scene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const viewCamera = new THREE.PerspectiveCamera(
    56,
    window.innerWidth / window.innerHeight,
    0.1,
    100,
  );
  viewCamera.position.set(0, 0.35, 3.2);

  const clouds = createVolumetricCloudsMaterial(params, ui.time);

  // 一次性 Compute Pass 烘焙 96³ 无缝 Worley 3D 体积纹理
  renderer.compute(clouds.volume.computeBake);

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMesh = new THREE.Mesh(quadGeo, clouds.material);
  scene.add(quadMesh);

  const controls = new OrbitControls(viewCamera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.target.set(0.35, 1.05, 0);
  controls.minPolarAngle = Math.PI * 0.28;
  controls.maxPolarAngle = Math.PI * 0.62;

  const sky = { preset: 'golden', autoRotate: params.autoOrbit };
  ui.orbit(controls, sky);
  ui.metric.textContent = '96³ Worley';
  ui.caption.textContent = '体积采样 · 68 × 5 步';

  const presets: Record<string, Partial<CloudsParams>> = {
    noon: {
      sunElevation: 46,
      sunAzimuth: 18,
      coverage: 0.48,
      density: 1.35,
      detailErosion: 0.38,
      absorption: 1.15,
      silverLining: 0.72,
    },
    golden: {
      sunElevation: 12,
      sunAzimuth: 20,
      coverage: 0.56,
      density: 1.55,
      detailErosion: 0.36,
      absorption: 1.45,
      silverLining: 0.78,
    },
    crimson: {
      sunElevation: 3.0,
      sunAzimuth: 10,
      coverage: 0.62,
      density: 1.75,
      detailErosion: 0.34,
      absorption: 1.7,
      silverLining: 0.84,
    },
    storm: {
      sunElevation: 16,
      sunAzimuth: -32,
      coverage: 0.76,
      density: 2.3,
      detailErosion: 0.3,
      absorption: 2.35,
      silverLining: 0.65,
    },
  };

  const mode = ui.panel.bind(sky, key => {
    if (key === 'preset') {
      Object.assign(params, presets[sky.preset]);
      clouds.syncParams(params);
    }
  });
  mode.presets('preset', '天空预设', [
    ['noon', '正午晴空', 'clear'], ['golden', '黄金日落', 'dusk'],
    ['crimson', '绯红暮光', 'moon'], ['storm', '暴风积云', 'gale'],
  ]);

  const fields = ui.panel.bind(params, () => clouds.syncParams(params));
  fields.range('sunElevation', '太阳高度', -6, 65, 0.5, '°');
  fields.range('sunAzimuth', '太阳方位', -180, 180, 1, '°');
  fields.range('silverLining', '银边散射', 0.15, 0.92, 0.01);
  fields.range('coverage', '云层覆盖', 0.2, 0.85, 0.01);
  fields.range('density', '云层密度', 0.4, 2.8, 0.05);
  fields.range('detailErosion', '边缘侵蚀', 0.05, 0.68, 0.01);
  fields.range('absorption', '光吸收', 0.4, 2.8, 0.05);
  fields.range('windSpeed', '高空风速', 0, 1.5, 0.01);
  mode.toggle('autoRotate', '自动环视');

  return {
    defaults() {
      Object.assign(params, DEFAULT_CLOUDS_PARAMS, presets[sky.preset]);
      sky.autoRotate = params.autoOrbit;
      clouds.syncParams(params);
    },
    animate: () => params.windSpeed > 0 || sky.autoRotate,
    render() {
      clouds.syncCamera(viewCamera, window.innerWidth, window.innerHeight);
      renderer.render(scene, quadCamera);
    },
    dispose() {
      quadGeo.dispose();
      clouds.dispose();
    },
  };
});
