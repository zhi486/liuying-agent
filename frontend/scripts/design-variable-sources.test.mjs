import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectVariableSources } from './design-variable-sources.mjs';

test('跨文件主题定义和运行时写入均可提供变量名称来源', () => {
  const result = inspectVariableSources([
    ['theme.css', ':root { --text: black; }'],
    ['page.css', '.page { color: var(--text); height: var(--height, 100vh); }'],
    ['layout.tsx', 'element?.style.setProperty("--height", height);'],
  ]);
  assert.deepEqual(result.missing, []);
  assert.deepEqual([...result.runtime], ['--height']);
});
test('未定义的嵌套回退和大小写不匹配仍被报告', () => {
  const result = inspectVariableSources([
    ['page.css', ':root { --base: 1px; } .page { width: var(--Base, var(--missing)); }'],
  ]);
  assert.deepEqual(
    result.missing.map(({ name }) => name),
    ['--Base', '--missing'],
  );
});
test('普通对象的同名方法不批准CSS运行时来源', () => {
  const result = inspectVariableSources([
    ['page.css', '.page { width: var(--fake); }'],
    ['runtime.ts', 'settings.setProperty("--fake", value);'],
  ]);
  assert.equal(result.missing.length, 1);
  assert.deepEqual([...result.runtime], []);
});
test('注释和普通字符串不是运行时写入，动态名称不静默批准', () => {
  const result = inspectVariableSources([
    ['page.css', '.page { color: var(--fake); width: var(--dynamic); }'],
    [
      'runtime.ts',
      '// style.setProperty("--fake", "red");\nconst text = `style.setProperty("--fake", "red")`; style.setProperty(name, value);',
    ],
  ]);
  assert.deepEqual([...result.runtime], []);
  assert.equal(result.missing.length, 2);
});
