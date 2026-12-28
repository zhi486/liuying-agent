import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve('vite'));
const { parse, list } = viteRequire('postcss');
const properties = new Set([
  'font',
  'font-size',
  'font-weight',
  'line-height',
  'border-radius',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  'border-start-start-radius',
  'border-start-end-radius',
  'border-end-start-radius',
  'border-end-end-radius',
]);
const structural = new Set(['0', '50%', 'inherit', 'initial', 'unset', 'revert', 'normal']);
const colorProperties = new Set([
  'color',
  'background-color',
  'border-color',
  'border-top-color',
  'border-right-color',
  'border-bottom-color',
  'border-left-color',
  'border-inline-color',
  'border-block-color',
  'border-inline-start-color',
  'border-inline-end-color',
  'border-block-start-color',
  'border-block-end-color',
  'outline-color',
  'text-decoration-color',
  'caret-color',
  'accent-color',
  'fill',
  'stroke',
]);
const colorStructural = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'currentcolor',
  'transparent',
  'none',
  'auto',
]);

export function collectStyleInventory(source, file, kind = 'typography') {
  const counts = {};
  parse(source, { from: file }).walkDecls((declaration) => {
    if (kind === 'colors') {
      if (!colorProperties.has(declaration.prop.toLowerCase())) return;
      if (colorStructural.has(declaration.value.toLowerCase())) return;
      // 仅豁免无回退值的完整变量，混合固定色和变量的表达式仍登记。
      if (/^var\(\s*--[\w-]+\s*\)$/.test(declaration.value)) return;
    } else {
      if (!properties.has(declaration.prop.toLowerCase())) return;
      // 保留分角圆角的纯变量与零值组合，不让固定值借var()绕过。
      const parts = list.space(declaration.value);
      if (
        parts.every(
          (part) =>
            structural.has(part.toLowerCase()) ||
            part === '/' ||
            /^var\(\s*--[\w-]+\s*\)$/.test(part),
        )
      )
        return;
    }
    const context = [];
    for (let node = declaration.parent; node?.parent; node = node.parent) {
      if (node.type === 'rule') context.unshift(node.selector.replace(/\s+/g, ' ').trim());
      if (node.type === 'atrule') context.unshift('@' + node.name + ' ' + node.params);
    }
    const key = JSON.stringify([file, ...context, declaration.prop, declaration.value]);
    counts[key] = (counts[key] ?? 0) + 1;
  });
  return counts;
}

export function findStyleRegressions(current, baseline) {
  return Object.entries(current)
    .filter(([key, count]) => count > (baseline[key] ?? 0))
    .map(([key, count]) => ({ key, added: count - (baseline[key] ?? 0) }));
}
