import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDateTime, fmtTime, pct } from '../../js/format.js';

test('fmtDateTime uses Gregorian calendar, Latin digits and Riyadh time', () => {
  const s = fmtDateTime('2026-12-25T13:05:00Z'); // 16:05 in Riyadh
  assert.match(s, /25/);
  assert.match(s, /ديسمبر/);
  assert.match(s, /4:05/);
  assert.doesNotMatch(s, /[٠-٩]/, 'no Arabic-Indic digits');
  assert.doesNotMatch(s, /هـ|جمادى|رجب/, 'not Hijri');
});

test('fmtTime shows Riyadh time only', () => {
  assert.match(fmtTime('2026-12-25T13:05:00Z'), /^4:05/);
});

test('pct rounds and handles zero', () => {
  assert.equal(pct(0, 0), '0%');
  assert.equal(pct(1, 3), '33%');
  assert.equal(pct(2, 3), '67%');
  assert.equal(pct(5, 5), '100%');
});
