import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, gridSize, makeBoundary, thickness } from '../src/wind/domain.ts';

test('closed NACA 0012 section has a 12% maximum thickness near 30% chord', () => {
  assert.equal(thickness(0),0);
  assert.ok(Math.abs(thickness(1)) < 1e-8);
  assert.ok(Math.abs(2*thickness(0.3)-0.12) < 0.0002);
  const foil = makeBoundary(800,400,{...defaults('foil'),angle:0});
  for (let x=0; x<800; x++) assert.equal(foil[x+197*800],foil[x+202*800]);
});
test('solid masks follow the pointer and converge to the area of a disk', () => {
  const [w,h] = gridSize(1200,760,576);
  const field = makeBoundary(w,h, {...defaults('vortex'),x:0.6,y:0.35});
  const cells = field.filter(x=>x<0).length;
  assert.ok(Math.abs(cells/(Math.PI*(0.097*h)**2)-1)<0.01);
  assert.ok(field[Math.floor(w*0.6)+w*Math.floor(h*0.35)]<0);
  assert.ok(makeBoundary(80,64,defaults('plume')).every(x=>x>0));
});
