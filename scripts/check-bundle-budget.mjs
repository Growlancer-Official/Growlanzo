// scripts/check-bundle-budget.mjs
// Fails if any single JS chunk exceeds the per-chunk budget or if the total
// shipped JS exceeds the total budget. Run after `npm run build`.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
const PER_CHUNK_KB = 400;   // no single JS chunk may exceed this
const TOTAL_JS_KB  = 7000;  // total shipped JS (gzipped-ish upper bound)

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, out);
    else if (name.endsWith('.js')) out.push({ path: p, size: s.size });
  }
  return out;
}

const files = walk(DIST);
let total = 0;
const violations = [];
for (const f of files) {
  total += f.size;
  if (f.size > PER_CHUNK_KB * 1024) violations.push(`${f.path}: ${(f.size/1024).toFixed(0)} KB > ${PER_CHUNK_KB} KB`);
}
if (total > TOTAL_JS_KB * 1024) violations.push(`total JS: ${(total/1024).toFixed(0)} KB > ${TOTAL_JS_KB} KB`);

if (violations.length) {
  console.error('Bundle budget FAILED:');
  for (const v of violations) console.error('  - ' + v);
  process.exit(1);
}
console.log(`Bundle budget OK: ${files.length} JS files, ${(total/1024).toFixed(0)} KB total, largest ${(Math.max(...files.map(f=>f.size))/1024).toFixed(0)} KB.`);