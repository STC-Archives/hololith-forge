import { architecture, type Paint } from './geometry';
import { maxLights } from './frustum';

const stone:Paint=[.29,.32,.39,0];
const dark:Paint=[.048,.072,.12,0];
const azure:Paint=[.052,.112,.153,0];
const gilded:Paint=[.86,.49,.155,1];
const bronze:Paint=[.42,.195,.063,1];
const tile:Paint=[.086,.112,.166,2];
const sun:Paint=[1,.72,.25,3];
const glass=(channel:number):Paint=>[1,1,1,4+channel];

export function temple() {
  const {box,cylinder,ring,line,jewel,finish}=architecture();
  const seeds=new Float32Array(maxLights*8);
  let lights=0, state=717;
  const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
  function lamp(x:number,y:number,z:number,r:number,c:number,power:number,size:number,speed=0) {
    seeds.set([x,y,z,r,c,power,size,speed],8*lights++);
  }

  // Skip this index range entirely when rendering the reflected view.
  const floorEnd=box(0,-.12,-5.1,27,.24,50.4,tile);
  box(0,14.08,-5.1,27,.4,50.4,dark);
  for (const sign of [-1,1]) {
    box(sign*13,6.9,-5.1,.3,14,50.4,dark);
    for (const h of [.55,1.17,7.42,8.22,11.1,13.29]) {
      box(sign*12.74,h,-5.1,.52,.18,50.4,bronze);
    }
    for (const d of [2.48,2.6,3.49,4.72,9.24]) {
      box(sign*d,.006,-5.1,.035,.01,50.4,gilded);
    }
  }

  function pillar(x:number,z:number) {
    box(x,.18,z,1.77,.36,1.77,dark);
    box(x,.38,z,1.81,.062,1.81,gilded);
    box(x,.52,z,1.61,.24,1.61,azure);
    cylinder(x,.76,z,.96,.28,stone,.84,8);
    cylinder(x,1.02,z,.762,.28,bronze,.86);
    cylinder(x,4.21,z,.625,6.24,azure,.83,32);
    for(let i=0;i<16;i++) {
      const a=i*Math.PI/8, u=Math.cos(a), v=Math.sin(a);
      line([x+.615*u,1.16,z+.615*v],[x+.511*u,7.31,z+.511*v],i%4===0?.047:.06,i%4===0?gilded:stone);
    }
    for (const y of [1.16,1.36,1.47,6.93,7.15,7.31]) {
      cylinder(x,y,z,y<4?.722:.638,.068,gilded);
    }
    cylinder(x,7.62,z,.6,.65,bronze,1.48,12);
    for(let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      jewel(x+.76*Math.cos(a),7.63,z+.76*Math.sin(a),.173,gilded,2.35);
    }
    box(x,8.02,z,1.95,.24,1.95,stone);
    box(x,8.18,z,2.04,.09,2.04,gilded);
    box(x,8.32,z,1.82,.19,1.82,azure);
  }
  function arch(x:number,z:number,r:number,angle:number) {
    ring(x,8.35,z,r,.35,stone,angle,Math.PI,1.54);
    ring(x,8.35,z,r-.37,.072,gilded,angle,Math.PI,4.4);
    ring(x,8.35,z,r+.36,.12,bronze,angle,Math.PI,3.16);
    for (let i=1;i<=11;i++) {
      const a=i*Math.PI/12;
      const u=Math.cos(a)*r;
      jewel(x+u*Math.cos(angle),8.35+Math.sin(a)*r,z-u*Math.sin(angle),.42,azure,1.13);
    }
  }
  function lantern(x:number,y:number,z:number,channel:number) {
    line([x,y+.3,z],[x,8.3,z],.021,bronze);
    cylinder(x,y+.275,z,.276,.15,gilded,.45,8);
    cylinder(x,y-.29,z,.146,.144,bronze,1.7,8);
    jewel(x,y,z,.18,glass(channel),1.62,1);
    for(let j=0;j<4;j++) {
      const u=x+.193*Math.cos(j*Math.PI/2), v=z+.193*Math.sin(j*Math.PI/2);
      line([u,y-.24,v],[u,y+.24,v],.016,bronze);
    }
    lamp(x,y,z,5.8,channel,7.6,.13);
  }

  for(let i=0;i<8;i++) {
    const z=16-i*6.4;
    arch(0,z,4.8,0);
    for (const sign of [-1,1]) {
      const x=sign*4.8;
      pillar(x,z);
      if (i<7) arch(x,z-3.2,3.2,Math.PI/2);
      // Side chapel and its tall, inset window.
      box(sign*12.34,5.72,z,1.26,11.44,1.54,stone);
      box(sign*12.65,5.75,z-3.18,.14,7.65,3.52,azure);
      for(const dz of [-1.45,-.77,0,.77,1.45]) {
        box(sign*12.53,5.83,z-3.18+dz,.2,7.82,.086,gilded);
      }
      if (i<7) {
        ring(sign*12.41,5.9,z-3.2,1.53,.055,gilded,Math.PI/2);
        for(let k=0;k<6;k++) {
          const a=k*Math.PI/3;
          ring(sign*12.36,5.9+.93*Math.cos(a),z-3.2+.93*Math.sin(a),.574,.042,bronze,Math.PI/2);
        }
      }
      arch(sign*8.56,z,3.76,0);
      if (i<7) {
        lantern(sign*3.54,3.67,z-1.2,0);
        lantern(sign*6.22,5.81,z-3.89,1);
        lamp(sign*11.32,4.38,z-3.17,6.6,1,13,.06);
        lamp(sign*3.46,7.65,z+.27,6.9,1,10.5,.047);
        lamp(sign*4.05,1.43,z+.67,3.75,2,3.12,.057);
      }
    }
    if (i<7) lamp(0,11.34,z,8.1,i%2===0?0:1,19,.057);
  }

  for (let i=0;i<16;i++) {
    const z=15-i*2.75;
    for(const sign of [-1,1]) {
      const x=sign*2.98;
      cylinder(x,.155,z,.346,.31,dark,.64,8);
      cylinder(x,.363,z,.198,.154,gilded,1.38,8);
      jewel(x,.52,z,.118,glass(0),1.8,1);
      lamp(x,.619,z,3.22,0,3.13,.085);
    }
  }

  // The orrery, engraved dais, and rose window at the end of the nave.
  for(let j=0;j<5;j++) {
    cylinder(0,.112+j*.22,-16,3.96-j*.38,.22,j%2===0?azure:stone,1,56);
    cylinder(0,.182+j*.22,-16,3.98-j*.38,.038,gilded,1,56);
  }
  for(let i=0;i<48;i++) {
    const a=i*Math.PI/24;
    const u=Math.cos(a), v=Math.sin(a);
    line([u*1.93,1.102,-16+v*1.93],[u*2.31,1.102,-16+v*2.31],i%6===0?.036:.012,gilded);
  }
  cylinder(0,1.62,-16,1.18,1.16,bronze,.56,12);
  cylinder(0,2.24,-16,.73,.18,gilded,1.31,12);
  for (let k=0;k<12;k++) {
    const a=k*Math.PI/6;
    const u=Math.sin(a),v=Math.cos(a);
    line([u*1.18,1.08,-16+v*1.18],[u*.72,2.18,-16+v*.72],.046,gilded);
    jewel(u*.93,1.64,-16+v*.93,.096,glass(1),1.67);
  }
  const y=4.93;
  for(const r of [1.25,1.96,2.22,2.69,2.79]) ring(0,y,-16,r,r>2.5?.034:.061,gilded);
  for(const tilt of [-1.12,-.51,.71,1.29]) ring(0,y,-16,2.3,.027,bronze,tilt);
  for(let j=0;j<72;j++) {
    const a=j*Math.PI/36;
    const r=j%6===0?3.31:2.82+(j%2)*.112;
    const u=Math.cos(a), v=Math.sin(a);
    line([2.24*u,y+2.24*v,-16],[r*u,y+r*v,-16],j%6===0?.052:.018,gilded);
    if (j%6===0) {
      jewel(2.25*u,y+2.25*v,-15.96,.139,glass(2),1.18,1);
      lamp(2.25*u,y+2.25*v,-15.83,3,2,2.4,.118);
    }
  }
  jewel(0,y,-16,.886,sun,1,4);
  lamp(0,y,-15.73,9.57,2,21,.6);

  for(const z of [-29.3,19.1]) {
    box(0,7,z,26,14,.34,dark);
    const surface=z+Math.sign(-z)*.25;
    for(const r of [2.52,3.44,4.04,4.4,5.54]) ring(0,6.6,surface,r,.084,bronze);
    for(let i=0;i<16;i++) {
      const angle=i*Math.PI/8, u=Math.cos(angle),v=Math.sin(angle);
      ring(3.84*u,6.6+3.84*v,surface,1.166,.059,gilded);
      line([0,6.6,surface],[5.57*u,6.6+5.57*v,surface],.045,azure);
      jewel(3.79*u,6.6+3.79*v,surface,.214,glass(1),1.44);
    }
  }

  // Free points drift in ribbons along the balconies and above the dais.
  while (lights<maxLights) {
    const a=random()*Math.PI*2, t=random();
    const side=random()<.5?-1:1;
    const z=15.5-42*t;
    let x=side*(5.85+random()*5.37);
    let y=1.13+random()*9.1;
    if (lights%3===0) {
      x=side*(3.6+.52*Math.sin(z*.51)+random()*.58);
      y=5.18+2.81*Math.sin(z*.41)+random()*1.73;
    }
    if (lights%7===0) {
      x=3.65*Math.cos(a);
      y=7.32+3.65*Math.sin(a);
    }
    const c=random()<.57 ? 0 : random()<.66 ? 1 : random()<.5?2:3;
    const gain=random()**2;
    lamp(x,y,z,1.21+gain*2.44,c,.125+gain*1.63,.012+gain*.047,.13+random()*.61);
  }
  return { ...finish(), seeds, floorEnd };
}
