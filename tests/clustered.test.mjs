import assert from 'node:assert/strict';
import test from 'node:test';
import { grid, near, far, sliceBoundary, depthSlice, intersects } from '../src/clustered/frustum.ts';

test('log depth partition covers the frustum, including the near and far planes',()=>{
  assert.ok(Math.abs(sliceBoundary(0)-near)<1e-10);
  assert.ok(Math.abs(sliceBoundary(grid.z)-far)<1e-10);
  for (let i=0;i<grid.z;i++) {
    assert.equal(depthSlice(Math.sqrt(sliceBoundary(i)*sliceBoundary(i+1))),i);
  }
  assert.equal(depthSlice(0),0);
  assert.equal(depthSlice(far*2),grid.z-1);
});

test('each projected tile contains its center and admits lamps crossing the nearest side',()=>{
  for(const aspect of [.46,1,1.78]) {
    const sy=1.732, sx=sy/aspect;
    for(let i=0;i<grid.x*grid.y*grid.z;i++) {
      const x=i%grid.x, y=Math.floor(i/grid.x)%grid.y, z=Math.floor(i/(grid.x*grid.y));
      const cz=(sliceBoundary(z)+sliceBoundary(z+1))*.5;
      const cx=(2*(x+.5)/grid.x-1)*cz/sx;
      const cy=(1-2*(y+.5)/grid.y)*cz/sy;
      const r=cz*.001;
      const hit=(u,v,d,rad)=>intersects(x,y,z,sx,sy,u,v,d,rad);
      assert.ok(hit(cx,cy,cz,0));
      assert.ok(!hit(cx,cy,sliceBoundary(z+1)*1.2,r));
      assert.ok(!hit(cx,cy+cz*2/(sy*grid.y),cz,r));
      const side=cx+cz/(sx*grid.x)+r*.85;
      assert.ok(!hit(side,cy,cz,0));
      assert.ok(hit(side,cy,cz,r));
    }
  }
});
