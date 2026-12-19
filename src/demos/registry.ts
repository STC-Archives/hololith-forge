import type { PageMountFn } from '../router/createRouter';

export type DemoCategory = 'compute' | 'interactive' | 'shader';

export const DEMO_CATEGORY_LABELS: Record<'all' | DemoCategory, string> = {
  all: '全部蓝图',
  compute: '思算阵列 · Compute',
  interactive: '机械构造 · 交互',
  shader: '光影圣典 · Shader',
};

export type DemoMount = (
  root: HTMLElement, demos: readonly DemoDefinition[], current: DemoDefinition,
) => ReturnType<PageMountFn>;

// The route may change while a chunk is loading. A detached placeholder
// means a later navigation owns the root and must not be overwritten.
function lazyDemo(load: () => Promise<DemoMount | { default: DemoMount }>): DemoMount {
  return async (root, demos, current) => {
    const pending = document.createElement('div');
    pending.className = 'lab-loading';
    pending.textContent = '正在加载' + current.title + '…';
    root.replaceChildren(pending);
    try {
      const loaded = await load();
      if (!pending.isConnected) return { dispose() {} };
      const mount = typeof loaded === 'function' ? loaded : loaded.default;
      return mount(root, demos, current);
    } catch (error) {
      if (pending.isConnected) {
        pending.textContent = '实验加载失败，请刷新页面重试。';
        console.error(error);
      }
      return { dispose() {} };
    }
  };
}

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
  previewVariant:
    | 'particles'
    | 'rubik'
    | 'boids'
    | 'raymarching'
    | 'fluid'
    | 'cloth'
    | 'materials'
    | 'culling'
    | 'clouds'
    | 'reaction'
    | 'pathtracer'
    | 'ink'
    | 'ocean'
    | 'battleship'
    | 'planet'
    | 'collision-box'
    | 'radiance-cascades'
    | 'wind-tunnel'
    | 'walker'
    | 'voxel-sculpt'
    | 'clustered-lights'
    | 'black-hole'
    | 'gaussian-splats'
    | 'shallow-water'
    | 'aurora'
    | 'meshlets'
    | 'mpm'
    | 'spectral-caustics'
    | 'erosion'
    | 'svo'
    | 'hair'
    | 'generic';
  pageTitle: string;
  mount: DemoMount;
}

/**
 * 中央 STC 蓝图注册表：
 * 后续新增任意图形学实验，只需：
 * 1. 在 src/pages/ 下实现一个返回 { dispose() } 的 mount 函数；
 * 2. 在此数组追加一条 DemoDefinition；
 * 路由、主页展示卡片、分类筛选、实验目录均会自动接入。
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
    pageTitle: 'Hololith Forge · WebGPU 大规模粒子',
    mount: lazyDemo(() => import('../pages/particlesPage').then(m => m.mountParticlesPage)),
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
    pageTitle: 'Hololith Forge · 高阶魔方模拟器',
    mount: lazyDemo(() => import('../pages/rubikPage').then(m => m.mountRubikPage)),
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
    pageTitle: 'Hololith Forge · GPU 空间哈希 Boids 3D',
    mount: lazyDemo(() => import('../pages/boidsPage').then(m => m.mountBoidsPage)),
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
    pageTitle: 'Hololith Forge · TSL Raymarching & 3D SDF',
    mount: lazyDemo(() => import('../pages/raymarchingPage').then(m => m.mountRaymarchingPage)),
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
    pageTitle: 'Hololith Forge · 3D SPH 粒子流体',
    mount: lazyDemo(() => import('../pages/fluidPage').then(m => m.mountFluidPage)),
  },
  {
    id: 'cloth',
    path: '/cloth',
    number: '06',
    title: 'GPU Position-Based 布料与柔体模拟',
    subtitle: 'Ping-Pong PBD Solver · 3D Wind · Sphere Collision',
    description:
      '基于 WebGPU Compute 的 36×36（1,296 质点）织物动力学：每帧 36 次 Ping-Pong Jacobi 结构+剪切约束迭代、3D 湍流阵风、球体刚体碰撞投影与 GPU 实时平滑法线重建。',
    category: 'compute',
    tags: ['PBD Cloth', 'Verlet Integration', 'GPU Normals', '3D Collider'],
    accent: '#ec4899',
    previewVariant: 'cloth',
    pageTitle: 'Hololith Forge · GPU PBD 布料模拟',
    mount: lazyDemo(() => import('../pages/clothPage').then(m => m.mountClothPage)),
  },
  {
    id: 'materials',
    path: '/materials',
    number: '07',
    title: 'TSL 程序化 PBR 材质球工坊',
    subtitle: '6 Procedural Shaders · Zero Textures · IBL Look-Dev',
    description:
      '纯数学 TSL 编写的 6 组零贴图物理材质（各向异性拉丝钛、薄膜干涉极光、次表面翠玉、3D Worley 熔岩、2×2 斜纹碳纤维、全息棱镜），支持 6 球对比矩阵与犹他茶壶/扭结环面单模精览。',
    category: 'shader',
    tags: ['Procedural PBR', 'Anisotropy', 'Iridescence', '3D Worley', 'IBL'],
    accent: '#10b981',
    previewVariant: 'materials',
    pageTitle: 'Hololith Forge · TSL PBR 材质球工坊',
    mount: lazyDemo(() => import('../pages/materialsPage').then(m => m.mountMaterialsPage)),
  },
  {
    id: 'culling',
    path: '/culling',
    number: '08',
    title: 'GPU 视锥剔除与 Indirect Draw',
    subtitle: 'GPU-Driven Pipeline · drawIndexedIndirect · 65K~100K',
    description:
      'WebGPU Compute Shader 对 6.5 万 ~ 10 万晶柱执行 6 平面视锥裁剪，原子写入 IndirectStorageBufferAttribute 直接驱动 drawIndexedIndirect；切换上帝俯视视角可直观看见视锥切片与实时剔除率。',
    category: 'interactive',
    tags: ['Indirect Draw', 'Frustum Culling', 'GPU-Driven', '65K~100K'],
    accent: '#eab308',
    previewVariant: 'culling',
    pageTitle: 'Hololith Forge · GPU 视锥剔除与 Indirect Draw',
    mount: lazyDemo(() => import('../pages/cullingPage').then(m => m.mountCullingPage)),
  },
  {
    id: 'clouds',
    path: '/clouds',
    number: '09',
    title: 'WebGPU 实时体积云与大气散射',
    subtitle: '96³ Worley 3D Texture · Nubis Erosion · Rayleigh/Mie Sky',
    description:
      '启动时由 WebGPU Compute 一次性烘焙 96³ 无缝周期 3D Worley 体积纹理，片元用硬件三线性 texture3D 以全 Retina 清晰度执行 68×5 步 Nubis 边缘雕蚀光线步进、Beer-Lambert 阴影吸收与双瓣 HG 银边散射。',
    category: 'shader',
    tags: ['Volumetric Clouds', 'Sky Scattering', 'Beer-Lambert', 'HG Phase'],
    accent: '#fb923c',
    previewVariant: 'clouds',
    pageTitle: 'Hololith Forge · 实时体积云与大气散射',
    mount: lazyDemo(() => import('../pages/cloudsPage').then(m => m.mountCloudsPage)),
  },
  {
    id: 'reaction-diffusion',
    path: '/reaction-diffusion',
    number: '10',
    title: 'GPU Reaction-Diffusion 反应扩散',
    subtitle: 'Gray-Scott PDE · 512×512 Ping-Pong · 3D Relief',
    description:
      '在 512×512（26 万格）32 位浮点 Ping-Pong 缓冲上用 WebGPU Compute 实时求解 Gray-Scott 偏微分方程，鼠标画笔即时播种，支持珊瑚/迷宫/细胞分裂/指纹/混沌预设与高度场浮雕法线着色。',
    category: 'compute',
    tags: ['Gray-Scott PDE', 'Ping-Pong Compute', '512×512', 'Interactive Brush'],
    accent: '#14b8a6',
    previewVariant: 'reaction',
    pageTitle: 'Hololith Forge · Gray-Scott 反应扩散',
    mount: lazyDemo(() => import('../pages/reactionDiffusionPage').then(m => m.mountReactionDiffusionPage)),
  },
  {
    id: 'pathtracer',
    path: '/pathtracer',
    number: '11',
    title: 'WebGPU Compute 渐进式路径追踪器',
    subtitle: 'Monte Carlo GI · NEE Importance Sampling · 1280×800~1600×1000',
    description:
      '高清 WebGPU Compute 蒙特卡洛路径追踪器：引入 NEE（Next Event Estimation）直接面光源重要性采样将漫反射方差降低 10×+，支持 1280×800/1600×1000 分辨率切换、红/青墙面色彩溢色、黄金镜面反射与物理折射玻璃焦散。',
    category: 'shader',
    tags: ['Path Tracing', 'Monte Carlo GI', 'Cornell Box', 'Dielectric Glass'],
    accent: '#f43f5e',
    previewVariant: 'pathtracer',
    pageTitle: 'Hololith Forge · Compute 路径追踪器',
    mount: lazyDemo(() => import('../pages/pathtracerPage').then(m => m.mountPathTracerPage)),
  },
  {
    id: 'ink-landscape',
    path: '/ink-landscape',
    number: '12',
    title: '水墨山水 · 烟雨行舟',
    subtitle: 'Ink Wash · Planar Reflections · Xuan Paper',
    description:
      '沿江环视层叠石峰、临水古松与五层飞檐塔。乌篷船上的渔翁撑篙前行，山影与灯火随波荡漾。用三种设色和可调的皴法、烟岚、洇墨与宣纸肌理描绘山水。',
    category: 'shader',
    tags: ['Ink-Wash NPR', 'Planar Reflection', 'Depth Edges', 'Xuan Paper', '3 Palettes'],
    accent: '#c83e2b',
    previewVariant: 'ink',
    pageTitle: 'Hololith Forge · 水墨山水 · 烟雨行舟',
    mount: lazyDemo(() => import('../pages/inkLandscapePage').then(m => m.mountInkLandscapePage)),
  },
  {
    id: 'ocean',
    path: '/ocean',
    number: '13',
    title: 'WebGPU FFT 频谱海洋',
    subtitle: 'Tessendorf · Phillips Spectrum · 2D IFFT',
    description:
      '在灯塔外海观察晴海、夕照、风暴与月夜。三层 GPU 蝶形逆变换叠加深海涌浪、风浪与细波，浪峰卷出白沫，折射的阳光在浅海聚成焦散。支持俯瞰与分层观察。',
    category: 'compute',
    tags: ['FFT Ocean', 'Phillips Spectrum', 'Whitecaps', 'Caustics'],
    accent: '#5ddbd5',
    previewVariant: 'ocean',
    pageTitle: 'Hololith Forge · WebGPU FFT 频谱海洋',
    mount: lazyDemo(() => import('../pages/oceanPage').then(m => m.mountOceanPage)),
  },
  {
    id: 'battleship',
    path: '/battleship',
    number: '14',
    title: '哥特战列舰 · 烬冕号',
    subtitle: 'Crown of Ash · WebGPU · Orthographic Views',
    description:
      '环绕一艘原创的哥特式太空战舰，近看象牙色舰艏的日轮翼徽、尖拱舷廊与舰桥尖塔。对照设定原画，从同一模型导出等比例六视图。',
    category: 'interactive',
    tags: ['Three.js', 'WebGPU', 'PBR', '战舰建模', '六视图'],
    accent: '#d6ad69',
    previewVariant: 'battleship',
    pageTitle: 'Hololith Forge · 哥特战列舰「烬冕号」',
    mount: lazyDemo(() => import('../pages/battleshipPage').then(m => m.mountBattleshipPage)),
  },
  {
    id: 'planet',
    path: '/planet',
    number: '15',
    title: 'GPU 过程化星球地形与大气环',
    subtitle: 'Cube Sphere · CDLOD · Atmospheric Scattering',
    description:
      '从轨道俯冲到苍蓝群岛、赤岩沙海、极地冰原与熔火地表。球面分形噪声生成海岸和山脊，四叉树按距离细分地块，云影与大气散射随视角和日照改变。',
    category: 'interactive',
    tags: ['Planet', 'Quadtree', 'CDLOD', 'Atmosphere', 'Terrain'],
    accent: '#68b5fc',
    previewVariant: 'planet',
    pageTitle: 'Hololith Forge · 过程化星球地形与大气环',
    mount: lazyDemo(() => import('../pages/planetPage').then(m => m.mountPlanetPage)),
  },
  {
    id: 'collision-box',
    path: '/collision-box',
    number: '16',
    title: 'WebGPU 柔体与刚体物理碰撞箱',
    subtitle: 'XPBD · Shape Matching · Spatial Grid',
    description:
      '在玻璃箱中投放最多 512 个果冻块与金属块，观察挤压、回弹和堆叠。切换两侧对撞或失重漂浮，双击施加局部冲击，用形变着色比较柔体与刚体。',
    category: 'compute',
    tags: ['XPBD', 'Soft & Rigid Bodies', 'Spatial Grid', 'Compute Shader'],
    accent: '#60ead7',
    previewVariant: 'collision-box',
    pageTitle: 'Hololith Forge · WebGPU 柔体与刚体物理碰撞箱',
    mount: lazyDemo(() => import('../pages/collisionBoxPage').then(m => m.mountCollisionBoxPage)),
  },
  {
    id: 'radiance-cascades',
    path: '/radiance-cascades',
    number: '17',
    title: 'Radiance Cascades 实时 GI 沙盒',
    subtitle: 'Jump Flooding · Radiance Cascades',
    description:
      '用光笔点亮遗迹和霓虹街巷，绘制墙体、移动光源，观察柔和阴影与间接照明。可分层查看距离场和五级辐射场的合并结果。',
    category: 'shader',
    tags: ['Global Illumination', 'JFA', 'Radiance Cascades', '2D GI'],
    accent: '#ffb15b',
    previewVariant: 'radiance-cascades',
    pageTitle: 'Hololith Forge · Radiance Cascades 实时 GI 沙盒',
    mount: lazyDemo(() => import('../pages/radiancePage')),
  },
  {
    id: 'wind-tunnel',
    path: '/wind-tunnel',
    number: '18',
    title: '欧拉网格风洞与彩色烟羽',
    subtitle: 'Navier–Stokes · MAC Grid · MacCormack',
    description:
      '拖动圆柱或翼型，在交错网格中观察彩烟的分离、剪切与旋涡。切换浮升烟羽，划动注入染料与动量，叠加速度箭头或单独检查涡量和压力。',
    category: 'compute',
    tags: ['Navier–Stokes', 'Wind Tunnel', 'Vorticity', 'MacCormack'],
    accent: '#59cee7',
    previewVariant: 'wind-tunnel',
    pageTitle: 'Hololith Forge · 欧拉网格风洞与彩色烟羽',
    mount: lazyDemo(() => import('../pages/windPage')),
  },
  {
    id: 'walker',
    path: '/walker',
    number: '19',
    title: '多足程序化 IK 机甲步行器',
    subtitle: 'Inverse Kinematics · Procedural Gait',
    description:
      '驾驶一台六足勘测机穿越赤沙丘陵和冻原，观察交替三足与波动步态。各足独立选择落点，解析逆运动学控制关节，车身随地形调整姿态。',
    category: 'interactive',
    tags: ['IK', 'Hexapod', 'Gait', 'Terrain'],
    accent: '#ffa658',
    previewVariant: 'walker',
    pageTitle: 'Hololith Forge · 多足程序化 IK 机甲步行器',
    mount: lazyDemo(() => import('../pages/walkerPage')),
  },
  {
    id: 'voxel-sculpt',
    path: '/voxel-sculpt',
    number: '20',
    title: 'GPU Marching Cubes 实时体素雕刻台',
    subtitle: 'Marching Cubes',
    description:
      '给玉石增材、在铜壳开孔，或抚平月兔的轮廓。GPU 在笔刷下重建等值面，可切换三角网格查看拓扑。',
    category: 'interactive',
    tags: ['Marching Cubes', 'Prefix Sum', 'SDF'],
    accent: '#81ead1',
    previewVariant: 'voxel-sculpt',
    pageTitle: 'Hololith Forge · GPU Marching Cubes 实时体素雕刻台',
    mount: lazyDemo(() => import('../pages/voxelPage')),
  },
  {
    id: 'clustered-lights',
    path: '/clustered-lights',
    number: '21',
    title: 'Clustered 千灯神殿多光源管线',
    subtitle: 'Clustered Forward',
    description:
      '穿行在穹拱、灯列与星盘间。切换光源密度和深度切片，查看每个视锥分簇如何筛选附近的灯。',
    category: 'interactive',
    tags: ['Clustered Forward', 'WebGPU', 'Point Lights'],
    accent: '#ffd58b',
    previewVariant: 'clustered-lights',
    pageTitle: 'Hololith Forge · Clustered 千灯神殿多光源管线',
    mount: lazyDemo(() => import('../pages/clusteredPage')),
  },
  {
    id: 'black-hole',
    path: '/black-hole',
    number: '22',
    title: '广义相对论黑洞与吸积盘',
    subtitle: 'Schwarzschild',
    description:
      '从盘面掠向极区，沿史瓦西时空中的光线观察扭曲星野、吸积盘的多重像与相对论频移。',
    category: 'shader',
    tags: ['Geodesics', 'Gravitational Lensing', 'HDR'],
    accent: '#ffbb81',
    previewVariant: 'black-hole',
    pageTitle: 'Hololith Forge · 广义相对论黑洞与吸积盘',
    mount: lazyDemo(() => import('../pages/blackHolePage')),
  },
  {
    id: 'gaussian-splats',
    path: '/gaussian-splats',
    number: '23',
    title: '高斯泼溅点云画廊',
    subtitle: '3D Gaussian Splatting · Radix Sort · EWA',
    description:
      '用 32,768 个各向异性三维高斯重建青铜浑天仪、琉璃盆景与幽海珊瑚礁。GPU 实时计算 EWA 协方差投影与 16 位基数深度排序，可随时切换排序与各向异性对比细节与半透明层次。',
    category: 'interactive',
    tags: ['3DGS', 'Radix Sort', 'EWA Splatting', 'Anisotropic'],
    accent: '#c8a5ff',
    previewVariant: 'gaussian-splats',
    pageTitle: 'Hololith Forge · 高斯泼溅点云画廊',
    mount: lazyDemo(() => import('../pages/splatsPage')),
  },
  {
    id: 'shallow-water',
    path: '/shallow-water',
    number: '24',
    title: '浅水方程与水面波纹',
    subtitle: 'Saint-Venant SWE · Refraction · Diffraction',
    description:
      '在 GPU 交错网格上求解二维浅水方程，水波按 c = √(gH) 在水下浅滩偏折聚焦、绕过火山岛并穿过双缝防波堤形成干涉条纹。支持交互点击造波、水底焦散与等深线叠加。',
    category: 'compute',
    tags: ['Shallow Water', 'Refraction', 'Diffraction', 'Caustics'],
    accent: '#38d9c8',
    previewVariant: 'shallow-water',
    pageTitle: 'Hololith Forge · 浅水方程与水面波纹',
    mount: lazyDemo(() => import('../pages/shallowWaterPage')),
  },
  {
    id: 'aurora',
    path: '/aurora',
    number: '25',
    title: '极光与高空辉光',
    subtitle: 'Volumetric Raymarch · Airglow · HDR Bloom',
    description:
      '沿球面大气壳层做体积光线积分，按海拔叠加氮离子紫红下缘、557.7 nm 氧绿主帘幕、630.0 nm 深红冠层与 91 km 高空辉光，并附带雪峰剪影与峡湾水面倒影。',
    category: 'shader',
    tags: ['Volumetric', 'Aurora', 'Airglow', 'HDR Bloom'],
    accent: '#4ef2b8',
    previewVariant: 'aurora',
    pageTitle: 'Hololith Forge · 极光与高空辉光',
    mount: lazyDemo(() => import('../pages/auroraPage')),
  },
  {
    id: 'meshlets',
    path: '/meshlets',
    number: '26',
    title: 'GPU 虚拟几何体与 Meshlet 剔除',
    subtitle: 'Meshlet Clusters · Hierarchical LOD · Normal Cone',
    description:
      '将锻炉穹廊、螺旋方尖碑与浮空阶台切分为三级 Meshlet 簇，在 GPU 上并行执行屏幕误差 LOD 切分、6 平面视锥裁剪、法线锥背面剔除与排他前缀和压紧，单次 drawIndirect 绘制并支持冻结视锥上帝视角验证。',
    category: 'interactive',
    tags: ['Meshlets', 'LOD', 'Frustum Culling', 'Indirect Draw'],
    accent: '#f5b84c',
    previewVariant: 'meshlets',
    pageTitle: 'Hololith Forge · GPU 虚拟几何体与 Meshlet 剔除',
    mount: lazyDemo(() => import('../pages/meshletsPage')),
  },
  {
    id: 'mpm',
    path: '/mpm',
    number: '27',
    title: 'MPM 物质点法雪砂与弹塑性变形',
    subtitle: 'MLS-MPM · Stomakhin Snow · Drucker-Prager Sand',
    description:
      '基于 48×32×32 背景网格与 16,384 个颗粒的 WebGPU MLS-MPM 求解器，内置积雪压实硬化、干沙休止角坍塌与超弹性果冻三种本构模型，支持往复压锤撞击、应力压实度热图与交互脉冲。',
    category: 'compute',
    tags: ['MLS-MPM', 'Elastoplastic', 'Snow & Sand', 'WebGPU Compute'],
    accent: '#7cdfff',
    previewVariant: 'mpm',
    pageTitle: 'Hololith Forge · MPM 物质点法雪砂与弹塑性变形',
    mount: lazyDemo(() => import('../pages/mpmPage')),
  },
  {
    id: 'spectral-caustics',
    path: '/spectral-caustics',
    number: '28',
    title: '光谱焦散与物理棱镜色散',
    subtitle: 'Cauchy Dispersion · CIE 1931 · Photon Caustics',
    description:
      '按 380–700 nm 连续波长与 Cauchy 色散公式追踪光线穿过三棱镜、色散水晶球与锆钻切面，经 CIE 1931 光谱拟合累积真实彩虹焦散与解析体积光束，并支持关闭色散对比单色折射。',
    category: 'shader',
    tags: ['Spectral', 'Dispersion', 'Caustics', 'CIE 1931'],
    accent: '#f59ce3',
    previewVariant: 'spectral-caustics',
    pageTitle: 'Hololith Forge · 光谱焦散与物理棱镜色散',
    mount: lazyDemo(() => import('../pages/spectralPage')),
  },
  {
    id: 'erosion',
    path: '/erosion',
    number: '29',
    title: '程序化水力侵蚀与流域演化',
    subtitle: 'Pipe-Model Hydrology · Thermal Talus · 256×256',
    description:
      '在 256×256 GPU 网格上耦合虚拟管道浅水径流、上游泥沙输运沉积与热休止角滑坡，实时观察冰川峰脊、火山破口与黄土峡谷的河谷切割和冲积扇生长，支持交互降雨与地形塑形笔刷。',
    category: 'compute',
    tags: ['Hydraulic Erosion', 'Thermal Talus', 'Watershed', 'WebGPU Compute'],
    accent: '#5bd6a8',
    previewVariant: 'erosion',
    pageTitle: 'Hololith Forge · 程序化水力侵蚀与流域演化',
    mount: lazyDemo(() => import('../pages/erosionPage')),
  },
  {
    id: 'svo',
    path: '/svo',
    number: '30',
    title: '稀疏体素八叉树实时光线追踪',
    subtitle: '128³ Sparse Octree · Cone Soft Shadows · Real-Time Carve',
    description:
      '将 128³（209 万体素）微雕哥特圣堡、悬空千柱神庙与立体像素园林压缩为紧凑 GPU 稀疏八叉树，实时执行层级空域跳跃光线追踪、八叉树软阴影、体素 AO 与交互凿刻破坏。',
    category: 'shader',
    tags: ['SVO', 'Voxel Raytracing', 'Soft Shadows', 'Interactive Carve'],
    accent: '#ff9f68',
    previewVariant: 'svo',
    pageTitle: 'Hololith Forge · 稀疏体素八叉树实时光线追踪',
    mount: lazyDemo(() => import('../pages/svoPage')),
  },
  {
    id: 'hair',
    path: '/hair',
    number: '31',
    title: '弹性发丝动力学与各向异性着色',
    subtitle: '5,120 Strands · Register XPBD · Marschner Dual-Specular',
    description:
      '单线程驻留寄存器并行求解 5,120 根（81,920 顶点）发丝的 XPBD 拉伸与 Cosserat 局部标架弯曲约束，结合 3D 湍流风场、交互拨发与 Marschner R/TRT/TT 各向异性双高光着色。',
    category: 'compute',
    tags: ['Hair XPBD', 'Marschner', 'Anisotropic', '5K Strands'],
    accent: '#c4a3ff',
    previewVariant: 'hair',
    pageTitle: 'Hololith Forge · 弹性发丝动力学与各向异性着色',
    mount: lazyDemo(() => import('../pages/hairPage')),
  },
];

export interface UpcomingIdea {
  title: string;
  category: DemoCategory;
  note: string;
}

export const UPCOMING_IDEAS: UpcomingIdea[] = [];
