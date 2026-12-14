export const grid = { x:20, y:12, z:20 };
export const clusterCount = grid.x * grid.y * grid.z;
export const maxLights = 2048;
export const near = .24;
export const far = 72;
// Spread the logarithmic slices over the nave. With an unshifted log,
// half the bins end within four metres, leaving deep clusters very long.
export const depthBias = 6;

export function sliceBoundary(i: number) {
  return (near+depthBias)*Math.pow((far+depthBias)/(near+depthBias),i/grid.z)-depthBias;
}
export function depthSlice(depth: number) {
  const f = Math.log((Math.max(depth,near)+depthBias)/(near+depthBias))/Math.log((far+depthBias)/(near+depthBias));
  return Math.min(grid.z-1,Math.floor(grid.z*f));
}

/** Inward-facing planes in view space, positive z forward. Pixel y points
 * downwards, so the top edge has the larger y slope. */
export function intersects(x:number, y:number, z:number, sx:number, sy:number,
  cx:number, cy:number, cz:number, r:number) {
  const a=sliceBoundary(z), b=sliceBoundary(z+1);
  if (cz+r<a || cz-r>b) return false;
  const left=(2*x/grid.x-1)/sx, right=(2*(x+1)/grid.x-1)/sx;
  const top=(1-2*y/grid.y)/sy, bottom=(1-2*(y+1)/grid.y)/sy;
  const dx=Math.max(0,Math.min(left*a,left*b)-cx,cx-Math.max(right*a,right*b));
  const dy=Math.max(0,Math.min(bottom*a,bottom*b)-cy,cy-Math.max(top*a,top*b));
  const dz=Math.max(0,a-cz,cz-b);
  return dx*dx+dy*dy+dz*dz<=r*r
    && left*cz-cx<=r*Math.hypot(1,left) && cx-right*cz<=r*Math.hypot(1,right)
    && bottom*cz-cy<=r*Math.hypot(1,bottom) && cy-top*cz<=r*Math.hypot(1,top);
}
