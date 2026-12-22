import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { qrSegments, qrText, parsePayload, tokenFromHash, LINK_ORIGIN, LINK_PATH } from '../../js/payload.js';

const qrcode = createRequire(import.meta.url)('../../vendor/qrcode.js');
const T = 'AbCdEfGhIjKl-nOpQrSt_v';

test('the card link is the short upper-case form', () => {
  assert.equal(LINK_ORIGIN, 'HTTPS://HUBKSA.GITHUB.IO');
  assert.equal(LINK_PATH, '/sara#');
  assert.equal(qrText(T), 'HTTPS://HUBKSA.GITHUB.IO/sara#' + T);
  assert.deepEqual(qrSegments(T), [['HTTPS://HUBKSA.GITHUB.IO', 'Alphanumeric'], ['/sara#' + T, 'Byte']]);
});

test('the link fits a 33x33 code at error correction Q, as small as the format allows', () => {
  const q = qrcode(0, 'Q');
  for (const [d, m] of qrSegments(T)) q.addData(d, m);
  q.make();
  assert.equal(q.getModuleCount(), 33);
});

test('reads the new link in every form a camera or browser may hand over', () => {
  for (const s of [
    'HTTPS://HUBKSA.GITHUB.IO/sara#' + T,
    'https://hubksa.github.io/sara#' + T,
    'https://hubksa.github.io/sara/#' + T,
    '  https://hubksa.github.io/sara/#' + T + '\n',
  ]) assert.equal(parsePayload(s), T, s);
});

test('still reads the old SARA: codes', () => {
  assert.equal(parsePayload('SARA:' + T), T);
});

test('refuses anything else', () => {
  for (const s of [
    '', null, undefined, 'https://example.com', T,
    'SARA:short', 'sara:' + T, 'SARA:' + T + 'x', 'SARA:' + T.slice(0, -1) + '+',
    'http://hubksa.github.io/sara#' + T,          // not https
    'https://hubksa.github.io.evil.com/sara#' + T, // look-alike host
    'https://evil.com/?https://hubksa.github.io/sara#' + T,
    'https://hubksa.github.io/other#' + T,
    'https://hubksa.github.io/sara#' + T + 'x',
    'https://hubksa.github.io/sara#' + T.slice(1),
    'https://hubksa.github.io/sara?x=1#' + T,
  ]) assert.equal(parsePayload(s), null, String(s));
});

test('takes the token from an opened link, and leaves tab names alone', () => {
  assert.equal(tokenFromHash('#' + T), T);
  for (const h of ['', '#', '#scan', '#dashboard', '#' + T + 'x', '#' + T.slice(1), '#SARA:' + T]) {
    assert.equal(tokenFromHash(h), null, h);
  }
});
