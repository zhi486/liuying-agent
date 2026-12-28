// 仅用于本机模拟器，合成凭据和 SQLite 数据均不落盘。参数为 adb 路径。
import assert from 'node:assert/strict';
import { execFileSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { stripTypeScriptTypes } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { openBudgetDatabase } from '../test/sqlite-d1.ts';
import { createDeviceAdmin, createDeviceAuth } from '../src/device-auth.ts';
import { createCloudTasks } from '../src/cloud-tasks.ts';

const adb = process.argv[2];
const args = ['-s', 'emulator-5554'];
const command = (...rest) => execFileSync(adb, [...args, ...rest], { encoding: 'utf8' }).trim();
assert.equal(command('shell', 'getprop', 'ro.kernel.qemu'), '1');
const source = execFileSync('git', ['show', '1058aad:agent-server/src/cloud-tasks.ts'], { encoding: 'utf8' });
const baseline = stripTypeScriptTypes(source).replace(/from '(\.\/[^']+)'/g,
  (_, path) => "from '" + new URL('../src/' + path, import.meta.url).href + "'");
const old = await import('data:text/javascript;base64,' + Buffer.from(baseline).toString('base64'));
const now = () => Date.UTC(2026, 8, 14);
const port = 'tcp:38974';
const results = [];
let index = 0;
const server = createServer(async (req, res) => {
  if (req.url !== '/probe/' + index || index >= 16) return res.writeHead(404).end();
  const round = index++;
  const size = round < 8 ? 0 : 500;
  const before = [0, 3, 5, 6].includes(round % 8);
  const database = openBudgetDatabase(':memory:', now);
  try {
    const { db, sqlite } = database;
    sqlite.exec("INSERT INTO agent_budget_accounts VALUES ('owner_1', 13440, 0)");
    const device = await createDeviceAdmin({ db, now }).issue('owner_1');
    const header = 'Bearer ' + device.token;
    const insert = sqlite.prepare(`INSERT INTO agent_cloud_tasks
      (id,owner_id,device_id,client_request_id,payload_expires_at,status,accepted_at,deadline_at,updated_at)
      VALUES (?,'owner_1',?,?,?,'completed',?,?,?)`);
    for (let i = 0; i < size; i++)
      insert.run(crypto.randomUUID(), device.deviceId, crypto.randomUUID(), now(), now(), now()+30000, now());
    const auth = createDeviceAuth({ db, now });
    const tasks = (before ? old.createCloudTasks : createCloudTasks)({ db, now });
    const times = { accept: [], claim: [], poll: [] };
    for (let i = 0; i < 14; i++) {
      const input = { clientRequestId: crypto.randomUUID(), localTaskId: crypto.randomUUID(),
        prompt: '合成样本', consent: { cloudProcessing: true, runSummaries: false }, summaries: [] };
      const start = performance.now();
      const { task, created } = await tasks.accept(header, input);
      const accepted = performance.now();
      assert.ok(created);
      await tasks.claim(header, task.id);
      const claimed = performance.now();
      for (let j = 0; j < 8; j++) {
        // 旧 HTTP 入口在任务层认证之前还会再认证一次。
        if (before) await auth.authenticate(header);
        const row = j % 2 ? await tasks.get(header, task.id)
          : await tasks.findByRequest(header, input.clientRequestId);
        assert.equal(row.status, 'running');
        assert.equal(row.id, task.id);
      }
      if (i >= 2) {
        times.poll.push((performance.now() - claimed) / 8);
        times.accept.push(accepted - start);
        times.claim.push(claimed - accepted);
      }
      await tasks.cancel(header, task.id);
    }
    results.push({ size, before, times });
    res.end('PASS');
  } catch (error) {
    console.error(error.message);
    res.writeHead(500).end('FAIL');
  } finally { database.close(); }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  command('reverse', '--no-rebind', port, 'tcp:' + server.address().port);
  try {
    const { stdout } = await promisify(execFile)(adb, [...args, 'shell',
      'for i in $(seq 0 15); do (printf "GET /probe/$i HTTP/1.0\\r\\n\\r\\n"; sleep 1) | nc -w 15 127.0.0.1 38974; done'],
      { timeout: 120000 });
    assert.equal(index, 16);
    assert.equal(stdout.match(/PASS/g)?.length, 16);
    assert.equal(results.length, 16);
    console.log(JSON.stringify(results));
    for (const size of [0, 500]) for (const before of [true, false]) {
      for (const key of ['accept', 'claim', 'poll']) {
        const values = results.filter(r => r.size === size && r.before === before)
          .flatMap(r => r.times[key]).sort((a,b) => a-b);
        console.log(size, before ? '旧' : '新', key, values.length,
          (values[23]+values[24])/2, values[45]);
      }
    }
  } finally { command('reverse', '--remove', port); }
} finally { server.close(); }
