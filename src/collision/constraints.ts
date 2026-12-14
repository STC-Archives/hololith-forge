import type * as THREE from 'three/webgpu';
import { Fn, If, cross, dot, float, instanceIndex, max, min, mix, normalize, uint, vec3, vec4 } from 'three/tsl';
import { CEILING, HALF_BOX, MAX_BODIES, RADIUS, REST } from './model';

type Buffer = THREE.StorageBufferNode<'vec4'>;
type Vector = THREE.Node<'vec3'>;
export const lower = vec3(RADIUS - HALF_BOX, RADIUS, RADIUS - HALF_BOX);
export const upper = vec3(HALF_BOX - RADIUS, CEILING - RADIUS, HALF_BOX - RADIUS);

export function corner(i: number) {
  return vec3(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1);
}

function mean(points: Vector[]) {
  return points.reduce((a, b) => a.add(b)).mul(1 / 8);
}

// Axis averages form the deformation gradient of the corner cage. A polar
// iteration removes shear without giving an arbitrary edge priority.
function rotation(points: Vector[]) {
  function axis(bit: number) {
    return mean(points.map((p, i) => i & bit ? p : p.negate())).mul(2 / REST).toVar();
  }
  let x = axis(1), y = axis(2), z = axis(4);
  for (let i = 0; i < 2; i++) {
    const inv = float(1).div(max(0.1, dot(x, cross(y, z))));
    const a = x.add(cross(y, z).mul(inv)).mul(0.5).toVar();
    const b = y.add(cross(z, x).mul(inv)).mul(0.5).toVar();
    const c = z.add(cross(x, y).mul(inv)).mul(0.5).toVar();
    [x, y, z] = [a, b, c];
  }
  const right = normalize(x);
  const back = normalize(cross(right, y));
  return [right, cross(back, right), back];
}

/** A single invocation owns all eight nodes of one body. This makes
 * Gauss-Seidel updates and the 28 accumulated XPBD multipliers race free. */
export function createProjection(
  contacts: Buffer, predicted: Buffer, multipliers: THREE.StorageBufferNode<'float'>,
  complianceOverDt2: THREE.Node<'float'>,
) {
  return Fn(() => {
    const start = instanceIndex.mul(uint(8));
    const massInv = contacts.element(start).w.toVar();
    const points = Array.from({ length: 8 }, (_, i) =>
      contacts.element(start.add(uint(i))).xyz.toVar());
    const soft = massInv.greaterThan(0.75);
    If(soft, () => {
      // Each XOR mask pairs up four disjoint corners. The three single-bit
      // masks select edges, two bits select face diagonals, three the braces.
      let k = 0;
      for (const mask of [1, 2, 4, 3, 5, 6, 7]) {
        const dimensions = (mask & 1) + ((mask >> 1) & 1) + (mask >> 2);
        const restLength = REST * Math.sqrt(dimensions);
        for (let i = 0; i < 8; i++) {
          const j = i ^ mask;
          if (j < i) continue;
          const delta = points[i].sub(points[j]).toVar();
          const distance = delta.length().max(0.00001).toVar();
          const lambda = multipliers.element(instanceIndex.mul(uint(28)).add(uint(k++)));
          const dl = float(restLength).sub(distance).sub(complianceOverDt2.mul(lambda))
            .div(massInv.mul(2).add(complianceOverDt2)).toVar();
          const correction = delta.mul(dl.mul(massInv).div(distance)).toVar();
          lambda.addAssign(dl);
          points[i].addAssign(correction);
          points[j].subAssign(correction);
        }
      }
    });

    const center = mean(points).toVar();
    const [x, y, z] = rotation(points);
    // A rigid body gets an exact orthonormal frame. Soft bodies retain
    // their elastic strain, with a weak shape recovery against inversion.
    const recovery = soft.select(float(0.026), float(1));
    const result = points.map((p, i) => {
      const s = corner(i);
      const offset = x.mul(s.x).add(y.mul(s.y)).add(z.mul(s.z)).mul(REST * 0.5);
      return mix(p, center.add(offset), recovery).toVar();
    });
    const lo = result.reduce<Vector>((a, b) => min(a, b), result[0]);
    const hi = result.reduce<Vector>((a, b) => max(a, b), result[0]);
    const shift = max(lower.sub(lo), vec3(0)).add(min(upper.sub(hi), vec3(0)));
    result.forEach((p, i) => {
      predicted.element(start.add(uint(i))).assign(vec4(p.add(shift), massInv));
    });
  })().compute(MAX_BODIES);
}
