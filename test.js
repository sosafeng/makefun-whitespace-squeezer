'use strict';
// Correctness tests: spawn `node main.ts <file>` and compare stdout bytes
// exactly, plus exit code. Run: node test.js
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-squeezer-'));
const inputPath = path.join(dir, 'input.txt');
let passed = 0;
let failed = 0;

function run(input) {
  fs.writeFileSync(inputPath, input);
  const r = spawnSync(process.execPath, [path.join(__dirname, 'main.ts'), inputPath], {
    maxBuffer: 128 * 1024 * 1024,
  });
  return r;
}

function check(name, input, expected) {
  const r = run(Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8'));
  const exp = Buffer.isBuffer(expected) ? expected : Buffer.from(expected, 'utf8');
  if (r.status === 0 && r.stdout.equals(exp)) {
    passed++;
  } else {
    failed++;
    console.error(
      `FAIL ${name}: status=${r.status} stdout=${JSON.stringify(r.stdout.toString('utf8'))} ` +
        `expected=${JSON.stringify(exp.toString('utf8'))} stderr=${r.stderr.toString('utf8')}`
    );
  }
}

// Reference implementation (obviously correct, slow) for fuzz comparison.
function reference(buf) {
  const text = buf.toString('utf8');
  const trailing = text.endsWith('\n');
  const lines = text.split('\n');
  if (trailing) lines.pop();
  const out = lines.map((line) => line.replace(/[ \t]+/g, ' ').replace(/^ | $/g, ''));
  return Buffer.from(out.join('\n') + (trailing ? '\n' : ''), 'utf8');
}

check('empty file', '', '');
check('single newline', '\n', '\n');
check('only spaces, no newline', '     ', '');
check('only tabs and spaces', '\t \t  ', '');
check('ws-only lines keep structure', '   \n\t\n  \n', '\n\n\n');
check('ws-only last line no newline', 'a\n   ', 'a\n');
check('collapse spaces', 'a    b     c', 'a b c');
check('collapse tabs', 'a\t\tb\tc', 'a b c');
check('collapse mixed runs', 'a \t \t b\t  \tc', 'a b c');
check('single tab becomes space', 'a\tb', 'a b');
check('trim both ends', '   hello world   ', 'hello world');
check('trim tabs', '\t\thello\t\t', 'hello');
check('no trailing newline added', '  a  b  ', 'a b');
check('trailing newline kept', '  a  b  \n', 'a b\n');
check('multiple lines', '  a  b \n\tc\td\t\n   \n e ', 'a b\nc d\n\ne');
check('empty lines preserved', 'a\n\n\nb\n', 'a\n\n\nb\n');
check('already clean unchanged', 'the quick brown fox\njumps over\n', 'the quick brown fox\njumps over\n');
check('single word', 'hello', 'hello');
check('single char lines', ' a \n b \n c', 'a\nb\nc');
check('unicode preserved', '  你好   世界\t😀 é  \n', '你好 世界 😀 é\n');
check('nbsp not collapsed', 'a\u00a0\u00a0b', 'a\u00a0\u00a0b');
check('fullwidth space preserved', 'a\u3000\u3000b', 'a\u3000\u3000b');
check('punctuation untouched', '  a,b...  c!  ', 'a,b... c!');
check('long ws run', 'a' + ' '.repeat(10000) + 'b', 'a b');
check('long line', 'x'.repeat(100000) + '   ' + 'y'.repeat(100000), 'x'.repeat(100000) + ' ' + 'y'.repeat(100000));
check('many empty lines', '\n'.repeat(10000), '\n'.repeat(10000));
check('control char is content', 'a\x0bb\x0c  c', 'a\x0bb\x0c c');

// Seeded fuzz vs reference: random mixes of words, spaces, tabs, newlines, unicode.
let seed = 123456789;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pieces = ['a', 'hello', ' ', '  ', '\t', '\t \t', '\n', '你好', '😀', 'x'.repeat(50), '   ', '', 'é', '\n\n'];
for (let t = 0; t < 60; t++) {
  let s = '';
  const n = 1 + ((rnd() * 400) | 0);
  for (let i = 0; i < n; i++) s += pieces[(rnd() * pieces.length) | 0];
  check(`fuzz #${t}`, s, reference(Buffer.from(s, 'utf8')));
}

// Larger structured input (~4 MB) vs reference.
{
  let s = '';
  for (let i = 0; i < 60000; i++) {
    s += ' '.repeat(i % 5) + 'word' + (i % 97) + '\t'.repeat(i % 3) + '  next   token ' + '\n';
    if (i % 1000 === 0) s += '   \t  \n';
  }
  check('large structured', s, reference(Buffer.from(s, 'utf8')));
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
