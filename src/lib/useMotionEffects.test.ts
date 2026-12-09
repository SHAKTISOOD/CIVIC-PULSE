import test from 'node:test';
import assert from 'node:assert/strict';
import { easeOutCubic, interpolateCount } from './useMotionEffects.ts';

test('easeOutCubic clamps boundaries and decelerates smoothly', () => {
  assert.equal(easeOutCubic(-0.2), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(1.5), 1);
  assert.ok(easeOutCubic(0.5) > 0.5 && easeOutCubic(0.5) < 1);
});

test('interpolateCount formats integer and decimal count-ups accurately', () => {
  assert.equal(interpolateCount(0, 100, 0), 0);
  assert.equal(interpolateCount(0, 100, 1), 100);
  assert.equal(interpolateCount(0, 100, 0.5), 88);
  assert.equal(interpolateCount(0, 1.8, 1, 1), 1.8);
  assert.equal(interpolateCount(20, 80, 0.5, 0), 73);
});
