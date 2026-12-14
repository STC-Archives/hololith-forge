import test from 'node:test';
import assert from 'node:assert/strict';
import { corners, edges, edgeOffsets, cubeTable, trefoil } from '../src/voxel/cubes.ts';

test('every Marching Cubes case emits complete triangles on sign-changing edges only',()=>{
  const table = cubeTable();
  for (let mask=0;mask<256;mask++) {
    const [n,lo,hi] = table.subarray(mask*4,mask*4+3);
    assert.ok(n<=15 && n%3===0);
    const crosses = new Set();
    edges.forEach(([a,b],i)=>{
      if (((mask>>a)^(mask>>b))&1) crosses.add(i);
    });
    const used=new Set();
    for (let j=0;j<n;j+=3) {
      const tri = new Set();
      for (let k=j;k<j+3;k++) {
        const edge = ((k<8?lo:hi)>>>((k&7)*4))&15;
        used.add(edge);
        tri.add(edge);
      }
      assert.equal(tri.size,3);
    }
    assert.deepEqual(used,crosses);
  }
  const halfSpace = corners.reduce((m,p,i)=>m|(p[0]<<i),0);
  assert.equal(table[halfSpace*4],6);
});

test('the trefoil tube closes and fits inside the unit sculpting box',()=>{
  const spine=trefoil(96);
  for (let i=0;i<3;i++) assert.ok(Math.abs(spine[i]-spine[spine.length-4+i])<1e-6);
  for (const component of spine) assert.ok(Math.abs(component)+.185<.975);
});

test('adjacent cubes share one index per physical lattice edge',()=>{
  const n=4, stride=n+1, offsets=edgeOffsets(stride);
  const index=([x,y,z])=>x+stride*(y+stride*z);
  const ids=new Map();
  for (let z=0;z<n;z++) for (let y=0;y<n;y++) for (let x=0;x<n;x++) {
    const base=index([x,y,z]);
    edges.forEach(([a,b],i)=>{
      const key=[base+index(corners[a]),base+index(corners[b])].sort((a,b)=>a-b).join();
      const id=3*base+offsets[i];
      if (ids.has(key)) assert.equal(ids.get(key),id);
      ids.set(key,id);
    });
  }
  assert.equal(ids.size,3*n*stride*stride);
  assert.equal(new Set(ids.values()).size,ids.size);
});
