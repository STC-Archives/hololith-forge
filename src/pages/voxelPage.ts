import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { defineDemo } from '../ui/demoPage';
import { cells } from '../voxel/field';
import { createSculptor, defaults, type Stroke } from '../voxel/engine';

export default defineDemo({
  title:'体素雕刻台',subtitle:'MARCHING CUBES',settings:'雕刻工具',requiresGPU:true,
  hint:'拖动雕刻 · Shift 减材 · 右键旋转',antialias:false,pixelRatio:1.6,minAspect:1.09,
},(ui,renderer)=>{
  const canvas=renderer.domElement;
  const params=defaults('knot');
  const camera=new THREE.PerspectiveCamera(36,1,.04,30);
  camera.coordinateSystem=THREE.WebGPUCoordinateSystem;
  camera.position.set(.91,.71,3.84);
  const controls=new OrbitControls(camera,canvas);
  controls.enablePan=false;
  controls.enableDamping=true;
  controls.autoRotateSpeed=.52;
  controls.minDistance=1.94;
  controls.maxDistance=7.4;
  controls.maxPolarAngle=Math.PI*.554;
  controls.mouseButtons.RIGHT=THREE.MOUSE.ROTATE;
  ui.orbit(controls,params);

  ui.metric.textContent=cells+'³';
  const sculptor=createSculptor(renderer,camera,params,n=>{
    ui.metric.textContent=n.toLocaleString('zh-CN')+' 面';
  },ui.invalidate);
  const cursor:Stroke={ x:0,y:0,visible:false,phase:0,subtract:false };
  let drawing=false;
  const queue:Stroke[]=[];
  function status() {
    canvas.style.cursor=params.orbit?'grab':'crosshair';
    ui.caption.textContent=cells+'³ · '+(params.orbit?'自由旋转':['增材','减材','抚平'][params.tool]);
    ui.hint.textContent=params.orbit?'拖动旋转 · 滚轮缩放':'拖动雕刻 · Shift 减材 · 右键旋转';
  }
  function restore() {
    Object.assign(params,defaults(params.preset));
    drawing=false;
    cursor.visible=false;
    queue.length=0;
    ui.metric.textContent=cells+'³';
    sculptor.reset();
    status();
  }
  function undo() {
    queue.length=0;
    drawing=false;
    sculptor.undo();
    ui.invalidate();
  }
  const fields=ui.panel.bind(params,key=>{
    if (key==='preset') restore();
    if (key==='tool') params.orbit=false;
    if (key==='orbit') cursor.visible=false;
    status();
  });
  fields.presets('preset','初始雕塑',[
    ['knot','三叶结','swirl'],['gyroid','螺旋曲面','grid'],['rabbit','月兔','moon'],
  ]);
  fields.shortcut('orbit','旋转','orbit');
  const back=ui.panel.button('撤销',undo,'undo',ui.panel.quick);
  fields.select('tool','笔刷',[[0,'增材'],[1,'减材'],[2,'抚平']]);
  fields.range('radius','笔刷半径',.055,.34,.005);
  fields.range('strength','笔刷强度',.1,1,.05);
  fields.select('material','材质',[[0,'青玉'],[1,'赤铜'],[2,'象牙瓷']]);
  fields.toggle('wire','三角网格');
  fields.toggle('autoRotate','自动旋转');
  ui.panel.button('重建当前雕塑',restore,'reset');
  status();

  const { signal }=ui;
  function point(e: PointerEvent) {
    const r=canvas.getBoundingClientRect();
    cursor.x=(e.clientX-r.left)/r.width*2-1;
    cursor.y=1-(e.clientY-r.top)/r.height*2;
    cursor.subtract=e.shiftKey;
    cursor.visible=!params.orbit && (drawing || e.buttons===0);
    ui.invalidate();
  }
  canvas.addEventListener('pointerdown',e=>{
    if (params.orbit || e.button!==0 || !e.isPrimary || e.altKey) return;
    e.stopImmediatePropagation();
    canvas.setPointerCapture(e.pointerId);
    params.autoRotate=false;
    ui.panel.refresh();
    drawing=true;
    point(e);
    queue.push({...cursor,phase:1});
  },{capture:true,signal});
  canvas.addEventListener('pointermove',e=>{
    if (!e.isPrimary || (params.orbit && !drawing && !cursor.visible)) return;
    point(e);
    if (!drawing) return;
    // At most one continuation point per frame, joined by a 3D capsule.
    if (queue.at(-1)?.phase===2) queue.pop();
    queue.push({...cursor,phase:2});
  },{signal});
  canvas.addEventListener('lostpointercapture',e=>{
    drawing=false;
    if (e.pointerType==='touch') cursor.visible=false;
    ui.invalidate();
  },{signal});
  canvas.addEventListener('pointerleave',()=>{cursor.visible=false;ui.invalidate();},{signal});
  window.addEventListener('keydown',e=>{
    if ((e.ctrlKey||e.metaKey) && e.code==='KeyZ' && !e.shiftKey) {
      e.preventDefault();
      undo();
    }
  },{signal});
  return {
    defaults() {
      Object.assign(params,defaults(params.preset));
      status();
    },
    animate:()=>params.autoRotate || queue.length>0,
    render() {
      const stroke=queue.shift()??cursor;
      sculptor.render(stroke);
      const disabled=!sculptor.canUndo;
      if (back.disabled!==disabled) back.disabled=disabled;
      if (queue.length || stroke.visible!==cursor.visible) ui.invalidate();
    },
    dispose() { sculptor.dispose(); },
  };
});
