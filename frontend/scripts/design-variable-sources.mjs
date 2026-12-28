import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve('vite'))('postcss');

// 只核对跨文件名称来源；作用域和层叠仍由浏览器验证。
export function inspectVariableSources(sources) {
  const definitions = new Set();
  const runtime = new Set();
  const references = [];
  for (const [file, source] of sources) {
    if (file.endsWith('.css')) {
      parse(source, { from: file }).walkDecls((declaration) => {
        if (declaration.prop.startsWith('--')) definitions.add(declaration.prop);
        for (const match of declaration.value.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
          references.push({ name: match[1], file, line: declaration.source.start.line });
        }
      });
    } else if (/\.tsx?$/.test(file)) {
      const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isPropertyAccessExpression(node.expression.expression) &&
          node.expression.expression.name.text === 'style' &&
          node.expression.name.text === 'setProperty' &&
          node.arguments.length >= 2 &&
          ts.isStringLiteralLike(node.arguments[0]) &&
          node.arguments[0].text.startsWith('--')
        )
          runtime.add(node.arguments[0].text);
        ts.forEachChild(node, visit);
      }
      visit(tree);
    }
  }
  return {
    definitions,
    runtime,
    missing: references.filter(({ name }) => !definitions.has(name) && !runtime.has(name)),
  };
}
