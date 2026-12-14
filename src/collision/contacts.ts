import type * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, atomicAdd, atomicLoad, atomicStore, clamp, dot, float, instanceIndex, instancedArray,
  int, length, max, min, uint, vec3, vec4,
} from 'three/tsl';
import { CEILING, HALF_BOX, MAX_BODIES, RADIUS } from './model';
import { lower, upper } from './constraints';

type Buffer = THREE.StorageBufferNode<'vec4'>;
type Vector = THREE.Node<'vec3'>;
type Scalar = THREE.Node<'float'>;
const DIAMETER = 2 * RADIUS;
// A halo of empty cells lets every particle scan the same 27 addresses.
const WIDTH = Math.ceil(2 * HALF_BOX / DIAMETER);
const HEIGHT = Math.ceil(CEILING / DIAMETER);
const STRIDE = WIDTH + 2;
const LAYER = STRIDE ** 2;
const CELLS = (HEIGHT + 2) * LAYER;
const CAPACITY = 24;

function cellIndex(p: Vector) {
  const cell = p.add(vec3(HALF_BOX, 0, HALF_BOX)).div(DIAMETER).floor();
  const clamped = clamp(cell, vec3(0), vec3(WIDTH - 1, HEIGHT - 1, WIDTH - 1)).add(1);
  return clamped.x.add(clamped.z.mul(STRIDE)).add(clamped.y.mul(LAYER)).toInt();
}

// Position-based Coulomb friction. Static contacts cancel tangential motion
// exactly, sliding contacts are limited by mu times normal displacement.
function tangent(d: Vector, normal: Vector, limit: Scalar) {
  const t = d.sub(normal.mul(dot(d, normal)));
  return t.mul(min(1, limit.div(max(length(t), 0.00001))));
}

export function createContacts(
  positions: Buffer, predicted: Buffer, contacts: Buffer, friction: Scalar, bounce: Scalar,
) {
  const counters = instancedArray(CELLS, 'uint').toAtomic();
  const indices = instancedArray(CELLS * CAPACITY, 'uint');
  const clear = Fn(() => {
    atomicStore(counters.element(instanceIndex), uint(0));
  })().compute(CELLS);

  const insert = Fn(() => {
    const cell = cellIndex(predicted.element(instanceIndex).xyz).toUint();
    const slot = atomicAdd(counters.element(cell), uint(1));
    If(slot.lessThan(uint(CAPACITY)), () => {
      indices.element(cell.mul(uint(CAPACITY)).add(slot)).assign(instanceIndex);
    });
  })().compute(MAX_BODIES * 8);

  // Read only the current prediction, write a separate contact snapshot.
  // The opposite endpoint integrates the complementary mass fraction.
  const solve = Fn(() => {
    const i = instanceIndex;
    const a = predicted.element(i).toVar();
    const origin = positions.element(i).xyz.toVar();
    const move = a.xyz.sub(origin);
    const cell = cellIndex(a.xyz);
    const correction = vec3(0).toVar(), hits = float(0).toVar();
    Loop({ start: 0, end: 27, type: 'int' }, ({ i: k }) => {
      const nx = k.mod(int(3)).sub(int(1));
      const nz = k.div(int(3)).mod(int(3)).sub(int(1));
      const ny = k.div(int(9)).sub(int(1));
      const key = cell.add(nx).add(nz.mul(int(STRIDE))).add(ny.mul(int(LAYER))).toUint();
      const count = atomicLoad(counters.element(key)).toInt().toVar();
      If(count.greaterThan(int(CAPACITY)), () => { count.assign(int(CAPACITY)); });
      Loop({ start: 0, end: count, type: 'int' }, ({ i: entry }) => {
        const j = indices.element(key.mul(uint(CAPACITY)).add(entry.toUint())).toVar();
        If(i.div(uint(8)).notEqual(j.div(uint(8))), () => {
          const b = predicted.element(j).toVar();
          const d = a.xyz.sub(b.xyz);
          const r2 = dot(d, d);
          If(r2.lessThan(DIAMETER ** 2), () => {
            const r = r2.max(1e-10).sqrt();
            const n = d.div(r);
            const overlap = float(DIAMETER).sub(r);
            const travel = move.sub(b.xyz.sub(positions.element(j).xyz));
            const slide = tangent(travel, n, friction.mul(overlap));
            const rebound = dot(travel, n).negate().sub(0.018).max(0).mul(bounce);
            const shift = n.mul(overlap.add(rebound)).sub(slide);
            correction.addAssign(shift.mul(a.w.div(a.w.add(b.w))));
            hits.addAssign(1);
          });
        });
      });
    });
    const p = a.xyz.add(correction.div(max(1, hits.mul(0.65))));
    const inside = clamp(p, lower, upper);
    const wall = inside.sub(p);
    const n = wall.div(max(0.00001, length(wall)));
    const slide = tangent(p.sub(origin), n, friction.mul(length(wall)));
    contacts.element(i).assign(vec4(inside.sub(slide), a.w));
  })().compute(MAX_BODIES * 8);
  return { clear, insert, solve, counters, indices };
}
