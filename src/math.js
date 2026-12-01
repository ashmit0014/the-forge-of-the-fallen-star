/* ═══════════════════════════════════════════════════════════════════════════
   src/math.js — Unified Right-Handed 3D Vector, Quaternion & Matrix Math
   Single convention everywhere:
     - Right-handed Y-up: cylPos(r, a, y) = [r * cos(a), y, -r * sin(a)]
       matches M4.ry(a) identically (ZERO Z-sign mismatches!).
     - Column-major 4x4 Float32Array matrices for WebGL 2.
     - Unit quaternions for exact 3D star-pointing & smooth SE(3) Convergence.
   ═══════════════════════════════════════════════════════════════════════════ */

export const { sin, cos, abs, min, max, floor, round, ceil, sqrt, pow, hypot, exp, atan2, acos, asin, PI } = Math;
export const TAU = PI * 2;
export const DEG = PI / 180;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const smootherstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const damp = (cur, tgt, lambda, dt) => lerp(cur, tgt, 1 - exp(-lambda * dt));
export const fract = (x) => x - floor(x);

export const cylPos = (r, a, y = 0) => [cos(a) * r, y, -sin(a) * r];

export const V3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ],
  len: (a) => hypot(a[0], a[1], a[2]),
  dist: (a, b) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
  norm: (a) => {
    const l = hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
};

/** Unit Quaternions [x, y, z, w] for exact 3D orientation & smooth SLERP */
export const Q = {
  identity: () => [0, 0, 0, 1],
  norm: (q) => {
    const l = hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  },
  fromAxisAngle: (ax, ang) => {
    const n = V3.norm(ax);
    const s = sin(ang * 0.5), c = cos(ang * 0.5);
    return [n[0] * s, n[1] * s, n[2] * s, c];
  },
  mul: (a, b) => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ],
  /** Construct exact quaternion from right-handed orthonormal basis columns (bx, by, bz) */
  fromBasis: (bx, by, bz) => {
    const m00 = bx[0], m01 = by[0], m02 = bz[0];
    const m10 = bx[1], m11 = by[1], m12 = bz[1];
    const m20 = bx[2], m21 = by[2], m22 = bz[2];
    const tr = m00 + m11 + m22;
    let x, y, z, w;
    if (tr > 0) {
      const s = sqrt(tr + 1.0) * 2;
      w = 0.25 * s;
      x = (m21 - m12) / s;
      y = (m02 - m20) / s;
      z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = sqrt(1.0 + m00 - m11 - m22) * 2;
      w = (m21 - m12) / s;
      x = 0.25 * s;
      y = (m01 + m10) / s;
      z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = sqrt(1.0 + m11 - m00 - m22) * 2;
      w = (m02 - m20) / s;
      x = (m01 + m10) / s;
      y = 0.25 * s;
      z = (m12 + m21) / s;
    } else {
      const s = sqrt(1.0 + m22 - m00 - m11) * 2;
      w = (m10 - m01) / s;
      x = (m02 + m20) / s;
      y = (m12 + m21) / s;
      z = 0.25 * s;
    }
    return Q.norm([x, y, z, w]);
  },
  /**
   * Aligns local -X axis exactly along `targetDir` (pointing toward Star!)
   * while aligning local +Y as closely as possible to `upRef`.
   */
  aimNegX: (targetDir, upRef = [0, 1, 0]) => {
    const xAxis = V3.norm(V3.scale(targetDir, -1)); // +X points AWAY from target, so -X points AT target!
    let ref = upRef;
    if (abs(V3.dot(xAxis, ref)) > 0.985) ref = [0, 0, 1];
    const zAxis = V3.norm(V3.cross(xAxis, ref));
    const yAxis = V3.norm(V3.cross(zAxis, xAxis));
    return Q.fromBasis(xAxis, yAxis, zAxis);
  },
  slerp: (a, b, t) => {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    let bx = b[0], by = b[1], bz = b[2], bw = b[3];
    if (dot < 0) { dot = -dot; bx = -bx; by = -by; bz = -bz; bw = -bw; }
    if (dot > 0.9995) {
      return Q.norm([lerp(a[0], bx, t), lerp(a[1], by, t), lerp(a[2], bz, t), lerp(a[3], bw, t)]);
    }
    const th0 = acos(clamp(dot, -1, 1));
    const sin0 = sin(th0);
    const s0 = sin((1 - t) * th0) / sin0;
    const s1 = sin(t * th0) / sin0;
    return [a[0] * s0 + bx * s1, a[1] * s0 + by * s1, a[2] * s0 + bz * s1, a[3] * s0 + bw * s1];
  }
};

export const M4 = {
  identity: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul: (a, b) => {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      o[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return o;
  },
  translate: (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]),
  scale: (sx, sy = sx, sz = sx) => new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1]),
  rx: (a) => { const c = cos(a), s = sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
  ry: (a) => { const c = cos(a), s = sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
  rz: (a) => { const c = cos(a), s = sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); },
  fromQuatPos: (q, p, sc = 1) => {
    const [x, y, z, w] = q;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;
    return new Float32Array([
      (1 - 2 * (yy + zz)) * sc, (2 * (xy + wz)) * sc,     (2 * (xz - wy)) * sc,     0,
      (2 * (xy - wz)) * sc,     (1 - 2 * (xx + zz)) * sc, (2 * (yz + wx)) * sc,     0,
      (2 * (xz + wy)) * sc,     (2 * (yz - wx)) * sc,     (1 - 2 * (xx + yy)) * sc, 0,
      p[0],                     p[1],                     p[2],                     1
    ]);
  },
  perspective: (fov, aspect, near, far) => {
    const f = 1 / Math.tan(fov * 0.5), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  lookAt: (eye, target, up) => {
    const z = V3.norm(V3.sub(eye, target));
    const x = V3.norm(V3.cross(up, z));
    const y = V3.cross(z, x);
    return new Float32Array([
      x[0], y[0], z[0], 0,
      x[1], y[1], z[1], 0,
      x[2], y[2], z[2], 0,
      -V3.dot(x, eye), -V3.dot(y, eye), -V3.dot(z, eye), 1
    ]);
  },
  ortho: (l, r, b, t, n, f) => new Float32Array([
    2 / (r - l), 0, 0, 0,
    0, 2 / (t - b), 0, 0,
    0, 0, -2 / (f - n), 0,
    -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1
  ]),
  transformPoint: (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8]  * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9]  * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
  ],
  transformDir: (m, d) => [
    m[0] * d[0] + m[4] * d[1] + m[8]  * d[2],
    m[1] * d[0] + m[5] * d[1] + m[9]  * d[2],
    m[2] * d[0] + m[6] * d[1] + m[10] * d[2]
  ]
};

export function hash3(x, y, z) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function valueNoise3(x, y, z) {
  const ix = floor(x), iy = floor(y), iz = floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const c000 = hash3(ix, iy, iz), c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz), c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1), c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1), c111 = hash3(ix + 1, iy + 1, iz + 1);
  return lerp(
    lerp(lerp(c000, c100, u), lerp(c010, c110, u), v),
    lerp(lerp(c001, c101, u), lerp(c011, c111, u), v),
    w
  );
}

export function fbm3(x, y, z, oct = 3) {
  let a = 0.5, s = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += a * valueNoise3(x, y, z);
    norm += a;
    x = x * 2.02 + 13.7;
    y = y * 2.03 + 7.1;
    z = z * 2.01 + 19.3;
    a *= 0.5;
  }
  return s / norm;
}

export function hexToLin(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [
    pow(((n >> 16) & 255) / 255, 2.2),
    pow(((n >> 8) & 255) / 255, 2.2),
    pow((n & 255) / 255, 2.2)
  ];
}
