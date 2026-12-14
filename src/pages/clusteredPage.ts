import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { far, near, maxLights, clusterCount } from '../clustered/frustum';
import { clusteredRenderer } from '../clustered/renderer';

const shots={
  nave:{ eye:[0,2.12,13.55],focus:[0,3.72,-11],palette:0 },
  gallery:{ eye:[-2.61,8.26,1.88],focus:[.65,2.94,-12.56],palette:1 },
  altar:{ eye:[2.16,2.67,-8.16],focus:[0,4.68,-16],palette:2 },
} as const;
function defaults(shot:keyof typeof shots) {
  return {
    shot,lights:1024,radius:1,intensity:1,speed:1,glow:true,mirror:true,
    palette:shots[shot].palette as number,heat:false,view:0,
  };
}

export default defineDemo({
  title:'千灯神殿',subtitle:'CLUSTERED FORWARD',settings:'多光源管线',
  hint:'拖动环视 · 滚轮推近 · WASD 漫游',requiresGPU:true,antialias:false,pixelRatio:1.5,
},(ui,renderer)=>{
  const params=defaults('nave');
  const camera=new THREE.PerspectiveCamera(58,1,near,far);
  camera.coordinateSystem=THREE.WebGPUCoordinateSystem;
  const controls=new OrbitControls(camera,renderer.domElement);
  controls.enablePan=false;
  controls.enableDamping=true;
  controls.minDistance=1.4;
  controls.maxDistance=27;
  controls.minPolarAngle=.73;
  controls.maxPolarAngle=1.94;
  controls.rotateSpeed=.48;
  const keys=new Set<string>();
  function compose() {
    const pose=shots[params.shot];
    controls.enableDamping=false;
    controls.update();
    camera.position.fromArray(pose.eye);
    controls.target.fromArray(pose.focus);
    controls.update();
    controls.saveState();
    controls.enableDamping=!ui.paused;
    keys.clear();
  }
  compose();
  ui.orbit(controls);
  const temple=clusteredRenderer(renderer,camera,params,mean=>{
    ui.caption.textContent=`${clusterCount} 簇 · 平均 ${mean.toFixed(1)} 灯`;
  });
  function status() {
    ui.metric.textContent=params.lights.toLocaleString('zh-CN')+' 灯';
    ui.hint.textContent=['拖动环视 · 滚轮推近 · WASD 漫游','蓝 0 · 青 10 · 黄 45 · 红 128+','20 层对数深度 · 0.24–72 m'][params.view];
  }
  const fields=ui.panel.bind(params,key=>{
    if (key==='shot') {
      params.palette=shots[params.shot].palette;
      compose();
    }
    if (key==='heat') params.view=params.heat?1:0;
    if (key==='view') params.heat=params.view===1;
    status();
  });
  fields.presets('shot','神殿视角',[
    ['nave','主殿','aerial'],['gallery','高廊','free'],['altar','星盘','ring'],
  ]);
  fields.shortcut('mirror','倒影','wave');
  fields.shortcut('heat','热图','grid');
  fields.range('lights','点光源数',128,maxLights,128);
  fields.range('radius','照明半径',.55,1.7,.05,'×');
  fields.range('intensity','光通量',.1,2.5,.05,'×');
  fields.range('speed','游灯速度',0,3,.1,'×');
  fields.select('palette','灯光配色',[[0,'琥珀与靛蓝'],[1,'月潮青'],[2,'绯红夜']]);
  fields.select('view','诊断视图',[[0,'最终照明'],[1,'每簇光源数'],[2,'对数深度切片']]);
  fields.toggle('glow','灯芯辉光');
  status();

  const {signal}=ui;
  window.addEventListener('keydown',e=>{
    if (e.altKey||e.ctrlKey||e.metaKey||!['KeyW','KeyS','KeyA','KeyD'].includes(e.code)) return;
    if (e.target instanceof Element && e.target.closest('input,select,textarea,[contenteditable]')) return;
    keys.add(e.code);
  },{signal});
  window.addEventListener('keyup',e=>{keys.delete(e.code);},{signal});
  window.addEventListener('blur',()=>keys.clear(),{signal});
  const forward=new THREE.Vector3(), side=new THREE.Vector3(), displacement=new THREE.Vector3();
  let clock=0;
  return {
    defaults() {
      Object.assign(params,defaults(params.shot));
      status();
      compose();
    },
    reset:compose,
    animate:()=>params.speed>0 || keys.size>0,
    render(dt) {
      displacement.copy(camera.position);
      if (keys.size && dt>0) {
        camera.getWorldDirection(forward);
        forward.y=0;
        forward.normalize();
        side.crossVectors(forward,camera.up);
        const push=+keys.has('KeyW')-+keys.has('KeyS');
        const strafe=+keys.has('KeyD')-+keys.has('KeyA');
        forward.multiplyScalar(push).addScaledVector(side,strafe).setLength(4.45*dt);
        camera.position.add(forward);
      }
      const p=camera.position;
      p.x=THREE.MathUtils.clamp(p.x,-12,12);
      p.y=THREE.MathUtils.clamp(p.y,.56,12.5);
      p.z=THREE.MathUtils.clamp(p.z,-28,18);
      if (keys.size && dt>0) controls.target.add(displacement.sub(p).negate());
      camera.lookAt(controls.target);
      clock+=dt*params.speed;
      temple.render(clock,ui.paused || params.speed===0);
    },
    dispose:temple.dispose,
  };
});
