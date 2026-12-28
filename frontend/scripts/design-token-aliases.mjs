import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve('vite'))('postcss');

// 只检查完整 var(--name) 别名；复杂表达式与局部作用域另行审计。
export function checkTokenAliases(definitions) {
  const errors = [];
  const aliases = new Map();
  for (const [name, value] of definitions) {
    const match = /^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$/.exec(value.trim());
    if (!match) continue;
    aliases.set(name, match[1]);
    if (!definitions.has(match[1])) errors.push(name + ' 引用了未定义变量 ' + match[1]);
  }
  const complete = new Set();
  function visit(name, path) {
    if (path.includes(name)) {
      errors.push('变量别名循环：' + [...path, name].join(' → '));
      return;
    }
    if (complete.has(name)) return;
    const target = aliases.get(name);
    if (target) visit(target, [...path, name]);
    complete.add(name);
  }
  for (const name of aliases.keys()) visit(name, []);
  return errors;
}

// 从正式CSS用途追溯完整别名，不把孤立别名链当作实际使用。
export function findUnusedTokens(definitions, consumers) {
  const used = new Set();
  function visit(name) {
    if (used.has(name) || !definitions.has(name)) return;
    used.add(name);
    const match = /^var\(\s*(--[a-zA-Z0-9_-]+)\s*\)$/.exec(definitions.get(name).trim());
    if (match) visit(match[1]);
  }
  for (const name of consumers) visit(name);
  return [...definitions.keys()].filter((name) => !used.has(name));
}

// 仅处理项目约定的根级日夜主题，不将局部选择器或条件规则误合并。
export function checkThemeTokenAliases(source, baseDefinitions) {
  const sheet = parse(source);
  const errors = [];
  for (const theme of ['morning', 'night']) {
    const definitions = new Map(baseDefinitions);
    sheet.walkRules((rule) => {
      if (rule.parent.type !== 'root') return;
      const selectors = rule.selectors.map((selector) => selector.trim());
      if (!selectors.includes(':root') && !selectors.includes(":root[data-theme='" + theme + "']"))
        return;
      for (const node of rule.nodes) {
        if (node.type === 'decl' && node.prop.startsWith('--'))
          definitions.set(node.prop, node.value);
      }
    });
    for (const error of checkTokenAliases(definitions)) errors.push(theme + '：' + error);
  }
  return errors;
}
