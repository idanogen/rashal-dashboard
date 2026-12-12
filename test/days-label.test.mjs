import test from 'node:test';
import assert from 'node:assert/strict';
import { daysCountLabel, daysAgoLabel } from '../src/lib/days-label.ts';

test('daysCountLabel: היום, יום אחד, יומיים, N ימים', () => {
  assert.equal(daysCountLabel(0), 'היום');
  assert.equal(daysCountLabel(1), 'יום אחד');
  assert.equal(daysCountLabel(2), 'יומיים');
  assert.equal(daysCountLabel(3), '3 ימים');
  assert.equal(daysCountLabel(14), '14 ימים');
});

test('daysAgoLabel: לפני יום אחד ולא "לפני 1 ימים"', () => {
  assert.equal(daysAgoLabel(0), 'היום');
  assert.equal(daysAgoLabel(1), 'לפני יום אחד');
  assert.equal(daysAgoLabel(2), 'לפני יומיים');
  assert.equal(daysAgoLabel(5), 'לפני 5 ימים');
});

test('אף ניסוח לא מצמיד 1 או 2 למילה ימים', () => {
  for (const d of [1, 2]) {
    assert.doesNotMatch(daysCountLabel(d), /\d/);
    assert.doesNotMatch(daysAgoLabel(d), /\d/);
  }
});
