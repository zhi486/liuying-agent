import { it, beforeEach, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  installSkills,
  readBody,
  installSkill,
  parseSkill,
  listSkills,
  parsePlugin,
  setSkillEnabled,
  matchSkill,
  removeSkill,
} from './skills';
import { matchesScope } from '../agent/useCloudAgent';
import { dependencyState } from './dependencies';
import { mcpDetailSchema } from '../../bridge/mcp';
const raw = readFileSync('../docs/examples/docs-helper.json', 'utf8');
const pack = parsePlugin(raw);
const upgrade = parsePlugin(
  raw
    .replace('1.0.0', '1.10.0')
    .replace('先查文档', '新版正文')
    .replace('docs-format', 'docs-clean'),
);
it('升级替换正文，保留无关技能，禁止同版、降级和过期提交', () => {
  installSkills(pack);
  setSkillEnabled('docs-search', true);
  expect(() => installSkills(pack, '1.0.0')).toThrow();
  installSkills(upgrade, '1.0.0');
  expect(readBody('docs-search')).toContain('新版正文');
  expect(() => readBody('docs-format')).toThrow();
  expect(listSkills().every((r) => !r.enabled)).toBe(true);
  expect(() => installSkills(pack, '1.10.0')).toThrow();
  expect(() => installSkills(upgrade, '1.0.0')).toThrow();
  installSkills(parsePlugin(raw.replace('1.0.0', '2.0.0')), '1.10.0');
  expect(readBody('docs-search')).toContain('先查文档');
  removeSkill('docs-search');
  expect(localStorage.length).toBe(1);
});
it('区分连接、服务、目录、工具与授权状态', () => {
  const detail = mcpDetailSchema.parse(
    JSON.parse(readFileSync('../contracts/mcp-phone-v1/settings.json', 'utf8')).detail,
  );
  const req = pack[0]!.plugin.requires[0]!;
  detail.private.configured = false;
  expect(dependencyState(req, detail)).toBe('请先配置连接');
  detail.private.configured = true;
  detail.service.enabled = false;
  expect(dependencyState(req, detail)).toBe('服务已停用');
  detail.service.enabled = true;
  expect(dependencyState(req, detail)).toBe('目录缺少工具');
  detail.service.catalog!.tools.push({ name: 'search', definition: {} });
  expect(dependencyState(req, detail)).toBe('请核对工具授权');
  detail.service.grants.push({ name: 'search', mode: 'read', modelName: 'search' });
  expect(dependencyState(req, detail)).toBe('已就绪');
  detail.service.grants.push({ name: 'another', mode: 'read', modelName: 'another' });
  expect(dependencyState(req, detail)).toBe('授权包含额外工具');
  detail.service.catalog = null;
  expect(dependencyState(req, detail)).toBe('请先读取工具目录');
});
it('升级时不覆盖独立技能', () => {
  installSkills(pack);
  installSkill(parseSkill('---\nname: docs-clean\ndescription: 其他技能\n---\n原文'));
  expect(() => installSkills(upgrade, '1.0.0')).toThrow('同名');
  expect(readBody('docs-clean')).toBe('原文');
});
it('升级写入失败保留旧正文、启用状态和索引', () => {
  installSkills(pack);
  setSkillEnabled('docs-search', true);
  const old = JSON.stringify(localStorage);
  const orig = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
    if (k === 'liuying.skills.v1') throw Error();
    orig.call(this, k, v);
  });
  expect(() => installSkills(upgrade, '1.0.0')).toThrow();
  expect(JSON.stringify(localStorage)).toBe(old);
  expect(readBody('docs-search')).toContain('先查文档');
});
beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});
it('整包启停、重名拒绝和移除', () => {
  installSkills(pack);
  expect(matchSkill('查询示例文档')).toBeUndefined();
  expect(() => installSkills(pack)).toThrow('同名');
  setSkillEnabled('docs-search', true);
  expect(matchSkill('查询示例文档')?.plugin?.requires).toHaveLength(1);
  expect(matchSkill('整理文档格式')?.plugin?.requires).toEqual([]);
  setSkillEnabled('docs-format', false);
  expect(listSkills().every((s) => !s.enabled)).toBe(true);
  removeSkill('docs-format');
  expect(listSkills()).toEqual([]);
  expect(localStorage.length).toBe(1);
});
it('拒绝脚本、非法地址、重复和不支持的权限', () => {
  for (const s of [
    raw.replace('"format"', '"script":"run","format"'),
    raw.replace('https:', 'http:'),
    raw.replace('docs-format', 'docs-search'),
    raw.replace('"read"', '"write"'),
  ])
    expect(() => parsePlugin(s)).toThrow();
});
it('索引写入失败回滚全部正文', () => {
  const orig = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
    if (k === 'liuying.skills.v1') throw Error();
    orig.call(this, k, v);
  });
  expect(() => installSkills(pack)).toThrow();
  expect(localStorage.length).toBe(0);
});
it('拒绝额外工具、地址替换、权限变化和缺失', () => {
  const req = pack[0]!.plugin.requires;
  const s = req[0]!;
  expect(matchesScope(req, req)).toBe(true);
  expect(matchesScope(req)).toBe(false);
  expect(matchesScope(req, [{ ...s, endpoint: 'https://other.example.com/' }])).toBe(false);
  expect(matchesScope(req, [{ ...s, tools: [...s.tools, { name: 'extra', mode: 'read' }] }])).toBe(
    false,
  );
  expect(matchesScope(req, [{ ...s, tools: [{ name: 'search', mode: 'confirm' }] }])).toBe(false);
});
