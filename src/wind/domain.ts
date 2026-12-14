export type Setup = 'vortex' | 'foil' | 'plume';
export function defaults(setup: Setup) {
  const plume = setup === 'plume';
  return {
    setup, x: setup === 'foil' ? 0.4 : 0.31, y: 0.5, radius: 1, angle: -12,
    speed: plume ? 0.74 : 1, curl: plume ? 0.29 : 0.19, viscosity: 0.018,
    retention: 0.996, nozzle: 1, brush: 0.07, iterations: 24, view: 0, vectors: false,
    resolution: 576, color: '#fd875a',
  };
}
export type Flow = ReturnType<typeof defaults>;

export function gridSize(w: number, h: number, resolution: number) {
  const k = resolution / Math.max(w,h);
  return [w,h].map(n => Math.max(96, Math.round(k*n/8)*8));
}

// NACA 0012 half-thickness for unit chord, with a closed trailing edge.
export function thickness(x: number) {
  return 0.6 * (0.2969 * Math.sqrt(x) - x * (0.126 + x * (0.3516 - x * (0.2843 - x * 0.1036))));
}

// Negative values are solid. Both picking and the MAC face tests use
// this same signed field, rebuilt only when the obstacle changes.
export function makeBoundary(w: number, h: number, p: Flow, d = new Float32Array(w*h)) {
  if (p.setup === 'plume') return d.fill(1e3);
  const a = p.angle * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  const span = Math.min(w,h) * p.radius;
  const chord = span * 0.48;
  for (let j=0; j<h; j++) {
    const dy = j + 0.5 - p.y*h;
    for (let i=0; i<w; i++) {
      const dx = i + 0.5 - p.x*w;
      if (p.setup === 'vortex') {
        d[j*w+i] = Math.sqrt(dx*dx+dy*dy) - span * 0.097;
      } else {
        const x = (dx*cs + dy*sn) / chord + 0.43;
        const y = Math.abs(dy*cs - dx*sn);
        const end = Math.max(-x,x-1)*chord;
        d[j*w+i] = end>0 ? Math.sqrt(y*y+end*end) : y - thickness(x)*chord;
      }
    }
  }
  return d;
}
