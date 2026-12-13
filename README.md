# Computer Graphics Lab · WebGPU + TSL

基于最新 Web 图形技术栈构建的计算机图形学实验起点：

- **Three.js `0.187` (`three/webgpu` + `three/tsl`)**：原生 WebGPU 渲染器 + Three.js Shading Language (TSL) 节点着色与 Compute Shader
- **Vite 8 + TypeScript 7**：极速本地开发与类型校验
- **Web Audio API**：零外部资源的程序化交互音效

## 页面路由

| 路由 | 实验模块 | 核心图形学特性 |
| --- | --- | --- |
| `/` | **个性化实验室主页 (Home Playground)** | 轻量 WebGPU + TSL 地形等高线动态背景、数据驱动 Demo 卡片画廊、分类筛选与关键词搜索、后续实验 Roadmap |
| `/particles` | **大规模 GPU 粒子实验室** | `instancedArray` Storage Buffer、WebGPU Compute Shader（3D 无散度 Curl Noise / 螺旋星系 / 环形磁流）、单次 Draw Call 实例化渲染、`RenderPipeline` + Bloom |
| `/rubik` | **N×N×N 高阶魔方模拟器（2~8阶）** | TSL 程序化 PBR 清漆与微纹理材质、外壳剔除几何实例化、`RoomEnvironment` IBL 环境光照、精准 90° 四元数正交吸附、任意层 3D 拖拽投影、自适应步数 WCA 打乱、任意阶代数化简逐步自动还原、Web Audio 程序化音效 |
| `/boids` | **GPU 空间哈希 Boids 3D 群集** | WebGPU `atomicAdd` / `atomicLoad` 构建 O(N) 3D 空间哈希网格、27 邻域 Reynolds 三大法则、`InstancedMesh` 顶点速度正交朝向与翼尖扑动动画、3D 捕食者/食饵交互 |
| `/raymarching` | **TSL Raymarching & 3D SDF** | 零三角网格纯 TSL 全屏光线步进、液态平滑融球 / Gyroid 极小曲面 / CSG 布尔雕刻、四面体法线、半影软阴影、5 采样 SDF AO 与薄膜干涉 |
| `/fluid` | **WebGPU Compute 3D SPH 粒子流体** | Clavet 双密度 3D SPH 不可压缩流体、空间哈希邻域搜索、每帧双子步积分、溃坝初始化、造浪动壁、指针涡流搅拌与片元伪 3D 球面法线水滴着色 |
| `/cloth` | **GPU Position-Based 布料与柔体模拟** | 36×36（1,296 质点）WebGPU Compute Verlet + 36 次 Ping-Pong Jacobi 结构/剪切约束、3D 湍流阵风、金属球刚体碰撞与 GPU 实时平滑法线重建 |
| `/materials` | **TSL 程序化 PBR 材质球工坊** | 6 组零贴图纯 TSL 物理材质（各向异性拉丝钛、薄膜干涉极光、次表面翠玉、3D Worley 熔岩、2×2 斜纹碳纤维、全息棱镜），支持 6 球对比矩阵与犹他茶壶/扭结环面精览 |
| `/culling` | **GPU 视锥剔除与 Indirect Draw** | Compute Shader 对 6.5 万 ~ 10 万晶柱执行 6 平面视锥裁剪并原子写入 `IndirectStorageBufferAttribute`，零 CPU 遍历直接驱动 `drawIndexedIndirect`，支持上帝俯视视锥切片验证 |

## 如何快速新增一个 Demo

项目采用数据驱动注册架构，后续每新增一个图形学实验只需两步：
1. 在 `src/pages/` 新增挂载函数（返回 `{ dispose() }` 以在离开路由时释放 WebGPU 显存与事件）；
2. 在 `src/demos/registry.ts` 的 `DEMO_REGISTRY` 追加一条配置，主页卡片、分类筛选、路由与实验内顶部快速切换器均会自动生效。

## 快速开始

```bash
pnpm install
pnpm dev
```

打开浏览器访问：
- `http://localhost:5173/`（粒子实验室）
- `http://localhost:5173/rubik`（魔方模拟器）

也可以通过页面顶部悬浮导航栏在两个实验之间无缝切换。

## 魔方模拟器操作说明

- **3D 手动拖拽**：直接在任意魔方贴片上沿上下左右拖动，即可精准拧动对应层（支持外层与中层 `M/E/S`）；拖拽空白区域旋转观察视角。
- **快捷按钮与键盘**：点击底部面转按钮（`U/D/L/R/F/B` 及逆时针 `'`）或按键盘 `U/D/L/R/F/B`（按住 `Shift` 逆时针）。
- **打乱与逐步还原**：支持 20 步 WCA 风格打乱、**自动逐步还原 / 暂停**、**单步还原**（逐手教学）、**撤销**与**步速调节**。
- **音效**：内建 Web Audio API 程序化磁力魔方咔哒声、逐步音阶提示音与还原和弦，可一键静音（快捷键 `M`）。

## 目录结构

```text
src/
├── main.ts                         # SPA 路由入口（/ 与 /rubik）
├── style.css                       # 共享暗色实验室 UI、路由导航与控制栏样式
├── router/
│   └── createRouter.ts             # History API 客户端路由与资源生命周期管理
├── audio/
│   └── cubeAudio.ts                # Web Audio API 程序化魔方音效合成器
├── pages/
│   ├── particlesPage.ts            # WebGPU + TSL 粒子实验室页面
│   └── rubikPage.ts                # WebGPU + TSL 魔方模拟器页面
├── particles/
│   ├── types.ts                    # 粒子参数类型与默认配置
│   ├── curlNoise.ts                # TSL 3D 无散度 Curl Noise 模块
│   └── createParticleSystem.ts     # WebGPU Compute Shader + SpriteNodeMaterial 粒子引擎
└── rubik/
    ├── types.ts                    # 魔方标准记号 (U/D/L/R/F/B/M/E/S) 与类型定义
    ├── moveAlgebra.ts              # 同轴可交换代数化简、还原序列生成与 WCA 打乱器
    ├── materials.ts                # TSL 程序化魔方黑芯/贴片/展台地面材质
    └── createRubikCube.ts          # 3×3×3 实体构建、正交四元数吸附、动画队列与还原检测
```
