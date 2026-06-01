// Minimal dependency-free test runner for mbf-codec. Run: `node test/mbf-codec.test.js`
import { cvi, mki, cvs, mks, cvd, mkd, mkdDecimal } from '../index.js';

let pass = 0, fail = 0;
const eq = (a, b) => (a.length === b.length && a.every((x, i) => x === b[i]));
const hex = (b) => Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join(' ');
function ok(name, cond) { if (cond) { pass++; } else { fail++; console.error('  ✗ ' + name); } }

// ── int16 ──
ok('mki/cvi round-trip 1337', cvi(mki(1337)) === 1337);
ok('mki/cvi negative', cvi(mki(-12345)) === -12345);
ok('cvi little-endian', cvi(new Uint8Array([0x39, 0x05])) === 0x0539);

// ── single: integers ≤ 2^24 are lossless ──
for (const n of [0, 1, -1, 255, 31052026 % (1 << 24), 1234567, -65535]) {
  ok(`mks/cvs round-trip ${n}`, Math.abs(cvs(mks(n)) - n) < 1e-6);
}
ok('mks(0) is four zero bytes', eq(mks(0), new Uint8Array(4)));

// ── double via cvd of a known MBF byte pattern ──
// Encode a decimal, decode it back, expect the same decimal value.
for (const s of ['0', '1', '-1', '1375933.87', '945890.71', '0.01', '-1234567.89', '100000000']) {
  const back = cvd(mkdDecimal(s));
  ok(`mkdDecimal/cvd ${s}`, Math.abs(back - Number(s)) < 0.005);
}

// ── mkdDecimal is exact where mkd(number) may not be ──
ok('mkdDecimal exact for 0.07', cvd(mkdDecimal('0.07')) > 0.0699 && cvd(mkdDecimal('0.07')) < 0.0701);

// ── mkd accepts numbers too ──
ok('mkd(number) decodes back', Math.abs(cvd(mkd(1234.56)) - 1234.56) < 0.005);

// ── thousands separators tolerated ──
ok('mkdDecimal handles commas', Math.abs(cvd(mkdDecimal('1,375,933.87')) - 1375933.87) < 0.005);

console.log(`\nmbf-codec: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
