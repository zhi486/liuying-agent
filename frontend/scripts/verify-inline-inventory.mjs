import { readFileSync, readdirSync } from 'node:fs';
import { collectInlineInventory } from './design-inline-inventory.mjs';
import { findStyleRegressions } from './design-style-inventory.mjs';

const root = new URL('../src/', import.meta.url);
function collect(directory = '') {
  return readdirSync(new URL(directory, root), { withFileTypes: true }).flatMap((entry) => {
    const file = directory + entry.name;
    if (file === 'features/design-lab') return [];
    if (entry.isDirectory()) return collect(file + '/');
    if (!file.endsWith('.tsx') || file.endsWith('.test.tsx')) return [];
    return Object.entries(collectInlineInventory(readFileSync(new URL(file, root), 'utf8'), file));
  });
}
const current = Object.fromEntries(collect().sort(([a], [b]) => a.localeCompare(b)));
if (process.argv.includes('--print-current')) {
  console.log(JSON.stringify(current, null, 2));
} else {
  const baseline = JSON.parse(
    readFileSync(new URL('./design-inline-baseline.json', import.meta.url), 'utf8'),
  );
  const regressions = findStyleRegressions(current, baseline);
  for (const { key, added } of regressions)
    console.error('新增未登记内联样式 +' + added + ': ' + key);
  if (regressions.length) process.exitCode = 1;
  else console.log('TSX内联设计属性及间接style引用无新增未登记用法。');
}
