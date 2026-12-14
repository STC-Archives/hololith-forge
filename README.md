# Hololith Forge · 全息石板锻炉

> *“From the Omnissiah's silicon flows the lumen of form and motion.”*  
> 隶属 **[STC-Archives](https://github.com/STC-Archives)** 档案馆的实时计算机图形学全息实验室 · Repository: [`STC-Archives/hololith-forge`](https://github.com/STC-Archives/hololith-forge)

基于最新 Web 图形技术栈构建：
- **Three.js `0.187` (`three/webgpu` + `three/tsl`)**：原生 WebGPU 思算管线、Compute Shader、Indirect Draw 与 Three.js Shading Language (TSL)
- **Vite 8 + TypeScript 7**：极速本地锻造与严格类型校验
- **Web Audio API**：零外部资源的程序化交互音效

## 已归档 STC 全息蓝图

| 编号 | 路由 | STC 蓝图名称 | 核心图形学特性 |
| --- | --- | --- | --- |
| `HUB` | `/` | **Hololith Forge 主页** | 轻量 WebGPU + TSL 标量场等高线动态背景、数据驱动 STC 蓝图画廊、分类筛选与关键词检索 |
| `STC-01` | `/particles` | **WebGPU 大规模 GPU 粒子场** | `instancedArray` Storage Buffer、WebGPU Compute Shader（3D 无散度 Curl Noise / 螺旋星系 / 环形磁流）、单次 Draw Call 30 万 ~ 100 万粒子、`RenderPipeline` + Bloom |
| `STC-02` | `/rubik` | **高阶魔方模拟器（2~8 阶）** | TSL 程序化 PBR 清漆与微纹理材质、外壳剔除几何实例化、`RoomEnvironment` IBL、90° 四元数正交吸附、任意层 3D 拖拽、WCA 打乱、代数化简逐步自动还原与 Web Audio 机械音效 |
| `STC-03` | `/boids` | **GPU 空间哈希 Boids 3D 群集** | WebGPU `atomicAdd` / `atomicLoad` 构建 $O(N)$ 3D 空间哈希网格、27 邻域 Reynolds 三大法则、`InstancedMesh` 顶点速度正交朝向与翼尖扑动动画 |
| `STC-04` | `/raymarching` | **TSL Raymarching & 3D SDF** | 零三角网格纯 TSL 全屏光线步进、液态平滑融球 / Gyroid 极小曲面 / CSG 布尔雕刻、四面体法线、半影软阴影、5 采样 SDF AO 与薄膜干涉 |
| `STC-05` | `/fluid` | **WebGPU Compute 3D SPH 粒子流体** | Clavet 双密度 3D SPH 不可压缩流体、空间哈希邻域搜索、每帧双子步积分、溃坝初始化、造浪动壁、指针涡流搅拌与片元伪 3D 球面法线水滴着色 |
| `STC-06` | `/cloth` | **GPU Position-Based 布料与柔体模拟** | 36×36（1,296 质点）WebGPU Compute Verlet + 36 次 Ping-Pong Jacobi 结构/剪切约束、3D 湍流阵风、金属球刚体碰撞与 GPU 实时平滑法线重建 |
| `STC-07` | `/materials` | **TSL 程序化 PBR 材质球工坊** | 6 组零贴图纯 TSL 物理材质（拉丝钛、薄膜干涉极光、次表面翠玉、3D Worley 熔岩、2×2 斜纹碳纤维、全息棱镜），支持 6 球对比矩阵与犹他茶壶/扭结环面精览 |
| `STC-08` | `/culling` | **GPU 视锥剔除与 Indirect Draw** | Compute Shader 对 6.5 万 ~ 10 万晶柱执行 6 平面视锥裁剪并原子写入 `IndirectStorageBufferAttribute`，零 CPU 遍历直接驱动 `drawIndexedIndirect`，支持上帝俯视视锥切片验证 |
| `STC-09` | `/clouds` | **WebGPU 实时体积云与大气散射** | GPU Compute 预烘焙 `96³` 无缝 3D Worley 体积纹理（`Storage3DTexture`）+ 硬件三线性 `texture3D` 全 Retina 68×5 步 Nubis 边缘雕蚀、Beer-Lambert 阴影与双瓣 HG 银边散射 |
| `STC-10` | `/reaction-diffusion` | **GPU Reaction-Diffusion 反应扩散** | 512×512（26 万格）32 位浮点 Ping-Pong Compute 求解 Gray-Scott 偏微分方程，支持交互化学画笔、珊瑚/迷宫/细胞分裂预设与高度场 3D 浮雕法线着色 |
| `STC-11` | `/pathtracer` | **WebGPU Compute 渐进式路径追踪器** | 高清 `1280×800` / `1600×1000` Cornell Box 蒙特卡洛全局光照 + **NEE 直接面光源重要性采样**（低噪点快速收敛、红/青溢色、金球反射、玻璃球折射焦散与实时 NEE 对比开关） |
| `STC-12` | `/ink-landscape` | **水墨山水 · 烟雨行舟** | 分层放样石峰、三档细节的实例化古松、五层八角塔与蓑笠乌篷船，镜像相机实时倒影、船尾涟漪、振翅归雁、山间流雾和宣纸洇墨后处理。可切换传统水墨、青绿山水和月夜寒江，支持环视、缩放、巡游与沉浸观赏。 |
| `STC-13` | `/ocean` | **WebGPU FFT 频谱海洋** | 三层 Tessendorf / Phillips 频谱、工作组共享内存 Stockham 二维 IFFT、水平位移与雅可比白沫，镜像相机倒影和浅海折射焦散。支持晴海、夕照、风暴、月夜与分层观察。 |
| `STC-14` | `/battleship` | **哥特战列舰 · 烬冕号** | 从设定原画构建三维舰体，使用 TSL 三平面金属材质、WebGPU 环境光遮蔽和辉光。支持自由环视、六向正交投影和 2K 图纸导出。 |
| `STC-15` | `/planet` | **GPU 过程化星球地形与大气环** | 球面分形地形、四叉树分块与连续细节层次（CDLOD）、体积大气散射、云影和昼夜光照。可在四种地貌间切换，从轨道下降到近地观察山脊和海岸。 |
| `STC-16` | `/collision-box` | **WebGPU 柔体与刚体物理碰撞箱** | 在 GPU 上用 XPBD 距离约束和刚体形状匹配模拟最多 512 个方块。支持混合堆叠、两侧对撞、失重漂浮、局部冲击、单步观察与形变着色。 |
| `STC-17` | `/radiance-cascades` | **Radiance Cascades 实时 GI 沙盒** | GPU 跳跃传播距离场、五级辐射区间、跨层方向合并与漫反射反馈。 |
| `STC-18` | `/wind-tunnel` | **欧拉网格风洞与彩色烟羽** | 二维交错网格求解不可压缩流动，使用半拉格朗日速度平流、压力投影和带限幅的 MacCormack 染料输运。 |
| `STC-19` | `/walker` | **多足程序化 IK 机甲步行器** | 分相抬足、解析逆运动学、地形跟随与手动驾驶 |
| `STC-20` | `/voxel-sculpt` | **GPU Marching Cubes 实时体素雕刻台** | 80³ 网格、等值面提取、GPU 前缀和、间接绘制和八步撤销。 |
| `STC-21` | `/clustered-lights` | **Clustered 千灯神殿多光源管线** | 4,800 个视锥分簇、最多 2,048 盏局部光源、镜像倒影和分簇热图。 |

## 快速启动

```bash
pnpm install
pnpm dev
```

打开浏览器访问 `http://localhost:5173/`（推荐使用 Chrome / Edge / Safari Technology Preview 等支持 WebGPU 的浏览器）。

### 验收

使用支持 TypeScript 类型擦除的 Node.js（推荐 24 或更高）和开启图形加速的 Chrome 运行 `pnpm check`。它依次执行 `pnpm test`、`pnpm build` 和 `pnpm test:ui`。浏览器测试会启动独立的本地 Vite 服务，运行全量操作巡检和 GPU 数值检查，结束后关闭浏览器和服务。可用 `CHROME_PATH` 指定 Chromium 可执行文件。

### 通用操作

每个实验的左上角都能返回首页。右上角从左到右依次是暂停或继续、重置视角、调节面板、实验目录和沉浸观赏。底部中央切换预设或执行当前实验的常用操作。打开调节面板会收起目录，点击画布或按 `Esc` 可以收起面板。

- 画布上按空格暂停或继续，按 `H` 切换沉浸观赏，按 `Esc` 退出。启用系统的“减少动态效果”后，进入实验时默认暂停。
- 调节面板里的恢复按钮会保留当前预设。暂停时仍可改变视角和调节参数。
- 魔方的“恢复默认”保留当前阶数和操作记录。“重置魔方”会清空记录。底栏可打乱、自动还原、单步还原或撤销。
- 反应扩散的第二个工具用于重新播种。暂停后仍可在画布上绘制图案。

运行开发服务后，在支持 WebGPU 的浏览器中打开 [Demo 操作检查](http://localhost:5173/tests/demo-ui.html)，可依次检查全部实验的工具、面板、目录以及桌面和手机横竖屏布局。

### STC-13 · 频谱海洋

打开 [频谱海洋](http://localhost:5173/ocean)，拖动环视，滚轮或双指缩放。选“晴海”后点“俯瞰海面”能看清浅水中的光斑。切到“风暴”观察波峰破碎。空格暂停或继续，`H` 隐藏界面，`Esc` 返回。

右上角的调节面板可改变风速、风向、浪峰陡度、白沫、透光、光源仰角与时间倍率，也可以单独查看波高、白沫和焦散。波高图用蓝色表示波谷、暖色表示波峰，色标随风速调整。海平面到色标上限分成四个等高间隔，默认夕照下每条线相差 0.25 m。

WebGPU 在 228 m、33 m、4.8 m 三个周期上分别求解 256² 个频率样本。每帧将高度和两个水平位移打包，按行、列进行两次蝶形变换，用位移梯度计算法线和破浪区域。浅海将折射光线投向虚拟海床，叠加汇聚处的通量。无 WebGPU 时，WebGL2 使用 CPU 求解的三层 64² 波场。

开发服务运行时，访问 [海浪数值检查](http://localhost:5173/tests/ocean.html) 可将波场抽样与直接求和的结果比较，并检查白沫的衰减和清零。在 WebGPU 下还会逐点校验 8²、64² 和 256² 逆变换。页面显示 `PASS` 及各项误差时表示检查通过。

### STC-14 · 哥特战列舰「烬冕号」

打开[烬冕号](http://localhost:5173/battleship)，拖动环视，滚轮或双指缩放。底栏可切换左舷、右舷、俯视、仰视、舰艏和舰艉。正交视角下拖动可平移，再次点选当前视角可让整舰回到画面中。调节面板可开启自动环视或用素模观察装甲、尖拱与舰桥结构。

点「原画」对照[五视角设定图](src/battleship/crown-of-ash.webp)。点「六视图」可下载 **2560 × 1440 PNG**：六幅正交图由同一模型按统一比例渲染，保留当前曝光、舰灯和素模设置，不受画布尺寸、平移或缩放影响。

### STC-15 · 行星地貌

打开 [行星地貌](http://localhost:5173/planet)，拖动环视，滚轮或双指缩放。双击星球可飞到选定区域，点击底栏的“近地观察”或“返回轨道”在两个高度间切换。暂停时会直接到达目标位置。高度按半径 6,371 km 换算，地形起伏经过夸张处理。

底栏可切换苍蓝群岛、赤岩沙海、极地冰原与熔火地表。在调节面板中改变地形种子和基准面可生成新地貌，调整太阳角度可观察晨昏线和夜侧。打开“显示分块”并放大，能看到近处分块逐级细分。每块复用同一个 32 × 32 网格，边缘顶点向粗一级的网格收拢，避免接缝。

使用支持原生 TypeScript 类型擦除的 Node.js 运行 `node --test tests/planet.test.mjs`，检查轨道至近地的细分层级、分块预算以及跨面、跨层级的网格接缝。

### STC-16 · 碰撞箱

打开 [碰撞箱](http://localhost:5173/collision-box)，彩色圆角方块是柔体，带凹槽的金属块是刚体。拖动环视，滚轮或双指缩放。双击箱底会向上弹起附近的方块，“冲击”作用于整个箱体。“重新投放”按当前配置重放，右上角的视角重置只移动相机。这个实验需要 WebGPU。

选择“混合堆叠”“两侧对撞”或“失重漂浮”可改变投放方式。“两侧对撞”默认在左侧投放柔体，在右侧投放刚体。修改数量或柔体占比会重新投放，调节重力、柔软度、摩擦和回弹会直接作用于现有方块。打开“显示形变”后，蓝色表示接近原状，青色、黄色和红色依次表示更大的相对长度变化。暂停后可在面板里单步前进 10 ms，暂停时施加冲击也只推进一步。

每个方块由 8 个角点组成。柔体通过 12 条棱、12 条面对角线和 4 条体对角线上的 XPBD 约束传递弹力，刚体用正交旋转和质心重建形状。GPU 每轮重建空间网格，在相邻 27 格中检查接触。碰撞体用 8 个相交的球近似圆角方块，渲染网格由角点插值变形，极端挤压时表面可能局部交叠。固定物理步长为 10 ms，每帧最多补算 8 步。

开发服务运行时，访问 [碰撞箱数值检查](http://localhost:5173/tests/collision.html)，可验证方块边界、刚体长度误差、柔体压缩、堆叠稳定性、冲击与重置。只有测试页会读回模拟数据。

### STC-17 · Radiance Cascades 实时 GI 沙盒

打开 [Radiance Cascades 实时 GI 沙盒](http://localhost:5173/radiance-cascades)，拖动添加光源，点击右下角的画笔切换光笔、墙体和擦除。右键也可擦除。试试在“光学台”的三盏灯下画一堵墙，再切换到辐射场和距离场看变化。清空画布后可自由创作，顶部重置恢复场景。

画布的发光与遮挡信息通过跳跃传播生成最近点场。每升一级，空间探针间距翻倍，采样方向数和射线区间长度变为四倍。从远向近合并方向辐射，前一帧近场提供近似的漫反射反馈。

### STC-18 · 欧拉网格风洞与彩色烟羽

打开 [欧拉网格风洞与彩色烟羽](http://localhost:5173/wind-tunnel)，拖动圆柱或翼型改变位置，在流体中划动可注入染料和动量。切换“浮升烟羽”观察三股彩烟卷吸周围空气。右下角可叠加速度箭头，面板可单独查看速度、压力和涡量。

求解器将流速存放在单元边上，压力存放在中心。每步计算速度散度，执行 12、24 或 40 轮加权 Jacobi 迭代，再减去压力梯度。翼型采用闭合尾缘的 NACA 0012 剖面。流动参数用于可视化，未按工程风洞标定。

### STC-19 · 多足程序化 IK 机甲步行器

打开 [多足程序化 IK 机甲步行器](http://localhost:5173/walker)，默认沿赤沙丘陵巡航，按 `W / S` 前后行走、`A / D` 转向，或双击地面指定目的地。拖动环视，滚轮缩放，点「归位」回到起点。也可以切到极地冻原、检修平台，比较交替三足与波动步态。

每条腿以落脚点为世界空间锚点，在摆动初期预测下次支撑的位置，用余弦定理求解膝关节并限制可达距离。面板可调速度、抬脚高度和机身高度，打开「关节连线」观察连杆与触地点。

### STC-20 · GPU Marching Cubes 实时体素雕刻台

打开 [GPU Marching Cubes 实时体素雕刻台](http://localhost:5173/voxel-sculpt)，在三叶结、螺旋曲面与月兔上拖动增材，按住 `Shift` 减材。右键拖动或点「旋转」环视，滚轮缩放。面板可选择抚平笔刷、调整半径与强度、切换材质或查看三角网格。`⌘ / Ctrl + Z` 可撤销最近八笔。切换预设或重建雕塑会清空笔画。

GPU 在 80³ 个立方体上计算等值面。先查表统计顶点数，再用排他前缀和分配空间，最后把边编号压入缓冲区并用 `drawIndirect` 绘制。顶点着色器沿相交边插值位置和法线。CPU 只异步读取计数。共享的 [GPU 数值检查](http://localhost:5173/tests/gpu.html) 会逐项核对每级扫描及总和。

### STC-21 · Clustered 千灯神殿多光源管线

打开 [Clustered 千灯神殿多光源管线](http://localhost:5173/clustered-lights)，默认由 1,024 盏点光源照亮主殿。切换高廊与星盘视角，拖动环视、滚轮推近，或用 `WASD` 漫游。面板可调点光源数、照明半径、相对强度和灯光配色。「热图」用蓝到红表示分配给各簇的候选光源数量，面板还能显示对数深度切片。

视锥划分为 20 × 12 × 20 簇，每个计算工作组对照六个边界平面筛选光源球。GPU 通过位掩码计数和共享前缀和压紧灯光索引，片元只遍历所属分簇的列表。倒影用半分辨率镜像相机重新分簇，两次绘制复用同一套缓冲区。平均灯数统计所有分簇，包含空簇。

## 归档新 STC 蓝图

1. 在 `src/pages/` 中使用 [defineDemo](src/ui/demoPage.ts) 创建页面。可参考[光线步进](src/pages/raymarchingPage.ts)绑定参数、预设和相机。在 `dispose` 中释放场景资源。自定义布局可直接复用[工具栏](src/ui/toolbar.ts)。
2. 在 [DEMO_REGISTRY](src/demos/registry.ts) 追加实验配置，用 `accent` 指定主题色。主页画廊、分类统计、搜索、路由和实验目录会自动接入。
3. 在 [previews.ts](src/demos/previews.ts) 添加卡片插图，移除 `UPCOMING_IDEAS` 中已经归档的项目。
4. 在 `tests/<实验名>.test.mjs` 覆盖核心数值或几何逻辑，执行 `pnpm check`。
