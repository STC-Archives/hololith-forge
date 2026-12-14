import * as THREE from 'three/webgpu';
import { attribute } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { COXA, FEMUR, TIBIA, type Rig } from './gait';

const Y = new THREE.Vector3(0,1,0);
const HALF_PI = Math.PI/2;

/** All rigid parts of a joint move with its frame. Batch the repeated
 * castings, braces, bolts and lenses by geometry and lighting model. */
export function createRobot(scene: THREE.Scene, rig: Rig) {
  const paint = (color:string,metalness=0.36,roughness=0.34,gain=0) => ({
    color:new THREE.Color(color).multiplyScalar(gain || 1),metalness,roughness,lit:gain===0,
  });
  const porcelain = paint('#ece6d4'), graphite = paint('#293442',0.7), orange = paint('#fc6417',0.46);
  const rubber = paint('#10131a',0.12,0.78), chrome = paint('#cbd6e2',0.95,0.21);
  const brass = paint('#eda738',0.72,0.28);
  const light = paint('#02e7ff',0,0,2.2), signal = paint('#ff672d',0,0,3);
  const source = new RoundedBoxGeometry(1,1,1,2,0.115);
  const block = mergeVertices(source);
  source.dispose();
  const pipe = new THREE.CylinderGeometry(1,1,1,20);
  const ball = new THREE.SphereGeometry(1,16,12);
  type Finish = ReturnType<typeof paint>;
  type Part = { frame: THREE.Object3D; transform: THREE.Matrix4; finish:Finish };
  const batches = new Map<string,{geo:THREE.BufferGeometry; lit:boolean; parts:Part[]}>();
  const frames = new THREE.Group();
  const frame = (parent: THREE.Group = frames) => {
    const f = new THREE.Group(); parent.add(f); return f;
  };
  function part(f: THREE.Group, geo: THREE.BufferGeometry, mat: Finish, x:number,y:number,z:number,
    sx:number,sy:number,sz:number,rx=0,ry=0,rz=0) {
    const key = geo.uuid+mat.lit;
    if (!batches.has(key)) batches.set(key,{geo,lit:mat.lit,parts:[]});
    const transform = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx,ry,rz));
    transform.scale(new THREE.Vector3(sx,sy,sz));
    transform.setPosition(x,y,z);
    batches.get(key)!.parts.push({frame:f,transform,finish:mat});
  }
  const box = (f:THREE.Group,m:Finish,x:number,y:number,z:number,w:number,h:number,d:number,rx=0,ry=0,rz=0)=>
    part(f,block,m,x,y,z,w,h,d,rx,ry,rz);
  const cyl = (f:THREE.Group,m:Finish,x:number,y:number,z:number,r:number,h:number,rx=0,rz=0)=>
    part(f,pipe,m,x,y,z,r,h,r,rx,0,rz);
  const body = frame();
  box(body,rubber,0,-.1,0,1.46,.5,2.24);
  box(body,graphite,0,.06,0,1.56,.39,2.35);
  box(body,porcelain,0,.30,-.09,1.47,.4,2.18);
  box(body,orange,0,.47,-.42,.77,.18,1.55);
  box(body,graphite,0,.585,-.79,.64,.085,.56);
  for (let j=0;j<6;j++) box(body,rubber,0,.632,-1.01+j*.085,.48,.022,.046);
  for (const s of [-1,1]) {
    box(body,orange,s*.666,.27,-.16,.22,.36,1.98,0,0,s*.11);
    box(body,graphite,s*.584,.482,-.47,.10,.065,1.37);
    box(body,chrome,s*.584,.515,-.47,.03,.028,1.19);
    box(body,graphite,s*.64,.385,.83,.22,.30,.57,.18);
    box(body,light,s*.637,.39,1.121,.112,.054,.019);
    for (let i=0; i<4;i++) box(body,rubber,s*.779,.30,-.94+i*.103,.04,.156,.043,-.33);
    for (const k of [-1,0,1]) {
      box(body,graphite,s*.79,-.056,k*.78,.24,.37,.45);
      box(body,brass,s*.784,.12,k*.78,.15,.046,.25);
      cyl(body,chrome,s*.72,.473,k*.75,.034,.04);
    }
    box(body,signal,s*.47,.15,-1.193,.27,.072,.034);
  }
  // Mast and range finder.
  const scanner = frame(body);
  scanner.position.set(0,.57,-.09);
  cyl(scanner,graphite,0,0,0,.302,.12);
  cyl(scanner,chrome,0,.079,0,.249,.06);
  cyl(scanner,rubber,0,.155,0,.228,.113);
  cyl(scanner,porcelain,0,.253,0,.259,.085);
  box(scanner,light,0,.149,.226,.163,.049,.018);
  cyl(body,graphite,-.49,.566,-.82,.062,.14);
  cyl(body,chrome,-.49,.834,-.82,.015,.48,.13);
  cyl(body,signal,-.49,1.08,-.79,.025,.082);

  const head = frame(body);
  head.position.set(0,.21,1.015);
  box(head,orange,0,.061,.09,1.22,.53,.57);
  box(head,graphite,0,.02,.314,1.07,.427,.24);
  box(head,rubber,0,.04,.401,.97,.3,.101);
  box(head,porcelain,0,.311,.127,1.12,.113,.57,-.06);
  for (const s of [-1,1]) {
    cyl(head,chrome,s*.283,.034,.461,.125,.067,HALF_PI);
    cyl(head,rubber,s*.283,.034,.498,.105,.058,HALF_PI);
    cyl(head,light,s*.283,.034,.536,.083,.03,HALF_PI);
    cyl(head,graphite,s*.283,.034,.557,.056,.017,HALF_PI);
    cyl(head,light,s*.283,.034,.57,.033,.013,HALF_PI);
    for (const h of [-.13,.20]) cyl(head,chrome,s*.467,h,.449,.017,.021,HALF_PI);
    cyl(head,graphite,s*.627,.04,.1,.16,.067,0,HALF_PI);
  }
  for (let i=0;i<3;i++) box(head,i===1?signal:graphite,0,.104-i*.069,.46,.138,.018,.04);
  for (let i=0; i<5;i++) box(head,graphite,(i-2)*.09,.375,.21,.057,.014,.1,0,-.33);
  for (const s of [-1,1]) {
    box(body,porcelain,s*.796,.30,.221,.026,.26,.82);
    for (let i=0;i<4;i++) box(body,graphite,s*.815,.308,.05+i*.106,.018,.142,.055,-.34);
    box(body,orange,s*.814,.305,.531,.025,.195,.082);
    cyl(body,chrome,s*.798,.3,-.072,.038,.05,0,HALF_PI);
  }
  box(head,graphite,0,-.227,.157,.82,.116,.28);

  function joint(f:THREE.Group,y:number,r:number) {
    cyl(f,rubber,0,y,0,r,.262,0,HALF_PI);
    for (const sign of [-1,1]) {
      cyl(f,graphite,sign*.139,y,0,r*.95,.074,0,HALF_PI);
      cyl(f,brass,sign*.184,y,0,r*.65,.031,0,HALF_PI);
      cyl(f,chrome,sign*.207,y,0,r*.35,.031,0,HALF_PI);
      cyl(f,graphite,sign*.227,y,0,r*.16,.013,0,HALF_PI);
    }
  }
  const legs = rig.legs.map(() => {
    const coxa = frame(), femur = frame(), shin = frame(), foot = frame();
    cyl(coxa,chrome,0,COXA/2,0,.127,COXA);
    cyl(coxa,rubber,0,.14,0,.17,.16);
    joint(femur,0,.184);
    box(femur,graphite,0,.56,0,.256,FEMUR-.05,.224);
    box(femur,porcelain,0,.56,.02,.348,.70,.278);
    box(femur,orange,0,.79,.022,.364,.179,.29);
    for (const s of [-1,1]) {
      box(femur,graphite,s*.175,.425,.026,.016,.25,.083);
      cyl(femur,chrome,s*.105,.56,-.154,.031,.88);
      cyl(femur,rubber,s*.105,.34,-.154,.049,.33);
    }
    joint(shin,0,.179);
    box(shin,graphite,0,.64,0,.20,1.26,.164);
    box(shin,orange,0,.402,.031,.302,.53,.269);
    box(shin,porcelain,0,.718,.023,.275,.27,.222);
    box(shin,rubber,0,.416,.166,.141,.335,.021);
    box(shin,light,0,.382,.181,.036,.164,.012);
    cyl(shin,chrome,0,TIBIA-.36,0,.082,.57);
    cyl(shin,graphite,0,1.426,0,.114,.26);
    cyl(shin,brass,0,1.326,0,.122,.068);
    for (const s of [-1,1]) {
      cyl(shin,chrome,s*.126,.806,-.096,.027,1.09);
      cyl(shin,rubber,s*.126,.491,-.096,.05,.59);
      cyl(shin,brass,s*.126,.744,-.096,.052,.04);
    }
    part(foot,ball,graphite,0,.06,0,.126,.119,.126);
    cyl(foot,rubber,0,-.035,0,.163,.118);
    cyl(foot,orange,0,.019,0,.169,.052);
    return {coxa,femur,shin,foot};
  });

  // Each solid shape has one batch. These static per-instance values
  // avoid resubmitting a mesh for each alloy in both the sun and main pass.
  const solid = new THREE.MeshStandardNodeMaterial();
  const finish = attribute('finish', 'vec2');
  solid.metalnessNode = finish.x;
  solid.roughnessNode = finish.y;
  const luminous = new THREE.MeshBasicMaterial();
  const meshes = Array.from(batches.values(), ({geo,lit,parts}) => {
    const mesh = new THREE.InstancedMesh(geo,lit ? solid : luminous,parts.length);
    parts.forEach(({finish},i)=>mesh.setColorAt(i,finish.color));
    if (lit) {
      const values = new THREE.InstancedBufferAttribute(new Float32Array(parts.length*2),2);
      parts.forEach(({finish},i)=>values.setXY(i,finish.metalness,finish.roughness));
      geo.setAttribute('finish',values);
    }
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return {mesh,parts};
  });
  const axis = new THREE.Vector3(), matrix = new THREE.Matrix4(), basis = new THREE.Matrix4();
  const binormal = new THREE.Vector3(), outward = new THREE.Vector3();
  function aim(f:THREE.Group, a:THREE.Vector3, b:THREE.Vector3) {
    axis.subVectors(b,a).normalize();
    binormal.crossVectors(outward,axis).normalize();
    basis.makeBasis(outward,axis,binormal);
    f.position.copy(a);
    f.quaternion.setFromRotationMatrix(basis);
  }

  // Debug overlay shows the exact joint chain and the planted target.
  const links = new THREE.InstancedMesh(new THREE.CylinderGeometry(.022,.022,1,8),
    new THREE.MeshBasicMaterial({color:'#00ffe4',depthTest:false,transparent:true,toneMapped:false}),18);
  const joints = new THREE.InstancedMesh(new THREE.SphereGeometry(.071,12,8),
    new THREE.MeshBasicMaterial({depthTest:false,transparent:true,toneMapped:false}),24);
  const marker = new THREE.Object3D();
  const jointColor = new THREE.Color('#ffab24'), planted = new THREE.Color('#35ff85');
  for (const mesh of [links,joints]) {
    mesh.frustumCulled = false;
    mesh.renderOrder = mesh===links ? 20 : 21;
    scene.add(mesh);
  }

  return {
    update(t:number, debug:boolean) {
      frames.position.set(-rig.body.x,-rig.elevation,-rig.body.z);
      body.position.copy(rig.body);
      body.quaternion.copy(rig.rotation);
      head.rotation.y = Math.sin(t*1.33)*.24;
      head.rotation.x = .045+.065*Math.cos(t*1.91);
      scanner.rotation.y = t*2.55;
      links.visible = joints.visible = debug;
      links.position.copy(frames.position);
      joints.position.copy(frames.position);
      legs.forEach(({coxa,femur,shin,foot},i)=>{
        const { hip,pivot,knee,ankle } = rig.legs[i];
        outward.subVectors(pivot,hip).cross(Y).normalize();
        aim(coxa,hip,pivot);
        aim(femur,pivot,knee);
        aim(shin,knee,ankle);
        foot.position.copy(ankle);
        if (debug) {
          const chain = [hip,pivot,knee,ankle];
          chain.forEach((p,j)=>{
            joints.setMatrixAt(i*4+j,matrix.makeTranslation(p));
            joints.setColorAt(i*4+j, j===3 && rig.legs[i].swing<0 ? planted : jointColor);
            if (!j) return;
            axis.subVectors(p,chain[j-1]);
            marker.scale.set(1,axis.length(),1);
            marker.position.lerpVectors(chain[j-1],p,.5);
            marker.quaternion.setFromUnitVectors(Y,axis.normalize());
            marker.updateMatrix();
            links.setMatrixAt(i*3+j-1,marker.matrix);
          });
        }
      });
      if (debug) {
        links.instanceMatrix.needsUpdate = joints.instanceMatrix.needsUpdate = true;
        joints.instanceColor!.needsUpdate = true;
      }
      frames.updateMatrixWorld();
      for (const {mesh,parts} of meshes) {
        parts.forEach(({frame,transform},i)=>mesh.setMatrixAt(i,matrix.multiplyMatrices(frame.matrixWorld,transform)));
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const {mesh} of meshes) mesh.dispose();
      for (const res of [block,pipe,ball,solid,luminous,
        links,links.geometry,links.material,joints,joints.geometry,joints.material]) res.dispose();
    },
  };
}
