// Geometric units G=c=M=1. The horizon is at r=2, the photon sphere
// at r=3. Use the same impact grid in the reference and compute solvers.
export const critical = 3*Math.sqrt(3);
export const columns = 4097;
export const pivot = 1536;
export const steps = 640;
export const step = Math.PI/128;

export function impactBound(distance:number, curved:boolean) {
  return distance/Math.sqrt(1-(curved?2:0)/distance);
}
export function shadowAngle(distance:number, curved:boolean) {
  return 360/Math.PI*Math.asin((curved?critical:2)/impactBound(distance,curved));
}

// Resolve both sides of the logarithmic deflection singularity more finely
// than a uniform grid in impact parameter could at the same storage cost.
export function impactAt(i:number,distance:number,curved:boolean) {
  const c=curved?critical:2;
  if (i<=pivot) return c*(1-((pivot-i)/pivot)**2);
  return c+(impactBound(distance,curved)-c)*((i-pivot)/(columns-1-pivot))**2;
}

/** Double-precision reference integration of u'' + u = 3 u², u=1/r.
 * The flat control uses u'' + u = 0 and retains the same absorbing sphere. */
export function traceRay(b:number, distance:number, curved=true, h=step) {
  if (b===0) return { captured:true,angle:0,drift:0 };
  const mass=curved?1:0;
  const accel=(u:number)=>3*mass*u*u-u;
  const energy=1/(b*b);
  let u=1/distance, v=Math.sqrt(Math.max(0,energy-u*u*(1-2*mass*u)));
  let drift=0;
  for (let i=0;i<Math.ceil(Math.PI*5/h);i++) {
    const k1=accel(u);
    const v2=v+h*k1/2, k2=accel(u+h*v/2);
    const v3=v+h*k2/2, k3=accel(u+h*v2/2);
    const v4=v+h*k3, k4=accel(u+h*v3);
    const next=u+h*(v+2*v2+2*v3+v4)/6;
    v+=h*(k1+2*k2+2*k3+k4)/6;
    drift=Math.max(drift,Math.abs(v*v+next*next*(1-2*mass*next)-energy));
    if (next>=.5 || next<=0) {
      const end=next>=.5?.5:0;
      return { captured:next>=.5,angle:(i+(end-u)/(next-u))*h,drift };
    }
    u=next;
  }
  return { captured:true, angle:Math.PI*5, drift };
}
