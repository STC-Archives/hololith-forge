import * as THREE from 'three/webgpu';

// The bow points along -X. Keep it on the left in both plan views.
export const elevations = [
  { id: 'port', label: '左舷', title: 'PORT', eye: [0, 0, 1] },
  { id: 'starboard', label: '右舷', title: 'STARBOARD', eye: [0, 0, -1] },
  { id: 'top', label: '俯视', title: 'DORSAL', eye: [0, 1, 0] },
  { id: 'bottom', label: '仰视', title: 'VENTRAL', eye: [0, -1, 0] },
  { id: 'bow', label: '舰艏', title: 'BOW', eye: [-1, 0, 0] },
  { id: 'stern', label: '舰艉', title: 'STERN', eye: [1, 0, 0] },
] as const;

type Elevation = typeof elevations[number];
export type View = 'orbit' | Elevation['id'];

function usableHeight(width: number, height: number) {
  const margin = width <= 820 && height > 500 ? 120 : 66;
  return Math.max(height / 2, height - margin * 2);
}

// A single bounding sphere wastes most of the screen at the ends of this long hull.
// Fit the projected stations at the *home* distance so zoom and pan remain user-controlled.
export function orbitFraming(geometries: THREE.BufferGeometry[]) {
  const stations = new Map<number, THREE.Box3>();
  const p = new THREE.Vector3();
  for (const geometry of geometries) {
    const vertices = geometry.getAttribute('position');
    for (let i = 0; i < vertices.count; i++) {
      p.fromBufferAttribute(vertices, i);
      const key = Math.floor(p.x);
      let box = stations.get(key);
      if (!box) stations.set(key, box = new THREE.Box3());
      box.expandByPoint(p);
      p.z *= -1;
      box.expandByPoint(p);
    }
  }
  const outline: THREE.Vector3[] = [];
  for (const { min, max } of stations.values()) {
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) {
      outline.push(new THREE.Vector3(x, y, min.z), new THREE.Vector3(x, y, max.z));
    }
  }
  const inverse = new THREE.Quaternion();
  const bounds = new THREE.Box3();
  return (camera: THREE.PerspectiveCamera, distance: number, width: number, height: number) => {
    inverse.copy(camera.quaternion).invert();
    bounds.makeEmpty();
    for (const point of outline) {
      p.copy(point).applyQuaternion(inverse);
      bounds.expandByPoint(p.divideScalar(distance - p.z));
    }
    const { min, max } = bounds;
    const vertical = Math.min(0.75, usableHeight(width, height) / height);
    const slope = Math.max(0.13, (max.x - min.x) * height / (1.8 * width), (max.y - min.y) / (2 * vertical));
    const offset = height / (4 * slope);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(slope));
    camera.setViewOffset(width, height, (min.x + max.x) * offset, -(min.y + max.y) * offset, width, height);
  };
}

export function elevationCamera(view: Elevation, bounds: THREE.Box3) {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const [x, y, z] = view.eye;
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  camera.position.set(x, y, z).multiplyScalar(100).add(center);
  camera.up.set(0, y ? 0 : 1, -y);
  camera.lookAt(center);
  return {
    camera, center,
    fit(width: number, height: number, unitsPerPixel = Math.max(
      (x ? size.z : size.x) / (width * 0.9), (y ? size.z : size.y) / Math.min(height * 0.68, usableHeight(width, height)),
    )) {
      camera.right = width * unitsPerPixel / 2;
      camera.left = -camera.right;
      camera.top = height * unitsPerPixel / 2;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
    },
  };
}

export function renderSheet(
  renderer: THREE.WebGPURenderer, bounds: THREE.Box3, render: (camera: THREE.OrthographicCamera) => void,
) {
  const sheet = document.createElement('canvas');
  sheet.width = 2560;
  sheet.height = 1440;
  const ctx = sheet.getContext('2d')!;
  const size = bounds.getSize(new THREE.Vector3());
  const line = (x: number, y: number, u: number, v: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  };
  ctx.fillStyle = '#0c1620';
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = '#e9c791';
  ctx.font = '46px Georgia, serif';
  ctx.letterSpacing = '8px';
  ctx.fillText('CROWN OF ASH', 56, 85);
  ctx.font = '25px system-ui, sans-serif';
  ctx.letterSpacing = '3px';
  ctx.fillText('烬冕号   /   战列舰六视图', 634, 83);
  ctx.textAlign = 'right';
  ctx.font = '21px monospace';
  ctx.fillText('STC–14   /   HOLOLITH FORGE', 2500, 83);
  ctx.letterSpacing = '1px';
  ctx.fillStyle = '#c9d6df';
  ctx.fillText(`L ${(size.x / 10).toFixed(2)} km    B ${(size.z / 10).toFixed(2)} km    H ${(size.y / 10).toFixed(2)} km`, 2500, 1400);
  ctx.textAlign = 'left';
  ctx.fillText('1 km', 260, 1400);
  const width = 1180, height = 336;
  // One common scale for all six projections, including the much narrower ends.
  const scale = Math.min((width - 40) / size.x, (height - 20) / Math.max(size.y, size.z));
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 ? '#87755f' : '#f2cd96';
    ctx.fillRect(56 + i * 2 * scale, 1385, 2 * scale, 10);
  }
  ctx.strokeStyle = '#9b8260';
  line(47, 128, 2513, 128);
  line(47, 1343, 2513, 1343);
  const previous = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
  try {
    renderer.setDrawingBufferSize(width, height, 2);
    for (const [i, view] of elevations.entries()) {
      const x = 664 + i % 2 * 1232, y = 347 + Math.floor(i / 2) * 405;
      ctx.strokeStyle = '#192732';
      for (let j = -17; j <= 17; j++) line(x + j * scale * 2, y - 169, x + j * scale * 2, y + 169);
      for (let j = -4; j <= 4; j++) line(x - 593, y + j * scale * 2, x + 593, y + j * scale * 2);
      ctx.strokeStyle = '#425059';
      for (const sign of [-1, 1]) {
        line(x - 594, y + sign * 168, x - 574, y + sign * 168);
        line(x + 594, y + sign * 168, x + 574, y + sign * 168);
      }
      ctx.fillStyle = '#e9c791';
      ctx.font = '21px system-ui, sans-serif';
      ctx.fillText(`0${i + 1}   ${view.label}   /   ${view.title}`, x - 592, y - 178);
      const projection = elevationCamera(view, bounds);
      projection.fit(width, height, 1 / scale);
      render(projection.camera);
      ctx.drawImage(renderer.domElement, x - width / 2, y - height / 2, width, height);
    }
    return sheet.toDataURL('image/png');
  } finally {
    renderer.setDrawingBufferSize(previous.x, previous.y, ratio);
  }
}
