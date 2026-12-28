import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkTokenAliases,
  checkThemeTokenAliases,
  findUnusedTokens,
} from './design-token-aliases.mjs';

test('根级主题别名继承基础与公共定义，分别应用日夜覆盖', () => {
  assert.deepEqual(
    checkThemeTokenAliases(
      `
    :root { --panel: var(--base); --accent: #123; }
    :root, :root[data-theme='morning'] { --text: var(--accent); }
    :root[data-theme='night'] { --accent: #456; }
  `,
      new Map([['--base', '1rem']]),
    ),
    [],
  );
});
test('只在深色形成的循环或缺失引用不能被浅色定义掩盖', () => {
  const errors = checkThemeTokenAliases(
    `
    :root { --a: #123; --b: var(--a); }
    :root[data-theme='night'] { --a: var(--b); --text: var(--Missing); }
  `,
    new Map(),
  );
  assert.ok(errors.some((error) => error.startsWith('night：') && error.includes('循环')));
  assert.ok(errors.some((error) => error.startsWith('night：') && error.includes('--Missing')));
  assert.ok(errors.every((error) => !error.startsWith('morning：')));
});
test('局部与条件主题定义不冒充根级来源，保持源码覆盖顺序', () => {
  const errors = checkThemeTokenAliases(
    `
    :root { --a: var(--local); --b: var(--conditional); --stable: var(--absent); }
    .panel { --local: #123; }
    @media (min-width: 400px) { :root { --conditional: #456; } }
    :root { --stable: #789; }
  `,
    new Map(),
  );
  assert.equal(errors.length, 4);
  assert.ok(errors.every((error) => !error.includes('--absent')));
});

test('允许多级别名且不误判普通值', () => {
  assert.deepEqual(
    checkTokenAliases(
      new Map([
        ['--base', '1rem'],
        ['--control', 'var(--base)'],
        ['--button', 'var(--control)'],
      ]),
    ),
    [],
  );
});
test('报告缺失引用', () => {
  assert.match(checkTokenAliases(new Map([['--control', 'var(--missing)']]))[0], /未定义变量/);
});
test('报告间接循环', () => {
  assert.match(
    checkTokenAliases(
      new Map([
        ['--a', 'var(--b)'],
        ['--b', 'var(--a)'],
      ]),
    )[0],
    /循环/,
  );
});
test('报告自身循环', () => {
  assert.match(checkTokenAliases(new Map([['--a', 'var(--a)']]))[0], /循环/);
});
test('用途引用追溯基础档位，孤立别名链仍报告未使用', () => {
  const definitions = new Map([
    ['--base', '1rem'],
    ['--field', 'var( --base )'],
    ['--orphan', 'var(--other)'],
    ['--other', '2rem'],
  ]);
  assert.deepEqual(findUnusedTokens(definitions, new Set(['--field', '--runtime'])), [
    '--orphan',
    '--other',
  ]);
});
test('未使用检查处理循环且保留大小写敏感', () => {
  const definitions = new Map([
    ['--a', 'var(--b)'],
    ['--b', 'var(--a)'],
  ]);
  assert.deepEqual(findUnusedTokens(definitions, new Set()), ['--a', '--b']);
  assert.deepEqual(findUnusedTokens(definitions, new Set(['--a'])), []);
  assert.deepEqual(findUnusedTokens(definitions, new Set(['--A'])), ['--a', '--b']);
});
test('完整别名中的合法空白不绕过缺失引用及循环检查', () => {
  assert.match(checkTokenAliases(new Map([['--a', ' var( \n --missing \t ) ']]))[0], /未定义变量/);
  assert.match(
    checkTokenAliases(
      new Map([
        ['--a', 'var( --b )'],
        ['--b', 'var(\t--a\n)'],
      ]),
    )[0],
    /循环/,
  );
  assert.deepEqual(
    checkTokenAliases(
      new Map([
        ['--a', 'var( --base )'],
        ['--base', '1rem'],
      ]),
    ),
    [],
  );
});
test('保留变量大小写且不把回退或计算表达式当完整别名', () => {
  assert.match(
    checkTokenAliases(
      new Map([
        ['--a', 'var( --Base )'],
        ['--base', '1rem'],
      ]),
    )[0],
    /未定义变量/,
  );
  assert.deepEqual(
    checkTokenAliases(
      new Map([
        ['--fallback', 'var(--missing, 1rem)'],
        ['--expression', 'calc(var(--missing) + 1rem)'],
      ]),
    ),
    [],
  );
});
