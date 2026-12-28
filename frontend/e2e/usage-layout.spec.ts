import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectOpaqueTextContrast } from './helpers/text-contrast';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
for (const theme of ['morning', 'night']) {
  test(`${theme} B 用量页在手机和窄屏大字体下可切换展开`, async ({ page }) => {
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 850 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ fixture, theme }) => {
        fixture.payload.snapshot.theme = theme;
        const cost = {
          currency: 'USD',
          estimatedMicros: 1420,
          inputTokens: 1240,
          outputTokens: 386,
          usageComplete: true,
          rateStatus: 'reference',
        };
        const calls: string[] = [];
        const scenario = { mode: 'records', release: null as (() => void) | null };
        const port = {
          onmessage: null as ((event: { data: string }) => void) | null,
          postMessage(raw: string) {
            const request = JSON.parse(raw);
            const emit = (value: unknown) =>
              queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(value) }));
            if (request.type === 'hello') {
              emit({ ...fixture, payload: { ...fixture.payload, helloId: request.id } });
              return;
            }
            calls.push(request.payload.name);
            if (request.payload.name !== 'cloud.list') throw new Error('禁止非只读命令');
            const response = {
              contractVersion: 1,
              type: 'result',
              id: request.id,
              sentAt: new Date().toISOString(),
              payload: {
                status: 'accepted',
                data: {
                  commandId: request.id,
                  configured: true,
                  configuring: false,
                  origin: 'https://agent.example.com',
                  items: [
                    {
                      requestId: '11111111-1111-4111-8111-111111111111',
                      prompt: '合成轻松跑与恢复安排，长标题不应挤压金额或操作按钮',
                      busy: false,
                      attempted: true,
                      status: 'completed',
                      resultState: 'acknowledged',
                      reason: null,
                      answer: '合成回答',
                      pendingControl: null,
                      confirmedControl: null,
                      error: null,
                      memoryRefs: [],
                      cost,
                    },
                  ],
                  retainedUsage: [
                    {
                      requestId: '22222222-2222-4222-8222-222222222222',
                      atMillis: 1000,
                      cost: {
                        ...cost,
                        estimatedMicros: null,
                        usageComplete: false,
                        rateStatus: 'stale',
                      },
                    },
                  ],
                },
              },
            };
            if (scenario.mode === 'error')
              response.payload.data = {} as typeof response.payload.data;
            if (scenario.mode === 'empty') {
              response.payload.data.items = [];
              response.payload.data.retainedUsage = [];
            }
            if (scenario.mode === 'loading') scenario.release = () => emit(response);
            else emit(response);
          },
        };
        Object.assign(window, { LiuyingNative: port, usageCalls: calls, usageScenario: scenario });
      },
      { fixture, theme },
    );
    await page.goto('/agent#/settings/usage');
    await expect(page.getByRole('button', { name: 'Token 用量' })).toBeVisible();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    const refresh = page.getByRole('button', { name: '刷新本机用量' });
    await expect(refresh).toHaveCSS('min-width', '44px');
    await expect(refresh).toHaveCSS('min-height', '44px');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--icon-button-size', '48px');
      document.documentElement.style.setProperty('--focus-ring-width', '4px');
      document.documentElement.style.setProperty('--focus-ring-offset', '5px');
    });
    await expect(refresh).toHaveCSS('min-width', '48px');
    await expect(refresh).toHaveCSS('min-height', '48px');
    await page.keyboard.press('Tab');
    await refresh.focus();
    await expect(refresh).toHaveCSS('outline-width', '4px');
    await expect(refresh).toHaveCSS('outline-offset', '5px');
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--icon-button-size');
      document.documentElement.style.removeProperty('--focus-ring-width');
      document.documentElement.style.removeProperty('--focus-ring-offset');
    });
    await expect(refresh).toHaveCSS('outline-offset', '3px');
    await page.getByRole('button', { name: /合成轻松跑/ }).click();
    await expect(page.getByText('使用内置参考费率，不是实时价格。')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/usage-live-${theme}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Token 用量' }).click();
    await expect(page.getByRole('button', { name: /合成轻松跑/ })).toContainText('1,626');
    await page.getByRole('button', { name: /已删除对话的用量/ }).click();
    await expect(page.getByText('沿用上次核验费率，可能已过时。')).toBeVisible();
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 850 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, size);
        for (const view of ['估算费用', 'Token 用量']) {
          const overview = page.getByLabel('当前会话已知费用小计');
          await expect(overview).toHaveCSS('border-radius', '18px');
          await page.evaluate(() =>
            document.documentElement.style.setProperty('--radius-summary', '22px'),
          );
          await expect(overview).toHaveCSS('border-radius', '22px');
          await page.evaluate(() =>
            document.documentElement.style.removeProperty('--radius-summary'),
          );
          await expect(overview).toHaveCSS('border-radius', '18px');
          const receiptTitle = page.getByRole('button', { name: /合成轻松跑/ }).locator('strong');
          await expect(receiptTitle).toHaveCSS('font-weight', '550');
          await page.evaluate(() =>
            document.documentElement.style.setProperty('--weight-medium', '500'),
          );
          await expect(receiptTitle).toHaveCSS('font-weight', '500');
          await page.evaluate(() =>
            document.documentElement.style.removeProperty('--weight-medium'),
          );
          await expect(receiptTitle).toHaveCSS('font-weight', '550');
          const content = overview.locator('..');
          await expect(overview).toHaveCSS('padding-top', `${size}px`);
          await expect(content).toHaveCSS('padding-bottom', `${size * 2}px`);
          await page.evaluate(() => {
            document.documentElement.style.setProperty('--space-4', '23px');
            document.documentElement.style.setProperty('--space-8', '45px');
          });
          await expect(overview).toHaveCSS('padding-top', '23px');
          await expect(content).toHaveCSS('padding-bottom', '45px');
          await page.evaluate(() => {
            document.documentElement.style.removeProperty('--space-4');
            document.documentElement.style.removeProperty('--space-8');
          });
          await page.getByRole('button', { name: view, exact: true }).click();
          await expectOpaqueTextContrast(page.locator('main .standard-page'));
          await expect(page.getByRole('button', { name: view, exact: true })).toHaveAttribute(
            'aria-pressed',
            'true',
          );
          await expect(page.getByRole('heading', { name: '删除后保留的必要用量' })).toHaveCSS(
            'font-size',
            `${size}px`,
          );
          await expect(page.getByText('使用内置参考费率，不是实时价格。')).toBeVisible();
          await page.getByText('沿用上次核验费率，可能已过时。').scrollIntoViewIfNeeded();
          await expect(page.getByText('沿用上次核验费率，可能已过时。')).toBeInViewport();
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `build/usage-${theme}-${width}-${size}-${view === '估算费用' ? 'cost' : 'tokens'}.png`,
            fullPage: true,
          });
        }
      }
    }
    expect(
      await page.evaluate(() => (window as Window & { usageCalls?: string[] }).usageCalls),
    ).toEqual(['cloud.list']);
    await page.evaluate(() => {
      (window as unknown as { usageScenario: { mode: string } }).usageScenario.mode = 'loading';
    });
    await refresh.click();
    await expect(page.getByRole('status')).toHaveText('正在读取本机用量…');
    await expect(page.getByText('暂无可展示的用量记录。')).toHaveCount(0);
    await expect(page.getByLabel('当前会话已知费用小计')).toHaveCount(0);
    await page.screenshot({ path: `build/usage-loading-${theme}.png`, fullPage: true });
    await page.evaluate(() => {
      (window as unknown as { usageScenario: { release: () => void } }).usageScenario.release();
    });
    await expect(refresh).toBeVisible();
    await page.evaluate(() => {
      (window as unknown as { usageScenario: { mode: string } }).usageScenario.mode = 'error';
    });
    await refresh.click();
    await expect(page.getByRole('alert')).toContainText('暂时无法读取本机用量，没有重新发送问题。');
    const retry = page.getByRole('button', { name: '重新读取', exact: true });
    await expect(retry).toHaveCSS('min-height', '44px');
    await expect(retry).toHaveCSS('border-radius', '16px');
    await expect(retry).toHaveCSS('font-weight', '760');
    await page.keyboard.press('Tab');
    await retry.focus();
    await expect(retry).toHaveCSS('outline-width', '2px');
    await expect(page.getByLabel('当前会话已知费用小计')).toHaveCount(0);
    await page.screenshot({ path: `build/usage-error-${theme}.png`, fullPage: true });
    await page.evaluate(() => {
      (window as unknown as { usageScenario: { mode: string } }).usageScenario.mode = 'empty';
    });
    await page.getByRole('button', { name: '重新读取', exact: true }).click();
    await expect(page.getByText('暂无可展示的用量记录。')).toBeVisible();
    await expect(page.getByText('暂无已知估算', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /合成轻松跑/ })).toHaveCount(0);
    await page.screenshot({ path: `build/usage-empty-${theme}.png`, fullPage: true });
    await page.evaluate(() => {
      (window as unknown as { usageScenario: { mode: string } }).usageScenario.mode = 'records';
    });
    await refresh.click();
    await expect(page.getByRole('button', { name: /合成轻松跑/ })).toBeVisible();
    expect(
      await page.evaluate(() => (window as Window & { usageCalls?: string[] }).usageCalls),
    ).toEqual(Array(5).fill('cloud.list'));
  });
}
