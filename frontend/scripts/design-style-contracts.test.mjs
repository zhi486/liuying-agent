import assert from 'node:assert/strict';
import test from 'node:test';
import { checkStyleContract } from './design-style-contracts.mjs';

const contract = { selector: '.a, .b', values: { color: 'var(--text)' } };

test('按属性可选检查important，拒绝优先级丢失或意外升级', () => {
  const normal = '.a, .b {color:var(--text)}';
  const elevated = '.a, .b {color:var(--text) !important}';
  assert.deepEqual(checkStyleContract(elevated, contract), []);
  for (const [important, valid, invalid] of [
    [true, elevated, normal],
    [false, normal, elevated],
  ]) {
    const scoped = { ...contract, important: { color: important } };
    assert.deepEqual(checkStyleContract(valid, scoped), []);
    assert.equal(checkStyleContract(invalid, scoped).length, 1);
    assert.equal(checkStyleContract('.a, .b {background:white}', scoped).length, 1);
  }
});

test('important契约与媒体范围及最终声明共同生效', () => {
  const scoped = {
    ...contract,
    media: '(max-width: 959px)',
    finalRuleOnly: true,
    important: { color: true },
  };
  const wrap = (body) => '@media (max-width: 959px) {.a, .b {' + body + '}}';
  assert.deepEqual(
    checkStyleContract(wrap('color:red') + wrap('color:var(--text) !important'), scoped),
    [],
  );
  assert.equal(
    checkStyleContract(wrap('color:var(--text) !important') + wrap('color:var(--text)'), scoped)
      .length,
    1,
  );
});

test('媒体定稿契约只读取目标断点的最后直接规则', () => {
  const scoped = { ...contract, finalRuleOnly: true, media: '(max-width: 959px)' };
  const wrap = (body) => '@media (max-width: 959px) {' + body + '}';
  const valid = '.a, .b { color: var(--text) }';
  assert.deepEqual(checkStyleContract(wrap('.a, .b {color:red}') + wrap(valid), scoped), []);
  assert.deepEqual(checkStyleContract(wrap(valid) + '.a, .b {color:red}', scoped), []);
  for (const source of [
    valid,
    '@media (max-width: 960px) {' + valid + '}',
    '@supports (display:grid) {' + wrap(valid) + '}',
    wrap('@supports (display:grid) {' + valid + '}'),
    wrap('.parent {' + valid + '}'),
    wrap(valid) + wrap('.a, .b {color:red}'),
    wrap(valid) + wrap('.a, .b {background:white}'),
    wrap('.a, .b {color:var(--text);color:red}'),
  ])
    assert.equal(checkStyleContract(source, scoped).length, 1, source);
});

test('媒体唯一契约拒绝重复，最终选择不扩大到同条件嵌套块', () => {
  const scoped = { ...contract, media: '(max-width: 959px)' };
  const valid = '.a, .b {color:var(--text)}';
  const block = '@media (max-width: 959px) {' + valid + '}';
  assert.deepEqual(checkStyleContract(block, scoped), []);
  assert.equal(checkStyleContract(block + block, scoped).length, 1);
  assert.deepEqual(
    checkStyleContract(block + '@media (max-width: 959px) {' + block + '}', {
      ...scoped,
      finalRuleOnly: true,
    }),
    [],
  );
});

test('普通契约要求唯一声明，选择器空白可归一化', () => {
  assert.deepEqual(checkStyleContract('.a,\n.b { color: var(--text) }', contract), []);
  for (const source of [
    '.a, .b { color: red }',
    '.a, .b { color: var(--text); color: var(--text) }',
    '.a, .b { color: var(--text) } .a, .b { color: var(--text) }',
    '.other { color: var(--text) }',
  ])
    assert.equal(checkStyleContract(source, contract).length, 1);
});

test('定稿契约接受历史覆盖，但拒绝最后规则回退或缺失属性', () => {
  const final = { ...contract, finalRuleOnly: true };
  const old = '.a, .b { color: red }';
  assert.deepEqual(checkStyleContract(old + '.a, .b { color: var(--text) }', final), []);
  for (const last of ['color: red', 'background: white', 'color: var(--text); color: red'])
    assert.equal(checkStyleContract(old + '.a, .b {' + last + '}', final).length, 1);
});

test('条件与嵌套规则不能代替根级定稿来源', () => {
  const final = { ...contract, finalRuleOnly: true };
  const conditional = '@media (width < 400px) { .a, .b { color: var(--text) } }';
  assert.equal(checkStyleContract(conditional, final).length, 1);
  assert.equal(checkStyleContract('.a, .b { color: red }' + conditional, final).length, 1);
  assert.deepEqual(checkStyleContract('.a, .b { color: var(--text) }' + conditional, final), []);
  assert.equal(checkStyleContract('.parent { .a, .b { color: var(--text) } }', final).length, 1);
});
