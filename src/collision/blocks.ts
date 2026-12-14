import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, color, cross, dot, float, hash, instanceIndex, length, max, min, mix,
  normalGeometry, normalize, positionGeometry, positionWorld, smoothstep, transformNormalToView,
  uint, uniform, varying, vec3,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAX_BODIES, REST } from './model';

const BEVEL = 0.19;
const HALF = 0.49;

export function createBlocks(positions: THREE.StorageBufferNode<'vec4'>) {
  const source = new RoundedBoxGeometry(2 * HALF, 2 * HALF, 2 * HALF, 3, BEVEL);
  source.deleteAttribute('uv');
  const geometry = mergeVertices(source);
  source.dispose();

  const material = new THREE.MeshStandardNodeMaterial();
  const strain = uniform(0);
  const first = instanceIndex.mul(uint(8));
  const p = Array.from({ length: 8 }, (_, i) => positions.element(first.add(uint(i))).xyz);
  const massInv = positions.element(first).w;
  const jelly = massInv.greaterThan(0.75).select(float(1), float(0));
  // Map the rest mesh to the deformed cage. The columns of the trilinear
  // Jacobian also give the inverse-transpose for the bevel normals.
  const q = positionGeometry.sub(normalGeometry.mul(BEVEL)).div(HALF - BEVEL);
  const uvw = q.mul(0.5).add(0.5);
  const x = uvw.x, y = uvw.y, z = uvw.z;
  const x00 = mix(p[0], p[1], x), x10 = mix(p[2], p[3], x);
  const x01 = mix(p[4], p[5], x), x11 = mix(p[6], p[7], x);
  const front = mix(x00, x10, y), back = mix(x01, x11, y);
  const dx = mix(mix(p[1].sub(p[0]), p[3].sub(p[2]), y), mix(p[5].sub(p[4]), p[7].sub(p[6]), y), z);
  const dy = mix(x10.sub(x00), x11.sub(x01), z);
  const dz = back.sub(front);
  const n = normalGeometry;
  const worldNormal = normalize(cross(dy, dz).mul(n.x).add(cross(dz, dx).mul(n.y)).add(cross(dx, dy).mul(n.z)));
  const radius = mix(float(0.135), float(0.217), jelly);
  const extra = normalize(dx).mul(q.x).add(normalize(dy).mul(q.y)).add(normalize(dz).mul(q.z));
  material.positionNode = mix(front, back, z).add(extra.mul(float(HALF - REST / 2).sub(radius)))
    .add(worldNormal.mul(radius));
  const N = normalize(varying(worldNormal));
  material.normalNode = transformNormalToView(N);

  const soft = varying(jelly);
  const pick = varying(hash(instanceIndex.add(uint(93))));
  const cyan = mix(color('#0061da'), color('#00e1b0'), pick.mul(1.68));
  const orange = mix(color('#f80e43'), color('#ffae07'), pick.sub(0.57).mul(2.34));
  const fruit = mix(cyan, orange, smoothstep(0.55, 0.59, pick));
  const metal = mix(color('#394864'), color('#dce9fa'), smoothstep(0.46, 0.52, pick));
  // The second largest coordinate measures distance to the edge of each face.
  const a = abs(varying(positionGeometry));
  const edge = min(max(a.x, a.y), max(min(a.x, a.y), a.z));
  const recess = smoothstep(0.014, 0.028, abs(edge.sub(0.27))).oneMinus();
  const inlay = mix(metal, color('#0d1827'), recess.mul(0.78));
  const view = normalize(cameraPosition.sub(positionWorld));
  const rim = dot(N, view).clamp(0, 1).oneMinus().pow(2);
  const gloss = smoothstep(0.19, 0.4, edge);
  const gel = fruit.mul(gloss.mul(0.39).add(0.57));
  const shade = mix(inlay, gel, soft);
  const deform = varying(abs(vec3(length(dx), length(dy), length(dz)).div(REST).sub(1)));
  const error = max(deform.x, max(deform.y, deform.z));
  const cool = mix(color('#0c588f'), color('#04e8cd'), smoothstep(0, 0.04, error));
  const hot = mix(color('#ffca39'), color('#ff2448'), smoothstep(0.08, 0.17, error));
  const thermal = mix(cool, hot, smoothstep(0.04, 0.08, error));
  const tint = mix(shade, thermal, strain);
  material.colorNode = tint;
  material.metalnessNode = float(0.85).mul(soft.oneMinus()).mul(strain.oneMinus());
  material.roughnessNode = mix(float(0.29), float(0.145), soft).add(strain.mul(0.18));
  const transmission = gloss.mul(0.17).add(rim.mul(0.41)).add(0.044).mul(soft);
  material.emissiveNode = tint.mul(mix(transmission, float(0.23), strain));

  const mesh = new THREE.InstancedMesh(geometry, material, MAX_BODIES);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return {
    mesh, strain,
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
