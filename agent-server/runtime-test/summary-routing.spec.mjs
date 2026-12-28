import { env } from 'cloudflare:workers';
import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import worker from '../src/worker.ts';
import { createCloudTasks } from '../src/cloud-tasks.ts';
import { createDeviceAdmin } from '../src/device-auth.ts';

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));

it('摘要路由默认关闭，启用后验证身份并查询所属持久对象', async () => {
  const owner = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO agent_budget_accounts(owner_id,monthly_limit_micros) VALUES (?,1800000)').bind(owner).run();
  const device = await createDeviceAdmin({ db: env.DB }).issue(owner);
  const url = 'https://local.invalid/v1/agent/summaries/' + crypto.randomUUID();
  const read = (bindings, token) => worker.fetch(new Request(url, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
  }), bindings, createExecutionContext());
  expect((await read(env, device.token)).status).toBe(404);
  const enabled = { ...env, SUMMARY_GENERATION_ENABLED: 'true' };
  expect((await read(enabled)).status).toBe(401);
  const capabilities = (bindings) => worker.fetch(new Request('https://local.invalid/v1/agent/capabilities', {
    headers: { Authorization: 'Bearer ' + device.token },
  }), bindings, createExecutionContext());
  expect(await (await capabilities(env)).json()).toEqual({ conversationVersions: ['conversation_v1'] });
  expect(await (await capabilities(enabled)).json()).toEqual({
    conversationVersions: ['conversation_v1'], summaryGeneration: 'summary_v1',
  });
  const missing = await read(enabled, device.token);
  expect(missing.status).toBe(404);
  expect(await missing.json()).toEqual({ error: 'not_found' });
});
afterEach(() => vi.unstubAllGlobals());

it('正式摘要路由生成一次，按原键回读并独立记录用量', async () => {
  const owner = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO agent_budget_accounts(owner_id,monthly_limit_micros) VALUES (?,1800000)').bind(owner).run();
  const device = await createDeviceAdmin({ db: env.DB }).issue(owner);
  const model = vi.fn(async () => Response.json({ choices: [{ index: 0, finish_reason: 'stop',
    message: { role: 'assistant', content: '合成摘要' } }],
    usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 },
  }));
  vi.stubGlobal('fetch', model);
  const requestId = crypto.randomUUID();
  const body = JSON.stringify({ version: 'summary_v1', requestId, fingerprint: 'a'.repeat(64), approved: true,
    sources: [{ requestId: crypto.randomUUID(), prompt: '合成历史问题', answer: '合成历史回答' }],
  });
  const base = 'https://local.invalid/v1/agent/summaries';
  const headers = { Authorization: 'Bearer ' + device.token, 'Content-Type': 'application/json' };
  const enabled = { ...env, SUMMARY_GENERATION_ENABLED: 'true' };
  const post = () => worker.fetch(new Request(base, { method: 'POST', headers, body }), enabled, createExecutionContext());
  const first = await post();
  expect(first.status).toBe(200);
  const receipt = await first.json();
  expect(receipt).toMatchObject({ requestId, state: 'completed', summary: '合成摘要' });
  expect(await (await post()).json()).toEqual(receipt);
  expect(await (await worker.fetch(new Request(base + '/' + requestId, { headers }), enabled,
    createExecutionContext())).json()).toEqual(receipt);
  expect(model).toHaveBeenCalledTimes(1);
  expect(await env.DB.prepare('SELECT input_tokens, output_tokens FROM summary_usage WHERE owner_id=? AND request_id=?')
    .bind(owner, requestId).all()).toMatchObject({ results: [{ input_tokens: 100, output_tokens: 10 }] });
  const usageUrl = base + '/' + requestId + '/usage';
  const usage = await worker.fetch(new Request(usageUrl, { headers }), enabled, createExecutionContext());
  expect(usage.status).toBe(200);
  expect(usage.headers.get('cache-control')).toBe('no-store');
  expect(await usage.json()).toEqual({ purpose: 'conversation_summary', currency: 'USD',
    inputTokens: 100, outputTokens: 10, estimatedMicros: 42, receiptConflict: false });
  const other = await createDeviceAdmin({ db: env.DB }).issue(owner);
  const isolated = await worker.fetch(new Request(usageUrl, {
    headers: { Authorization: 'Bearer ' + other.token },
  }), enabled, createExecutionContext());
  expect(isolated.status).toBe(404);
  const acceptedContext = {
    version: 'conversation_v2', id: crypto.randomUUID(), approved: true,
    messages: [{ role: 'user', text: '近期问题' }, { role: 'assistant', text: '近期回答' }],
    summary: { requestId, fingerprint: receipt.fingerprint, text: receipt.summary,
      sourceIds: JSON.parse(body).sources.map(({ requestId: source }) => source) },
  };
  const chat = { clientRequestId: crypto.randomUUID(), localTaskId: crypto.randomUUID(), prompt: '请接着说',
    consent: { cloudProcessing: true, runSummaries: false }, summaries: [], conversation: acceptedContext };
  const send = (bindings, ctx) => worker.fetch(new Request('https://local.invalid/v1/agent/tasks', {
    method: 'POST', headers, body: JSON.stringify(chat),
  }), bindings, ctx);
  expect((await send(enabled, createExecutionContext())).status).toBe(400);
  expect(model).toHaveBeenCalledTimes(1);
  const ctx = createExecutionContext();
  const admitted = await send({ ...enabled, CONVERSATION_V2_ENABLED: 'true' }, ctx);
  expect(admitted.status).toBe(202);
  const { task } = await admitted.json();
  await waitOnExecutionContext(ctx);
  const finished = await createCloudTasks({ db: env.DB }).get(headers.Authorization, task.id);
  expect(finished.status).toBe('completed');
  expect(model).toHaveBeenCalledTimes(2);
  const sent = JSON.parse(model.mock.calls[1][1].body);
  expect(sent.messages[0].content).not.toContain(receipt.summary);
  expect(sent.messages[1]).toMatchObject({ role: 'user', content: expect.stringContaining(receipt.summary) });
  expect(sent.messages.slice(2)).toEqual([
    { role: 'user', content: '近期问题' },
    { role: 'assistant', content: '近期回答' },
    { role: 'user', content: chat.prompt },
  ]);
  expect(sent.tools).toEqual([]);
  expect(await env.DB.prepare('SELECT COUNT(*) AS rows FROM summary_usage WHERE owner_id=?').bind(owner).first('rows')).toBe(1);
  const lateId = crypto.randomUUID();
  const late = JSON.stringify({ ...JSON.parse(body), requestId: lateId });
  const withdraw = await worker.fetch(new Request(base + '/' + lateId + '/withdraw', {
    method: 'POST', headers: { ...headers, 'X-Agent-Summary-Fingerprint': receipt.fingerprint },
  }), enabled, createExecutionContext());
  expect(withdraw.status).toBe(200);
  const tombstone = await withdraw.json();
  expect(tombstone).toMatchObject({ requestId: lateId, state: 'withdrawn', remoteFinished: true, summary: null, usage: null });
  const latePost = await worker.fetch(new Request(base, { method: 'POST', headers, body: late }), enabled, createExecutionContext());
  expect(await latePost.json()).toEqual(tombstone);
  expect(model).toHaveBeenCalledTimes(2);
  expect(await env.DB.prepare('SELECT COUNT(*) AS rows FROM summary_usage WHERE owner_id=?').bind(owner).first('rows')).toBe(1);
});