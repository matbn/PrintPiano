# Task 17: perspective homography module + node tests

Create two files. All code, identifiers and comments in English. Pure ESM, no dependencies.

## 1) src/homography.js

Exports:

- `computeHomography(src, dst)`: `src` and `dst` are arrays of exactly 4 `{x, y}` points, in the same order. Returns the 3x3 projective homography as a flat array of 9 numbers `[h00, h01, h02, h10, h11, h12, h20, h21, h22]` mapping src -> dst, where `[x'; y'; w'] = H * [x; y; 1]` and the result is `(x'/w', y'/w')`. Solve the standard 8x8 linear system (fix h22 = 1) with Gaussian elimination with partial pivoting. If the matrix is singular (pivot ~ 0), throw `new Error('degenerate homography')`.
- `applyH(H, x, y)`: applies H with the perspective divide; returns `{x, y}`. If the resulting w is ~0, return `{x: NaN, y: NaN}`.
- `invertH(H)`: returns the inverse homography as a flat 9-number array. For a projective matrix the inverse equals the adjugate (cofactor matrix), so no normalization is required. Throw `new Error('singular homography')` if the determinant is ~0.

Keep it small and readable; include a short header comment explaining the convention.

## 2) tools/test_homography.mjs

A node test script (import from `../src/homography.js`). Print `OK (<n> checks)` on success (counting every assertion), exit with code 1 and print `FAILED: <msg>` on the first failure.

Checks (tolerance 1e-6):
1. src == dst (same 4 points) -> H is approximately the identity after dividing by h22; applyH(src[i]) equals src[i].
2. A unit square mapped to a translated+scaled rectangle: corners map exactly.
3. A perspective trapezoid: pick 4 src points (square) and 4 arbitrary dst points forming a trapezoid; compute H; applyH(src[i]) ≈ dst[i] for all i.
4. invertH round trip: applyH(invertH(H), dst[i]) ≈ src[i].
5. Degenerate input (two identical points) throws.

Respond ONLY with the two files, each in a code block with header:

```src/homography.js
...
```

```tools/test_homography.mjs
...
```