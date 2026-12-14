export type Setting = 'temple' | 'neon' | 'bench';
export type Tool = 'lamp' | 'solid' | 'erase';
export type Stroke = { points: [number, number][]; tool: Tool; color: string; size: number };

const stone = '#293140', dark = '#111528', edge = '#596175';

export function paintStroke(c: CanvasRenderingContext2D, stroke: Stroke) {
  const { width, height } = c.canvas;
  const { points, tool, color, size } = stroke;
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = tool === 'lamp' ? color : stone;
  if (tool === 'erase') c.globalCompositeOperation = 'destination-out';
  c.lineWidth = Math.max(2, Math.min(width, height) * size / 500);
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x * width, y * height);
  if (points.length === 1) c.lineTo(points[0][0] * width + 0.1, points[0][1] * height);
  c.stroke();
  c.restore();
}

/** The artwork is a material map. Dark ink absorbs light, bright ink emits it. */
export function artScale(width: number, height: number, setting: Setting) {
  return Math.min(width / (setting === 'bench' ? 760 : 566), height / 560);
}

export function drawScene(c: CanvasRenderingContext2D, setting: Setting) {
  const { width, height } = c.canvas;
  const scale = artScale(width, height, setting);
  const half = width / scale / 2, tall = height / scale / 2;
  c.save();
  c.translate(width / 2, height / 2);
  c.scale(scale, scale);
  let seed = 179;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  function rect(x: number, y: number, w: number, h: number, fill = stone) {
    c.fillStyle = fill;
    c.fillRect(x,y,w,h);
  }
  function disc(x: number, y: number, r: number, fill: string) {
    c.fillStyle = fill;
    c.beginPath();
    c.arc(x,y,r,0,Math.PI*2);
    c.fill();
  }
  function arc(x: number, y: number, r: number, a: number, b: number, thickness: number, fill: string) {
    c.strokeStyle = fill;
    c.lineWidth = thickness;
    c.beginPath();
    c.arc(x,y,r,a,b);
    c.stroke();
  }
  function diamond(x: number, y: number, r: number, fill: string) {
    c.save();
    c.translate(x,y);
    c.rotate(Math.PI/4);
    rect(-r/2,-r/2,r,r,fill);
    c.restore();
  }
  if (setting === 'temple') {
    const amber = '#ff933c', blue = '#14e7ff';
    // Fractured voussoirs around a floating solar disc.
    disc(0,-45,43,'#ffb147');
    arc(0,-45,53,0,Math.PI*2,2,'#ff6629');
    for (let i=0; i<38; i++) {
      const a = Math.PI*2*i/38;
      if (Math.sin(a)>0.76 || i === 22 || i === 34) continue;
      const b = a+0.158;
      const radius = 128+(i===25 || i===32 ? 13 : 0);
      arc(0,-45,radius,a,b,23+rand()*9,stone);
      arc(0,-45,radius-14,a,b,2,edge);
      if (i%3===0) arc(0,-45,radius,a+0.015,b-0.015,2,amber);
    }
    for (const sign of [-1,1]) {
      c.save();
      c.scale(sign,1);
      for (let j=0; j<3; j++) {
        const x=215+j*121, top=-136+rand()*87-j*52;
        rect(x-18,top,36,370,dark);
        rect(x-16,top,6,340,stone);
        for (let k=0; k<8; k++) rect(x-18,top+32*k,36,2,edge);
        rect(x-27,top-11,54,12);
        rect(x-23,top+3,46,7);
        rect(x-26,top-13,52,2,blue);
        rect(x-32,81-j*17,64,23);
        rect(x-20,23,4,32,blue);
        for (let k=0; k<7; k++) {
          const end=top+7+rand()*69;
          const u=x-27+rand()*56;
          rect(u,top,1.8,end-top,stone);
          for (let v=top+4; v<end; v+=7) diamond(u+rand()*7-3,v,4,stone);
        }
      }
      for (let k=0; k<6; k++) {
        const x = 109+k*15;
        rect(x,110-k*7,89+k*13,120,dark);
        rect(x,110-k*7,79,3,edge);
      }
      rect(117,111,7,87,blue);
      for (let i=0; i<68; i++) {
        const x = 183+rand()*half;
        const y = 106 + rand()*80 - (x-190)*0.18;
        rect(x,y,rand()*45+10,tall+80,rand()<0.3?stone:dark);
        if (i%6===0) rect(x,y,2+rand()*14,2,blue);
      }
      for (let i=0; i<18; i++) {
        const x=68+rand()*(half-68);
        const y=-tall+rand()*(tall-41);
        disc(x,y,rand()*1.8+0.8,rand()>.43?amber:blue);
      }
      c.restore();
    }
    for (let i=0; i<8; i++) rect(-48-i*6,103+i*9,96+i*12,10,i%2?stone:dark);
    rect(-49,99,98,4,amber);
    diamond(0,68,17,'#fff6bb');
    rect(-half,179,2*half,tall,dark);
    for (let i=0; i<89; i++) {
      rect(-152+rand()*274,176+rand()*56,rand()*35+3,rand()+1.1,rand()>.33?'#00aaf3':blue);
    }
  } else if (setting === 'neon') {
    const neon = ['#ff3288','#7556ff','#0cf5ec','#ff8941'];
    disc(-32,-114,57,'#f63e93');
    c.save();
    c.clip();
    for (let i=0; i<6; i++) rect(-93,-117+i*10,124,1+i*0.8,dark);
    c.restore();
    for (const sign of [-1,1]) {
      c.save();
      c.scale(sign,1);
      for (let x=66; x<half; x+=58) {
        const y=rand()*135-54-Math.min(200,x*.54);
        const tint=neon[Math.floor(rand()*4)];
        rect(x,y,58,tall-y,dark);
        rect(x+18,y-17,26,18);
        rect(x+25,y-59,2,44);
        disc(x+26,y-59,2.2,tint);
        rect(x,y,52,4,tint);
        for (let v=y+12; v<142; v+=13) {
          for (let k=0; k<4; k++) rect(x+7+k*11,v,6,5,rand()<.24?tint:stone);
        }
        if (rand()>.44) {
          rect(x-5,y+17,18,60,tint);
          for (let k=0; k<4; k++) diamond(x+4,y+27+13*k,7,dark);
        }
      }
      c.restore();
    }
    rect(-half,148,2*half,tall,dark);
    rect(-half,143,2*half,5,neon[2]);
    for (let i=0; i<55; i++) {
      const x=(rand()*2-1)*half;
      rect(x,151,2+rand()*5,rand()*72,neon[i%4]);
    }
  } else {
    const lamps = ['#ff283e','#2affe3','#3388ff'];
    for (let i=0; i<3; i++) {
      const x=(i-1)*214;
      disc(x,-124,26,lamps[i]);
      arc(x,-124,47,Math.PI*0.87,Math.PI*2.13,11,stone);
      rect(x-9,-10,18,81,stone);
      disc(x+54,105,22,stone);
    }
    rect(-327,176,654,12,stone);
    rect(-342,-134,15,322,stone);
    rect(327,-134,15,322,stone);
  }
  c.restore();
}
