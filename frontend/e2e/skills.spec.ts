import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
const ready = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/mcp-phone-v1/settings.json', import.meta.url), 'utf8'),
);
for (const theme of ['morning', 'night']) {
  test(theme + ' 技能文件导入、聊天预览与停用', async ({ page }, info) => {
    const width = theme === 'night' ? 320 : 393;
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ theme, ready, fixture }) => {
        ready.payload.snapshot.theme = theme;
        ready.payload.snapshot.session.state = 'finished';
        const conversationId = '33333333-3333-4333-8333-333333333333';
        const port = {
          onmessage: null as ((event: { data: string }) => void) | null,
          postMessage(raw: string) {
            const req = JSON.parse(raw);
            const emit = (data: unknown) =>
              queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(data) }));
            if (req.type === 'hello')
              return emit({ ...ready, payload: { ...ready.payload, helloId: req.id } });
            const { name, body } = req.payload;
            const origin = 'https://agent.example.com';
            let data: object;
            switch (name) {
              case 'mcp.status':
                data = fixture.status;
                break;
              case 'mcp.list':
                data = fixture.list;
                if (sessionStorage.getItem('pluginTest')) {
                  data = {
                    ...fixture.list,
                    services: [
                      {
                        ...fixture.list.services[0],
                        enabled: true,
                        endpoint: 'https://docs.example.com/mcp',
                      },
                      {
                        ...fixture.list.services[0],
                        enabled: true,
                        id: '77777777-7777-4777-8777-777777777777',
                      },
                    ],
                  };
                }
                break;
              case 'mcp.detail':
                data = {
                  ...fixture.detail,
                  service: {
                    ...fixture.detail.service,
                    enabled: true,
                    endpoint: 'https://docs.example.com/mcp',
                    catalog: {
                      ...fixture.detail.service.catalog,
                      tools: [{ name: 'search', definition: {} }],
                    },
                    grants: [{ name: 'search', mode: 'read', modelName: 'search' }],
                  },
                };
                break;
              case 'agent.list':
                data = { offset: 0, limit: 20, totalItems: 0, items: [] };
                break;
              case 'cloud.list':
              case 'cloud.confirm':
                if (name === 'cloud.confirm') {
                  if (
                    body.approved !== true ||
                    body.token !== '66666666-6666-4666-8666-666666666666'
                  )
                    throw Error('确认令牌不匹配');
                  sessionStorage.setItem(
                    'confirmCount',
                    String(Number(sessionStorage.getItem('confirmCount')) + 1),
                  );
                }
                data = {
                  configured: true,
                  configuring: false,
                  origin,
                  chatAuthorized: true,
                  chatConsentContext: fixture.status.identityToken,
                  conversationId,
                  conversations: [],
                  items: [],
                };
                break;
              case 'cloud.prepare':
                data = {
                  token: '66666666-6666-4666-8666-666666666666',
                  origin,
                  prompt: body.prompt,
                  ...(body.mcpServices
                    ? {
                        mcpServices: body.mcpServices.map((id: string) => ({
                          id,
                          endpoint: 'https://docs.example.com/mcp',
                          tools: [
                            {
                              name: 'search',
                              mode:
                                sessionStorage.getItem('pluginTest') === 'changed'
                                  ? 'confirm'
                                  : 'read',
                            },
                          ],
                        })),
                      }
                    : {}),
                  memories: [],
                  knowledge: body.knowledge,
                  conversation: {
                    version: 'conversation_v1',
                    id: conversationId,
                    approved: true,
                    messages: [],
                  },
                };
                break;
              case 'cloud.discard':
                data = { discarded: true };
                break;
              default:
                sessionStorage.setItem('unexpected', name);
                return;
            }
            emit({
              contractVersion: 1,
              type: 'result',
              id: req.id,
              sentAt: new Date().toISOString(),
              payload: { status: 'accepted', data: { ...data, commandId: req.id } },
            });
          },
        };
        Object.assign(window, { LiuyingNative: port });
      },
      { theme, ready, fixture },
    );
    const shot = async (name: string) => {
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBeTruthy();
      await page.screenshot({ path: info.outputPath(name + '.png') });
    };
    await page.goto('/#/settings/plugins');
    if (width === 320)
      await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
    await page.locator('summary').filter({ hasText: '本机管理' }).click();
    await page
      .locator('input[type=file]')
      .setInputFiles(
        fileURLToPath(new URL('../../docs/examples/run-review/SKILL.md', import.meta.url)),
      );
    await page.getByText('安装技能', { exact: true }).click();
    await page.getByText('启用', { exact: true }).click();
    await page.getByText('查看', { exact: true }).first().click();
    await shot('installed');
    await page.goto('/#/agent');
    const input = page.getByLabel('给流萤的消息');
    await input.fill('请复盘最近一次跑步');
    const skip = page.getByRole('button', { name: '跳过技能' });
    await expect(skip).toBeVisible();
    await page.setViewportSize({ width, height: 470 });
    await expect(skip).toBeInViewport();
    expect((await skip.locator('..').boundingBox())!.width).toBeGreaterThan(width * 0.75);
    await expect(input).toBeInViewport({ ratio: 1 });
    await shot('chat');
    await skip.click();
    await input.fill('请复盘最近一次跑步，给个建议');
    await expect(page.getByText('使用技能', { exact: true })).toBeVisible({ timeout: 2000 });
    await input.fill('请复盘最近一次跑步');
    await page.getByText('使用技能', { exact: true }).click();
    await page.getByRole('button', { name: '在线执行' }).click();
    await expect(page.getByText(/先概括本次表现/)).toBeVisible();
    await page.getByText('暂不发送').click();
    await expect(input).toHaveValue('请复盘最近一次跑步');
    expect(await page.evaluate(() => sessionStorage.getItem('confirmCount'))).toBeNull();
    await page.getByRole('button', { name: '在线执行' }).click();
    await page.getByText('同意本次上传并发送').click();
    await expect(input).toHaveValue('');
    expect(await page.evaluate(() => sessionStorage.getItem('confirmCount'))).toBe('1');
    await page.goto('/#/settings/plugins');
    await page.locator('summary').filter({ hasText: '本机管理' }).click();
    await page.getByText('停用', { exact: true }).click();
    await page.goto('/#/agent');
    await input.fill('请复盘最近一次跑步');
    await expect(skip).toHaveCount(0);
    await page.evaluate(() => sessionStorage.setItem('pluginTest', 'changed'));
    await page.goto('/#/settings/plugins');
    await page.locator('summary').filter({ hasText: '本机管理' }).click();
    await page
      .locator('input[type=file]')
      .setInputFiles(
        fileURLToPath(new URL('../../docs/examples/docs-helper.json', import.meta.url)),
      );
    await expect(page.getByText('docs.example.com · 已就绪')).toBeVisible();
    await page.getByText('安装插件包', { exact: true }).click();
    const plugin = page.locator('section').filter({ hasText: 'docs-helper · 1.0.0' }).last();
    await plugin.getByRole('button', { name: '启用', exact: true }).click();
    await expect
      .poll(() =>
        plugin
          .locator('strong')
          .first()
          .evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return document.elementFromPoint(rect.left + 3, rect.top + rect.height / 2) === el;
          }),
      )
      .toBe(true);
    await shot('plugin');
    const next = readFileSync(
      new URL('../../docs/examples/docs-helper.json', import.meta.url),
      'utf8',
    ).replace('1.0.0', '1.1.0');
    await page.locator('input[type=file]').setInputFiles({
      name: 'upgrade.json',
      mimeType: 'application/json',
      buffer: Buffer.from(next),
    });
    await expect(page.getByText(/从 1.0.0 升级至 1.1.0/)).toBeVisible();
    await expect(page.getByText('docs.example.com · 已就绪')).toBeVisible();
    await page.getByText('确认升级', { exact: true }).click();
    const updated = page.locator('[data-skill="docs-search"]');
    await expect(updated).toContainText('1.1.0');
    await updated.getByRole('button', { name: '检查依赖' }).click();
    await expect(updated).toContainText('已就绪');
    await updated.getByRole('button', { name: '启用', exact: true }).click();
    await page.goto('/#/agent');
    await input.fill('查询示例文档');
    const execute = page.getByRole('button', { name: '在线执行' });
    await execute.click();
    await expect(page.getByText(/请在插件页配置并授权/)).toBeVisible();
    await page.evaluate(() => localStorage.setItem('liuying.mcp.auto-select', '1'));
    await execute.click();
    await expect(page.getByText(/工具范围与技能声明不一致/)).toBeVisible();
    await page.evaluate(() => sessionStorage.setItem('pluginTest', 'exact'));
    await execute.click();
    await expect(page.getByText(/先查文档，再给出出处/)).toBeVisible();
    await page.evaluate(() => {
      const key = 'liuying.skills.v1';
      const rows = JSON.parse(localStorage.getItem(key)!);
      for (const row of rows) if (row.plugin) row.enabled = false;
      localStorage.setItem(key, JSON.stringify(rows));
    });
    await page.getByText('同意本次上传并发送').click();
    await expect(page.getByText(/技能已变化/)).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('confirmCount'))).toBe('1');
    expect(await page.evaluate(() => sessionStorage.getItem('unexpected'))).toBeNull();
  });
}
