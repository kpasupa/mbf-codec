# mbf-codec

Convert between **Microsoft Binary Format (MBF)** and JavaScript numbers — the floating-point
format used by **GW-BASIC, QuickBASIC, and BASICA** in random-access data files via
`MKS$`/`MKD$`/`CVS`/`CVD` (and `MKI$`/`CVI` for 16-bit integers).

If you're reading or writing old BASIC `.DAT` files, MBF is the reason your numbers look like
garbage — it is **not** IEEE-754. This library does the conversion correctly, including the
parts most naive implementations get wrong.

- **Zero dependencies**, pure ES module, works in browsers and Node.
- **Byte-exact**, verified against ~28,700 real GW-BASIC records.
- Handles the **MBF-double precision gap** (56-bit mantissa vs IEEE-754's 53-bit) with an
  exact-decimal encoder, so money values round-trip losslessly.

## Install

```bash
npm install mbf-codec
```

Or drop `src/mbf-codec.js` into any project and `import` it directly.

## Usage

```js
import { cvi, mki, cvs, mks, cvd, mkd, mkdDecimal } from 'mbf-codec';

// ── 16-bit integers (MKI$ / CVI) ──
cvi(new Uint8Array([0x39, 0x05]));   // → 1337
mki(1337);                            // → Uint8Array [0x39, 0x05]

// ── single precision, 4 bytes (MKS$ / CVS) ──
const s = mks(31052026);              // a packed ddmmyy date, say
cvs(s);                               // → 31052026  (exact: integers ≤ 2^24 are lossless)

// ── double precision, 8 bytes (MKD$ / CVD) ──
const d = cvd(bytesFromFile);         // → 1375933.87
mkdDecimal('1375933.87');             // → Uint8Array, the exact MBF double for that decimal
```

## API

| Function | Direction | Notes |
|----------|-----------|-------|
| `cvi(bytes, offset = 0)` | 2 bytes → int16 | little-endian, signed |
| `mki(value)` | int16 → 2 bytes | little-endian |
| `cvs(bytes)` | 4 bytes → number | MBF single → JS number |
| `mks(value)` | number → 4 bytes | exact inverse of `cvs` |
| `cvd(bytes)` | 8 bytes → number | MBF double → JS number |
| `mkd(value)` | number → 8 bytes | convenience; see precision note |
| `mkdDecimal(string)` | decimal string → 8 bytes | **lossless** path for decimals |
| `mbfDoubleFromRational(num, den)` | BigInt ratio → 8 bytes | nearest MBF double, round-half-to-even |

All byte values are `Uint8Array`. All functions are pure and side-effect-free.

## The precision gotcha (read this if you write doubles)

MBF double has a **56-bit** mantissa; IEEE-754 double (a JS `number`) has **53 bits**. So a value
loaded from MBF into a JS `number` can lose the low ~3 bits, and re-encoding that `number` won't
reproduce the original bytes.

**For exact round-trips of decimal data (money, prices), encode from the original decimal _string_:**

```js
mkdDecimal('945890.71');   // ✅ exact
mkd(945890.71);            // ⚠ goes through a JS number first — may differ in the lowest bits
```

In a test over 28,729 real records, `mkdDecimal` reproduced the stored bytes for **99.99%** of
amounts; the remainder were source values stored with more than two decimal places (genuinely
beyond what a 2-dp re-encode can represent), not encoder error.

> Tip for in-place file editors: only re-encode fields the user actually changed, and copy the
> original bytes for untouched fields. Then unchanged values stay byte-identical no matter what.

## Format reference

MBF single (4 bytes) and double (8 bytes), little-endian mantissa:

```
single:  [ m0  m1  m2|sign  exponent ]      exponent bias 128, implicit leading 1
double:  [ m0  m1  m2  m3  m4  m5  m6|sign  exponent ]
```

The exponent is the **last** byte; the sign is the top bit of the byte before it; the mantissa
has an implicit leading 1 bit. Exponent 0 means the value is 0.

## License

MIT © kpasupa
