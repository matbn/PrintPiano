/**
 * Node test for src/calibration.js.
 * Run: node tools/test_calibration.mjs
 */

import { CORNER_ORDER, PaperCalibration } from '../src/calibration.js';

let checks = 0;

function ok(cond, msg) {
  checks += 1;
  if (!cond) {
    console.error(`FAILED: ${msg}`);
    process.exit(1);
  }
}

function eq(actual, expected, msg) {
  ok(
    actual === expected,
    `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`
  );
}

function deepEqPoints(actual, expected, msg) {
  ok(Array.isArray(actual) && actual.length === expected.length, `${msg} (length)`);
  for (let i = 0; i < expected.length; i += 1) {
    eq(actual[i].x, expected[i].x, `${msg} [${i}].x`);
    eq(actual[i].y, expected[i].y, `${msg} [${i}].y`);
  }
}

// --- 1. New instance -------------------------------------------------------
{
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  eq(cal.state, 'idle', '1. new instance state is idle');
  eq(cal.points.length, 0, '1. new instance has no points');
  eq(cal.nextCorner(), null, '1. new instance nextCorner is null');
}

// --- 2. begin() ------------------------------------------------------------
{
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  cal.begin();
  eq(cal.state, 'collecting', '2. begin() sets state to collecting');
  eq(cal.nextCorner(), 'tl', '2. begin() nextCorner is tl');
  eq(cal.points.length, 0, '2. begin() clears points');
}

// --- 3. Scale conversion ---------------------------------------------------
{
  const rect = { left: 10, top: 20, width: 800, height: 600 };
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  cal.begin();
  cal.click(10 + 400, 20 + 300, rect);
  deepEqPoints(cal.points, [{ x: 800, y: 600 }], '3. click scales CSS px to backing px');
  eq(cal.nextCorner(), 'tr', '3. nextCorner is tr after first click');
  eq(cal.state, 'collecting', '3. still collecting after first click');
}

// --- 4. Clicks while idle are ignored --------------------------------------
{
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  cal.click(100, 100, rect);
  cal.click(200, 200, rect);
  eq(cal.points.length, 0, '4. clicks while idle are ignored');
  eq(cal.state, 'idle', '4. state stays idle after clicks');
  eq(cal.nextCorner(), null, '4. nextCorner stays null while idle');
}

// --- 5. Complete 4 clicks --------------------------------------------------
{
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  let calls = 0;
  let received = null;
  const cal = new PaperCalibration({
    canvasW: 1600,
    canvasH: 1200,
    onComplete: (pts) => {
      calls += 1;
      received = pts;
    },
  });
  cal.begin();

  const clicks = [
    [10, 10],
    [700, 10],
    [700, 500],
    [10, 500],
  ];
  const expected = clicks.map(([x, y]) => ({ x: x * 2, y: y * 2 }));

  eq(cal.click(...clicks[0], rect), 'tl', '5. first click collects tl');
  eq(cal.nextCorner(), 'tr', '5. nextCorner tr');
  eq(cal.click(...clicks[1], rect), 'tr', '5. second click collects tr');
  eq(cal.nextCorner(), 'br', '5. nextCorner br');
  eq(cal.click(...clicks[2], rect), 'br', '5. third click collects br');
  eq(cal.nextCorner(), 'bl', '5. nextCorner bl');
  eq(cal.click(...clicks[3], rect), 'bl', '5. fourth click collects bl');

  eq(cal.state, 'done', '5. state is done after 4th click');
  eq(calls, 1, '5. onComplete called exactly once');
  ok(Array.isArray(received) && received.length === 4, '5. onComplete got 4 points');
  deepEqPoints(received, expected, '5. onComplete points in CORNER_ORDER');
  deepEqPoints(cal.points, expected, '5. stored points in CORNER_ORDER');
  eq(cal.nextCorner(), null, '5. nextCorner is null when done');

  // Extra click after done must be ignored.
  cal.click(50, 50, rect);
  eq(cal.points.length, 4, '5. clicks after done are ignored');
  eq(calls, 1, '5. onComplete still called once');
}

// --- 6. reset() ------------------------------------------------------------
{
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  cal.begin();
  cal.click(10, 10, rect);
  cal.click(20, 20, rect);
  cal.reset();
  eq(cal.state, 'idle', '6. reset() sets state to idle');
  eq(cal.points.length, 0, '6. reset() clears points');
  eq(cal.nextCorner(), null, '6. reset() nextCorner is null');

  // begin() after reset restarts cleanly.
  cal.begin();
  eq(cal.state, 'collecting', '6. begin() after reset works');
  eq(cal.nextCorner(), 'tl', '6. begin() after reset starts at tl');
}

// --- 7. points getter returns a copy ---------------------------------------
{
  const rect = { left: 0, top: 0, width: 800, height: 600 };
  const cal = new PaperCalibration({ canvasW: 1600, canvasH: 1200 });
  cal.begin();
  cal.click(100, 100, rect);

  const snapshot = cal.points;
  ok(snapshot !== cal.points, '7. points getter returns a new array');
  snapshot[0].x = -1;
  snapshot[0].y = -1;
  snapshot.push({ x: 9999, y: 9999 });

  deepEqPoints(cal.points, [{ x: 200, y: 200 }], '7. mutating the copy does not affect internal state');
  eq(cal.nextCorner(), 'tr', '7. internal state unaffected by copy mutation');
}

// --- Sanity: CORNER_ORDER export ------------------------------------------
{
  ok(Array.isArray(CORNER_ORDER), 'CORNER_ORDER is an array');
  eq(CORNER_ORDER.length, 4, 'CORNER_ORDER has 4 entries');
  eq(CORNER_ORDER.join(','), 'tl,tr,br,bl', 'CORNER_ORDER content');
}

console.log(`OK (${checks} checks)`);
