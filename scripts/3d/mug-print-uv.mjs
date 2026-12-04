// Prepares a mug .glb for the 3D preview: splits it into body (outer wall, wrap UV), body_plain,
// handle and interior, and stores the 210x95 mm print area in the body node extras.
// Needs @gltf-transform/core, @gltf-transform/extensions and meshoptimizer (not app deps):
//   npm i --no-save @gltf-transform/core @gltf-transform/extensions meshoptimizer
//   node scripts/3d/mug-print-uv.mjs tripo_mug.glb public/models/mug.glb
// Input: Y-up mug, base on y=0, handle along the z axis, as Tripo exports it.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [, , inPath, outPath] = process.argv;
const src = await io.read(inPath);
const prim = src.getRoot().listMeshes()[0].listPrimitives()[0];
const P = prim.getAttribute('POSITION'),
  N = prim.getAttribute('NORMAL'),
  I = prim.getIndices();
const nv = P.getCount(),
  nt = I.getCount() / 3;
const pos = new Float32Array(nv * 3),
  nor = new Float32Array(nv * 3);
for (let i = 0, a = [], b = []; i < nv; i++) {
  P.getElement(i, a);
  N.getElement(i, b);
  pos.set(a, i * 3);
  nor.set(b, i * 3);
}
const idx = Array.from({ length: nt * 3 }, (_, i) => I.getScalar(i));

// Axis: handle sits on the z side with more far vertices.
let xmin = 1e9,
  xmax = -1e9,
  zmin = 1e9,
  zmax = -1e9,
  ymax = 0;
for (let i = 0; i < nv; i++) {
  const x = pos[i * 3],
    y = pos[i * 3 + 1],
    z = pos[i * 3 + 2];
  xmin = Math.min(xmin, x);
  xmax = Math.max(xmax, x);
  zmin = Math.min(zmin, z);
  zmax = Math.max(zmax, z);
  ymax = Math.max(ymax, y);
}
const ymaxAll = ymax;
let R = (xmax - xmin) / 2,
  cx = (xmax + xmin) / 2;
let pz = 0,
  mz = 0;
for (let i = 0; i < nv; i++) {
  const z = pos[i * 3 + 2];
  if (z > zmax - 0.15) pz++;
  if (z < zmin + 0.15) mz++;
}
const handleSign = pz < mz ? 1 : -1; // fewer verts near an extreme -> that is the thin handle tip
let cz = handleSign > 0 ? zmin + R : zmax - R;
// Refine the axis with a least-squares circle fit (Kasa) of the outer wall at mid height,
// skipping the handle side; repeat as the estimate improves.
for (let it = 0; it < 4; it++) {
  let Sx = 0,
    Sz = 0,
    Sxx = 0,
    Szz = 0,
    Sxz = 0,
    Sxr = 0,
    Szr = 0,
    Sr = 0,
    k = 0;
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3],
      y = pos[i * 3 + 1],
      z = pos[i * 3 + 2];
    if (y < ymaxAll * 0.25 || y > ymaxAll * 0.75) continue;
    const dx = x - cx,
      dz = z - cz,
      r = Math.hypot(dx, dz) || 1;
    if ((nor[i * 3] * dx + nor[i * 3 + 2] * dz) / r < 0.8 || r < R * 0.7 || r > R * 1.15) continue;
    if ((dz * -handleSign) / r < -0.5) continue; // within ~60 deg of the handle
    const rr = x * x + z * z;
    Sx += x;
    Sz += z;
    Sxx += x * x;
    Szz += z * z;
    Sxz += x * z;
    Sxr += x * rr;
    Szr += z * rr;
    Sr += rr;
    k++;
  }
  // Solve [Sxx Sxz Sx; Sxz Szz Sz; Sx Sz k] [a b c] = [Sxr Szr Sr]; centre = (a/2, b/2)
  const M = [
    [Sxx, Sxz, Sx, Sxr],
    [Sxz, Szz, Sz, Szr],
    [Sx, Sz, k, Sr],
  ];
  for (let c = 0; c < 3; c++) {
    const p = M[c][c];
    for (let j = c; j < 4; j++) M[c][j] /= p;
    for (let r2 = 0; r2 < 3; r2++)
      if (r2 !== c) {
        const f = M[r2][c];
        for (let j = c; j < 4; j++) M[r2][j] -= f * M[c][j];
      }
  }
  const a = M[0][3],
    b = M[1][3],
    c0 = M[2][3];
  cx = a / 2;
  cz = b / 2;
  R = Math.sqrt(c0 + cx * cx + cz * cz);
  console.log('fit', it, k, { cx, cz, R });
}
// Angle 0 = front (opposite handle); measured in the xz plane.
const frontX = 0,
  frontZ = -handleSign;
const ang = (x, z) => {
  const dx = x - cx,
    dz = z - cz;
  return Math.atan2(dx * frontZ - dz * frontX, dx * frontX + dz * frontZ);
};

// Straight outer wall extent: outer-facing verts at radius ~R.
let wallTop = 0,
  wallBot = 1e9;
for (let i = 0; i < nv; i++) {
  const x = pos[i * 3] - cx,
    y = pos[i * 3 + 1],
    z = pos[i * 3 + 2] - cz,
    r = Math.hypot(x, z);
  const dot = (nor[i * 3] * x + nor[i * 3 + 2] * z) / (r || 1);
  if (
    r > R * 0.97 &&
    dot > 0.97 &&
    Math.abs(nor[i * 3 + 1]) < 0.15 &&
    Math.abs(ang(pos[i * 3], pos[i * 3 + 2])) < 2
  ) {
    wallTop = Math.max(wallTop, y);
    wallBot = Math.min(wallBot, y);
  }
}
// Print band: 210 x 95 mm. Band height = 96% of straight wall; arc from the same mm scale.
const bandH = (wallTop - wallBot) * 0.96,
  bandMid = (wallTop + wallBot) / 2;
const mm = bandH / 95,
  bandArc = 210 * mm,
  span = bandArc / R; // radians
console.log({
  R,
  cx,
  cz,
  handleSign,
  height: ymax,
  wallTop,
  wallBot,
  bandH,
  spanDeg: (span * 180) / Math.PI,
  mugDiameterMm: (2 * R) / mm,
  mugHeightMm: ymax / mm,
});

const dbg = [];
const groups = { body: [], body_plain: [], handle: [], interior: [] };
for (let t = 0; t < nt; t++) {
  const [a, b, c] = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
  const v = (k) => [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]];
  const A = v(a),
    B = v(b),
    C = v(c);
  const cxx = (A[0] + B[0] + C[0]) / 3,
    cy = (A[1] + B[1] + C[1]) / 3,
    czz = (A[2] + B[2] + C[2]) / 3;
  const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
    e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
  let n = [
    e1[1] * e2[2] - e1[2] * e2[1],
    e1[2] * e2[0] - e1[0] * e2[2],
    e1[0] * e2[1] - e1[1] * e2[0],
  ];
  const nl = Math.hypot(...n) || 1;
  n = n.map((q) => q / nl);
  const dx = cxx - cx,
    dz = czz - cz,
    r = Math.hypot(dx, dz) || 1;
  const radial = (n[0] * dx + n[2] * dz) / r,
    th = ang(cxx, czz);
  const nearHandle = Math.abs(Math.abs(th) - Math.PI) < 0.9;
  let g;
  if (r > R * 1.03 && nearHandle) g = 'handle';
  else if (
    (r < R * 0.97 && (radial < -0.3 || (n[1] > 0.6 && cy > 0.03))) ||
    (cy > ymax * 0.9 && radial <= 0.05 && n[1] > -0.2)
  )
    g = 'interior';
  else if (r > R * 0.9 && (radial > 0 || (n[1] < 0.7 && cy > 0.02 && cy < ymax * 0.97))) g = 'body';
  else g = 'body_plain';
  if (process.env.DBG && g === 'body_plain' && cy > 0.1 && cy < 0.85)
    dbg.push([(th * 180) / Math.PI, cy, r / R, radial, n[1]].map((q) => +q.toFixed(2)));
  groups[g].push(t);
}
for (const k in groups) console.log(k, groups[k].length);
if (process.env.DBG) {
  console.log('plain mid-wall', dbg.length);
  dbg.sort((a, b) => a[0] - b[0]);
  for (let i = 0; i < dbg.length; i += Math.max(1, Math.floor(dbg.length / 40)))
    console.log(dbg[i].join(' '));
}

// Output: model scaled so the web's scale 8 gives the procedural mug's 3.0 height, base at -0.2,
// axis at the origin, handle towards +x (like the procedural mug).
const S = 0.375 / ymax;
const rotate = (x, z) => {
  // front (angle 0) -> -x, handle -> +x
  const dx = x - cx,
    dz = z - cz; // local frame: f = front dir, s = side dir
  const f = dx * frontX + dz * frontZ,
    s = dx * frontZ - dz * frontX;
  return [-f, s];
};
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('mug');
const mat = doc
  .createMaterial('ceramic')
  .setBaseColorFactor([1, 1, 1, 1])
  .setRoughnessFactor(0.15)
  .setMetallicFactor(0);
for (const [name, tris] of Object.entries(groups)) {
  if (!tris.length) continue;
  const map = new Map(),
    P2 = [],
    N2 = [],
    UV = [],
    IX = [];
  const uOf = (vi) => 0.5 + ang(pos[vi * 3], pos[vi * 3 + 2]) / (2 * Math.PI);
  for (const t of tris) {
    const us = [0, 1, 2].map((k) => uOf(idx[t * 3 + k]));
    const wrap = name === 'body' && Math.max(...us) - Math.min(...us) > 0.5;
    for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k],
        key = wrap && us[k] < 0.5 ? vi + nv : vi;
      let o = map.get(key);
      if (o === undefined) {
        o = map.size;
        map.set(key, o);
        const x = pos[vi * 3],
          y = pos[vi * 3 + 1],
          z = pos[vi * 3 + 2];
        const [rx, rz] = rotate(x, z),
          [nx, nz] = rotate(nor[vi * 3] + cx, nor[vi * 3 + 2] + cz);
        P2.push(rx * S, y * S - 0.2, rz * S);
        N2.push(nx, nor[vi * 3 + 1], nz);
        if (name === 'body') UV.push(us[k] + (key >= nv ? 1 : 0), (ymax - y) / ymax);
      }
      IX.push(o);
    }
  }
  const p = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute(
      'POSITION',
      doc.createAccessor().setType('VEC3').setArray(new Float32Array(P2)).setBuffer(buf)
    )
    .setAttribute(
      'NORMAL',
      doc.createAccessor().setType('VEC3').setArray(new Float32Array(N2)).setBuffer(buf)
    )
    .setIndices(
      doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(IX)).setBuffer(buf)
    );
  if (UV.length)
    p.setAttribute(
      'TEXCOORD_0',
      doc.createAccessor().setType('VEC2').setArray(new Float32Array(UV)).setBuffer(buf)
    );
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p));
  if (name === 'body') {
    // Where the 210x95 mm print area sits in the body's UV space (u around, v down from the rim),
    // plus the size of the whole UV space in mm so the web can build the wrap texture.
    const circMm = (2 * Math.PI * R) / mm,
      heightMm = ymax / mm;
    const band = {
      u0: 0.5 - 105 / circMm,
      u1: 0.5 + 105 / circMm,
      v0: (ymax - (bandMid + bandH / 2)) / ymax,
      v1: (ymax - (bandMid - bandH / 2)) / ymax,
    };
    node.setExtras({
      printArea: { widthMm: 210, heightMm: 95, uvWidthMm: circMm, uvHeightMm: heightMm, ...band },
    });
    console.log('printArea', node.getExtras());
  }
  scene.addChild(node);
}
await new NodeIO().write(outPath, doc);
console.log('wrote', outPath);
