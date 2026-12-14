import * as THREE from 'three/webgpu';
import { color, length, mix, mx_noise_float, positionGeometry, smoothstep, uv, vec3 } from 'three/tsl';
import { ground, type Rig, type Terrain } from './gait';

const palettes = {
  dunes: ['#994420','#dc8940','#fdb480','#2360a3','#5f2831'],
  frost: ['#91aecc','#e7f6ff','#c1dfff','#1d3c76','#536a90'],
  deck: ['#253445','#57748a','#1f3450','#071426','#122539'],
};

const SEGMENTS = 80, SPAN = 14;
function makeTile() {
  const g = new THREE.PlaneGeometry(SPAN,SPAN,SEGMENTS,SEGMENTS);
  g.rotateX(-Math.PI/2);
  return g;
}

function fillTile(g: THREE.BufferGeometry, x: number, z: number, type: Terrain) {
  const {position,normal} = g.attributes;
  const n = new THREE.Vector3();
  for (let i=0;i<position.count;i++) {
    const u = x+(i%(SEGMENTS+1)/SEGMENTS-.5)*SPAN;
    const v = z+(Math.floor(i/(SEGMENTS+1))/SEGMENTS-.5)*SPAN;
    position.setXYZ(i,u,ground(u,v,type),v);
    n.set(ground(u-.05,v,type)-ground(u+.05,v,type),.1,
      ground(u,v-.05,type)-ground(u,v+.05,type)).normalize();
    normal.setXYZ(i,n.x,n.y,n.z);
  }
  position.needsUpdate = normal.needsUpdate = true;
  g.computeBoundingSphere();
}

export function landscape(scene: THREE.Scene, type: Terrain) {
  const [lo,hi,mist,sky,cliff] = palettes[type];
  const group = new THREE.Group();
  scene.add(group);
  scene.fog = new THREE.Fog(mist,9.7,20.4);
  const surface = new THREE.MeshStandardNodeMaterial({roughness:0.94});
  const p = positionGeometry;
  const warp = mx_noise_float(p.mul(0.8));
  const grains = mx_noise_float(p.mul(34));
  const stripe = p.z.mul(31).add(warp.mul(6)).add(p.x.mul(5)).sin();
  const variation = warp.mul(.23).add(grains.mul(.19)).add(stripe.mul(type==='dunes' ? .068 : .02)).add(.47);
  surface.colorNode = mix(color(lo),color(hi),variation);
  if (type==='deck') {
    const uv = p.xz.mul(.66).add(.5).fract().sub(.5).abs();
    const border = uv.x.max(uv.y);
    const seam = smoothstep(.487,.497,border);
    const bolts = smoothstep(.012,.018, length(uv.sub(.43))).oneMinus();
    const hazard = smoothstep(.455,.466,border).mul(smoothstep(.479,.49,border).oneMinus());
    const stripes = p.x.add(p.z).mul(16).sin().step(0);
    surface.colorNode = mix(color(lo),color(hi),variation.mul(.7)).mul(seam.mul(.74).oneMinus())
      .add(color('#f7a831').mul(hazard).mul(stripes)).add(color('#adb5be').mul(bolts));
    surface.metalness = 0.42;
    surface.roughness = 0.47;
  }
  const tiles = Array.from({length:9},()=>{
    const mesh = new THREE.Mesh(makeTile(),surface);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  });

  const domeMat = new THREE.MeshBasicNodeMaterial({side:THREE.BackSide, fog:false,depthWrite:false});
  const dir = positionGeometry.normalize();
  const horizon = smoothstep(-.12,.22,dir.y);
  const haze = mix(color(mist),color(sky),horizon);
  const sun = dir.dot(vec3(-.65,.21,-.73).normalize()).clamp(0,1);
  const clouds = mx_noise_float(dir.mul(vec3(8,29,8))).mul(.5).add(.5);
  const air = haze.add(color(mist).mul(sun.pow(16)).mul(.69)).add(sun.pow(1400).mul(3.8))
    .add(clouds.pow(3).mul(.33).mul(horizon));
  const ridge = mx_noise_float(dir.mul(5)).mul(.14).add(mx_noise_float(dir.mul(24)).mul(.065))
    .add(mx_noise_float(dir.mul(111)).mul(.01));
  const layer = smoothstep(-.01,.006,dir.y.sub(ridge).sub(.055));
  domeMat.colorNode = mix(mix(color(mist),color(cliff),.53),air,layer);
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(52,40,24),domeMat);
  skyMesh.renderOrder = 1;
  scene.add(skyMesh);

  // A broken ring of distant formations marks the horizon beyond the fog.
  const mesas = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.73,1,1,7,3),
    new THREE.MeshStandardMaterial({color:cliff,roughness:1}),72);
  scene.add(mesas);
  mesas.visible = type!=='deck';
  const rock = new THREE.Object3D();
  for (let i=0; i<mesas.count; i++) {
    const angle = i*2.39996;
    const d = 22+5*Math.sin(i*14.78);
    const h = 3+Math.abs(Math.sin(.09*i)*Math.cos(i*.74))*7;
    rock.position.set(Math.cos(angle)*d,h*.39-4,Math.sin(angle)*d);
    rock.rotation.set(Math.sin(i)*.11,angle,Math.sin(i*7.1)*.12);
    rock.scale.set(1.25+Math.sin(i*.54),h,1.32);
    rock.updateMatrix();
    mesas.setMatrixAt(i,rock.matrix);
  }
  const stones = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),
    new THREE.MeshStandardMaterial({roughness:.91}),9*118);
  stones.castShadow = stones.receiveShadow = true;
  stones.frustumCulled = false;
  stones.visible = type!=='deck';
  group.add(stones);
  const matrix = new THREE.Object3D();
  function scatter(tile:number, x:number,z:number) {
    let state = Math.imul(x+9829,348071) ^ Math.imul(z+7189,98363);
    const rand = () => ((state=Math.imul(state,1664525)+1013904223)>>>0)/4294967296;
    for (let i=0;i<118;i++) {
      const px=x+(rand()-.5)*SPAN,pz=z+(rand()-.5)*SPAN;
      const r=.02+rand()**4*.145;
      matrix.position.set(px,ground(px,pz,type)-r*.09,pz);
      matrix.scale.set(r*(rand()+.85),r*.52,r);
      matrix.rotation.set(rand()*.41,rand()*6,rand()*.26);
      matrix.updateMatrix();
      stones.setMatrixAt(tile*118+i,matrix.matrix);
      stones.setColorAt(tile*118+i,new THREE.Color(cliff).lerp(new THREE.Color(lo),rand()));
    }
    stones.instanceMatrix.needsUpdate = true;
    stones.instanceColor!.needsUpdate = true;
  }

  const shadowMat = new THREE.MeshBasicNodeMaterial({transparent:true,depthWrite:false,color:'#1b1115'});
  shadowMat.opacityNode = smoothstep(.08,.5,uv().sub(.5).length()).oneMinus().mul(.49);
  const contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(.64,.64),shadowMat,6);
  contact.frustumCulled = false;
  group.add(contact);
  const current = new Map<number,string>();
  const center = new THREE.Vector2(Infinity,Infinity);
  const normal = new THREE.Vector3(), forward = new THREE.Vector3(0,0,1);
  return {
    update(rig: Rig) {
      const cx=Math.round(rig.body.x/SPAN), cz=Math.round(rig.body.z/SPAN);
      group.position.set(-rig.body.x,-rig.elevation,-rig.body.z);
      if (center.x!==cx || center.y!==cz) {
        center.set(cx,cz);
        for (let i=cx-1;i<=cx+1;i++) for (let j=cz-1;j<=cz+1;j++) {
          const id = (i%3+3)%3 + 3*((j%3+3)%3);
          const key = i+','+j;
          if (current.get(id)===key) continue;
          current.set(id,key);
          fillTile(tiles[id].geometry,i*SPAN,j*SPAN,type);
          if (stones.visible) scatter(id,i*SPAN,j*SPAN);
        }
      }
      rig.legs.forEach(({ankle},i)=>{
        const {x,z} = ankle;
        const y = ground(x,z,type);
        matrix.position.set(x,y+.019,z);
        const f = Math.max(.05,1.1-(ankle.y-y)*2.1);
        matrix.scale.setScalar(f);
        normal.set(ground(x-.1,z,type)-ground(x+.1,z,type),.2,
          ground(x,z-.1,type)-ground(x,z+.1,type)).normalize();
        matrix.quaternion.setFromUnitVectors(forward,normal);
        matrix.updateMatrix();
        contact.setMatrixAt(i,matrix.matrix);
      });
      contact.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      scene.remove(group,skyMesh,mesas);
      mesas.geometry.dispose();
      mesas.material.dispose();
      mesas.dispose();
      for (const mesh of tiles) mesh.geometry.dispose();
      for (const obj of [surface,skyMesh.geometry,domeMat,stones.geometry,stones.material,stones,
        contact,contact.geometry,shadowMat]) obj.dispose();
    },
  };
}
