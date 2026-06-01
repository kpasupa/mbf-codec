// mbf-codec — Microsoft Binary Format (MBF) ⇄ IEEE-754, the number format used by
// GW-BASIC / QuickBASIC / BASICA random-access files via MKS$/MKD$/CVS/CVD and MKI$/CVI.
//
// MBF is NOT IEEE-754. For single (4 bytes) and double (8 bytes): exponent has bias 128, an
// implicit leading mantissa 1, the exponent is the LAST byte, and the sign is the top bit of
// the byte before it. Layout is little-endian within the mantissa.
//
// All functions are pure and dependency-free. Bytes are Uint8Array.
// Verified byte-exact against ~28,700 real GW-BASIC records.

// ───────────────────────── int16 (MKI$ / CVI) ──────────────────────────────
/** CVI: 2 little-endian bytes → signed 16-bit integer. */
export function cvi(bytes, offset = 0) {
  const v = bytes[offset] | (bytes[offset + 1] << 8);
  return v & 0x8000 ? v - 0x10000 : v;
}
/** MKI$: signed 16-bit integer → 2 little-endian bytes. */
export function mki(value) {
  const v = value & 0xffff;
  return new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
}

// ───────────────────────── single, 4 bytes (MKS$ / CVS) ─────────────────────
/** CVS: 4 MBF single bytes → JS number. */
export function cvs(b) {
  const exponent = b[3];
  if (exponent === 0) return 0;
  const sign = b[2] & 0x80 ? 1 : 0;
  const mantissa = 0x800000 | ((b[2] & 0x7f) << 16) | (b[1] << 8) | b[0];
  const value = (mantissa / 16777216) * Math.pow(2, exponent - 128);
  return sign ? -value : value;
}

/** MKS$: JS number → 4 MBF single bytes. Exact inverse of cvs (lossless for values an MBF
 *  single can represent, e.g. integers up to 2^24). Throws RangeError on exponent overflow. */
export function mks(value) {
  if (value === 0) return new Uint8Array(4);
  const sign = value < 0 ? 0x80 : 0;
  const [m, e] = frexp(Math.abs(value)); // value = m * 2^e, m in [0.5, 1)
  let exponent = e + 128;
  let mantissa = Math.round(m * (1 << 24)); // 24-bit, top bit set
  if (mantissa === 1 << 24) { mantissa >>= 1; exponent += 1; }
  if (exponent < 1 || exponent > 255) throw new RangeError(`MBF single exponent out of range: ${exponent}`);
  mantissa &= 0x7fffff; // strip implicit leading 1
  return new Uint8Array([
    mantissa & 0xff,
    (mantissa >> 8) & 0xff,
    ((mantissa >> 16) & 0x7f) | sign,
    exponent,
  ]);
}

// ───────────────────────── double, 8 bytes (MKD$ / CVD) ─────────────────────
/** CVD: 8 MBF double bytes → JS number. */
export function cvd(b) {
  const exponent = b[7];
  if (exponent === 0) return 0;
  const sign = b[6] & 0x80 ? 1 : 0;
  const m =
    0x80000000000000n |
    (BigInt(b[6] & 0x7f) << 48n) |
    (BigInt(b[5]) << 40n) | (BigInt(b[4]) << 32n) |
    (BigInt(b[3]) << 24n) | (BigInt(b[2]) << 16n) |
    (BigInt(b[1]) << 8n) | BigInt(b[0]);
  const value = (Number(m) / Math.pow(2, 56)) * Math.pow(2, exponent - 128);
  return sign ? -value : value;
}

/** MKD$: JS number → 8 MBF double bytes.
 *  ⚠ MBF double has a 56-bit mantissa, wider than IEEE-754's 53-bit. Encoding from a JS number
 *  can therefore lose the low ~3 bits. For exact round-trips of decimal data (money, etc.) pass
 *  the value as a STRING and use {@link mkdDecimal} instead. */
export function mkd(value) {
  return mkdDecimal(typeof value === 'number' ? value.toString() : value);
}

/** MKD$ from an exact decimal string ("1234.56", "-1,234,567.89", "945890.712") → 8 MBF double
 *  bytes, choosing the nearest MBF double via exact BigInt math (round half to even). This is
 *  the lossless path for decimal values. */
export function mkdDecimal(value) {
  const text = typeof value === 'number' ? value.toString() : String(value);
  const { num, den } = decimalToRational(text);
  return mbfDoubleFromRational(num, den);
}

// ───────────────────────── internals ───────────────────────────────────────
/** frexp: returns [m, e] with value = m * 2^e and m in [0.5, 1). */
function frexp(value) {
  if (value === 0 || !isFinite(value)) return [value, 0];
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, value);
  let bits = (dv.getUint32(0) >>> 20) & 0x7ff;
  if (bits === 0) { // subnormal: normalize first
    dv.setFloat64(0, value * Math.pow(2, 64));
    bits = ((dv.getUint32(0) >>> 20) & 0x7ff) - 64;
  }
  const e = bits - 1022;
  return [value / Math.pow(2, e), e];
}

/** Nearest MBF double (8 bytes) to the exact rational numerator/denominator. */
export function mbfDoubleFromRational(numerator, denominator) {
  if (numerator === 0n) return new Uint8Array(8);
  const sign = numerator < 0n ? 0x80 : 0;
  const num = numerator < 0n ? -numerator : numerator;
  const den = denominator;

  // Find integer p with 2^(p-1) <= num/den < 2^p. Works for p < 0 too (values below 1): compare
  // num vs den*2^p by shifting whichever side keeps both operands integers.
  let p = num.toString(2).length - den.toString(2).length;
  const ge = (k) => { // is num/den >= 2^k ?  (num >= den*2^k)
    return k >= 0 ? num >= (den << BigInt(k)) : (num << BigInt(-k)) >= den;
  };
  while (ge(p)) p += 1;       // raise until 2^p > num/den
  while (!ge(p - 1)) p -= 1;  // lower until 2^(p-1) <= num/den

  const shift = 56 - p; // mantissa = round(num * 2^(56-p) / den)
  let topNum, topDen;
  if (shift >= 0) { topNum = num << BigInt(shift); topDen = den; }
  else { topNum = num; topDen = den << BigInt(-shift); }
  let mant = topNum / topDen;
  const rem = topNum - mant * topDen;
  const twice = rem * 2n;
  if (twice > topDen || (twice === topDen && (mant & 1n) === 1n)) mant += 1n; // round half to even

  let exponent = p + 128;
  if (mant === 1n << 56n) { mant >>= 1n; exponent += 1; }
  if (exponent < 1 || exponent > 255) throw new RangeError(`MBF double exponent out of range: ${exponent}`);
  mant &= 0x7fffffffffffffn; // strip implicit leading 1 (bit 55)

  const out = new Uint8Array(8);
  for (let i = 0; i < 6; i++) out[i] = Number((mant >> BigInt(8 * i)) & 0xffn);
  out[6] = Number((mant >> 48n) & 0x7fn) | sign;
  out[7] = exponent;
  return out;
}

/** Parse a decimal string to integer {num, den} (handles sign, thousands commas, fraction). */
function decimalToRational(text) {
  let s = String(text).trim().replace(/,/g, '');
  let sign = 1n;
  if (s[0] === '+') s = s.slice(1);
  else if (s[0] === '-') { sign = -1n; s = s.slice(1); }
  const [intPart, fracPart = ''] = s.split('.');
  const digits = (intPart || '0') + fracPart;
  const num = sign * BigInt(digits || '0');
  const den = 10n ** BigInt(fracPart.length);
  return { num, den };
}
