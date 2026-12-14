import { triTable } from 'three/addons/objects/MarchingCubes.js';

// The 8 corner bits and 12 edges must follow the lookup table's winding.
export const corners = [
  [0,0,0],[1,0,0],[1,1,0],[0,1,0],
  [0,0,1],[1,0,1],[1,1,1],[0,1,1],
];
export const edges = [
  [0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7],
];

/** Address a physical edge by its lower lattice endpoint and its axis.
 * The four cells meeting at an edge must all emit the same index. */
export function edgeOffsets(stride: number) {
  return edges.map(([a,b])=>{
    const lo=corners[a].map((v,i)=>Math.min(v,corners[b][i]));
    const axis=corners[a].findIndex((v,i)=>v!==corners[b][i]);
    return 3*(lo[0]+stride*(lo[1]+stride*lo[2]))+axis;
  });
}

/** 16 bytes per cube case: vertex count, two words of four-bit edge IDs
 * and padding. Reuse Three's canonical table without a second copy. */
export function cubeTable() {
  const result = new Uint32Array(256*4);
  for (let mask=0;mask<256;mask++) {
    for (let j=0;j<15;j++) {
      const edge = triTable[16*mask+j];
      if (edge<0) break;
      result[mask*4]++;
      result[mask*4+1+(j>>3)] |= edge << ((j&7)*4);
    }
  }
  return result;
}

export function trefoil(segments: number) {
  const spine = new Float32Array((segments+1)*4);
  for (let i=0;i<=segments;i++) {
    const t = i/segments * Math.PI*2;
    spine.set([.252*(Math.sin(t)+2*Math.sin(2*t)),
      .252*(2*Math.cos(2*t)-Math.cos(t))-.11, -.256*Math.sin(3*t), 0],i*4);
  }
  return spine;
}
