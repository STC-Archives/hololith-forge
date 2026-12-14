import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { defineDemo } from '../ui/demoPage';
import { createRig, ground, type Gait, type Terrain } from '../walker/gait';
import { landscape } from '../walker/terrain';
import { createRobot } from '../walker/robot';

function defaults(terrain: Terrain) {
  return {
    terrain, gait:'tripod' as Gait, speed:1.24, lift:0.43, clearance:1.32,
    autoWalk:true, autoRotate:false, debug:false,
  };
}

export default defineDemo({
  title:'六足行者', subtitle:'PROCEDURAL IK', settings:'步态调节', minAspect:1.24,
  hint:'WASD 驾驶 · 双击地面前往', exposure:1.09, pixelRatio:1.7,
}, (ui,renderer)=>{
  const scene = new THREE.Scene();
  const params = defaults('dunes');
  const camera = new THREE.PerspectiveCamera(36,1,.06,80);
  camera.position.set(5.35,4.16,7.63);
  const controls = new OrbitControls(camera,renderer.domElement);
  controls.target.set(0,.68,0);
  controls.enablePan = false;
  controls.minDistance = 3.3;
  controls.maxDistance = 12;
  controls.maxPolarAngle = Math.PI*.49;
  controls.enableDamping = true;
  controls.autoRotateSpeed = .62;
  ui.orbit(controls,params);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room,.055);
  room.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = .47;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const sun = new THREE.DirectionalLight('#ffefdc',2.54);
  sun.position.set(6.4,9,4.3);
  sun.castShadow = true;
  // Keep the original world-space filter radius (3 / 2048) while
  // reducing the sun's depth attachment and its raster cost.
  sun.shadow.mapSize.set(1536,1536);
  sun.shadow.camera = new THREE.OrthographicCamera(-6,6,6,-6,.1,30);
  sun.shadow.bias = -.0003;
  sun.shadow.normalBias = .014;
  sun.shadow.radius = 2.25;
  const rim = new THREE.DirectionalLight('#a1e3ff',2);
  rim.position.set(-4,4,-5);
  scene.add(sun,rim);

  const rig = createRig(), robot = createRobot(scene,rig);
  let terrain = landscape(scene,params.terrain);
  const goal = new THREE.Mesh(new THREE.RingGeometry(.2,.244,48),
    new THREE.MeshBasicMaterial({color:'#36ffea',side:THREE.DoubleSide,depthTest:false,transparent:true}));
  goal.rotation.x = -Math.PI/2;
  goal.renderOrder = 10;
  scene.add(goal);
  const keys = new Set<string>();
  let destination: THREE.Vector3 | null = null;
  let odometer = 0, elapsed = 0;
  function park() {
    destination = null;
    keys.clear();
    rig.reset(params.terrain);
    odometer = elapsed = 0;
  }
  const fields = ui.panel.bind(params,key=>{
    if (key==='terrain') {
      terrain.dispose();
      terrain = landscape(scene,params.terrain);
      sun.color.set(params.terrain==='dunes'?'#ffefdc':'#d1e9ff');
      park();
    }
    if (key==='autoWalk') destination = null;
  });
  fields.presets('terrain','行走地形',[
    ['dunes','赤沙丘陵','dusk'],['frost','极地冻原','mountain'],['deck','检修平台','grid'],
  ]);
  fields.shortcut('autoWalk','巡航','orbit');
  ui.panel.button('归位',park,'reset',ui.panel.quick);
  fields.select('gait','步态',[['tripod','交替三足'],['ripple','波动步态']]);
  fields.range('speed','前进速度',.25,2.4,.05,' m/s');
  fields.range('clearance','机身高度',1.15,1.52,.01,' m');
  fields.range('lift','抬脚高度',.18,.65,.01,' m');
  fields.toggle('autoRotate','自动环视');
  fields.toggle('debug','关节连线');

  const {signal} = ui;
  window.addEventListener('keydown',e=>{
    if (e.ctrlKey || e.altKey || e.metaKey || !['KeyW','KeyA','KeyS','KeyD'].includes(e.code)) return;
    if (e.target instanceof Element && e.target.closest('input,select,textarea,[contenteditable]')) return;
    if (e.repeat) return;
    params.autoWalk = false;
    destination = null;
    keys.add(e.code);
    ui.panel.refresh();
  },{signal});
  window.addEventListener('keyup',e=>{keys.delete(e.code);},{signal});
  window.addEventListener('blur',()=>keys.clear(),{signal});
  const pick = new THREE.Raycaster();
  renderer.domElement.addEventListener('dblclick',e=>{
    const r = renderer.domElement.getBoundingClientRect();
    pick.setFromCamera(new THREE.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
    // March against the same continuous height function as the foot solver.
    const p = new THREE.Vector3();
    for (let t=.1;t<24;t+=.038) {
      pick.ray.at(t,p);
      p.x+=rig.body.x;
      p.z+=rig.body.z;
      if (p.y+rig.elevation <= ground(p.x,p.z,params.terrain)) {
        params.autoWalk = false;
        destination = p;
        ui.panel.refresh();
        return;
      }
    }
  },{signal});

  const key = (k:string)=>Number(keys.has(k));
  let lastSpeed=-1, lastDistance=-1, lastSupport=-1;
  return {
    defaults() {
      Object.assign(params,defaults(params.terrain));
      park();
    },
    render(dt) {
      let turn = (key('KeyA')-key('KeyD'))*1.15;
      let speed = params.speed*(key('KeyW')-key('KeyS'));
      if (params.autoWalk) {
        speed = params.speed;
        turn = .157*Math.cos(elapsed*.42);
      } else if (destination) {
        const x = destination.x-rig.body.x, z = destination.z-rig.body.z;
        const d = Math.hypot(x,z);
        if (d<.14) destination = null;
        else {
          const a = Math.atan2(x,z)-rig.yaw;
          turn = THREE.MathUtils.clamp(Math.atan2(Math.sin(a),Math.cos(a))*3,-1.25,1.25);
          speed = Math.min(params.speed,d*2.5)*Math.max(0,Math.cos(a));
        }
      }
      elapsed += dt;
      odometer += Math.abs(speed)*dt;
      const steps = Math.max(1,Math.ceil(dt*90));
      for (let i=0;i<steps;i++) rig.advance(dt/steps,speed,turn,params.lift,params.clearance,params.gait);
      goal.visible = destination!==null;
      if (destination) {
        const {x,z} = destination;
        goal.position.set(x-rig.body.x,ground(x,z,params.terrain)-rig.elevation+.03,z-rig.body.z);
      }
      terrain.update(rig);
      robot.update(ui.time.value,params.debug);
      const velocity=Math.abs(speed);
      if (velocity!==lastSpeed) {
        ui.metric.textContent = `${velocity.toFixed(2)} m/s`;
        lastSpeed=velocity;
      }
      const distance=Math.round(odometer*10);
      let support=0;
      for (const leg of rig.legs) if (leg.swing<0) support++;
      if (support!==lastSupport || distance!==lastDistance) {
        ui.caption.textContent = `${support} 足支撑 · ${(distance/10).toFixed(1)} m`;
        lastSupport=support;
        lastDistance=distance;
      }
      renderer.render(scene,camera);
    },
    dispose() {
      robot.dispose();
      terrain.dispose();
      goal.geometry.dispose();
      goal.material.dispose();
      sun.dispose();
      env.dispose();
      pmrem.dispose();
    },
  };
});
