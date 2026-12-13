import type { PageMountFn } from '../router/createRouter';
import { mountParticlesPage } from '../pages/particlesPage';
import { mountRubikPage } from '../pages/rubikPage';

export type DemoCategory = 'compute' | 'interactive' | 'shader';

export const DEMO_CATEGORY_LABELS: Record<'all' | DemoCategory, string> = {
  all: '全部实验',
  compute: 'Compute & 粒子',
  interactive: '几何与交互',
  shader: '着色器与材质',
};

export interface DemoDefinition {
  id: string;
  path: `/${string}`;
  number: string;
  title: string;
  subtitle: string;
  description: string;
  category: DemoCategory;
  tags: string[];
  accent: string;
  previewVariant: 'particles' | 'rubik' | 'generic';
  pageTitle: string;
  mount: PageMountFn;
}

/**
 * 中央 Demo 注册表：
 * 后续新增任意图形学实验，只需：
 * 1. 在 src/pages/ 下实现一个返回 { dispose() } 的 mount 函数；
 * 2. 在此数组追加一条 DemoDefinition；
 * 路由、主页展示卡片、分类筛选、顶部快速切换器均会自动接入。
 */
export const DEMO_REGISTRY: DemoDefinition[] = [
  {
    id: 'particles',
    path: '/particles',
    number: '01',
    title: 'WebGPU 大规模 GPU 粒子场',
    subtitle: 'GPGPU Compute Shader · 3D Curl Noise · Bloom',
    description:
      '基于 instancedArray 显存缓冲与 TSL Compute Shader，单次 Draw Call 驱动 30 万 ~ 100 万粒子的无散旋度流场、螺旋星系引力盘与环形磁流吸引子，支持 3D 指针力场扰动。',
    category: 'compute',
    tags: ['WebGPU Compute', 'TSL', '300K~1M Particles', 'Curl Noise', 'Bloom'],
    accent: '#22d3ee',
    previewVariant: 'particles',
    pageTitle: 'CG Lab · WebGPU + TSL 大规模粒子',
    mount: mountParticlesPage,
  },
  {
    id: 'rubik',
    path: '/rubik',
    number: '02',
    title: '高阶魔方模拟器（2~8 阶）',
    subtitle: 'TSL PBR Clearcoat · N×N×N 外壳优化 · Web Audio',
    description:
      '支持 2×2 至 8×8 任意阶魔方，采用 TSL 程序化微纹理与清漆贴片材质、90° 四元数正交吸附、3D 任意层拖拽拧动、WCA 打乱、代数化简逐步自动还原与 Web Audio 机械音效。',
    category: 'interactive',
    tags: ['TSL PBR', 'N×N×N', 'Quaternion Snap', 'Auto Solver', 'Web Audio'],
    accent: '#f59e0b',
    previewVariant: 'rubik',
    pageTitle: 'CG Lab · WebGPU + TSL 魔方模拟器',
    mount: mountRubikPage,
  },
];

export interface UpcomingIdea {
  title: string;
  category: DemoCategory;
  note: string;
}

export const UPCOMING_IDEAS: UpcomingIdea[] = [
  {
    title: 'GPU Spatial Hash Boids 群集',
    category: 'compute',
    note: 'Compute Shader 空间哈希网格实现数万级群体鸟群/鱼群邻域搜索',
  },
  {
    title: 'TSL Raymarching & 3D SDF',
    category: 'shader',
    note: '全屏光线步进、布尔平滑融合与软阴影体积雾实验',
  },
  {
    title: 'SPH / FLIP 实时粒子流体',
    category: 'compute',
    note: '基于 WebGPU Compute 的不可压缩粒子流体与屏幕空间流体渲染',
  },
];
