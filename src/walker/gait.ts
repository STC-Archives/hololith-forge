import { MathUtils, Quaternion, Vector3 } from 'three/webgpu';

export type Terrain = 'dunes' | 'frost' | 'deck';
export type Gait = 'tripod' | 'ripple';
export const COXA = 0.38, FEMUR = 1.08, TIBIA = 1.59;
const up = new Vector3(0,1,0);
const toe = 0.095;
const axis = new Vector3(), bend = new Vector3();

export function ground(x: number, z: number, terrain: Terrain) {
  if (terrain === 'deck') return 0.43 * MathUtils.smoothstep(Math.cos(z*0.83), -0.45, 0.78);
  const hill = 0.46 * Math.sin(x*0.58+z*0.27) + 0.34*Math.sin(z*0.87-x*0.34)
    + 0.14*Math.cos(x*1.48+z*0.49);
  return terrain === 'frost' ? hill*0.55 + 0.1*Math.sin(z*2.1)*Math.sin(x*1.9) : hill*0.7;
}

/** Solve in the vertical plane through the coxa and foot. Clamp targets
 * outside the annulus before the cosine rule, preserving both bone lengths. */
export function solveLeg(pivot: Vector3, goal: Vector3, knee: Vector3, ankle: Vector3) {
  axis.subVectors(goal,pivot);
  const length = axis.length();
  if (length < 1e-7) axis.set(0,-1,0);
  else axis.divideScalar(length);
  const d = MathUtils.clamp(length, TIBIA-FEMUR+1e-6, TIBIA+FEMUR-1e-6);
  const along = (FEMUR*FEMUR - TIBIA*TIBIA + d*d)/(2*d);
  const rise = Math.sqrt(Math.max(0,FEMUR*FEMUR - along*along));
  bend.copy(up).addScaledVector(axis,-axis.y);
  if (bend.lengthSq()<1e-10) bend.set(1,0,0);
  knee.copy(pivot).addScaledVector(axis,along).addScaledVector(bend.normalize(),rise);
  ankle.copy(pivot).addScaledVector(axis,d);
}

function leg(index: number) {
  const side = index < 3 ? 1 : -1;
  const row = index%3-1;
  return {
    socket: new Vector3(side*0.67,-0.085,row*0.78),
    rest: new Vector3(side*(row===0?2.19:1.82),0,row*1.88),
    hip: new Vector3(), pivot: new Vector3(), knee: new Vector3(), ankle: new Vector3(),
    foot: new Vector3(), start: new Vector3(), landing: new Vector3(), swing: -1,
    tripod: index%2, order: [0,4,2,3,1,5][index],
  };
}

export function createRig() {
  const legs = Array.from({length:6},(_,i)=>leg(i));
  const body = new Vector3(), rotation = new Quaternion();
  const tilt = new Quaternion(), normal = new Vector3();
  let x = 0, z = 0, yaw = 0, phase = 0, surface: Terrain = 'dunes', elevation = 0;
  const height = (x: number,z: number) => ground(x,z,surface);
  function target(l: ReturnType<typeof leg>, point: Vector3, lead: number, turn: number, speed: number) {
    const angle = yaw + turn*lead;
    point.copy(l.rest).applyAxisAngle(up,angle);
    point.x += x + Math.sin(yaw+turn*lead*.5)*speed*lead;
    point.z += z + Math.cos(yaw+turn*lead*.5)*speed*lead;
    point.y = height(point.x,point.z) + toe;
  }
  function reset(terrain: Terrain) {
    x = z = yaw = phase = 0;
    surface = terrain;
    for (const l of legs) {
      target(l,l.foot,0,0,0);
      l.swing = -1;
    }
  }
  function advance(dt: number, speed: number, turn: number, lift: number, clearance: number, gait: Gait) {
    const rate = Math.min(3.4, (Math.abs(speed) + Math.abs(turn)*2.3)/1.34);
    const moving = rate > 0.001;
    yaw += turn*dt;
    x += Math.sin(yaw)*speed*dt;
    z += Math.cos(yaw)*speed*dt;
    const cadence = moving ? Math.max(0.6,rate) : 1.42;
    const step = dt*cadence;
    phase = (phase + step)%1;
    let swinging = legs.reduce((n,l)=>n+Number(l.swing>=0),0);
    const duration = gait==='tripod' ? 0.38 : 0.26;
    for (const l of legs) {
      const offset = gait==='tripod' ? l.tripod*0.5 : l.order/6;
      const cycle = (phase+offset)%1;
      // Launch on the phase crossing only. Starting half way through the
      // swing window after a stop would overlap the next support group.
      if (l.swing<0 && step>0 && cycle<=step && swinging<3) {
        if (!moving) {
          target(l,l.landing,0,0,0);
          if (l.foot.distanceToSquared(l.landing)<.0025) continue;
        }
        swinging++;
        l.start.copy(l.foot);
        l.swing = 0;
      }
      if (l.swing>=0) {
        const launching = l.swing===0;
        const t = l.swing = Math.min(1,l.swing + step/duration);
        // Predict the middle of the next stance. Replan while the foot
        // is lifting, then commit to the anchor for a stable touchdown.
        if (t<.55 || launching) {
          target(l,l.landing,(duration*(1-t)+.45*(1-duration))/cadence,turn,speed);
        }
        l.foot.lerpVectors(l.start,l.landing,t*t*(3-2*t));
        l.foot.y = Math.max(l.foot.y, height(l.foot.x,l.foot.z)+toe) + lift*16*t*t*(1-t)*(1-t);
        if (t===1) {
          l.foot.copy(l.landing);
          l.swing = -1;
        }
      }
    }
    const h = 1.2;
    const right=height(x+h,z), left=height(x-h,z), front=height(x,z+h), back=height(x,z-h);
    elevation = (right+left+front+back)*0.25;
    normal.set(left-right,2*h,back-front).normalize();
    tilt.setFromUnitVectors(up,normal);
    rotation.setFromAxisAngle(up,yaw).premultiply(tilt);
    body.set(x,elevation+clearance+(moving ? 0.033*Math.cos(phase*4*Math.PI) : 0),z);
    for (const l of legs) {
      l.hip.copy(l.socket).applyQuaternion(rotation).add(body);
      l.pivot.subVectors(l.foot,l.hip);
      l.pivot.y = 0;
      l.pivot.setLength(COXA).add(l.hip);
      solveLeg(l.pivot,l.foot,l.knee,l.ankle);
    }
  }
  reset(surface);
  return { body, rotation, legs, reset, advance, get yaw() {return yaw;}, get elevation() {return elevation;} };
}

export type Rig = ReturnType<typeof createRig>;
