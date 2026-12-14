import { STACK_VS, STACK_FS, DISC_VS, DISC_FS, PUFF_FS, BOX_VS, BOX_FS, SPRAY_VS, SPRAY_FS, CRITTER_VS, CRITTER_FS, FULL_VS, WATER_FS, WATER_FIELD_FS, WATER_FIELD_MAIN_FS, COMPOSITE_FS, MIST_FS, OUTLINE_FS, SMOKE_OVER_FS, LAND_FS, TERRAIN_FS, LAND_BLIT_FS } from './shaders.js';
import { WIND_BASE } from './sim/ship.js';
import { lookUniforms } from './client/fitlook.js';

// The water is laid out along the prevailing trade wind, not the wind of the
// moment: a pattern turned with the wandering wind turns about the map's
// origin, and tens of thousands of px out that sweeps it across the screen.
const SWELL = { x: Math.cos(WIND_BASE), y: Math.sin(WIND_BASE) };
// how fast the sea's own motion runs against the clock: below 1 it rolls more lazily
const WATER_PACE = 0.6;
const FIELD_DENSITY = 1;     // the wave field's texels per art px (src/shaders.js WATER_FIELD_FS)
const FIELD_MARGIN = 6;      // art px the wave field reaches past each edge of the view: the screen shakes up to about 5

export const SQUASH = 0.75;   // camera pitch: ground y is squashed by this
export const SPACING = 1.0;   // art pixels of lift per slice
const SHADOW_LEN = 0.62;      // art pixels of shadow per slice of height
const WHITECAP_RUN = 14;      // art px a second the wind's whitecaps run before it
// a cay's shallows: its footprint drawn again and again, each a little smaller and a little shallower, from 2.35
// times its size in to 1.085, for the water to read as a depth. Fine enough steps that they melt into one gradient
// (a dozen showed as bands round a big cay).
const SHALLOW_RINGS = Array.from({ length: 40 }, (_, i) => [2.35 - i * (1.265 / 39), (i + 1) / 40]);

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error('Shader failed to compile: ' + gl.getShaderInfoLog(s));
  }
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error('Program failed to link: ' + gl.getProgramInfoLog(p));
  }
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

/** A growable list of discs (screen centre, radii, colour) drawn in one call. */
export class DiscBatch {
  constructor(cap = 2048) {
    this.data = new Float32Array(cap * 8);
    this.count = 0;
  }
  clear() { this.count = 0; }
  add(x, y, rx, ry, r, g, b, a) {
    if ((this.count + 1) * 8 > this.data.length) {
      const d = new Float32Array(this.data.length * 2);
      d.set(this.data);
      this.data = d;
    }
    const i = this.count++ * 8, d = this.data;
    d[i] = x; d[i + 1] = y; d[i + 2] = rx; d[i + 3] = ry;
    d[i + 4] = r; d[i + 5] = g; d[i + 6] = b; d[i + 7] = a;
  }
}

/**
 * A growable list of boxes (debris) drawn in one call: screen x, y (art px),
 * world height, nearness to the camera; half sizes and a seed; the rotation by
 * rows (world = R * local); colour and whether the sea cuts it off.
 */
export const BOX_FLOATS = 21;
export class BoxBatch {
  constructor(cap = 256) {
    this.data = new Float32Array(cap * BOX_FLOATS);
    this.count = 0;
  }
  clear() { this.count = 0; }
  add(sx, sy, z, near, hx, hy, hz, seed, R, r, g, b, clip) {
    if ((this.count + 1) * BOX_FLOATS > this.data.length) {
      const d = new Float32Array(this.data.length * 2);
      d.set(this.data);
      this.data = d;
    }
    const d = this.data;
    let i = this.count++ * BOX_FLOATS;
    d[i++] = sx; d[i++] = sy; d[i++] = z; d[i++] = near;
    d[i++] = hx; d[i++] = hy; d[i++] = hz; d[i++] = seed;
    for (let k = 0; k < 9; k++) d[i++] = R[k];
    d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = clip ? 1 : 0;
  }
}

/**
 * A growable list of water in the air: head x, y, streak dx, dy (art px); radius, opacity, kind (0 drop, 1 mist), seed.
 * A billow of smoke (kind 2) goes in it too: its middle x, y, how dirty it is (0..1), nothing; radius, how thick it is
 * (3 solid .. 0 gone), 2, seed.
 */
export class SprayBatch {
  constructor(cap = 512) { this.data = new Float32Array(cap * 8); this.count = 0; }
  clear() { this.count = 0; }
  add(x, y, sx, sy, r, op, kind, seed) {
    if ((this.count + 1) * 8 > this.data.length) { const d = new Float32Array(this.data.length * 2); d.set(this.data); this.data = d; }
    const i = this.count++ * 8, d = this.data;
    d[i] = x; d[i + 1] = y; d[i + 2] = sx; d[i + 3] = sy; d[i + 4] = r; d[i + 5] = op; d[i + 6] = kind; d[i + 7] = seed;
  }
}

export class Renderer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser does not support WebGL2.');
    this.gl = gl;
    this.canvas = canvas;
    this.stack = program(gl, STACK_VS, STACK_FS);
    this.disc = program(gl, DISC_VS, DISC_FS);
    this.box = program(gl, BOX_VS, BOX_FS);
    this.spray = program(gl, SPRAY_VS, SPRAY_FS);
    this.critter = program(gl, CRITTER_VS, CRITTER_FS);
    this.critterTex = null;     // the sheet the sea life is painted on (src/client/sealife.js), made when first needed
    this.water = program(gl, FULL_VS, WATER_FS);
    // The wave field: where float targets can be drawn into, the swell is worked out once per texel of a
    // small texture (a texel or two per art px) and the water reads it, instead of once per screen pixel
    this.field = null;
    this.fieldProg = null;
    if (gl.getExtension('EXT_color_buffer_float')) {
      try {
        this.fieldProg = program(gl, FULL_VS, WATER_FIELD_FS);
        this.waterField = program(gl, FULL_VS, WATER_FIELD_MAIN_FS);
      } catch (e) { console.warn('No wave field, the water is worked out per pixel:', e.message); this.fieldProg = null; }
    }
    this.composite = program(gl, FULL_VS, COMPOSITE_FS);
    this.outlineProg = program(gl, FULL_VS, OUTLINE_FS);
    this.mistProg = program(gl, FULL_VS, MIST_FS);
    this.smokeOver = program(gl, FULL_VS, SMOKE_OVER_FS);
    this.puff = program(gl, DISC_VS, PUFF_FS);
    // how far we see each way before the land hides the sea (src/sim/sight.js sightRays): one row, art px
    this.sightTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sightTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([1e4]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._sightRays = null;
    this.landProg = program(gl, FULL_VS, LAND_FS);
    this.terrainProg = program(gl, FULL_VS, TERRAIN_FS);
    this.landBlit = program(gl, FULL_VS, LAND_BLIT_FS);
    this.terr = null;          // the terrain map around the camera (see _terrain)
    this.chart = null;

    const quad = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    this.quadVao = gl.createVertexArray();
    gl.bindVertexArray(this.quadVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.discVao = gl.createVertexArray();
    gl.bindVertexArray(this.discVao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.discBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.discBuf);
    const layout = [[1, 2, 0], [2, 2, 8], [3, 4, 16]];
    for (const [loc, size, off] of layout) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 32, off);
      gl.vertexAttribDivisor(loc, 1);
    }
    // debris boxes: the same unit quad, with each box's numbers per instance
    this.boxVao = gl.createVertexArray();
    gl.bindVertexArray(this.boxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.boxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxBuf);
    for (const [loc, size, off] of [[1, 4, 0], [2, 4, 4], [3, 3, 8], [4, 3, 11], [5, 3, 14], [6, 4, 17]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, BOX_FLOATS * 4, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }
    // water in the air
    this.sprayVao = gl.createVertexArray();
    gl.bindVertexArray(this.sprayVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.sprayBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayBuf);
    for (const [loc, off] of [[1, 0], [2, 4]]) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, off * 4);
      gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);

    this.scale = 4;
    this.w = 0;
    this.h = 0;
    this.mid = [0, 0];          // the middle of the canvas in art px, where the camera looks (see resize)
    this.targets = null;
    gl.disable(gl.DEPTH_TEST);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /**
   * The chart's distance field as a texture: bytes from Chart.bytes(), w x h
   * cells of `cell` art px. Sampled with linear filtering, so the coast is smooth.
   */
  setChart(bytes, w, h, cell, opts = {}) {
    this.chart = this.makeChart(bytes, w, h, cell, opts);
    return this.chart;
  }

  /**
   * A chart object without making it the current one, to swap in later
   * (renderer.chart = ...). opts.origin: where its corner lies in the world;
   * opts.rough: how much the shader roughens its coast (1 for the Caribbean).
   */
  makeChart(bytes, w, h, cell, opts = {}) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // opts.clime: the land's climate [lush, palms, cliffs] and opts.sea the sea's tint (src/sim/maps.js); the Caribbean's by default
    // opts.sites: a voyage's forts and villages, [x, y, radius, what] each (48 at most: its hamlets too), kept clear of rivers and
    // woods. what: 0 only that; else what it is (1 a fortification, 2 a village, 3 a town) plus, as a fraction, which way the
    // sea lies from it as a share of a turn, for its yard or its streets (siteGround in src/shaders.js)
    const sites = new Float32Array(48 * 4);
    (opts.sites || []).slice(0, 48).forEach(([x, y, r, what = 0], i) => sites.set([x, y, r, what], i * 4));
    return { tex, w, h, cell, origin: opts.origin || [0, 0], rough: opts.rough ?? 1, terrain: !!opts.terrain, clime: opts.clime || [0, 1, 0], sea: opts.sea || [1, 1, 1],
      sites, siteCount: Math.min(48, opts.sites?.length || 0) };
  }

  /** Draw the land (mode 0) or its shallows (mode 1) as a full-screen pass. */
  /**
   * The terrain map: heights, ground and canopy for every art px around the
   * camera, painted by TERRAIN_FS. Two of them: while the camera stays well
   * inside one, the other is painted a slice per frame around where it has
   * got to, then they swap, so moving about never stalls a frame.
   */
  _terrain(scene) {
    const chart = this.chart;
    if (!chart?.terrain) return null;
    const gl = this.gl, { cam } = scene;
    const radius = Math.hypot(this.w / 2, this.h / 2 / SQUASH) + 90;
    // The land is drawn at the ships' double density (two texels per art px),
    // if a map of at most 4096 texels still reaches well past the screen; else at art density.
    const size = (D) => { let N = 1024; while (N < D * (2 * radius + 700) && N < 4096) N *= 2; return N; };
    let D = scene.landDouble !== false ? 2 : 1, N = size(D);
    if (D === 2 && N / 2 < 2 * radius + 300) { D = 1; N = size(1); }
    const span = N / D;            // art px of the world the map covers
    let T = this.terr;
    if (!T || T.N !== N || T.D !== D || T.chart !== chart) {
      if (T) for (const m of T.maps) { gl.deleteTexture(m.tex); gl.deleteFramebuffer(m.fbo); }
      const maps = [0, 1].map(() => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, N, N);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        return { tex, fbo, origin: null };
      });
      T = this.terr = { N, D, chart, maps, front: 0, next: null, row: 0, flats: '' };
    }
    const flats = (scene.flats || []).slice(0, 8);
    const key = JSON.stringify(flats);
    if (key !== T.flats) this._coveFields(scene);
    const front = T.maps[T.front], back = T.maps[1 - T.front];
    const corner = () => [Math.round(cam.x - span / 2), Math.round(cam.y - span / 2)];
    const inside = (m, margin) => m.origin && cam.x - m.origin[0] > margin && cam.y - m.origin[1] > margin
      && m.origin[0] + span - cam.x > margin && m.origin[1] + span - cam.y > margin;
    if (!inside(front, radius + 8) || key !== T.flats) {
      // nothing usable (the start, a long jump, a cove built or lost): paint it all now
      front.origin = corner();
      T.flats = key;
      T.next = null;
      this._paintTerrain(front, 0, N, flats);
    } else if (!T.next && !inside(front, span / 2 - span / 8)) {
      T.next = corner();        // drifting off-centre: start on the next one
      T.row = 0;
    }
    if (T.next) {
      const rows = N / (D === 2 ? 64 : 32);     // half a second to a second of frames to paint the next one
      back.origin = T.next;
      this._paintTerrain(back, T.row, rows, flats);
      T.row += rows;
      if (T.row >= N) { T.front = 1 - T.front; T.next = null; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return T.maps[T.front];
  }

  _paintTerrain(m, y0, rows, flats) {
    const gl = this.gl, u = this.terrainProg.u, N = this.terr.N, c = this.chart;
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
    gl.viewport(0, 0, N, N);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, y0, N, rows);
    gl.disable(gl.BLEND);
    gl.useProgram(this.terrainProg.p);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, c.tex);
    gl.uniform1i(u.uChart, 0);
    gl.uniform2f(u.uChartSize, c.w, c.h);
    gl.uniform1f(u.uCell, c.cell);
    gl.uniform2f(u.uOrigin, c.origin[0], c.origin[1]);
    gl.uniform1f(u.uRough, c.rough);
    gl.uniform2f(u.uMapOrigin, m.origin[0], m.origin[1]);
    gl.uniform1f(u.uDen, this.terr.D);
    gl.uniform3fv(u.uClime, c.clime || [0, 1, 0]);
    this._setFlats(u, flats);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
  }

  /**
   * The coves' marks (their coasts, and how cleared their ground is), one under
   * another in one texture, for the land shaders: scene.coveFields[i] (or null, not worked out yet) goes with
   * scene.flats[i]; scene.coveBox is the box each covers [x0, y0, w, h].
   */
  _coveFields(scene) {
    const gl = this.gl, box = scene.coveBox, fields = scene.coveFields || [];
    this._miniOn = 0;
    if (!box) return;
    const [, , w, h] = box;
    if (!this._miniTex || this._miniTex.w !== w || this._miniTex.h !== h) {
      if (this._miniTex) gl.deleteTexture(this._miniTex.tex);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, w, h * 8);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this._miniTex = { tex, w, h };
    }
    gl.bindTexture(gl.TEXTURE_2D, this._miniTex.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    fields.slice(0, 8).forEach((f, i) => {
      if (!f) return;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i * h, w, h, gl.RG, gl.UNSIGNED_BYTE, f);
      this._miniOn |= 1 << i;
    });
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this._miniBox = box;
  }

  /** The coves near the camera, as the land shaders want them: shore x, y, and cos, sin of their heading. */
  _setFlats(u, flats) {
    const gl = this.gl, f = new Float32Array(32);
    flats.forEach((p, i) => f.set(p.slice(0, 4), i * 4));
    gl.uniform4fv(u['uFlats[0]'], f);
    gl.uniform1i(u.uFlatCount, flats.length);
    const c = this.chart;   // a voyage's sites (makeChart's opts.sites)
    gl.uniform1i(u.uSiteCount, c?.siteCount || 0);
    if (c?.siteCount) gl.uniform4fv(u['uSites[0]'], c.sites);
    const on = flats.length && this._miniTex ? this._miniOn : 0;
    gl.uniform1i(u.uMiniOn, on);
    gl.uniform4fv(u.uMiniBox, this._miniBox || [0, 0, 1, 1]);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this._miniTex?.tex || null);
    gl.uniform1i(u.uMiniMap, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Land pixels per art px: the terrain map's density while there is one. */
  _landDen() { return this.chart?.terrain && this.terr?.maps[this.terr.front].origin ? this.terr.D : 1; }

  /** Lay the land onto the canvas: from the ring it is kept in (ring: see _landRing), or from this frame's land layer. */
  _blitLand(ring, { cam, time }) {
    const gl = this.gl, u = this.landBlit.u;
    gl.useProgram(this.landBlit.p);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, ring ? ring.tex : this.targets.land.tex);
    gl.uniform1i(u.uLand, 0);
    gl.uniform1i(u.uRing, ring ? ring.N : 0);
    if (ring) gl.uniform2f(u.uS, ring.S[0], ring.S[1]);
    const D = this._landDen();
    gl.uniform2f(u.uLandSize, this.w * D + 2, this.h * D + 2);
    gl.uniform1f(u.uDen, D);
    gl.uniform1f(u.uPix, this.scale);
    gl.uniform1f(u.uTargetH, this.canvas.height);
    gl.uniform2f(u.uAnchor, this._anchor[0], this._anchor[1]);
    // the clouds' shadows, laid on as it goes down (the land itself is kept from frame to frame)
    gl.uniform2f(u.uMid, this.mid[0], this.mid[1]);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uCamRot, cam.cos, cam.sin);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform2f(u.uSwell, SWELL.x, SWELL.y);
    gl.uniform1f(u.uTime, time);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.targets.mask.tex);
    gl.uniform1i(u.uMask, 1);
    gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform2f(u.uBuf, this.buf.w, this.buf.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * The land is the same from one frame to the next but for where the camera
   * is, and working it out is costly (each pixel looks up through the terrain
   * for what stands in it), so it is kept in a ring: a texture whose texels are
   * counted from a point fixed in the world, wrapping round. As the camera
   * moves only the strips coming into view are drawn; the rest is reused.
   * Turning the camera, another density or chart, or a cove changing starts it
   * afresh. Returns { tex, N, S } for _blitLand, or null to draw the land the
   * old way, every frame (no terrain map yet, or a view too big for the ring).
   */
  _landRing(scene) {
    const gl = this.gl, cam = scene.cam, D = this._landDen();
    if (!this.chart?.terrain || D !== this.terr?.D || !this.terr.maps[this.terr.front].origin) return null;
    const ax = Math.round(cam.x / 1024) * 1024, ay = Math.round(cam.y / 1024) * 1024;
    const S = this.project(cam, ax, ay);
    // the land pixels the screen needs, counted from the anchor, with a pixel to spare all round
    const win = [Math.floor((-1 - S[0]) * D), Math.ceil((this.w + 1 - S[0]) * D), Math.floor((-1 - S[1]) * D), Math.ceil((this.h + 1 - S[1]) * D)];
    const need = Math.max(win[1] - win[0], win[3] - win[2]);
    let R = this._ring;
    if (!R || R.N < need) {
      let N = 512;
      while (N < need) N *= 2;
      if (N > Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE))) return null;
      if (R) { gl.deleteTexture(R.t.tex); gl.deleteFramebuffer(R.t.fbo); }
      R = this._ring = { t: this._target(N, N), N, key: '', valid: null };
    }
    const key = [ax, ay, cam.angle, D, this.terr.flats, scene.sun.x, scene.sun.y].join() + (this.chart.id ??= Math.random());
    if (key !== R.key) { R.key = key; R.valid = null; }
    // what is missing: the window less what the ring already holds
    const v = R.valid, todo = [];
    const add = (x0, x1, y0, y1) => { if (x1 > x0 && y1 > y0) todo.push([x0, x1, y0, y1]); };
    if (!v || v[0] >= win[1] || v[1] <= win[0] || v[2] >= win[3] || v[3] <= win[2]) add(...win);
    else {
      add(win[0], Math.max(win[0], v[0]), win[2], win[3]);
      add(Math.min(win[1], v[1]), win[1], win[2], win[3]);
      const mx0 = Math.max(win[0], v[0]), mx1 = Math.min(win[1], v[1]);
      add(mx0, mx1, win[2], Math.max(win[2], v[2]));
      add(mx0, mx1, Math.min(win[3], v[3]), win[3]);
    }
    R.valid = win;
    if (todo.length) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.t.fbo);
      gl.viewport(0, 0, R.N, R.N);
      gl.enable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      const N = R.N, mod = (a) => ((a % N) + N) % N;
      for (const [x0, x1, y0, y1] of todo) {
        // in pieces that don't run across the ring's seams
        for (let xs = x0; xs < x1;) {
          const xe = Math.min(x1, (Math.floor(xs / N) + 1) * N);
          for (let ys = y0; ys < y1;) {
            const ye = Math.min(y1, (Math.floor(ys / N) + 1) * N);
            const tx = mod(xs), ty = mod(ys);
            gl.scissor(tx, ty, xe - xs, ye - ys);
            gl.clear(gl.COLOR_BUFFER_BIT);
            this._land(scene, 0, 3, { S, off: [xs - tx, ys - ty] });
            ys = ye;
          }
          xs = xe;
        }
      }
      gl.disable(gl.SCISSOR_TEST);
    }
    return { tex: R.t.tex, N: R.N, S };
  }

  _land(scene, mode, grid, ring = null) {
    if (!this.chart) return;
    const gl = this.gl, u = this.landProg.u, { cam } = scene;
    gl.useProgram(this.landProg.p);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.chart.tex);
    gl.uniform1i(u.uChart, 0);
    gl.uniform2f(u.uChartSize, this.chart.w, this.chart.h);
    gl.uniform1f(u.uCell, this.chart.cell);
    gl.uniform2f(u.uOrigin, this.chart.origin[0], this.chart.origin[1]);
    gl.uniform1f(u.uRough, this.chart.rough);
    this._setFlats(u, this.chart.terrain ? (scene.flats || []).slice(0, 8) : []);
    gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform2f(u.uMid, this.mid[0], this.mid[1]);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uCamRot, cam.cos, cam.sin);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1i(u.uGrid, grid === true ? 1 : grid || 0);
    gl.uniform1f(u.uPix, this.scale);
    const D = this._landDen();
    gl.uniform1f(u.uDen, D);
    gl.uniform1f(u.uTargetH, grid === 2 ? this.h * D + 2 : this.canvas.height);
    // anchor the land's art pixels to the world, so they slide with it rather than shimmer
    const ax = Math.round(cam.x / 1024) * 1024, ay = Math.round(cam.y / 1024) * 1024;
    const [sx, sy] = this.project(cam, ax, ay);
    this._anchor = [sx - Math.floor(sx), sy - Math.floor(sy)];
    gl.uniform2f(u.uAnchor, this._anchor[0], this._anchor[1]);
    if (ring) { gl.uniform2f(u.uS, ring.S[0], ring.S[1]); gl.uniform2i(u.uGOff, ring.off[0], ring.off[1]); }
    gl.uniform1i(u.uMode, mode);
    gl.uniform2f(u.uSun, scene.sun.x, scene.sun.y);
    gl.uniform1f(u.uTime, scene.time);
    const map = this.chart.terrain && this.terr ? this.terr.maps[this.terr.front] : null;
    gl.uniform1i(u.uTerrain, map?.origin ? 1 : 0);
    if (map?.origin) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, map.tex);
      gl.uniform1i(u.uMap, 1);
      gl.uniform2f(u.uMapOrigin, map.origin[0], map.origin[1]);
      gl.uniform1f(u.uMapSize, this.terr.N);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** A slice strip: `count` slices of w x h laid left to right, ground first. */
  texture(image, meta, normalImage, tagImage = null) {
    const gl = this.gl;
    const cols = meta.cols || meta.count, rows = Math.ceil(meta.count / cols);
    if (image.width !== meta.w * cols || image.height !== meta.h * rows) {
      throw new Error(`Slices ${meta.file} are ${image.width}x${image.height}, expected ${meta.w * cols}x${meta.h * rows}`);
    }
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (image.width > max) throw new Error(`Strip ${meta.file} is wider than this GPU allows (${max}px)`);
    if (normalImage.width !== image.width || normalImage.height !== image.height) {
      throw new Error(`Normals for ${meta.file} do not match its slices`);
    }
    const upload = (img) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    };
    if (tagImage && (tagImage.width !== image.width || tagImage.height !== image.height)) {
      throw new Error(`Tags for ${meta.file} do not match its slices`);
    }
    return {
      tex: upload(image), nrm: upload(normalImage), tags: tagImage ? upload(tagImage) : null,
      w: meta.w, h: meta.h, count: meta.count, cols, res: meta.res || 1,
      radius: Math.hypot(meta.w, meta.h) / 2 / (meta.res || 1),   // in art pixels
      height: ((meta.zBase || 0) + meta.count) / (meta.res || 1),
      zBase: meta.zBase || 0,
      ripple: { square: 1, foreaft: 2, flag: 3 }[meta.kind] || 0,
      sails: meta.sails || [], reach: meta.reach || 0, gaff: meta.gaff || [0, 0, 1, 1, 1],
      meta,
    };
  }

  /** Free a stack texture made by texture(). */
  dropTexture(t) {
    const gl = this.gl;
    for (const x of [t.tex, t.nrm, t.tags]) if (x) gl.deleteTexture(x);
  }

  _target(w, h, filter = this.gl.NEAREST, depth = false) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) {
      // so a ship's rigs, turned about their masts, pass in front of and behind its masts and each other
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { tex, fbo, rb };
  }

  /**
   * Match the canvas to its CSS size and size the art-pixel buffers for this
   * scale (screen pixels per art pixel, any value: the zoom glides). The buffers
   * are made big enough for the farthest zoom and drawn into from their corner,
   * so zooming never makes new ones.
   */
  resize(scale) {
    const gl = this.gl, c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(c.clientWidth * dpr));
    const ch = Math.max(1, Math.round(c.clientHeight * dpr));
    const w = Math.ceil(cw / scale), h = Math.ceil(ch / scale);
    if (c.width === cw && c.height === ch && scale === this.scale && this.targets) return;
    const canvasChanged = c.width !== cw || c.height !== ch;
    c.width = cw; c.height = ch;
    this.scale = scale;
    const drop = (t) => { gl.deleteTexture(t.tex); if (t.see) gl.deleteTexture(t.see); gl.deleteFramebuffer(t.fbo); if (t.rb) gl.deleteRenderbuffer(t.rb); };
    if (!this.hi || canvasChanged) {
      // the sprite layer, at the canvas's full resolution
      if (this.hi) drop(this.hi);
      if (this.outlineMask) drop(this.outlineMask);
      if (this.smokeLayer) drop(this.smokeLayer);
      this.hi = this._target(cw, ch, gl.NEAREST, true);
      // beside it, how see-through each of its pixels is: a ship coming out of the mist or going into it shows the
      // water through her (the stack shader's oSee; 0, solid, for everything else)
      this.hi.see = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.hi.see);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cw, ch, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.hi.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.hi.see, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.outlineMask = this._target(cw, ch, gl.NEAREST);   // the shape of what is outlined
      this.smokeLayer = this._target(cw, ch, gl.NEAREST);    // the smoke, see-through where it is thin
    }
    this.w = w; this.h = h;
    // The view is a whole number of art px, rounded up, so it can run a little past the canvas; the camera
    // looks at the canvas's true middle all the same. Centered on w / 2 instead, the whole picture would
    // lurch by up to half an art px each time a smooth zoom took w past another whole number.
    this.mid = [cw / scale / 2, ch / scale / 2];
    // big enough for the farthest the zoom goes (2 screen px to the art px; 1 only for the free camera)
    const far = scale >= 2 ? 2 : 1;
    const bw = Math.ceil(cw / far), bh = Math.ceil(ch / far);
    if (this.targets && this.buf.w === bw && this.buf.h === bh) return;
    if (this.targets) for (const t of Object.values(this.targets)) drop(t);
    this.buf = { w: bw, h: bh };
    this.targets = {
      mask: this._target(bw, bh, gl.LINEAR), mirror: this._target(bw, bh, gl.LINEAR, true),
      land: this._target(bw * 2 + 2, bh * 2 + 2),     // the land at up to double density, for the full-resolution layer
    };
  }

  /** World (x, y, height) to art-pixel screen coordinates. */
  project(cam, x, y, z = 0) {
    const dx = x - cam.x, dy = y - cam.y;
    return [
      this.mid[0] + dx * cam.cos + dy * cam.sin,
      this.mid[1] + (-dx * cam.sin + dy * cam.cos) * SQUASH - z * SPACING,
    ];
  }

  /** A world-space direction to a screen-space one. */
  projectDir(cam, dx, dy) {
    return [dx * cam.cos + dy * cam.sin, (-dx * cam.sin + dy * cam.cos) * SQUASH];
  }

  /**
   * place: 'grid' anchors its own pixel grid to the nearest screen pixel,
   * 'free' leaves it where it is (soft masks and reflections).
   */
  _stackUniforms(cam, s, sun, place = 'grid') {
    const gl = this.gl, u = this.stack.u, t = s.tex, res = t.res / (s.size || 1);   // size < 1 draws the stack smaller all round
    this._res = res;
    const turn = s.heading - Math.PI / 2;          // strips are drawn nose-down
    const c = Math.cos(turn), sn = Math.sin(turn);
    const sc = Math.cos(turn - cam.angle), ss = Math.sin(turn - cam.angle);
    const [px, py] = this.project(cam, s.x, s.y);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, t.nrm);
    if (t.tags) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, t.tags);
    }
    gl.uniform1i(u.uHasTags, t.tags ? 1 : 0);
    const dep = s.deploy || [1, 1];
    gl.uniform2f(u.uDeploy, dep[0], dep[1]);
    const ah = s.anchorHide || [0, 0];
    gl.uniform2f(u.uAnchor, ah[0], ah[1]);
    gl.uniform1i(u.uOars, s.oarsLive ? 1 : 0);
    gl.uniform1f(u.uFade, s.fade ?? s.anchor?.fade ?? 1);
    const sd = s.shade;                              // a person in the cove, standing in a shadow
    gl.uniform3f(u.uShade, sd ? sd[0] : 1, sd ? sd[1] : 1, sd ? sd[2] : 1);
    const mc = s.mastCut || [0, 0, 0];
    gl.uniform3f(u.uMasts, mc[0], mc[1], mc[2]);
    gl.uniform1f(u.uHoles, s.holes || 0);
    gl.uniform2f(u.uWear, s.scars || 0, s.char || 0);   // her hull shot up, and burned
    lookUniforms(gl, u, s.look, s.fitting);          // what her fittings change on her: guns, canvas, bottom, planking; a fitting's parts on its stack
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.uniform2f(u.uSize, t.w, t.h);
    gl.uniform2i(u.uSizeI, t.w, t.h);
    gl.uniform1i(u.uCount, t.count);
    gl.uniform1i(u.uCols, t.cols);
    // a double-density stack has twice the slices, each half as tall and half as wide
    gl.uniform1f(u.uSpacing, SPACING / res);
    gl.uniform1f(u.uCell, 1 / res);
    gl.uniform1f(u.uAlpha, res > 1 ? 0.93 : 1.0);
    gl.uniform1f(u.uZBase, t.zBase);
    const bob = (s.lift || 0) - (s.sunk || 0);       // a sinking ship goes down, losing its lower slices to the sea
    gl.uniform1f(u.uDepthLift, bob * SPACING);
    gl.uniform1f(u.uShadeBase, (s.foot || 0) * t.res);   // a piece ashore (src/client/sites.js): its shadow falls from its floor
    gl.uniform1f(u.uShadeLift, s.ground || 0);          // onto ground this high
    gl.uniform1i(u.uRipple, t.ripple);
    const sl = this._sails;
    sl.fill(0);
    for (let i = 0; i < Math.min(3, t.sails.length); i++) { sl[i * 2] = t.sails[i][0]; sl[i * 2 + 1] = t.sails[i][1]; }
    gl.uniform2fv(u['uSails[0]'], sl);
    gl.uniform1f(u.uReach, t.reach || 1);
    if (t.ripple === 2) {
      gl.uniform4f(u.uGaff, t.gaff[0], t.gaff[1], t.gaff[2], t.gaff[3]);
      gl.uniform2f(u.uGaff2, t.gaff[4], s.belly || 0);
    }
    gl.uniform1f(u.uFlap, s.flap || 0);
    gl.uniform1f(u.uPhase, s.phase || 0);
    // A rig snaps by the same amount as the hull it stands on, so its yards
    // keep still against the masts while the ship sails along.
    const snapTo = (q) => {
      if (!s.anchor) return [Math.round(px * q) / q, Math.round(py * q) / q];
      const [ax, ay] = this.project(cam, s.anchor.x, s.anchor.y);
      return [Math.round(ax * q) / q + Math.round((px - ax) * q) / q,
              Math.round(ay * q) / q + Math.round((py - ay) * q) / q];
    };
    if (place === 'grid') {
      // fold the bob into the anchor so the whole object glides, then snap to a screen pixel
      const k = this.scale, lift = bob * SPACING;
      const [gx, gy] = snapTo(k);
      const ly = gy - Math.round(lift * k) / k;
      gl.uniform2f(u.uCenter, gx, ly);
      gl.uniform1f(u.uLift, 0);
    } else {
      gl.uniform2f(u.uCenter, px, py);
      gl.uniform1f(u.uLift, bob);
    }
    gl.uniform2f(u.uRot, sc, ss);
    gl.uniform1f(u.uAO, (s.ao || 0) * res);
    gl.uniform1f(u.uFlash, s.flash || 0);
    // sun direction into slice space
    gl.uniform2f(u.uLight, sun.x * c + sun.y * sn, -sun.x * sn + sun.y * c);
    const vx = -cam.sin, vy = cam.cos;             // the camera looks from screen-down
    gl.uniform2f(u.uView, vx * c + vy * sn, -vx * sn + vy * c);
    // roll leans the stack sideways, pitch leans it fore and aft
    const th = s.tiltHeading ?? s.heading;          // rigs lean with their hull, not with their yards
    const fx = Math.cos(th), fy = Math.sin(th);
    const roll = s.roll || 0, pitch = s.pitch || 0;
    const [shx, shy] = this.projectDir(cam, -fy * roll + fx * pitch, fx * roll + fy * pitch);
    gl.uniform2f(u.uShear, shx / res, shy / res);
    const [sdx, sdy] = this.projectDir(cam, -sun.x * SHADOW_LEN, -sun.y * SHADOW_LEN);
    gl.uniform2f(u.uShadow, sdx / res, sdy / res);
  }

  /** Draw the slices of a stack still above the water (all of them, unless it is sinking). */
  _drawAfloat(s, mode, mask = null) {
    const t = s.tex, first = Math.max(0, Math.ceil((s.sunk || 0) * t.res) - t.zBase);
    if (first < t.count) this._drawStack(mode, first, t.count - first, 1, 1, mask);
  }

  _drawStack(mode, first, count, scaleX = 1, scaleY = 1, mask = null) {
    const gl = this.gl, u = this.stack.u;
    gl.uniform1i(u.uMode, mode);
    gl.uniform1i(u.uFirst, first);
    const r = this._res || 1;
    gl.uniform2f(u.uScale, scaleX / r, scaleY / r);
    if (mask) gl.uniform4f(u.uMaskColor, mask[0], mask[1], mask[2], mask[3]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  _drawDiscs(batch, grid = false, cable = false) {
    if (!batch || !batch.count) return;
    const gl = this.gl, u = this.disc.u;
    gl.useProgram(this.disc.p);
    this._space(u, grid);
    gl.uniform1i(u.uCable, cable ? 1 : 0);
    gl.uniform1f(u.uCell, cable ? 0.5 : 1);
    gl.bindVertexArray(this.discVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.discBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * 8), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
  }

  /** Debris boxes, into the full-resolution layer. depthMode 0: by nearness (over everything else); 1: by height, as the stacks. */
  _drawBoxes(batch, cam, sun, depthMode) {
    if (!batch || !batch.count) return;
    const gl = this.gl, u = this.box.u;
    gl.useProgram(this.box.p);
    this._space(u, true);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1f(u.uCell, 0.5);
    gl.uniform2f(u.uCam, cam.cos, cam.sin);
    gl.uniform2f(u.uSun, sun.x, sun.y);
    gl.uniform1i(u.uDepthMode, depthMode);
    gl.bindVertexArray(this.boxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.boxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * BOX_FLOATS), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
  }

  /**
   * Sea life, into the full-resolution layer: the pictures on the sheet that are (air) birds, or are not.
   * sheet: { bytes (RGBA), w, h, rows (how many of them are in use), sprites: [{ x, y, w, h (screen texels, two to
   * the art px), ax, ay (where it lies on the sheet), air }] }
   */
  _critters(sheet, air) {
    if (!sheet || !sheet.rows || !sheet.sprites.length) return;
    const gl = this.gl, u = this.critter.u;
    gl.activeTexture(gl.TEXTURE0);
    if (!this.critterTex) {
      this.critterTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.critterTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sheet.w, sheet.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.critterTex);
    if (sheet !== this._critterSheet || sheet.sprites !== this._critterDrawn) {
      // newly painted: send up the rows in use, once a frame
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheet.w, sheet.rows, gl.RGBA, gl.UNSIGNED_BYTE, sheet.bytes);
      this._critterSheet = sheet; this._critterDrawn = sheet.sprites;
    }
    gl.useProgram(this.critter.p);
    gl.bindVertexArray(this.quadVao);
    const k = this.scale;
    gl.uniform2f(u.uRes, this.canvas.width / k, this.canvas.height / k);
    gl.uniform1f(u.uPix, k);
    gl.uniform1f(u.uTargetH, this.canvas.height);
    gl.uniform1i(u.uTex, 0);
    for (const q of sheet.sprites) {
      if (!!q.air !== air) continue;
      gl.uniform4f(u.uRect, q.x / 2, q.y / 2, q.w / 2, q.h / 2);
      gl.uniform2i(u.uOrigin, q.x, q.y);
      gl.uniform2i(u.uSheet, q.ax, q.ay);
      gl.uniform2i(u.uSize, q.w, q.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  /** Water in the air, into the full-resolution layer, over everything. soft: smoke, into its own see-through layer. */
  _drawSpray(batch, cam, sun, soft = false) {
    if (!batch || !batch.count) return;
    const gl = this.gl, u = this.spray.u;
    gl.useProgram(this.spray.p);
    this._space(u, true);
    gl.uniform1f(u.uCell, 0.5);
    gl.uniform1i(u.uSoft, soft ? 1 : 0);
    // towards the sun on the screen: its bearing, and up, since it stands high
    const [sx, sy] = this.projectDir(cam, sun.x, sun.y), l = Math.hypot(sx, sy - 0.9) || 1;
    gl.uniform2f(u.uSunScr, sx / l, (sy - 0.9) / l);
    gl.bindVertexArray(this.sprayVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sprayBuf);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * 8), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, batch.count);
  }

  /**
   * Smoke, see-through where it is thin: the puffs of the guns and the fires (scene.puffs, a DiscBatch: x, y, r, r,
   * tone, 0, 0, how solid), and over them the banks of the smoke pots (scene.smoke, a SprayBatch of billows, the far
   * ones first). Each lot is blended into a layer of its own and the layer is laid over the finished frame. Over the
   * player's own ship the bank is thinned to wisps (scene.veil: { a, b, r }, a strip along her deck on the screen,
   * art px); the puffs are not.
   */
  _smoke(scene, shake) {
    const puffs = scene.puffs?.count ? scene.puffs : null, bank = scene.smoke?.count ? scene.smoke : null;
    if (!puffs && !bank) return;
    const gl = this.gl, { cam, sun } = scene;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    if (puffs) {
      this._smokeInto();
      const u = this.puff.u;
      gl.useProgram(this.puff.p);
      this._space(u, true);
      gl.uniform1f(u.uCell, 1);
      gl.bindVertexArray(this.discVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.discBuf);
      gl.bufferData(gl.ARRAY_BUFFER, puffs.data.subarray(0, puffs.count * 8), gl.DYNAMIC_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, puffs.count);
      this._smokeOver(shake, null, scene.time);
    }
    if (bank) {
      this._smokeInto();
      this._drawSpray(bank, cam, sun, true);
      this._smokeOver(shake, scene.veil, scene.time);
    }
    gl.disable(gl.BLEND);
  }

  /** Start drawing into the smoke's layer, cleared: color times how solid, and how solid. */
  _smokeInto() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.smokeLayer.fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Lay the smoke's layer over the frame; veil: thinned over the player's own deck. */
  _smokeOver(shake, veil, time) {
    const gl = this.gl, cw = this.canvas.width, ch = this.canvas.height, u = this.smokeOver.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.smokeOver.p);
    gl.bindVertexArray(this.quadVao);
    gl.uniform2f(u.uCanvas, cw, ch);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2f(u.uShake, shake.x, shake.y);
    gl.uniform4f(u.uVeil, veil?.a[0] ?? 0, veil?.a[1] ?? 0, veil?.b[0] ?? 0, veil?.b[1] ?? 0);
    gl.uniform1f(u.uVeilR, veil?.r ?? 0);
    gl.uniform1f(u.uTime, time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.smokeLayer.tex);
    gl.uniform1i(u.uSmoke, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Set the coordinate uniforms for drawing into the art-pixel buffers, or the full-resolution layer. */
  _space(u, grid) {
    const gl = this.gl, k = this.scale;
    if (grid) gl.uniform2f(u.uRes, this.canvas.width / k, this.canvas.height / k);
    else gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform1i(u.uGrid, grid ? 1 : 0);
    gl.uniform1f(u.uPix, k);
    gl.uniform1f(u.uTargetH, this.canvas.height);
  }

  _useStack(grid = false) {
    const gl = this.gl, u = this.stack.u;
    gl.useProgram(this.stack.p);
    gl.bindVertexArray(this.quadVao);
    this._space(u, grid);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1f(u.uSpacing, SPACING);
    gl.uniform1i(u.uTex, 0);
    gl.uniform1i(u.uNrm, 1);
    gl.uniform1i(u.uTags, 2);
    gl.uniform1i(u.uMirror, 0);
    gl.uniform1i(u.uTrueDepth, this._trueDepth ? 1 : 0);
    gl.uniform1f(u.uTime, this._time || 0);
  }

  /**
   * scene: { cam, time, sun, wind, stacks, foam, shadows, air, under, critters, puffs, smoke, veil }
   * stacks: [{ tex, x, y, heading, lift, roll, pitch, ao, foamRing, shallows,
   *            deploy, flap, phase, anchor (the hull a rig stands on), tiltHeading }]
   * foam / shadows / air: DiscBatch in art-pixel screen coordinates
   * cable: DiscBatch whose alpha is each dot's height in art px
   * outline: { stacks, dots (a DiscBatch, as cable), color [r, g, b, a] }: a thin
   *          line drawn round these, over everything (what the pointer is on)
   */
  render(scene) {
    const gl = this.gl, { cam, sun } = scene;
    const W = this.w, H = this.h;
    this._time = scene.time;
    this._trueDepth = !!scene.trueDepth;       // big stacks (the cove's cliffs) need depth by ground position as well as height
    this._sails = this._sails || new Float32Array(6);
    cam.cos = Math.cos(cam.angle);
    cam.sin = Math.sin(cam.angle);

    // keep only what can reach the screen, nearest the camera last
    const visible = [];
    for (const s of scene.stacks) {
      const [px, py] = this.project(cam, s.x, s.y);
      const pad = s.tex.radius * (s.shallows ? 2.1 : 1.2) + s.tex.height * 1.5;
      if (px < -pad || py < -pad || px > W + pad || py > H + pad + s.tex.height) continue;
      s._sy = py;
      visible.push(s);
    }
    visible.sort((a, b) => a._sy - b._sy);

    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);

    this._terrain(scene);
    gl.viewport(0, 0, W, H);

    // ---- pass 1: water masks (R shadow, G foam, B shallows)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets.mask.fbo);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this._useStack();

    gl.colorMask(false, false, true, false);
    const maskPlace = 'free';
    for (const [k, v] of SHALLOW_RINGS) {
      for (const s of visible) {
        if (!s.shallows) continue;
        this._stackUniforms(cam, s, sun, maskPlace);
        this._drawStack(2, 0, 1, k, k, [0, 0, v, 1]);
      }
    }

    // the chart's coasts: their shallows, merged with the islands' by taking the larger
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    this._land(scene, 1, false);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    this._useStack();

    gl.colorMask(true, false, false, false);
    for (const s of visible) {
      this._stackUniforms(cam, s, sun, maskPlace);
      this._drawAfloat(s, 1, [1, 0, 0, 1]);
    }
    this._drawDiscs(scene.shadows);

    gl.colorMask(false, true, false, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this._useStack();
    for (const s of visible) {
      if (!s.foamRing) continue;
      this._stackUniforms(cam, s, sun, maskPlace);
      this._drawStack(2, 2 * s.tex.res, 1, 1.16, 1.05, [0, s.foamRing * (s.fade ?? 1), 0, 1]);   // fading with her in the mist
    }
    this._drawDiscs(scene.foam);
    gl.disable(gl.BLEND);
    if (scene.under?.count) {
      // what lies under the water (sea life): into the mask's alpha, the darkest of them where they overlap
      gl.colorMask(false, false, false, true);
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      this._drawDiscs(scene.under);
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
    }
    gl.colorMask(true, true, true, true);

    // ---- pass 2: the stacks, whole objects sorted back to front, drawn at full
    // resolution, each on its own art-pixel grid, so they move one screen pixel
    // at a time along with the water.
    // The land is worked out once per land pixel, then laid onto the canvas.
    const ring = window.__noLandRing ? null : this._landRing(scene);
    if (!ring) {
      const lt = this.targets.land;
      gl.bindFramebuffer(gl.FRAMEBUFFER, lt.fbo);
      const D = this._landDen();
      gl.viewport(0, 0, W * D + 2, H * D + 2);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this._land(scene, 0, 2);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.hi.fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const both = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1], spritesOnly = [gl.COLOR_ATTACHMENT0, gl.NONE];
    gl.drawBuffers(both);   // the see-through layer is cleared to solid with the rest
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawBuffers(spritesOnly);   // only the stacks say how see-through they are
    this._blitLand(ring, scene);   // the land first, under everything that floats
    this._critters(scene.critters, false);   // then the sea's own creatures, which the ships sail over
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    this._drawBoxes(scene.flotsam, cam, sun, 1);   // wreckage afloat, under the ships that sail through it
    this._useStack(true);
    gl.drawBuffers(both);
    for (const s of visible) {
      this._stackUniforms(cam, s, sun, 'grid');
      this._drawAfloat(s, 0);
    }
    gl.drawBuffers(spritesOnly);
    this._drawDiscs(scene.cable, true, true);   // anchor cables, depth-tested against the ships
    if (scene.debris?.count) {
      // wreckage in the air: over the ships, and in front of and behind its own pieces
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this._drawBoxes(scene.debris, cam, sun, 0);
    }
    gl.disable(gl.DEPTH_TEST);
    this._critters(scene.critters, true);    // the birds, over the mastheads
    this._drawDiscs(scene.air, true);
    this._drawSpray(scene.spray, cam, sun);
    gl.viewport(0, 0, W, H);

    const shake = { x: scene.shake?.x || 0, y: scene.shake?.y || 0 };
    const ol = scene.outline && (scene.outline.stacks?.length || scene.outline.dots?.count) ? scene.outline : null;
    if (ol) this._outlineMask(scene, ol);
    this._water(scene, visible, shake);
    this._smoke(scene, shake);                             // the smoke, over the ships and the sea, under the weather
    if (scene.mist > 0 || scene.fog) this._mist(scene);   // only in thick weather: a clear day is clear
    if (ol) this._outline(ol, shake);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
  }

  /** The shape of what is to be outlined, at the canvas's resolution, just as it is drawn. */
  _outlineMask(scene, ol) {
    const gl = this.gl, { cam, sun } = scene;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.outlineMask.fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    if (ol.stacks?.length) {
      this._useStack(true);
      gl.uniform1i(this.stack.u.uSolid, 1);
      for (const s of ol.stacks) {
        this._stackUniforms(cam, s, sun, 'grid');
        this._drawAfloat(s, 0, [1, 1, 1, 1]);
      }
      gl.uniform1i(this.stack.u.uSolid, 0);
    }
    this._drawDiscs(ol.dots, true, true);
    gl.viewport(0, 0, this.w, this.h);
  }

  /**
   * The haze over the finished frame (MIST_FS): thickening toward the screen's edges (scene.mist, how much), and in fog
   * (scene.fog: { x, y, range, amount }) thick past how far we can see from there, thin about us.
   */
  _mist(scene) {
    const gl = this.gl, { cam } = scene, cw = this.canvas.width, ch = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.mistProg.p);
    gl.bindVertexArray(this.quadVao);
    const u = this.mistProg.u;
    gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform2f(u.uMid, this.mid[0], this.mid[1]);
    gl.uniform2f(u.uCanvas, cw, ch);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uCamRot, cam.cos, cam.sin);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1f(u.uTime, scene.time);
    gl.uniform2f(u.uSwell, SWELL.x, SWELL.y);
    gl.uniform1f(u.uThick, scene.mist || 0);
    const f = scene.fog;
    gl.uniform4f(u.uFog, f?.x || 0, f?.y || 0, f?.range || 1, f?.amount || 0);
    const tint = this.chart?.mist || [0.86, 0.9, 0.92];
    gl.uniform3f(u.uTint, tint[0], tint[1], tint[2]);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
  }

  /** The outline itself, over the finished frame. */
  _outline(ol, shake) {
    const gl = this.gl, cw = this.canvas.width, ch = this.canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(this.outlineProg.p);
    gl.bindVertexArray(this.quadVao);
    const u = this.outlineProg.u;
    gl.uniform2f(u.uCanvas, cw, ch);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2f(u.uShake, shake.x, shake.y);
    gl.uniform1i(u.uWidth, Math.max(2, Math.min(3, Math.round(this.scale * 0.75))));
    const c = ol.color || [0.95, 0.8, 0.42, 0.95];   // a soft gold
    gl.uniform4f(u.uColor, c[0], c[1], c[2], c[3]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.outlineMask.tex);
    gl.uniform1i(u.uMask, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.BLEND);
  }

  /**
   * The wave field: the swell's slope and height, how far its crests lift the
   * surface towards the camera, and the broad patterns under and over it (how
   * lively the sea is, the seabed, the clouds' shadows), worked out for each
   * texel of a small float texture over the view, fd texels per art px. These
   * are all smooth over an art px or more, so the water, shading each screen
   * pixel, reads them blended between texels and spends its time only on what
   * is finer: ripples, glitter, foam, the shallows.
   */
  _waveField(scene, fd) {
    const gl = this.gl, { cam } = scene;
    const fw = Math.ceil((this.w + 2 * FIELD_MARGIN) * fd), fh = Math.ceil((this.h + 2 * FIELD_MARGIN) * fd);
    let F = this.field;
    if (!F || F.w !== fw || F.h !== fh) {
      if (F) { gl.deleteTexture(F.a); gl.deleteTexture(F.b); gl.deleteFramebuffer(F.fbo); }
      const tex = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, fw, fh);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      };
      const a = tex(), b = tex(), fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      F = this.field = { w: fw, h: fh, a, b, fbo };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.fbo);
    gl.viewport(0, 0, fw, fh);
    gl.useProgram(this.fieldProg.p);
    gl.bindVertexArray(this.quadVao);
    const u = this.fieldProg.u;
    gl.uniform2f(u.uRes, this.w, this.h);
    gl.uniform2f(u.uMid, this.mid[0], this.mid[1]);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uCamRot, cam.cos, cam.sin);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1f(u.uTime, scene.time * WATER_PACE);
    gl.uniform2f(u.uSwell, SWELL.x, SWELL.y);
    gl.uniform1i(u.uDetail, scene.waterDetail || 14);
    gl.uniform2f(u.uField, fw, fh);
    gl.uniform1f(u.uFD, fd);
    gl.uniform1f(u.uFM, FIELD_MARGIN);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The ocean, shaded per screen pixel at the canvas's full resolution. */
  _water(scene, visible, shake) {
    const gl = this.gl, { cam, sun } = scene, W = this.w, H = this.h;

    // the stacks again, hanging downwards, for the water to reflect
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets.mirror.fbo);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    this._useStack();
    gl.uniform1i(this.stack.u.uMirror, 1);
    for (const s of visible) {
      this._stackUniforms(cam, s, sun, 'free');
      this._drawAfloat(s, 0);
    }
    gl.uniform1i(this.stack.u.uMirror, 0);
    gl.disable(gl.DEPTH_TEST);

    // the water at the canvas's resolution, or (scene.waterRes < 1, a slow machine) into a smaller
    // buffer that is blended up under the stacks, which stay at full resolution
    const res = scene.waterRes || 1, cw = this.canvas.width, ch = this.canvas.height;
    let wb = null;
    if (res < 1) {
      const bw = Math.ceil(cw * res), bh = Math.ceil(ch * res);
      if (!this.wbuf || this.wbuf.w !== bw || this.wbuf.h !== bh) {
        if (this.wbuf) { gl.deleteTexture(this.wbuf.t.tex); gl.deleteFramebuffer(this.wbuf.t.fbo); }
        this.wbuf = { w: bw, h: bh, t: this._target(bw, bh, gl.LINEAR) };
      }
      wb = this.wbuf;
    }
    // the wave field first, where this machine can draw one: the swell, a texel or two per art px
    const fd = this.fieldProg && scene.waterField !== 0 ? (scene.waterField || FIELD_DENSITY) : 0;
    if (fd) this._waveField(scene, fd);
    if (wb) { gl.bindFramebuffer(gl.FRAMEBUFFER, wb.t.fbo); gl.viewport(0, 0, wb.w, wb.h); }
    else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); }
    const prog = fd ? this.waterField : this.water;
    gl.useProgram(prog.p);
    gl.bindVertexArray(this.quadVao);
    const u = prog.u;
    gl.uniform1f(u.uWRes, wb ? wb.w / cw : 1);
    gl.uniform2f(u.uRes, W, H);
    gl.uniform2f(u.uMid, this.mid[0], this.mid[1]);
    gl.uniform2f(u.uBuf, this.buf.w, this.buf.h);
    gl.uniform2f(u.uCanvas, this.canvas.width, this.canvas.height);
    gl.uniform1f(u.uScale, this.scale);
    gl.uniform2f(u.uShake, shake.x, shake.y);
    gl.uniform2f(u.uCam, cam.x, cam.y);
    gl.uniform2f(u.uCamRot, cam.cos, cam.sin);
    gl.uniform1f(u.uSquash, SQUASH);
    gl.uniform1f(u.uTime, scene.time * WATER_PACE);
    gl.uniform2f(u.uSwell, SWELL.x, SWELL.y);
    // the whitecaps run before the wind as it blows now: how far they have come is kept here, so that a shift of
    // wind turns them where they are and does not throw them across the sea
    const wind = scene.wind || SWELL, run = (this._whitecaps ||= { x: 0, y: 0, at: scene.time });
    const gone = Math.min(0.25, Math.max(0, scene.time - run.at));
    run.x = (run.x + wind.x * gone * WHITECAP_RUN) % 65536; run.y = (run.y + wind.y * gone * WHITECAP_RUN) % 65536; run.at = scene.time;
    gl.uniform2f(u.uWind, wind.x, wind.y);
    gl.uniform2f(u.uWindOff, run.x, run.y);
    gl.uniform2f(u.uSun, sun.x, sun.y);
    gl.uniform1i(u.uDetail, scene.waterDetail || 14);
    gl.uniform3fv(u.uSeaTint, this.chart?.sea || [1, 1, 1]);
    // the sea out of our sight, behind the land (scene.sight: { x, y, rays } from src/sim/sight.js sightRays)
    const sight = scene.sight;
    if (sight && sight.rays !== this._sightRays) {
      this._sightRays = sight.rays;
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.sightTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sight.rays.length, 1, 0, gl.RED, gl.FLOAT, sight.rays);
    }
    gl.uniform3f(u.uEye, sight?.x || 0, sight?.y || 0, sight ? 1 : 0);
    const bind = (unit, tex, loc) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };
    bind(0, this.targets.mask.tex, u.uMask);
    bind(1, this.hi.tex, u.uSprites);
    bind(6, this.hi.see, u.uSee);
    bind(2, this.targets.mirror.tex, u.uRefl);
    bind(5, this.sightTex, u.uSight);
    if (fd) {
      const F = this.field;
      bind(3, F.a, u.uFieldA);
      bind(4, F.b, u.uFieldB);
      gl.uniform2f(u.uField, F.w, F.h);
      gl.uniform1f(u.uFD, fd);
      gl.uniform1f(u.uFM, FIELD_MARGIN);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (wb) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, cw, ch);
      gl.useProgram(this.composite.p);
      const c = this.composite.u;
      gl.uniform2f(c.uCanvas, cw, ch);
      gl.uniform1f(c.uScale, this.scale);
      gl.uniform2f(c.uShake, shake.x, shake.y);
      bind(0, wb.t.tex, c.uWater);
      bind(1, this.hi.tex, c.uSprites);
      bind(6, this.hi.see, c.uSee);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.activeTexture(gl.TEXTURE0);
  }
}
