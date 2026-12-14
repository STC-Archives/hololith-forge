export const grid = { x:20, y:12, z:20 };
export const clusterCount = grid.x * grid.y * grid.z;
export const maxLights = 2048;
export const near = .24;
export const far = 72;

export function sliceBoundary(i: number) {
  return near*Math.pow(far/near,i/grid.z);
}
export function depthSlice(depth: number) {
  const f = Math.log(Math.max(depth,near)/near)/Math.log(far/near);
  return Math.min(grid.z-1,Math.floor(grid.z*f));
}

/** Inward-facing planes in view space, positive z forward. Pixel y points
 * downwards, so the top edge has the larger y slope. */
export function intersects(x:number, y:number, z:number, sx:number, sy:number,
  cx:number, cy:number, cz:number, r:number) {
  if (cz+r<sliceBoundary(z) || cz-r>sliceBoundary(z+1)) return false;
  const left=(2*x/grid.x-1)/sx, right=(2*(x+1)/grid.x-1)/sx;
  const top=(1-2*y/grid.y)/sy, bottom=(1-2*(y+1)/grid.y)/sy;
  return left*cz-cx<=r*Math.hypot(1,left) && cx-right*cz<=r*Math.hypot(1,right)
    && bottom*cz-cy<=r*Math.hypot(1,bottom) && cy-top*cz<=r*Math.hypot(1,top);
}
