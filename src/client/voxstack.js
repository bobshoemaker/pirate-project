/**
 * Voxels built in the browser, made into sprite stacks like the ones in
 * assets/: the landing boats (rowboat.js) and the people in a fight (men.js),
 * which change too much from one to the next to be baked ahead of time.
 */

/**
 * Lay a block of voxels out as the renderer wants a stack: its slices ground
 * slice first, `cols` to a row, and their normals, from the occupancy blurred
 * and its gradient taken, as tools/build_assets.py does.
 * a: RGBA bytes, W across by L along by H up, x fastest, then y, then z;
 * meta: { file, res (voxels to an art px) } and anything else the stack is to carry.
 * Returns { image, normals (canvases), meta }.
 */
export function packStack(a, W, L, H, meta) {
  const P = 4, PW = W + 2 * P, PL = L + 2 * P, PH = H + 2 * P;
  let o = new Float32Array(PW * PL * PH);
  const at = (x, y, z) => (z * PL + y) * PW + x;
  for (let z = 0; z < H; z++) for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    if (a[((z * L + y) * W + x) * 4 + 3]) o[at(x + P, y + P, z + P)] = 1;
  }
  // whatever stands on the ground continues into it
  for (let z = 0; z < P; z++) for (let i = 0; i < PW * PL; i++) o[z * PW * PL + i] = o[P * PW * PL + i];
  const K = [1, 2, 3, 2, 1];
  const strides = [1, PW, PW * PL], sizes = [PW, PL, PH];
  for (let axis = 0; axis < 3; axis++) {
    const n = new Float32Array(o.length), st = strides[axis], size = sizes[axis];
    for (let z = 0; z < PH; z++) for (let y = 0; y < PL; y++) for (let x = 0; x < PW; x++) {
      const i = at(x, y, z), c = [x, y, z][axis];
      let s = 0;
      for (let k = -2; k <= 2; k++) if (c + k >= 0 && c + k < size) s += o[i + k * st] * K[k + 2];
      n[i] = s / 9;
    }
    o = n;
  }
  const g = (i, axis, c) => {
    const st = strides[axis], size = sizes[axis];
    if (c === 0) return o[i + st] - o[i];
    if (c === size - 1) return o[i] - o[i - st];
    return (o[i + st] - o[i - st]) / 2;
  };

  const cols = H, cw = W * cols, ch = L;
  const img = new ImageData(cw, ch), nrm = new ImageData(cw, ch);
  for (let z = 0; z < H; z++) for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    const s = ((z * L + y) * W + x) * 4, d = (y * cw + z * W + x) * 4;
    if (!a[s + 3]) { nrm.data.set([128, 128, 255, 255], d); continue; }
    img.data.set(a.subarray(s, s + 4), d);
    const i = at(x + P, y + P, z + P);
    let nx = -g(i, 0, x + P), ny = -g(i, 1, y + P), nz = -g(i, 2, z + P);
    const ln = Math.hypot(nx, ny, nz);
    if (ln > 1e-4) { nx /= ln; ny /= ln; nz /= ln; } else { nx = 0; ny = 0; nz = 1; }
    nrm.data.set([Math.round((nx * 0.5 + 0.5) * 255), Math.round((ny * 0.5 + 0.5) * 255), Math.round((nz * 0.5 + 0.5) * 255), 255], d);
  }
  const canvas = (data) => {
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    c.getContext('2d').putImageData(data, 0, 0);
    return c;
  };
  return { image: canvas(img), normals: canvas(nrm), meta: { ...meta, w: W, h: L, count: H, cols } };
}
