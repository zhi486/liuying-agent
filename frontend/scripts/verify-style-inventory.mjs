import { readFileSync, readdirSync } from 'node:fs';
import { collectStyleInventory, findStyleRegressions } from './design-style-inventory.mjs';

const root = new URL('../src/', import.meta.url);
const excluded = new Set(['design-system/tokens.css', 'design-system/themes.css']);
const kind = process.argv.includes('--colors') ? 'colors' : 'typography';

function collect(directory = '') {
  return readdirSync(new URL(directory, root), { withFileTypes: true }).flatMap((entry) => {
    const file = directory + entry.name;
    if (file === 'features/design-lab') return [];
    if (entry.isDirectory()) return collect(file + '/');
    if (!file.endsWith('.css') || excluded.has(file)) return [];
    return Object.entries(
      collectStyleInventory(readFileSync(new URL(file, root), 'utf8'), file, kind),
    );
  });
}

const current = Object.fromEntries(collect().sort(([left], [right]) => left.localeCompare(right)));
if (process.argv.includes('--print-current')) {
  console.log(JSON.stringify(current, null, 2));
} else {
  const baseline = JSON.parse(
    readFileSync(
      new URL(
        kind === 'colors' ? './design-color-baseline.json' : './design-style-baseline.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const regressions = findStyleRegressions(current, baseline);
  for (const { key, added } of regressions) console.error('新增未登记规格 +' + added + ': ' + key);
  if (regressions.length) process.exitCode = 1;
  else
    console.log(
      `CSS ${kind === 'colors' ? '显式颜色属性' : '字号、字重、行高和圆角'}无新增未登记硬编码；存量不等于已认可规格。`,
    );
}
