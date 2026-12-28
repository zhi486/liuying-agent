import { beforeEach, expect, it, vi } from 'vitest';
import {
  parseSkill,
  importSkillFile,
  installSkill,
  listSkills,
  setSkillEnabled,
  removeSkill,
  matchSkill,
  loadSkillPrompt,
  loadSkillSelection,
} from './skills';
const source =
  '---\nname: run-review\ndescription: 复盘跑步\nkeywords: 跑步复盘, 跑步分析\n---\n按配速分段。';
const skill = parseSkill(source);
beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});
it('解析换行、引号、BOM 与折行说明', () => {
  expect(
    parseSkill('\ufeff---\r\nname: "abc"\r\ndescription: >\r\n  训练\r\n  计划\r\n---\r\n正文'),
  ).toMatchObject({ name: 'abc', description: '训练 计划', body: '正文' });
});
it('拒绝损坏或带执行配置的包', () => {
  for (const s of [
    '',
    source.replace('run-review', '../a'),
    source.replace('name:', 'name: abc\nname:'),
    source.replace('name:', 'hooks: x\nname:'),
    source.split('按')[0]!,
    source + '\0',
    source + 'x'.repeat(33000),
  ])
    expect(() => parseSkill(s)).toThrow();
});
it('文件名、大小和 UTF-8 校验', async () => {
  const file = (name: string, size: number, bytes = new TextEncoder().encode(source)) =>
    ({ name, size, arrayBuffer: async () => bytes.buffer }) as File;
  expect(await importSkillFile(file('SKILL.md', 200))).toEqual(skill);
  for (const f of [
    file('x.zip', 1),
    file('skill.md', 32769),
    file('skill.md', 1, new Uint8Array([255])),
  ])
    await expect(importSkillFile(f)).rejects.toThrow();
});
it('默认关闭，同名禁止覆盖，启停和移除持久化', () => {
  installSkill(skill);
  expect(() => installSkill(skill)).toThrow();
  expect(matchSkill('跑步复盘')).toBeUndefined();
  setSkillEnabled(skill.name, true);
  expect(matchSkill('请做跑步复盘')?.name).toBe(skill.name);
  setSkillEnabled(skill.name, false);
  expect(matchSkill('@run-review')).toBeUndefined();
  removeSkill(skill.name);
  expect(listSkills()).toEqual([]);
});
it('只读索引，歧义不选，指定名称优先，发送时再检查状态', () => {
  installSkill(skill);
  installSkill({ ...skill, name: 'other' });
  for (const x of listSkills()) setSkillEnabled(x.name, true);
  const spy = vi.spyOn(Storage.prototype, 'getItem');
  expect(matchSkill('跑步复盘')).toBeUndefined();
  expect(matchSkill('@other 跑步复盘')?.name).toBe('other');
  expect(new Set(spy.mock.calls.map((c) => c[0])).size).toBe(1);
  expect(loadSkillPrompt('other', '原问题')).toContain(skill.body);
  expect(() => loadSkillPrompt('other', '长'.repeat(2000))).toThrow();
  removeSkill('other');
  expect(() => loadSkillPrompt('other', '原问题')).toThrow();
});
it('连续输入只解析一次，外部停用或损坏时不沿用旧匹配', () => {
  installSkill({ ...skill, name: 'hot-index' });
  setSkillEnabled('hot-index', true);
  const parse = vi.spyOn(JSON, 'parse');
  for (let i = 0; i < 30; i++) expect(matchSkill('跑步复盘' + i)?.name).toBe('hot-index');
  expect(parse).toHaveBeenCalledTimes(1);
  localStorage.setItem('liuying.skills.v1', '{');
  expect(matchSkill('跑步复盘')).toBeUndefined();
  localStorage.setItem('liuying.skills.v1', '[]');
  expect(matchSkill('@hot-index')).toBeUndefined();
});
it('同一技能的重复词不造成歧义，跨技能等长跳过，更长的命中仍优先', () => {
  installSkill({ ...skill, name: 'alpha', keywords: ['RUN', 'run', '跑步复盘'] });
  installSkill({ ...skill, name: 'beta', keywords: ['跑步复盘'] });
  installSkill({ ...skill, name: 'gamma', keywords: ['跑步复盘报告'] });
  for (const entry of listSkills()) setSkillEnabled(entry.name, true);
  expect(matchSkill('run-now')).toBeUndefined();
  expect(matchSkill('run now')?.name).toBe('alpha');
  expect(matchSkill('跑步复盘')).toBeUndefined();
  expect(matchSkill('跑步复盘报告')?.name).toBe('gamma');
});
it('每次读取技能与绑定只查一次索引，确认时重新检查启用状态', () => {
  installSkill(skill);
  setSkillEnabled(skill.name, true);
  const spy = vi.spyOn(Storage.prototype, 'getItem');
  expect(loadSkillSelection(skill.name, '合成问题').prompt).toContain(skill.body);
  expect(spy.mock.calls.filter(([key]) => key === 'liuying.skills.v1')).toHaveLength(1);
  setSkillEnabled(skill.name, false);
  expect(() => loadSkillSelection(skill.name, '合成问题')).toThrow();
});
it('索引写入失败不留下孤立正文', () => {
  const write = Storage.prototype.setItem;
  let n = 0;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
    if (++n === 2) throw Error();
    write.call(this, k, v);
  });
  expect(() => installSkill(skill)).toThrow();
  expect(localStorage.length).toBe(0);
});
it('英文技能名称不匹配单词片段，中文描述可匹配明确短语', () => {
  installSkill({ ...skill, name: 'run', description: '跑步复盘、配速分析', keywords: [] });
  setSkillEnabled('run', true);
  expect(matchSkill('truncate a file')).toBeUndefined();
  expect(matchSkill('please RUN today')?.name).toBe('run');
  expect(matchSkill('请做配速分析')?.name).toBe('run');
});
