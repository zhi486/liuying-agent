import ts from 'typescript';

const properties = new Set([
  'fontSize',
  'fontWeight',
  'lineHeight',
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderStartStartRadius',
  'borderStartEndRadius',
  'borderEndStartRadius',
  'borderEndEndRadius',
  'color',
  'background',
  'backgroundColor',
  'border',
  'borderColor',
  'borderTopColor',
  'borderRightColor',
  'borderBottomColor',
  'borderLeftColor',
  'borderInlineColor',
  'borderBlockColor',
  'borderInlineStartColor',
  'borderInlineEndColor',
  'borderBlockStartColor',
  'borderBlockEndColor',
  'textDecorationColor',
  'outline',
  'outlineColor',
  'boxShadow',
  'textShadow',
  'fill',
  'stroke',
  'accentColor',
  'caretColor',
]);
const structural = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'currentColor',
  'transparent',
  'none',
]);

export function collectInlineInventory(source, file) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const counts = {};
  function record(property, value) {
    const key = JSON.stringify([file, property, value]);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(ast) === 'style') {
      const value = node.initializer;
      const expression = value && ts.isJsxExpression(value) ? value.expression : undefined;
      if (expression && ts.isObjectLiteralExpression(expression)) {
        for (const member of expression.properties) {
          if (ts.isSpreadAssignment(member)) {
            record('style-spread', member.expression.getText(ast));
            continue;
          }
          const name = member.name;
          if (!name || ts.isComputedPropertyName(name)) {
            record('style-computed', member.getText(ast));
            continue;
          }
          const property =
            ts.isIdentifier(name) || ts.isStringLiteral(name) ? name.text : name.getText(ast);
          if (!properties.has(property)) continue;
          const initializer = ts.isPropertyAssignment(member) ? member.initializer : undefined;
          if (initializer && ts.isStringLiteral(initializer)) {
            if (
              structural.has(initializer.text) ||
              /^var\(\s*--[\w-]+\s*\)$/.test(initializer.text)
            )
              continue;
          }
          record(property, initializer ? initializer.getText(ast) : member.getText(ast));
        }
      } else {
        record(
          'style-reference',
          expression ? expression.getText(ast) : (value?.getText(ast) ?? ''),
        );
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return counts;
}
