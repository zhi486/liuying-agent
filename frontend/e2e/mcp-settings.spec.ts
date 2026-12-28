import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectOpaqueTextContrast } from './helpers/text-contrast';

const ready = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
const settings = JSON.parse(
  readFileSync(new URL('../../contracts/mcp-phone-v1/settings.json', import.meta.url), 'utf8'),
);
for (const theme of ['morning', 'night']) {
  test(`${theme} MCP 设置在手机和窄屏大字体下对齐并仅使用合成命令`, async ({ page }) => {
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ ready, settings, theme }) => {
        ready.payload.snapshot.theme = theme;
        ready.payload.snapshot.session.state = 'finished';
        const calls: string[] = [];
        let firstListing = true;
        const port = {
          onmessage: null as ((event: { data: string }) => void) | null,
          postMessage(raw: string) {
            const request = JSON.parse(raw);
            const emit = (message: unknown) =>
              queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(message) }));
            if (request.type === 'hello') {
              emit({ ...ready, payload: { ...ready.payload, helloId: request.id } });
              return;
            }
            const { name, body } = request.payload;
            calls.push(name);
            if (name === 'mcp.status' && statusReads++ === 0) {
              releaseResponse = () =>
                emit({
                  contractVersion: 1,
                  type: 'result',
                  id: request.id,
                  sentAt: new Date().toISOString(),
                  payload: { status: 'accepted', data: { commandId: request.id } },
                });
              return;
            }
            let data: unknown;
            if (name === 'settings.query') data = { settings: ready.payload.snapshot.settings };
            else if (name === 'mcp.status' || name === 'mcp.recover') {
              if (name === 'mcp.recover') {
                if (body.requestId !== settings.status.operations[0].requestId)
                  throw new Error('恢复标识不匹配');
                settings.status.operations[0].status = 'completed';
              }
              data = settings.status;
            } else if (name === 'mcp.endpoint' || name === 'mcp.remove') {
              if (
                body.confirmed !== true ||
                body.id !== settings.detail.service.id ||
                body.revision !== settings.detail.service.revision ||
                body.context !== settings.detail.private.context
              )
                throw new Error('变更审核绑定不匹配');
              settings.detail.private = {
                ...settings.detail.private,
                configured: false,
                hasCredential: false,
                endpointMatches: false,
                context: 'c'.repeat(64),
              };
              if (name === 'mcp.endpoint') {
                if (body.endpoint !== 'https://changed.example.com/mcp')
                  throw new Error('新地址不匹配');
                settings.detail.service = {
                  ...settings.detail.service,
                  endpoint: body.endpoint,
                  revision: '88888888-8888-4888-8888-888888888888',
                  catalog: null,
                  grants: [],
                  enabled: false,
                };
                settings.list.services = [
                  { ...settings.detail.service, private: settings.detail.private },
                ];
                data = settings.detail;
              } else {
                settings.list.services = [];
                data = { identityToken: settings.status.identityToken, removed: true };
              }
            } else if (name === 'mcp.list') data = settings.list;
            else if (name === 'mcp.detail' || name === 'mcp.approve') {
              if (body.id !== settings.detail.service.id) throw new Error('服务标识不匹配');
              if (name === 'mcp.approve') {
                if (
                  body.confirmed !== true ||
                  body.selection.length !== 1 ||
                  body.selection[0].mode !== 'confirm'
                )
                  throw new Error('授权不匹配');
                settings.detail.service.enabled = true;
                settings.detail.service.revision = '77777777-7777-4777-8777-777777777777';
                settings.detail.service.grants = [
                  { ...body.selection[0], modelName: 'mcp_synthetic_0' },
                ];
              }
              data = settings.detail;
            } else throw new Error(`合成测试禁止命令：${name}`);
            const reply = {
              contractVersion: 1,
              type: 'result',
              id: request.id,
              sentAt: new Date().toISOString(),
              payload: { status: 'accepted', data: { ...(data as object), commandId: request.id } },
            };
            if (name === 'mcp.list' && firstListing) {
              firstListing = false;
              window.addEventListener('test-plugin-list-loaded', () => emit(reply), { once: true });
            } else emit(reply);
          },
        };
        Object.assign(window, {
          LiuyingNative: port,
          mcpSettingsCalls: calls,
          releaseMcpResponse: () => {
            const release = releaseResponse;
            releaseResponse = null;
            release?.();
          },
        });
      },
      { ready, settings, theme },
    );
    await page.goto('/#/settings');
    await page.getByRole('link', { name: '插件', exact: true }).click();
    await expect(page.getByRole('heading', { name: '插件', exact: true })).toBeVisible();
    if (theme === 'night')
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    const loading = page.getByRole('status', { name: '正在读取已登记插件' });
    await expect(loading).toBeVisible();
    const search = page.getByRole('searchbox', { name: '搜索已登记插件' });
    await expect(search).toBeDisabled();
    const rowBefore = (await loading.boundingBox())!;
    await page.screenshot({ path: 'build/mcp-settings-loading-' + theme + '.png' });
    await page.evaluate(() => window.dispatchEvent(new Event('test-plugin-list-loaded')));
    const row = page.getByRole('button', { name: /^管理此服务/ });
    await expect(row).toBeVisible();
    await expect(search).toBeEnabled();
    const rowAfter = (await row.boundingBox())!;
    for (const key of ['x', 'y', 'width'] as const) {
      expect(rowAfter[key], key).toBeCloseTo(rowBefore[key], 0);
    }
    await page.evaluate(() => document.fonts.ready);
    await page.getByText('插件设置', { exact: true }).click();
    await page.getByRole('button', { name: '重新读取配置' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: '重新读取配置' })).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `build/mcp-settings-list-${theme}.png`, fullPage: true });
    await page.getByText('添加外部插件', { exact: true }).click();
    await page.getByLabel('服务地址（不能包含密钥）').fill('https://synthetic.example.com/mcp');
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 420 });
    await page.getByLabel('服务地址（不能包含密钥）').focus();
    const endpoint = page.getByLabel('服务地址（不能包含密钥）');
    await expect(endpoint).toHaveCSS('outline-offset', '3px');
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--focus-ring-offset', '5px'),
    );
    await expect(endpoint).toHaveCSS('outline-offset', '5px');
    await page.evaluate(() => document.documentElement.style.removeProperty('--focus-ring-offset'));
    await expect(endpoint).toHaveCSS('outline-offset', '3px');
    await page.getByRole('button', { name: '仅登记服务' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: '仅登记服务' })).toBeInViewport();
    await page.screenshot({ path: `build/mcp-settings-keyboard-${theme}.png` });
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await page.getByRole('button', { name: /^管理此服务/ }).click();
    await expect(page.getByText('插件设置', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '管理工具权限' }).click();
    const permissionPage = page.getByRole('region', { name: '工具权限', exact: true });
    const firstTool = permissionPage.getByRole('listitem').first();
    const toolLabel = (await firstTool.getByRole('heading', { level: 3 }).boundingBox())!;
    const toolSelect = (await firstTool.getByRole('combobox').boundingBox())!;
    if (theme === 'night') {
      expect(toolSelect.x).toBeCloseTo(toolLabel.x, 0);
      expect(toolSelect.y).toBeGreaterThan(toolLabel.y + toolLabel.height);
    } else {
      expect(toolSelect.x).toBeGreaterThanOrEqual(toolLabel.x + toolLabel.width);
      expect(toolSelect.y).toBeLessThan(toolLabel.y + toolLabel.height);
    }
    expect(await permissionPage.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: 'build/mcp-permissions-dedicated-' + theme + '.png' });
    await expect(page.locator('#mcp-permissions')).toBeFocused();
    await page
      .getByRole('region', { name: '工具权限', exact: true })
      .getByRole('button', { name: /Cloudflare|tools.example.com/ })
      .click();
    await page.screenshot({ path: 'build/mcp-settings-detail-' + theme + '.png' });
    await page.getByText('连接与工具设置', { exact: true }).click();
    const steps = page.getByRole('navigation', { name: '插件管理' });
    await steps.getByRole('button', { name: /工具权限/ }).click();
    await expect(page.locator('#mcp-permissions')).toBeFocused();
    await steps.getByRole('button', { name: /连接配置/ }).click();
    await expect(page.locator('#mcp-private')).toBeFocused();
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--focus-ring-width', '4px');
    });
    await page.keyboard.press('Tab');
    await steps.getByRole('button', { name: /审阅授权/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#mcp-permissions')).toHaveCSS('outline-width', '4px');
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--focus-ring-width');
    });
    const card = page.getByRole('region', { name: '当前服务管理' });
    await expect(card.getByRole('button', { name: '发现工具目录' })).toBeDisabled();
    await card.getByRole('combobox').first().selectOption('confirm');
    await card.getByRole('checkbox', { name: /我已审核/ }).check();
    await expect(card.getByRole('button', { name: '保存所选权限' })).toBeEnabled();
    await card.getByText('查看工具定义（第三方提供）').first().click();
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, size);
        await expect(card.locator('pre').first()).toBeVisible();
        await expectOpaqueTextContrast(card);
        await expect(card.locator('h3').first()).toHaveCSS('font-size', `${size}px`);
        await card.getByRole('button', { name: '保存所选权限' }).scrollIntoViewIfNeeded();
        await expect(card.getByRole('button', { name: '保存所选权限' })).toBeInViewport();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        ).toBe(true);
        await card.screenshot({
          path: `build/mcp-settings-tools-${theme}-${width}-${size}.png`,
        });
      }
    }
    await card.getByRole('button', { name: '保存所选权限' }).click();
    await expect(page.getByRole('status')).toContainText('正在处理，请勿重复操作');
    await expect(card.getByRole('button', { name: '保存所选权限' })).toBeDisabled();
    await expect(card.getByRole('combobox').first()).toBeDisabled();
    await expect(page.getByRole('button', { name: '重新读取配置' })).toBeDisabled();
    await stateMatrix('saving');
    await card.getByRole('button', { name: '保存所选权限' }).evaluate((button) => {
      (button as HTMLButtonElement).click();
    });
    expect(
      await page.evaluate(() =>
        (window as unknown as { mcpSettingsCalls: string[] }).mcpSettingsCalls.filter(
          (name) => name === 'mcp.approve',
        ),
      ),
    ).toHaveLength(1);
    await releaseResponse();
    await expect(
      page.getByText('工具权限已保存；可到聊天选择本次使用的插件。', { exact: true }),
    ).toBeVisible();
    await expect(card.getByRole('button', { name: '保存所选权限' })).toBeDisabled();
    await card.getByText('修改地址或移除服务', { exact: true }).click();
    const changes = card.locator('details').last();
    const confirmationMatrix = async (action: string, checkboxName: string) => {
      const checkbox = changes.getByRole('checkbox', { name: checkboxName, exact: true });
      const button = changes.getByRole('button', { name: action, exact: true });
      await checkbox.uncheck();
      await expect(button).toBeDisabled();
      await checkbox.check();
      await expect(button).toBeEnabled();
      await changes.locator('summary').click();
      await expect(button).not.toBeVisible();
      await changes.locator('summary').click();
      for (const width of [320, 393]) {
        for (const size of [16, 20]) {
          for (const height of [800, 420]) {
            await page.setViewportSize({ width, height });
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = `${size}px`;
            }, size);
            await checkbox.scrollIntoViewIfNeeded();
            await expect(checkbox).toBeInViewport();
            await button.focus();
            await button.scrollIntoViewIfNeeded();
            await expect(button).toBeFocused();
            await expect(button).toBeInViewport();
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `build/mcp-confirm-${action}-${theme}-${width}-${height}-${size}.png`,
            });
          }
        }
      }
    };
    await expect(changes.getByRole('button', { name: '确认移除服务' })).toBeDisabled();
    await changes
      .getByLabel('新的服务地址', { exact: true })
      .fill('https://changed.example.com/mcp');
    await expect(changes.getByRole('button', { name: '确认修改地址' })).toBeDisabled();
    await changes
      .getByRole('checkbox', { name: '确认修改地址，并撤销旧连接配置和工具权限。' })
      .check();
    await confirmationMatrix('确认修改地址', '确认修改地址，并撤销旧连接配置和工具权限。');
    expect(
      await page.evaluate(() =>
        (window as unknown as { mcpSettingsCalls: string[] }).mcpSettingsCalls.filter((name) =>
          ['mcp.endpoint', 'mcp.remove'].includes(name),
        ),
      ),
    ).toHaveLength(0);
    await changes.screenshot({ path: `build/mcp-settings-changes-${theme}.png` });
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 420 });
    await changes.getByLabel('新的服务地址', { exact: true }).focus();
    await changes.getByRole('button', { name: '确认修改地址' }).scrollIntoViewIfNeeded();
    await expect(changes.getByRole('button', { name: '确认修改地址' })).toBeInViewport();
    await page.screenshot({ path: `build/mcp-settings-changes-keyboard-${theme}.png` });
    await changes.getByRole('button', { name: '确认修改地址' }).click();
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await expect(page.getByText(/服务地址已修改，旧目录/)).toBeVisible();
    await expect(card.getByText('尚无已确认目录。', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: '发现工具目录' })).toBeDisabled();
    await card.getByText('修改地址或移除服务', { exact: true }).click();
    await expect(changes.getByRole('button', { name: '确认移除服务' })).toBeDisabled();
    await changes
      .getByRole('checkbox', { name: '确认移除此服务，并撤销这台手机的私密配置。' })
      .check();
    await confirmationMatrix('确认移除服务', '确认移除此服务，并撤销这台手机的私密配置。');
    expect(
      await page.evaluate(() =>
        (window as unknown as { mcpSettingsCalls: string[] }).mcpSettingsCalls.filter(
          (name) => name === 'mcp.remove',
        ),
      ),
    ).toHaveLength(0);
    await changes.getByRole('button', { name: '确认移除服务' }).click();
    await expect(page.getByText(/服务已移除，这台手机的私密配置已撤销/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^管理此服务/ })).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await page.getByText('插件设置', { exact: true }).click();
    await page.getByRole('button', { name: '查询原发现记录' }).click();
    await expect(page.getByText('目录已保存', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    const calls = await page.evaluate(
      () => (window as unknown as { mcpSettingsCalls: string[] }).mcpSettingsCalls,
    );
    expect(calls.filter((name) => name === 'mcp.approve')).toHaveLength(1);
    expect(calls.filter((name) => name === 'mcp.endpoint')).toHaveLength(1);
    expect(calls.filter((name) => name === 'mcp.remove')).toHaveLength(1);
    expect(calls).not.toContain('mcp.discover');
    expect(calls).not.toContain('cloud.send');
    await page.getByRole('link', { name: '返回设置', exact: true }).click();
    await expect(page.getByRole('heading', { name: '设置', exact: true })).toBeVisible();
  });
}
