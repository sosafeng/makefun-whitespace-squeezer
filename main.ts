// Whitespace Squeezer — fastest entry.
// Usage: node main.ts <input-file>   (result written to stdout)
//
// Spec: input is a UTF-8 file (0-50 MB) with \n line endings. Collapse every
// run of spaces/tabs to a single space, trim each line, keep empty lines and
// the line structure, and do not add a trailing newline the input lacks.
//
// Only bytes 0x09 (tab), 0x0A (newline) and 0x20 (space) are special; every
// other byte — including all bytes of multi-byte UTF-8 sequences and other
// Unicode spaces — is content and passes through untouched, so the output
// is byte-faithful UTF-8.
//
// Two paths, chosen by measured CPU cost (see README):
//  1. Already-clean fast path: if there is no tab (native memchr), no edge
//     space, and no "  ", " \n" or "\n " (one native regex scan over a
//     latin1 view of the buffer), the input is already squeezed and is
//     written back as-is. This is ~10x cheaper than scanning in JS.
//  2. In-place compaction: a single pass over a Uint8Array view, write
//     index never passing the read index, zero extra allocation. Content
//     runs are consumed four bytes at a time with a SWAR test for
//     "any byte <= 0x20"; short runs fall back to a byte loop whose only
//     test is `byte > 0x20`.
import { readFileSync, writeSync } from "node:fs";

const buf: Buffer = readFileSync(process.argv[2]);
const len: number = buf.length;
let w: number = len; // bytes to write; compaction path lowers this

const clean: boolean =
  len < 16384
    ? false // tiny input: the JS pass is cheaper than the native checks
    : buf[0] !== 32 &&
      buf[len - 1] !== 32 &&
      buf.indexOf(9) === -1 &&
      !/ {2}| \n|\n /.test(buf.toString("latin1"));

if (!clean && len > 0) {
  const a: Uint8Array = new Uint8Array(buf.buffer, buf.byteOffset, len);
  const dv: DataView = new DataView(buf.buffer, buf.byteOffset, len);
  w = 0; // write index
  let i: number = 0; // read index

  while (i < len) {
    let c: number = a[i];
    // Skip leading spaces/tabs of a line (trim left).
    while (c === 32 || c === 9) {
      i++;
      if (i >= len) break;
      c = a[i];
    }
    if (i >= len) break;
    if (c === 10) {
      // Empty (or whitespace-only) line: keep it.
      a[w++] = 10;
      i++;
      continue;
    }
    // Inside a line with content.
    for (;;) {
      // Content run, eight bytes at a time (two SWAR words per loop
      // iteration, halving loop overhead on long tokens) while none of
      // them is <= 0x20 (space, tab, newline and other control bytes all
      // end the run). A clean first word is still consumed when only the
      // second word is dirty, so no tested work is thrown away.
      while (i + 8 <= len) {
        const x: number = dv.getUint32(i, true);
        if (((x - 0x21212121) & ~x & 0x80808080) !== 0) break;
        const y: number = dv.getUint32(i + 4, true);
        if (w !== i) dv.setUint32(w, x, true);
        w += 4;
        i += 4;
        if (((y - 0x21212121) & ~y & 0x80808080) !== 0) break;
        if (w !== i) dv.setUint32(w, y, true);
        w += 4;
        i += 4;
      }
      while (i + 4 <= len) {
        const x: number = dv.getUint32(i, true);
        if (((x - 0x21212121) & ~x & 0x80808080) !== 0) break;
        if (w !== i) dv.setUint32(w, x, true);
        w += 4;
        i += 4;
      }
      while (i < len && a[i] > 32) a[w++] = a[i++];
      if (i >= len) break;
      c = a[i];
      if (c === 10) {
        a[w++] = 10;
        i++;
        break;
      }
      if (c < 32 && c !== 9) {
        // Other control bytes are content, not whitespace.
        a[w++] = c;
        i++;
        continue;
      }
      // A run of spaces/tabs: emit one space only if more content follows
      // on this line; otherwise it is trailing whitespace and is trimmed.
      do {
        i++;
      } while (i < len && (a[i] === 32 || a[i] === 9));
      if (i >= len) break;
      if (a[i] === 10) {
        a[w++] = 10;
        i++;
        break;
      }
      a[w++] = 32;
    }
  }
}

// One synchronous write of the result (loop only if the OS accepts a
// partial write, e.g. a full pipe).
let off: number = 0;
while (off < w) {
  off += writeSync(1, buf, off, w - off);
}
