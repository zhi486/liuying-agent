import { sendNativeCommand } from '../../bridge/bridgeStore';
import {
  mcpStatusSchema,
  mcpListSchema,
  mcpDetailSchema,
  type McpListing,
  type McpDetail,
} from '../../bridge/mcp';
import type { Requirements } from './skills';

export function dependencyState(req: Requirements[number], detail: McpDetail) {
  const { service, private: local } = detail;
  if (!local.configured || !local.endpointMatches) return '请先配置连接';
  if (!service.enabled) return '服务已停用';
  if (!service.catalog) return '请先读取工具目录';
  if (req.tools.some((t) => !service.catalog?.tools.some((x) => x.name === t.name)))
    return '目录缺少工具';
  if (req.tools.some((t) => !service.grants.some((x) => x.name === t.name && x.mode === t.mode)))
    return '请核对工具授权';
  if (service.grants.length !== req.tools.length) return '授权包含额外工具';
  return '已就绪';
}

export async function inspectDependencies(reqs: Requirements, signal: AbortSignal) {
  const status = await sendNativeCommand('mcp.status', {});
  if (status.status !== 'accepted') throw Error();
  const { identityToken } = mcpStatusSchema.parse(status.data);
  if (!identityToken) return reqs.map(() => '请先配置在线服务');
  const services: McpListing['services'] = [];
  const seen = new Set<string>();
  let after: string | null = null;
  do {
    signal.throwIfAborted();
    const result = await sendNativeCommand('mcp.list', { identityToken, after });
    if (result.status !== 'accepted') throw Error();
    const page = mcpListSchema.parse(result.data);
    if (page.identityToken !== identityToken) throw Error();
    for (const row of page.services) {
      if (seen.has(row.id)) throw Error();
      seen.add(row.id);
      if (reqs.some((r) => r.endpoint === row.endpoint)) services.push(row);
    }
    after = page.nextCursor;
    if (after && !page.services.length) throw Error();
  } while (after);
  const details = new Map<string, McpDetail>();
  const states: string[] = [];
  for (const req of reqs) {
    signal.throwIfAborted();
    const matches = services.filter((r) => r.endpoint === req.endpoint);
    const row = matches[0];
    if (!row || matches.length !== 1) {
      states.push(row ? '地址重复，请检查' : '尚未添加服务');
      continue;
    }
    let detail = details.get(row.id);
    if (!detail) {
      const result = await sendNativeCommand('mcp.detail', { identityToken, id: row.id });
      if (result.status !== 'accepted') throw Error();
      detail = mcpDetailSchema.parse(result.data);
      if (
        detail.identityToken !== identityToken ||
        detail.service.id !== row.id ||
        detail.service.revision !== row.revision ||
        detail.service.endpoint !== req.endpoint
      )
        throw Error();
      details.set(row.id, detail);
    }
    states.push(dependencyState(req, detail));
  }
  return states;
}
