import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parse } = createRequire(require.resolve('vite'))('postcss');

export function checkStyleContract(
  source,
  { selector, values, finalRuleOnly = false, media, important = {} },
) {
  const matches = [];
  parse(source).walkRules((rule) => {
    if (rule.selector.replace(/\s+/g, ' ').trim() !== selector) return;
    if (media !== undefined) {
      // 仅接受根级媒体块中的直接规则，嵌套条件不能冒充目标断点。
      const parent = rule.parent;
      if (
        parent.type !== 'atrule' ||
        parent.name !== 'media' ||
        parent.params.replace(/\s+/g, ' ').trim() !== media ||
        parent.parent.type !== 'root'
      )
        return;
    } else if (finalRuleOnly && rule.parent.type !== 'root') return;
    matches.push(rule);
  });
  return Object.entries(values).flatMap(([property, expected]) => {
    const declarations = (finalRuleOnly ? matches.slice(-1) : matches).flatMap((rule) =>
      rule.nodes.filter((node) => node.type === 'decl' && node.prop === property),
    );
    return declarations.length === 1 &&
      declarations[0].value === expected &&
      (important[property] === undefined ||
        Boolean(declarations[0].important) === important[property])
      ? []
      : [
          property +
            ' 必须引用 ' +
            expected +
            (important[property] === undefined
              ? ''
              : important[property]
                ? ' !important'
                : '（非important）'),
        ];
  });
}
