import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(theme + ' ' + width + ' 记录加载错误与重试', async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme }) => {
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.session.state = 'idle';
          const calls: number[] = [];
          const record = (id: string) => ({
            id,
            startedAt: '2026-10-29T10:00:00Z',
            endedAt: '2026-10-29T10:30:00Z',
            distanceMeters: 5000,
            durationSeconds: 1800,
            averagePaceSecPerKm: 360,
            averageHeartRate: 142,
            averageCadence: 171,
          });
          const port = {
            onmessage: null as ((event: { data: string }) => void) | null,
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              const emit = (message: unknown) =>
                queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(message) }));
              if (request.type === 'hello') {
                emit({ ...fixture, payload: { ...fixture.payload, helloId: request.id } });
                return;
              }
              if (request.payload.name !== 'history.query' || request.payload.body.pageSize !== 10)
                throw new Error('状态测试禁止无关命令');
              calls.push(request.payload.body.page);
              Object.assign(window, {
                releaseHistory: (fail: boolean) =>
                  emit({
                    contractVersion: 1,
                    type: 'result',
                    id: request.id,
                    sentAt: new Date().toISOString(),
                    payload: fail
                      ? {
                          status: 'rejected',
                          error: {
                            code: 'RESOURCE_UNAVAILABLE',
                            message: '合成本地读取失败，请手动重新读取。',
                          },
                        }
                      : {
                          status: 'accepted',
                          data: {
                            commandId: request.id,
                            page: request.payload.body.page,
                            pageSize: 10,
                            totalItems: 2,
                            hasNextPage: request.payload.body.page === 1,
                            items:
                              request.payload.body.page === 1
                                ? [record('first')]
                                : [record('first'), record('second')],
                          },
                        },
                  }),
              });
            },
          };
          Object.assign(window, { LiuyingNative: port, historyStateCalls: calls });
        },
        { fixture, theme },
      );
      const release = (fail: boolean) =>
        page.evaluate(
          (value) => (Reflect.get(window, 'releaseHistory') as (fail: boolean) => void)(value),
          fail,
        );
      const calls = () => page.evaluate(() => Reflect.get(window, 'historyStateCalls'));
      const checkLayout = async (state: string) => {
        for (const size of [16, 20]) {
          await page.evaluate((value) => {
            document.documentElement.style.fontSize = value + 'px';
          }, size);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: 'build/history-' + state + '-' + theme + '-' + width + '-' + size + '.png',
            fullPage: true,
          });
        }
      };
      await page.goto('/#/history');
      await expect(page.getByText('正在读取本地记录', { exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: '还没有跑步记录' })).toHaveCount(0);
      await checkLayout('loading');
      expect(await calls()).toEqual([1]);
      await release(true);
      await expect(page.getByRole('heading', { name: '没有拿到跑步记录' })).toBeVisible();
      await expect(page.getByRole('alert')).toContainText('合成本地读取失败');
      await checkLayout('error');
      expect(await calls()).toEqual([1]);
      await page.getByRole('button', { name: '重新读取', exact: true }).click();
      await expect(page.getByText('正在读取本地记录', { exact: true })).toBeVisible();
      await expect.poll(calls).toEqual([1, 1]);
      await release(false);
      const latest = page.locator('a[href="#/history/first"]');
      await expect(latest).toHaveCount(1);
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(await calls()).toEqual([1, 1]);
      await page.getByRole('button', { name: '加载更多', exact: true }).click();
      await expect(page.getByRole('button', { name: '正在读取…', exact: true })).toBeDisabled();
      await expect(latest).toBeVisible();
      await checkLayout('page-pending');
      expect(await calls()).toEqual([1, 1, 2]);
      await release(true);
      await expect(page.getByRole('alert')).toContainText('合成本地读取失败');
      await expect(latest).toBeVisible();
      await expect(page.getByRole('button', { name: '加载更多', exact: true })).toBeEnabled();
      await checkLayout('page-error');
      expect(await calls()).toEqual([1, 1, 2]);
      await page.getByRole('button', { name: '加载更多', exact: true }).click();
      await expect.poll(calls).toEqual([1, 1, 2, 2]);
      await release(false);
      await expect(page.locator('a[href="#/history/second"]')).toHaveCount(1);
      await expect(latest).toHaveCount(1);
      await expect(page.getByRole('button', { name: '加载更多', exact: true })).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
      await checkLayout('page-restored');
      const date = page.locator('a[href="#/history/second"] > span > strong').first();
      await expect(date).toHaveCSS('font-size', '20px');
      await expect(date).toHaveCSS('font-variant-numeric', 'tabular-nums');
      await page.evaluate(() => document.documentElement.style.setProperty('--text-lg', '22px'));
      await expect(date).toHaveCSS('font-size', '22px');
      await page.evaluate(() => document.documentElement.style.removeProperty('--text-lg'));
      await expect(date).toHaveCSS('font-size', '20px');
      expect(await calls()).toEqual([1, 1, 2, 2]);
    });
  }
}
