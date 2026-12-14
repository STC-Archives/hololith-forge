import {
  BoxGeometry, BufferGeometry, CylinderGeometry, IcosahedronGeometry, Matrix3, Matrix4,
  Quaternion, TorusGeometry, Vector3,
} from 'three/webgpu';

export type Paint = [number,number,number,number];
type Point = [number,number,number];

/** Bake the architecture into a single indexed draw. Only the light field
 * changes as time advances, so the GPU doesn't need per-object matrices. */
export function architecture() {
  const cache=new Map<string,BufferGeometry>();
  const up=new Vector3(0,1,0), p=new Vector3(), n=new Vector3(), s=new Vector3();
  const q=new Quaternion(), transform=new Matrix4(), normals=new Matrix3();
  let vertices=new Float32Array(65536*10), indices=new Uint32Array(65536*4);
  let vertex=0, index=0;
  function geometry(key:string, build:()=>BufferGeometry) {
    if (!cache.has(key)) cache.set(key,build());
    return cache.get(key)!;
  }
  function add(geo:BufferGeometry, tint:Paint) {
    transform.compose(p,q,s);
    normals.getNormalMatrix(transform);
    const {position,normal}=geo.attributes;
    const count=geo.index?.count??position.count;
    if ((vertex+position.count)*10>vertices.length) {
      const larger=new Float32Array(vertices.length*2);
      larger.set(vertices);
      vertices=larger;
    }
    if (index+count>indices.length) {
      const larger=new Uint32Array(indices.length*2);
      larger.set(indices);
      indices=larger;
    }
    for(let i=0;i<count;i++) indices[index++]=vertex+(geo.index?geo.index.getX(i):i);
    for(let i=0;i<position.count;i++) {
      p.fromBufferAttribute(position,i).applyMatrix4(transform);
      n.fromBufferAttribute(normal,i).applyNormalMatrix(normals);
      const offset=vertex++*10;
      p.toArray(vertices,offset);
      n.toArray(vertices,offset+3);
      vertices.set(tint,offset+6);
    }
  }

  function box(x:number,y:number,z:number,w:number,h:number,d:number,tint:Paint,angle=0) {
    p.set(x,y,z);
    s.set(w,h,d);
    q.setFromAxisAngle(up,angle);
    add(geometry('box',()=>new BoxGeometry()),tint);
    return index;
  }
  function cylinder(x:number,y:number,z:number,r:number,h:number,tint:Paint,top=1,segments=24) {
    p.set(x,y,z);
    s.set(r,h,r);
    q.identity();
    add(geometry('column'+segments+'/'+top,()=>new CylinderGeometry(top,1,1,segments)),tint);
  }
  function line(a:Point,b:Point,r:number,tint:Paint) {
    const direction=n.fromArray(b).sub(p.fromArray(a));
    s.set(r,direction.length(),r);
    p.addScaledVector(direction,.5);
    q.setFromUnitVectors(up,direction.normalize());
    add(geometry('rod',()=>new CylinderGeometry(1,1,1,6)),tint);
  }
  function ring(x:number,y:number,z:number,r:number,width:number,tint:Paint,angle=0,arc=Math.PI*2,stretch=1) {
    p.set(x,y,z);
    s.set(r,r,r*stretch);
    if (arc===Math.PI*2 && angle!==0) {
      q.setFromAxisAngle(n.set(Math.sin(angle*2),Math.cos(angle*2),0),angle);
    } else q.setFromAxisAngle(up,angle);
    const tube=width/r;
    const segments=arc===Math.PI?40:72;
    add(geometry('ring'+tube+'/'+arc,()=>new TorusGeometry(1,tube,8,segments,arc)),tint);
  }
  function jewel(x:number,y:number,z:number,r:number,tint:Paint,elongation=1,detail=0) {
    p.set(x,y,z);
    s.set(r,r*elongation,r);
    q.identity();
    add(geometry('jewel'+detail,()=>new IcosahedronGeometry(1,detail)),tint);
  }
  function finish() {
    for (const geo of cache.values()) geo.dispose();
    return { vertices:vertices.subarray(0,vertex*10),indices:indices.subarray(0,index) };
  }
  return {box,cylinder,line,ring,jewel,finish};
}
