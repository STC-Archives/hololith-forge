import * as THREE from 'three/webgpu';

type Point = [number, number, number];
const halfFace = Math.PI / 8;

// Bake the small faces into just two batches. Only the windows need a separate
// tint at night. Per-facet wash keeps the structure legible without scene lights.
function makeBatch() {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  function quad(tint: number, light: number, a: Point, b: Point, c: Point, d: Point) {
    const start = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    color.setHex(tint).multiplyScalar(light);
    for (let i = 0; i < 4; i++) colors.push(color.r, color.g, color.b);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }

  function mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide,
    }));
  }

  return { quad, mesh };
}

/** 五层八角楼阁式塔。塔基在 y=0，刹尖在 y=10，正面朝 +Z。 */
export function createPagoda() {
  const group = new THREE.Group();
  const body = makeBatch();
  const windows = makeBatch();
  const wood = 0x472f27;
  const ink = 0x19232a;
  const bronze = 0xa17a47;
  const plaster = 0xe3d5b3;

  // Stack a turned profile at any offset, e.g. a column, bell or the finial.
  function ring(r0: number, y0: number, r1: number, y1: number, color: number,
    [x, y, z]: Point = [0, 0, 0], sides = 8) {
    const point = (i: number, r: number, h: number): Point => {
      const a = (i - 0.5) * Math.PI * 2 / sides;
      return [x + Math.sin(a) * r, y + h, z + Math.cos(a) * r];
    };
    for (let i = 0; i < sides; i++) {
      const light = 0.76 + 0.24 * Math.cos(i * Math.PI * 2 / sides - 0.9);
      body.quad(color, light, point(i, r0, y0), point(i + 1, r0, y0),
        point(i + 1, r1, y1), point(i, r1, y1));
    }
  }

  // Stepped octagonal stone plinth.
  ring(1.84, 0, 1.84, 0.14, 0x645e55);
  ring(1.84, 0.14, 1.69, 0.2, 0xaeaa95);
  ring(1.69, 0.2, 1.64, 0.4, 0x807f72);
  ring(1.64, 0.4, 1.7, 0.4, 0x807f72);
  ring(1.7, 0.4, 1.7, 0.49, 0xbcb59f);
  ring(1.7, 0.49, 0.98, 0.49, 0x92907e);

  for (let storey = 0; storey < 5; storey++) {
    const top = storey === 4;
    const scale = 1 - storey * 0.075;
    const span = 2.1 * scale;
    const wall = 1.02 * scale;
    const balcony = 1.52 * scale;
    const eave = 1.8 + 1.5 * storey;
    const floor = storey === 0 ? 0.49 : eave - 1.04;
    const crown = top ? 0.12 : wall * 0.9;
    const rise = top ? 1.08 : 0.48;

    if (storey > 0) {
      ring(wall, floor - 0.22, balcony, floor - 0.13, wood);
      ring(balcony, floor - 0.13, balcony, floor, ink);
      ring(balcony, floor, wall, floor, wood);
      ring(balcony, floor + 0.08, balcony, floor + 0.11, wood);
      ring(balcony, floor + 0.26, balcony, floor + 0.31, wood);
    }

    ring(wall, floor, wall, eave, plaster);
    ring(wall * 1.02, floor, wall * 1.02, floor + 0.09, wood);
    ring(wall * 1.28, eave - 0.14, wall * 1.28, eave + 0.08, wood);

    for (let side = 0; side < 8; side++) {
      const angle = side * halfFace * 2;
      const light = 0.77 + 0.23 * Math.cos(angle - 0.85);
      // Radius is measured to a corner. s runs from -1 to +1 along a face.
      function face(radius: number, h: number, s: number): Point {
        const x = radius * s * Math.sin(halfFace);
        const z = radius * Math.cos(halfFace);
        return [x * Math.cos(angle) + z * Math.sin(angle), h,
          z * Math.cos(angle) - x * Math.sin(angle)];
      }

      const post = face(wall * 1.27, floor, -1);
      const height = eave - floor;
      ring(0.051, 0, 0.045, height - 0.14, wood, post, 6);
      ring(0.07, height - 0.21, 0.15, height - 0.08, wood, post, 4);
      if (storey > 0) {
        for (const s of [-1, -0.33, 0.33]) {
          ring(0.021, 0, 0.021, 0.35, wood, face(balcony, floor, s), 4);
        }
      }

      // Recessed lattice windows and tall doors on the ground floor.
      const sill = floor + (storey === 0 ? 0.03 : 0.19);
      const lintel = eave - 0.22;
      const pane = (batch: ReturnType<typeof makeBatch>, r: number,
        x0: number, x1: number, y0: number, y1: number, color: number, intensity: number) =>
        batch.quad(color, intensity, face(r, y0, x0), face(r, y0, x1),
          face(r, y1, x1), face(r, y1, x0));
      pane(body, wall + 0.008, -0.57, 0.57, sill, lintel, wood, light);
      const lamp = (side + 2 * storey) % 5 === 0 ? 0.25 : 1;
      for (const x of [-0.46, 0.05]) {
        pane(windows, wall + 0.016, x, x + 0.41, sill + 0.06, lintel - 0.07, 0xffffff, lamp);
      }
      pane(body, wall + 0.022, -0.55, 0.55, lintel - 0.2, lintel - 0.16, wood, light);

      // A concave radial roof profile and independent corner lift form the
      // flying eaves. Alternating crests run down the slope with the tiles.
      function roof(u: number, s: number, offset = 0) {
        const h = rise * (1 - u) ** 2.1 + 0.3 * scale * u ** 2.6 * s ** 4;
        return face(crown + (span - crown) * u, eave + h + offset, s);
      }
      const columns = 16;
      const rows = top ? 8 : 5;
      const tile = (i: number, j: number) =>
        roof(j / rows, 2 * i / columns - 1, i % 2 ? 0 : 0.018);
      for (let i = 0; i < columns; i++) {
        for (let j = 0; j < rows; j++) {
          const tone = (i === 0 || i === columns - 1) ? 0x535955 : 0x2d3a40;
          body.quad(tone, light * (i % 2 ? 0.68 : 1), tile(i, j), tile(i + 1, j),
            tile(i + 1, j + 1), tile(i, j + 1));
        }
        const a = 2 * i / columns - 1;
        const b = 2 * (i + 1) / columns - 1;
        body.quad(ink, light, tile(i, rows), tile(i + 1, rows),
          roof(1, b, -0.084), roof(1, a, -0.084));
        body.quad(wood, light * 0.4, roof(1, a, -0.084), roof(1, b, -0.084),
          face(wall, eave - 0.03, b), face(wall, eave - 0.03, a));
      }

      const corner = roof(1, -1);
      ring(0.045, -0.025, 0.007, 0.135, ink, corner, 5);
      ring(0.012, -0.06, 0.012, -0.2, ink, corner, 4);
      ring(0.026, -0.2, 0.065, -0.29, bronze, corner, 6);
      ring(0.015, -0.29, 0.015, -0.34, ink, corner, 4);
    }
  }

  // Lotus seat, stacked bronze rings and the tip of the spire.
  ring(0.19, 8.8, 0.1, 9.06, ink);
  ring(0.067, 9, 0.008, 10, ink);
  for (let i = 0; i < 5; i++) {
    const y = 9.06 + 0.109 * i;
    const r = 0.15 - 0.017 * i;
    ring(r, y, 0.041, y + 0.075, bronze);
  }
  ring(0.082, 9.68, 0.018, 9.81, bronze);

  const shell = body.mesh();
  const glass = windows.mesh();
  group.add(shell, glass);

  function update(night: boolean) {
    shell.material.color.setHex(night ? 0x6f89a6 : 0xffffff);
    glass.material.color.setHex(night ? 0xffba62 : 0x80502b);
  }
  update(false);

  return {
    group,
    update,
    dispose() {
      for (const mesh of [shell, glass]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
