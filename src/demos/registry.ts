import type { PageMountFn } from '../router/createRouter';
import { mountParticlesPage } from '../pages/particlesPage';
import { mountRubikPage } from '../pages/rubikPage';
import { mountBoidsPage } from '../pages/boidsPage';
import { mountRaymarchingPage } from '../pages/raymarchingPage';
import { mountFluidPage } from '../pages/fluidPage';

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
  previewVariant: 'particles' | 'rubik' | 'boids' | 'raymarching' | 'fluid' | 'generic';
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
  {
    id: 'boids',
    path: '/boids',
    number: '03',
    title: 'GPU 空间哈希 Boids 3D 群集',
    subtitle: 'Atomic Spatial Hash Grid · InstancedMesh · PBR',
    description:
      '利用 WebGPU atomicAdd 原子操作每帧在显存构建 O(N) 3D 均匀空间网格，并行求解数万级个体 Reynolds 分离/对齐/凝聚法则，并在顶点着色器中按速度动态构造 3D 飞行朝向与翼尖扑动。',
    category: 'compute',
    tags: ['Atomic Spatial Hash', 'InstancedMesh', '12K~32K Boids', 'TSL Vertex'],
    accent: '#a78bfa',
    previewVariant: 'boids',
    pageTitle: 'CG Lab · GPU Spatial Hash Boids 3D',
    mount: mountBoidsPage,
  },
  {
    id: 'raymarching',
    path: '/raymarching',
    number: '04',
    title: 'TSL Raymarching & 3D SDF',
    subtitle: 'Signed Distance Fields · Soft Shadows · Iridescence',
    description:
      '零三角网格的纯 TSL 全屏光线步进实验，内置液态平滑融球、Gyroid 极小曲面晶格与 CSG 布尔雕刻三种隐式曲面场景，实时计算四面体法线、半影软阴影、SDF AO 与薄膜干涉。',
    category: 'shader',
    tags: ['Raymarching', '3D SDF', 'Soft Shadow', 'SDF AO', 'Gyroid'],
    accent: '#f472b6',
    previewVariant: 'raymarching',
    pageTitle: 'CG Lab · TSL Raymarching & 3D SDF',
    mount: mountRaymarchingPage,
  },
  {
    id: 'fluid',
    path: '/fluid',
    number: '05',
    title: 'WebGPU Compute 3D SPH 粒子流体',
    subtitle: 'Double-Density SPH · Spatial Grid · Wave Tank',
    description:
      '纯 GPU Compute Shader 驱动的 Clavet 双密度 3D SPH 不可压缩流体模拟，每帧双子步迭代密度与压力梯度，支持溃坝释放、造浪动壁、指针涡流搅拌与片元伪 3D 球面法线水滴着色。',
    category: 'compute',
    tags: ['3D SPH Fluid', 'Spatial Hash', 'Double-Density', 'Wave Maker'],
    accent: '#38bdf8',
    previewVariant: 'fluid',
    pageTitle: 'CG Lab · WebGPU 3D SPH Particle Fluid',
    mount: mountFluidPage,
  },
];

export interface UpcomingIdea {
  title: string;
  category: DemoCategory;
  note: string;
}

export const UPCOMING_IDEAS: UpcomingIdea[] = [
  {
    title: 'GPU Position-Based 布料与柔体模拟',
    category: 'compute',
    note: 'WebGPU Compute 质点弹簧/PBD 约束求解、风场飘动与 3D 球体碰撞撕裂',
  },
  {
    title: 'TSL 程序化 PBR 材质球工坊',
    category: 'shader',
    note: '可交互式对比各向异性金属、次表面散射、薄膜干涉与 Triplanar 贴图映射',
  },
  {
    title: 'GPU 视锥剔除与 Indirect Draw',
    category: 'interactive',
    note: '用 IndirectStorageBufferAttribute 让 Compute Shader 自主裁剪并驱动海量实例化建筑/森林',
  },
];
