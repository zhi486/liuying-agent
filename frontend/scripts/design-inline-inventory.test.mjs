import assert from 'node:assert/strict';
import test from 'node:test';
import { collectInlineInventory } from './design-inline-inventory.mjs';
import { findStyleRegressions } from './design-style-inventory.mjs';

test('逻辑方向圆角及各方向边框色与CSS守卫保持一致', () => {
  const properties = [
    'borderStartStartRadius',
    'borderStartEndRadius',
    'borderEndStartRadius',
    'borderEndEndRadius',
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
  ];
  for (const property of properties) {
    const value = property.endsWith('Radius') ? '13px' : 'red';
    const source =
      '<><i style={{' +
      property +
      ': "' +
      value +
      '"}} /><i style={{' +
      property +
      ': "var(--value, ' +
      value +
      ')"}} /><i style={{' +
      property +
      ': "var(--value)"}} /><i style={{' +
      property +
      ': "inherit"}} /></>';
    const result = collectInlineInventory(source, 'a.tsx');
    assert.equal(Object.keys(result).length, 2, property);
    assert.equal(findStyleRegressions(result, {}).length, 2, property);
  }
});

test('内联设计值和动态颜色均登记，数据宽度不误报', () => {
  const result = collectInlineInventory(
    '<span style={{fontSize: 14, borderRadius: "12px", color: zone.color, width: percentage}} />',
    'a.tsx',
  );
  assert.equal(Object.keys(result).length, 3);
  assert.equal(findStyleRegressions(result, {}).length, 3);
});

test('完整变量豁免，回退色和对象间接引用不静默跳过', () => {
  const result = collectInlineInventory(
    '<><i style={{ color: "var(--text)", fill: "currentColor", backgroundColor: "var(--surface, white)", ...extra }} /><b style={buttonStyle} /></>',
    'a.tsx',
  );
  assert.equal(Object.keys(result).length, 3);
});

test('忽略注释与普通字符串，保留重复数量和计算属性', () => {
  const result = collectInlineInventory(
    'const text = "style={{color: red}}"; /* style={{color: red}} */ const ui = <><i style={{color: "red"}} /><i style={{color: "red"}} /><i style={{[key]: value}} /></>;',
    'a.tsx',
  );
  assert.deepEqual(Object.values(result), [2, 1]);
});
