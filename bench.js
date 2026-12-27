'use strict';
// End-to-end performance test: generate deterministic input profiles, run
// `node main.ts <file>` as a child process, report best wall time of 3 runs
// (includes Node startup, file read and stdout write to a file).
// Usage: node bench.js [sizeMB]   (default 16)
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const sizeMB = Number(process.argv[2] || 16);
const target = Math.floor(sizeMB * 1024 * 1024);

let seed = 42;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const words = [
  'the', 'quick', 'brown', 'fox', 'jumps', 'over', 'lazy', 'dog',
  'performance', 'whitespace', 'squeezer', 'node', 'buffer', 'stream',
  'data', 'hello', 'world', 'lorem', 'ipsum', 'dolor',
];
const pick = () => words[(rnd() * words.length) | 0];
const line = (sep) => {
  let l = '';
  for (let i = 0; i < 12; i++) l += (i ? sep() : '') + pick();
  return l + '\n';
};

const profiles = {
  clean: () => line(() => ' '),
  messy: () =>
    ' '.repeat((rnd() * 4) | 0) +
    line(() => [' ', '  ', '   ', '\t', ' \t ', '    '][(rnd() * 6) | 0]).slice(0, -1) +
    ' '.repeat((rnd() * 3) | 0) +
    '\n',
  dense: () =>
    ' '.repeat(50 + ((rnd() * 200) | 0)) +
    '\t'.repeat((rnd() * 20) | 0) +
    pick() +
    ' '.repeat(50 + ((rnd() * 200) | 0)) +
    '\n',
  tabs: () => line(() => '\t'),
  short: () => '  ' + pick() + '\n\n   \n' + pick() + '  ' + pick() + ' \n',
  unicode: () => {
    let l = '';
    for (let i = 0; i < 12; i++) l += (i ? '  ' : '') + '你好世界' + pick() + 'émoji😀';
    return '  ' + l + ' \n';
  },
  longtok: () => 'a'.repeat(200) + '  ' + 'b'.repeat(200) + '\t' + 'c'.repeat(200) + ' \n',
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-squeezer-bench-'));
const inPath = path.join(dir, 'input.txt');
const outPath = path.join(dir, 'output.txt');

console.log(`profile      inMB   outMB  bestWallMs`);
for (const [name, gen] of Object.entries(profiles)) {
  const parts = [];
  let n = 0;
  while (n < target) {
    const s = gen();
    parts.push(s);
    n += s.length;
  }
  const input = Buffer.from(parts.join(''), 'utf8').subarray(0, target);
  fs.writeFileSync(inPath, input);
  let best = Infinity;
  let outSize = 0;
  for (let r = 0; r < 3; r++) {
    const fd = fs.openSync(outPath, 'w');
    const t = process.hrtime.bigint();
    const res = spawnSync(process.execPath, [path.join(__dirname, 'main.ts'), inPath], {
      stdio: ['ignore', fd, 'inherit'],
    });
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    fs.closeSync(fd);
    if (res.status !== 0) throw new Error(`${name}: exit ${res.status}`);
    best = Math.min(best, ms);
    outSize = fs.statSync(outPath).size;
  }
  console.log(
    `${name.padEnd(12)} ${(input.length / 1048576).toFixed(1).padStart(5)}  ` +
      `${(outSize / 1048576).toFixed(2).padStart(6)}  ${best.toFixed(1).padStart(9)}`
  );
}
fs.rmSync(dir, { recursive: true, force: true });
