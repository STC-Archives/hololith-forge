import * as THREE from 'three/webgpu';

// Project the pointer onto the plane through the centre of the simulation.
export function bindPointerField(
  canvas: HTMLCanvasElement, camera: THREE.Camera, signal: AbortSignal,
  apply: (position: THREE.Vector3, active: boolean) => void, y = 0,
) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const centre = new THREE.Vector3(0, y, 0);
  const normal = new THREE.Vector3(), hit = new THREE.Vector3();
  canvas.addEventListener('pointermove', event => {
    ndc.set(2 * event.clientX / window.innerWidth - 1, 1 - 2 * event.clientY / window.innerHeight);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(normal), centre);
    raycaster.setFromCamera(ndc, camera);
    if (raycaster.ray.intersectPlane(plane, hit)) apply(hit, true);
  }, { signal });
  const clear = () => apply(hit, false);
  canvas.addEventListener('pointerleave', clear, { signal });
  canvas.addEventListener('pointercancel', clear, { signal });
  canvas.addEventListener('pointerup', event => { if (event.pointerType === 'touch') clear(); }, { signal });
}
