// Perspective homography utilities.
// Convention: H is a flat 3x3 matrix [h00, h01, h02, h10, h11, h12, h20, h21, h22]
// acting on homogeneous coordinates: [x'; y'; w'] = H * [x; y; 1],
// and the mapped point is (x'/w', y'/w').

const EPS = 1e-12;

/**
 * Computes the homography mapping src -> dst from 4 point correspondences.
 * Solves the standard 8x8 linear system (h22 fixed to 1) with Gaussian
 * elimination with partial pivoting.
 */
export function computeHomography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: X, y: Y } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }
  const h = solveLinear(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/** Applies H to (x, y) with the perspective divide. */
export function applyH(H, x, y) {
  const xp = H[0] * x + H[1] * y + H[2];
  const yp = H[3] * x + H[4] * y + H[5];
  const w = H[6] * x + H[7] * y + H[8];
  if (Math.abs(w) < EPS) return { x: NaN, y: NaN };
  return { x: xp / w, y: yp / w };
}

/**
 * Inverse homography. For a projective matrix the inverse equals the
 * adjugate (cofactor matrix), so no normalization is required.
 */
export function invertH(H) {
  const [a, b, c, d, e, f, g, h, i] = H;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < EPS) throw new Error('singular homography');
  return [
    e * i - f * h, c * g - b * i, b * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b * g - a * h, a * e - b * d
  ];
}

// Gaussian elimination with partial pivoting on the augmented system.
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    }
    if (Math.abs(M[piv][col]) < EPS) throw new Error('degenerate homography');
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
    x[r] = s / M[r][r];
  }
  return x;
}
