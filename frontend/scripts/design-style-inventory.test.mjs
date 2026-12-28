import assert from 'node:assert/strict';
import test from 'node:test';
import { collectStyleInventory, findStyleRegressions } from './design-style-inventory.mjs';

test('选择器仅空白变化不算新增规格', () => {
  assert.deepEqual(
    collectStyleInventory('.a,\n.b { font-size: 12px }', 'a.css'),
    collectStyleInventory('.a, .b { font-size: 12px }', 'a.css'),
  );
});

test('保留选择器、媒体条件和重复声明数量', () => {
  const result = collectStyleInventory(
    '.a { font-size: 12px; font-size: 12px } @media (width < 400px) { .a { font-size: 12px } }',
    'a.css',
  );
  assert.equal(Object.keys(result).length, 2);
  assert.deepEqual(Object.values(result), [2, 1]);
});

test('变量与结构值不计入存量', () => {
  assert.deepEqual(
    collectStyleInventory(
      '.a { border-radius: 50%; line-height: normal; font-size: var(--text-body); margin: 12px }',
      'a.css',
    ),
    {},
  );
});

test('阻止新增和增加数量，允许减少', () => {
  assert.deepEqual(
    findStyleRegressions({ old: 1, duplicate: 2, fresh: 1 }, { old: 2, duplicate: 1 }),
    [
      { key: 'duplicate', added: 1 },
      { key: 'fresh', added: 1 },
    ],
  );
});

test('font简写登记固定规格及混合变量，不误报继承与完整变量', () => {
  const result = collectStyleInventory(
    '.a { font: inherit; font: var(--font-control); font: 600 14px/1.6 sans-serif; font: 0.8rem/1.6 var(--font-numeric); font: var(--font-control, 14px sans-serif) }',
    'a.css',
  );
  assert.equal(Object.keys(result).length, 3);
  assert.equal(findStyleRegressions(result, {}).length, 3);
});

test('规格变量回退、混合常量和计算表达式不能绕过登记', () => {
  const result = collectStyleInventory(
    '.a { font-size: var(--text, 13px); border-radius: var(--radius) 13px; line-height: calc(var(--leading) + .1); font-weight: var(--weight, 600) }',
    'a.css',
  );
  assert.equal(Object.keys(result).length, 4);
  assert.equal(findStyleRegressions(result, {}).length, 4);
});

test('纯变量分角组合与结构值允许，逻辑方向固定圆角仍登记', () => {
  const result = collectStyleInventory(
    '.a { border-radius: var(--sheet) var(--sheet) 0 0; border-radius: var(--radius) / var(--radius); border-start-start-radius: var(--radius); border-start-end-radius: 13px; border-end-start-radius: 14px; border-end-end-radius: 15px }',
    'a.css',
  );
  assert.equal(Object.keys(result).length, 3);
  assert.equal(findStyleRegressions(result, {}).length, 3);
});

test('迁移后收紧基线会阻止旧硬编码重新出现', () => {
  const old = collectStyleInventory('.a { font-size: 12px }', 'a.css');
  const migrated = collectStyleInventory('.a { font-size: var(--text-caption) }', 'a.css');
  assert.equal(findStyleRegressions(migrated, old).length, 0);
  assert.equal(findStyleRegressions(old, migrated).length, 1);
});

test('四个物理方向圆角均登记常量与回退，仅允许纯变量', () => {
  const result = collectStyleInventory(
    '.a { border-top-left-radius: 13px; border-top-right-radius: 14px; border-bottom-left-radius: var(--radius, 15px); BORDER-BOTTOM-RIGHT-RADIUS: 16px; border-top-left-radius: var(--radius) }',
    'a.css',
  );
  assert.equal(Object.keys(result).length, 4);
  assert.equal(findStyleRegressions(result, {}).length, 4);
});

test('颜色登记固定值、变量回退和混合表达式，不豁免整个局部色板', () => {
  const result = collectStyleInventory(
    '.a { color: #fff; background-color: rgb(0 0 0 / .5); border-color: var(--line, red); outline-color: color-mix(in srgb, var(--accent), white 20%) }',
    'a.css',
    'colors',
  );
  assert.equal(Object.keys(result).length, 4);
  assert.equal(findStyleRegressions(result, {}).length, 4);
});

test('颜色完整变量与结构值豁免，不混入尺寸和未覆盖的简写', () => {
  assert.deepEqual(
    collectStyleInventory(
      '.a { color: var(--text); fill: currentColor; stroke: none; background-color: transparent; color: inherit; margin: 12px; border: 1px solid red }',
      'a.css',
      'colors',
    ),
    {},
  );
});

test('逻辑方向边框颜色登记常量与回退，不允许借方向绕过', () => {
  const properties = [
    'border-inline-color',
    'border-block-color',
    'border-inline-start-color',
    'border-inline-end-color',
    'border-block-start-color',
    'border-block-end-color',
  ];
  for (const property of properties) {
    const result = collectStyleInventory(
      `.a { ${property}: red; ${property.toUpperCase()}: var(--line, #fff); ${property}: var(--line); ${property}: currentColor }`,
      'a.css',
      'colors',
    );
    assert.equal(Object.keys(result).length, 2, property);
    assert.equal(findStyleRegressions(result, {}).length, 2, property);
  }
});
