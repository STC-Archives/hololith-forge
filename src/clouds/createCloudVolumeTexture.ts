import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  clamp,
  float,
  floor,
  fract,
  hash,
  instanceIndex,
  min,
  mod,
  sqrt,
  textureStore,
  uint,
  uvec3,
  vec3,
  vec4,
} from 'three/tsl';

export const CLOUD_VOL_SIZE = 96;
const VOXEL_COUNT = CLOUD_VOL_SIZE * CLOUD_VOL_SIZE * CLOUD_VOL_SIZE; // 884,736 voxels

export interface CloudVolumeHandle {
  texture: THREE.Storage3DTexture;
  computeBake: THREE.ComputeNode;
  size: number;
  dispose: () => void;
}

/**
 * 一次性 WebGPU Compute Shader 烘焙无缝周期平铺 3D Worley 体积云纹理（96³ RGBA）：
 *
 * 相比每帧在片元中实时计算上千次 3D 噪声 ALU，预先在显存烘焙一张硬件三线性插值的
 * 3D 体积纹理（Horizon Zero Dawn "Nubis" / Unreal 体积云标准方案）：
 * - R: 低频反相 Worley（freq = 4）宏大积云团块骨架
 * - G: 中频反相 Worley（freq = 8）花椰菜状翻涌云瓣
 * - B: 高频反相 Worley（freq = 14）锐利云冠边缘雕刻
 * - A: 超细高频 Worley（freq = 22）丝缕状精细云絮
 */
export function createCloudVolumeTexture(): CloudVolumeHandle {
  const texture = new THREE.Storage3DTexture(CLOUD_VOL_SIZE, CLOUD_VOL_SIZE, CLOUD_VOL_SIZE);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.wrapR = THREE.RepeatWrapping;
  texture.generateMipmaps = false;

  // 严格周期无缝 3D Worley 反相蜂窝噪声 (1 - F1)，保证任意 RepeatWrapping 采样零接缝
  const tileableWorley3D = Fn(([uvw, freq, seedOffset]: [THREE.Node<'vec3'>, THREE.Node<'float'>, THREE.Node<'float'>]) => {
    const p = uvw.mul(freq);
    const baseCell = floor(p);
    const localPos = fract(p);
    const minDistSq = float(4.0).toVar();

    Loop({ start: -1, end: 2, type: 'int' }, ({ i: dx }) => {
      Loop({ start: -1, end: 2, type: 'int' }, ({ i: dy }) => {
        Loop({ start: -1, end: 2, type: 'int' }, ({ i: dz }) => {
          const offset = vec3(dx.toFloat(), dy.toFloat(), dz.toFloat());
          const wrapped = mod(baseCell.add(offset).add(freq), freq);

          // 3D 晶格坐标哈希生成晶胞内随机特征点
          const cellKey = wrapped.x
            .mul(73.0)
            .add(wrapped.y.mul(179.0))
            .add(wrapped.z.mul(283.0))
            .add(seedOffset)
            .toUint();

          const jitter = vec3(
            hash(cellKey.add(uint(11))),
            hash(cellKey.add(uint(37))),
            hash(cellKey.add(uint(89))),
          );

          const diff = offset.add(jitter).sub(localPos);
          const d2 = diff.dot(diff);
          If(d2.lessThan(minDistSq), () => {
            minDistSq.assign(d2);
          });
        });
      });
    });

    // 反相距离并轻微锐化峰顶，形成立体花椰菜状积云胞体
    const dist = sqrt(min(minDistSq, float(1.0)));
    return clamp(float(1.0).sub(dist), 0.0, 1.0);
  });

  const computeBake = Fn(() => {
    const idx = instanceIndex;
    const sizeU = uint(CLOUD_VOL_SIZE);
    const sliceArea = uint(CLOUD_VOL_SIZE * CLOUD_VOL_SIZE);

    const z = idx.div(sliceArea);
    const rem = idx.mod(sliceArea);
    const y = rem.div(sizeU);
    const x = rem.mod(sizeU);

    const uvw = vec3(
      x.toFloat().add(0.5).div(CLOUD_VOL_SIZE),
      y.toFloat().add(0.5).div(CLOUD_VOL_SIZE),
      z.toFloat().add(0.5).div(CLOUD_VOL_SIZE),
    );

    const w4 = tileableWorley3D(uvw, float(4.0), float(17.0));
    const w8 = tileableWorley3D(uvw, float(8.0), float(53.0));
    const w14 = tileableWorley3D(uvw, float(14.0), float(109.0));
    const w22 = tileableWorley3D(uvw, float(22.0), float(211.0));

    // R 通道为多尺度混合云骨架，G/B/A 保留清晰高频细节用于边缘雕蚀
    const macro = clamp(w4.mul(0.68).add(w8.mul(0.32)), 0.0, 1.0);

    textureStore(texture, uvec3(x, y, z), vec4(macro, w8, w14, w22)).toWriteOnly();
  })().compute(VOXEL_COUNT);

  return {
    texture,
    computeBake,
    size: CLOUD_VOL_SIZE,
    dispose: () => {
      computeBake.dispose();
      texture.dispose();
    },
  };
}
