import test from 'node:test';
import assert from 'node:assert/strict';
import { critical, impactAt, impactBound, columns, pivot, traceRay, shadowAngle, step } from '../src/blackHole/orbit.ts';

test('Schwarzschild capture threshold, conserved energy and winding near the photon sphere',()=>{
  for(const distance of [26,38,60]) {
    assert.ok(traceRay(critical-.001,distance).captured);
    const grazing=traceRay(critical+.001,distance);
    assert.ok(!grazing.captured && grazing.angle>Math.PI*3);
    for(const b of [3.4,5.14,5.21,7,12,20]) {
      const ray=traceRay(b,distance);
      assert.ok(ray.drift<1e-7);
      assert.ok(Math.abs(ray.angle-traceRay(b,distance,true,step/4).angle)<.0004);
    }
    assert.ok(shadowAngle(distance,true)>shadowAngle(distance,false));
  }
});

test('flat rays follow the analytic straight path and the impact grid resolves its critical column',()=>{
  for(const curved of [false,true]) {
    const grid=Array.from({length:columns},(_,i)=>impactAt(i,38,curved));
    assert.equal(grid[0],0);
    assert.equal(grid[pivot],curved?critical:2);
    assert.equal(grid.at(-1),impactBound(38,curved));
    assert.ok(grid.every((b,i)=>!i || grid[i-1]<b));
  }
  for(const b of [2.01,5.1,15,31]) {
    const flat=traceRay(b,38,false);
    assert.ok(!flat.captured);
    assert.ok(Math.abs(flat.angle-(Math.PI-Math.asin(b/38)))<1e-6);
  }
});
