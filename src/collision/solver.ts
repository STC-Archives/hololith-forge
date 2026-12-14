import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, cos, cross, float, hash, instanceIndex, instancedArray,
  length, max, min, mix, sin, smoothstep, step, uint, uniform, vec3, vec4,
} from 'three/tsl';
import { createProjection, lower, upper } from './constraints';
import { createContacts } from './contacts';
import { type BoxParams, CEILING, HALF_BOX, MAX_BODIES, REST, softCount, STEP } from './model';

const POINTS = MAX_BODIES * 8;
const MAX_VELOCITY = 20;
type Vector = THREE.Node<'vec3'>;
function limit(v: Vector) {
  return v.mul(min(1, float(MAX_VELOCITY).div(max(length(v), 0.0001))));
}

/**
 * Each body is an eight-node cage. Its rounded contact hull is the union
 * of spheres at the nodes. All positions, velocities and XPBD multipliers
 * stay on the GPU, including during a relaunch or a change of formation.
 */
export function createSolver(renderer: THREE.WebGPURenderer, params: BoxParams) {
  const positions = instancedArray(POINTS, 'vec4');
  const velocities = instancedArray(POINTS, 'vec4');
  const predicted = instancedArray(POINTS, 'vec4');
  const contacts = instancedArray(POINTS, 'vec4');
  const multipliers = instancedArray(MAX_BODIES * 28, 'float');

  const size = uniform(6, 'uint'), soft = uniform(0, 'uint');
  const impact = uniform(0), floating = uniform(0);
  const gravity = uniform(0), friction = uniform(0), bounce = uniform(0);
  const alpha = uniform(0), damping = uniform(0);
  const impulse = uniform(new THREE.Vector4());

  const place = Fn(() => {
    const body = instanceIndex.div(uint(8));
    const local = instanceIndex.mod(uint(8));
    const sign = (bit: number) => local.div(uint(bit)).mod(uint(2)).toFloat().mul(2).sub(1);
    const offset = vec3(sign(1), sign(2), sign(4)).mul(REST / 2);
    const n = size.toFloat();
    const x = body.mod(size).toFloat().sub(n.sub(1).mul(0.5));
    const z = body.div(size).mod(size).toFloat().sub(n.sub(1).mul(0.5));
    const y = body.div(size.mul(size)).toFloat();
    // Interleave the two launch towers by side. Taller, narrower formations
    // leave a visible approach even with 512 bodies in the chamber.
    const side = body.mod(uint(2)), pair = body.div(uint(2));
    const direction = side.toFloat().mul(2).sub(1);
    const columns = size.div(uint(2)).sub(uint(1));
    const depth = size.add(uint(1));
    const tier = columns.mul(depth);
    const total = size.mul(size).mul(size);
    const rows = total.div(uint(2)).toFloat().div(tier.toFloat()).ceil();
    const tower = vec3(
      float(HALF_BOX - 0.62).sub(pair.mod(columns).toFloat().mul(1.055)).mul(direction),
      pair.div(tier).toFloat().sub(rows.sub(1).mul(0.5)).mul(1.055).add(CEILING / 2),
      pair.div(columns).mod(depth).toFloat().sub(n.mul(0.5)).mul(1.045),
    );
    const random = vec3(hash(body.add(uint(17))), hash(body.add(uint(43))), hash(body.add(uint(97)))).sub(0.5);
    const yaw = random.x.mul(mix(0.34, 0.1, impact));
    const arm = vec3(offset.x.mul(cos(yaw)).add(offset.z.mul(sin(yaw))), offset.y,
      offset.z.mul(cos(yaw)).sub(offset.x.mul(sin(yaw))));
    const level = y.sub(n.sub(1).mul(0.5));
    const lattice = vec3(x.mul(1.14), level.mul(1.15).add(6.15).sub(floating.mul(0.65)), z.mul(1.14));
    const center = mix(lattice, tower, impact).add(random.mul(mix(0.047, 0.018, impact)));
    // 137 is coprime to the supported body counts, so this permutation
    // produces the exact requested number of soft bodies with no CPU sort.
    const ordered = side.mul(total.div(uint(2))).add(pair);
    const index = impact.greaterThan(0).select(ordered, body.mul(uint(137)).mod(total));
    const invMass = index.lessThan(soft).select(float(1), float(0.52));
    const velocity = random.mul(floating.mul(3.4).add(1.23))
      .add(vec3(direction.mul(impact).mul(-7), impact.mul(random.z).mul(4), 0))
      .add(cross(random.zxy, arm).mul(3));
    positions.element(instanceIndex).assign(vec4(center.add(arm), invMass));
    velocities.element(instanceIndex).assign(vec4(velocity, 0));
  })().compute(POINTS);

  // A click affects a column around a point on the floor. The toolbar
  // sends a wider pulse. The shared body seed avoids tearing a cage apart.
  const kick = Fn(() => {
    const p = positions.element(instanceIndex).xyz;
    const seed = instanceIndex.div(uint(8));
    const jitter = vec3(hash(seed), hash(seed.add(uint(19))), hash(seed.add(uint(71)))).sub(0.5);
    const d = p.xz.sub(impulse.xy);
    const falloff = d.dot(d).mul(impulse.z).negate().exp();
    const dv = vec3(d.x, 5.7, d.y).add(jitter.mul(4)).mul(falloff).mul(impulse.w);
    const vel = velocities.element(instanceIndex);
    vel.assign(vec4(limit(vel.xyz.add(dv)), 0));
  })().compute(POINTS);

  const predict = Fn(() => {
    const i = instanceIndex;
    const p = positions.element(i);
    const v = velocities.element(i).xyz.mul(damping).sub(vec3(0, gravity.mul(STEP), 0));
    predicted.element(i).assign(vec4(p.xyz.add(v.mul(STEP)), p.w));
    // Four lanes per cage clear seven constraints each, once per time step.
    If(i.mod(uint(2)).equal(uint(0)), () => {
      const base = i.div(uint(2)).mul(uint(7));
      for (let j = 0; j < 7; j++) multipliers.element(base.add(uint(j))).assign(0);
    });
  })().compute(POINTS);

  const { clear, insert, solve, counters, indices } = createContacts(positions, predicted, contacts, friction, bounce);
  const project = createProjection(contacts, predicted, multipliers, alpha);
  const integrate = Fn(() => {
    const i = instanceIndex;
    const p = predicted.element(i).toVar();
    const v = p.xyz.sub(positions.element(i).xyz).div(STEP).toVar();
    const incoming = velocities.element(i).xyz;
    // A velocity threshold suppresses repeated micro-bounces at rest.
    const floor = step(p.xyz, lower.add(0.0002)).mul(step(incoming, vec3(0)));
    const roof = step(upper.sub(0.0002), p.xyz).mul(step(vec3(0), incoming));
    const reflected = incoming.mul(bounce).negate().mul(step(vec3(1.3), abs(incoming)));
    const speed = mix(v, reflected, floor.add(roof));
    // Damp residual motion only if a constraint actually changed the free
    // trajectory. A freely drifting body in zero gravity keeps its velocity.
    const free = incoming.mul(damping).sub(vec3(0, gravity.mul(STEP), 0));
    const correction = smoothstep(0.004, 0.1, length(speed.sub(free)));
    const settling = smoothstep(0.04, 0.45, length(speed)).oneMinus().mul(correction).mul(friction);
    velocities.element(i).assign(vec4(limit(speed).mul(settling.oneMinus()), 0));
    positions.element(i).assign(p);
  })().compute(POINTS);

  const pointPasses = [place, kick, predict, insert, solve, integrate];
  const passes: THREE.ComputeNode[] = [];
  function sync() {
    gravity.value = params.gravity;
    friction.value = params.friction;
    bounce.value = params.bounce;
    alpha.value = (0.000003 + params.softness ** 2 * 0.00085) / (STEP * STEP);
    damping.value = Math.exp(-STEP * (params.gravity === 0 ? 0.035 : 0.33));
    passes.length = 0;
    passes.push(predict);
    for (let i = 0; i < params.iterations; i++) passes.push(clear, insert, solve, project);
    passes.push(integrate);
  }

  function reset() {
    sync();
    size.value = params.size;
    soft.value = softCount(params);
    impact.value = Number(params.formation === 'impact');
    floating.value = Number(params.formation === 'float');
    for (const pass of pointPasses) pass.count = params.size ** 3 * 8;
    project.count = params.size ** 3;
    renderer.compute(place);
  }
  reset();

  return {
    positions, velocities, sync, reset,
    pulse(at?: THREE.Vector3) {
      impulse.value.set(at?.x ?? 0, at?.z ?? 0, at ? 0.14 : 0.012, params.strength * 2.35);
      renderer.compute(kick);
    },
    step() { renderer.compute(passes); },
    dispose() {
      for (const resource of [
        ...pointPasses, clear, project, positions, predicted, contacts, velocities, multipliers, counters, indices,
      ]) resource.dispose();
    },
  };
}
