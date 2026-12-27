# makefun-whitespace-squeezer

[![make.fun · u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/sosafeng/makefun-whitespace-squeezer/rank.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36/sosafeng/makefun-whitespace-squeezer/reward.svg)](https://make.fun/bounty/u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36?utm_source=github&utm_medium=readme&utm_campaign=u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36)

Entry for the make.fun bounty **Whitespace Squeezer — fastest**
(`u-hazel-marten-61-8892-whitespace-squeezer-fastest-3c064f36`, $2,
ends 2026-12-28 11:00 UTC). Ranked by least CPU among passing entries.

A whitespace squeezer in TypeScript for Node.js (standard library only,
no dependencies; erasable types only, runs directly via type stripping), tuned for minimum CPU time.

## Spec

- Input: path in `argv[2]`, a UTF-8 file of 0–50 MB with `\n` line endings.
- Collapse every run of spaces/tabs to a single space.
- Trim each line (leading/trailing spaces/tabs removed).
- Empty lines stay empty; the line structure is unchanged.
- No trailing newline is added if the input lacks one.
- Output to stdout, exit code 0.

Only bytes `0x09`, `0x0A` and `0x20` are special. Every other byte —
including all bytes of multi-byte UTF-8 sequences, non-breaking spaces and
other Unicode spaces — is content and passes through untouched, so the
output is byte-faithful UTF-8.

## Usage

```sh
node main.ts input.txt > squeezed.txt
```

Example (␣ = space, ⇥ = tab):

```text
in : ␣␣the␣␣␣quick⇥⇥brown␣␣␣␣fox␣␣\n␣␣␣\n␣jumps␣␣over
out: the␣quick␣brown␣fox\n\njumps␣over        (no trailing newline added)
```

## How it is fast

Two paths, chosen from measured CPU costs:

1. **Already-clean fast path.** If the file has no tab (native `memchr`
   via `Buffer.indexOf`), no leading/trailing space, and no `␣␣`, `␣\n`
   or `\n␣` (one native regex scan over a latin1 view of the buffer —
   latin1 maps bytes 1:1, so this is exact for UTF-8 content), the input
   is already squeezed and is written back as-is. Native scanning is
   roughly an order of magnitude cheaper per byte than a JS loop.
2. **In-place compaction.** Otherwise, a single pass over a `Uint8Array`
   view of the buffer; the write index never passes the read index, so
   there is zero extra allocation. Content runs are consumed eight bytes
   at a time (two SWAR words per loop iteration) with a SWAR test for "any byte ≤ 0x20"
   (`(x - 0x21212121) & ~x & 0x80808080`), falling back to a byte loop
   whose only test is `byte > 0x20`. A whitespace run emits one space
   only when more content follows on the same line, which implements
   collapse + trim in the same pass.

Things that were measured and rejected:

- **Regex `replace` for the whole job** (latin1 string, collapse + trim
  passes): fastest when almost nothing matches, but 5–8× slower than the
  byte loop on messy/tab-heavy input, because every match pays JS-level
  replace overhead. Worst-case behaviour matters more than best case.
- **`Buffer.indexOf('  ')`-style string search** for the clean check:
  partial matches at every single space make it far slower than the
  regex scan.
- **Chunk copying via `indexOf` per token**: call overhead per word, and
  searching for a tab that does not exist rescans to EOF every token
  unless positions are cached.
- **Per-byte state machine** and **counting adaptive run-length
  switches**: both add a test/increment to every byte.

The result is written with a single synchronous `writeSync` (looping only
on partial writes), and the only module loaded is `node:fs`, to keep
startup CPU down.

## Measured performance

End-to-end child-process CPU (user + system, best of 3, includes Node
startup, reading the file and writing stdout to a file), 50 MiB inputs,
on the development machine (Node 24; the code uses only Node 22 stdlib
APIs). "v1" is the plain byte-loop version before the clean fast path and
SWAR core; outputs are byte-identical between versions.

| profile   | output    | v1 CPU ms | v2 CPU ms |
|-----------|-----------|----------:|----------:|
| clean     | 50.00 MiB |     377.2 |     259.4 |
| messy     | 40.75 MiB |     455.0 |     454.4 |
| dense-ws  |  1.01 MiB |     213.6 |     217.6 |
| tabs      | 50.00 MiB |     375.1 |     391.8 |
| short     | 37.46 MiB |     348.4 |     355.9 |
| unicode   | 48.02 MiB |     299.1 |     275.7 |
| long-tok  | 49.83 MiB |     263.7 |     239.1 |

Reproduce with `node bench.js [sizeMB]` (wall time, best of 3 per
profile). Absolute numbers vary with machine load; the clean/unicode/
long-token wins and the messy tie are consistent.

## Tests

```sh
node test.js   # 88 checks: edge cases, seeded fuzz vs a reference
               # implementation, and a ~4 MB structured input
node bench.js  # performance profiles (default 16 MiB each)
```

## License

MIT — see [LICENSE](LICENSE).
