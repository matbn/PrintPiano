// Node test script for src/homography.js
import { computeHomography, applyH, invertH } from '../src/homography.js';

const TOL = 1e-6;
let checks = 0;

function fail(msg) {
  console.log(`FAILED: ${msg}`);
  process.exit(1);
}

function assertClose(actual, expected, msg) {
  checks++;
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > TOL) {
    fail(`${msg}: expected ${expected}, got ${actual}`);
  }
}

function assertPoint(p, q, msg) {
  assertClose(p.x, q.x, `${msg} (x)`);
  assertClose(p.y, q.y, `${msg} (y)`);
}

function assertThrows(fn, msg) {
  checks++;
  try {
    fn();
  } catch {
    return;
  }
  fail(`${msg}: expected a throw`);
}

// 1) src == dst -> H is approximately the identity (after dividing by h22)
const square = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }];
const H0 = computeHomography(square, square);
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
for (let i = 0; i < 9; i++) {
  assertClose(H0[i] / H0[8], identity[i], `identity H[${i}]`);
}
for (const p of square) {
  assertPoint(applyH(H0, p.x, p.y), p, 'identity applyH');
}

// 2) unit square -> translated + scaled rectangle
const src2 = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
const dst2 = [{ x: 2, y: 1 }, { x: 6, y: 1 }, { x: 6, y: 4 }, { x: 2, y: 4 }];
const H2 = computeHomography(src2, dst2);
for (let i = 0; i < 4; i++) {
  assertPoint(applyH(H2, src2[i].x, src2[i].y), dst2[i], `rectangle corner ${i}`);
}

// 3) perspective trapezoid
const src3 = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
const dst3 = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 3, y: 2 }, { x: 1, y: 2 }];
const H3 = computeHomography(src3, dst3);
for (let i = 0; i < 4; i++) {
  assertPoint(applyH(H3, src3[i].x, src3[i].y), dst3[i], `trapezoid corner ${i}`);
}

// 4) invertH round trip
const H3inv = invertH(H3);
for (let i = 0; i < 4; i++) {
  assertPoint(applyH(H3inv, dst3[i].x, dst3[i].y), src3[i], `inverse corner ${i}`);
}

// 5) degenerate input (two identical points) throws
assertThrows(() => computeHomography(
  [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }],
  [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]
), 'degenerate input');

console.log(`OK (${checks} checks)`);
