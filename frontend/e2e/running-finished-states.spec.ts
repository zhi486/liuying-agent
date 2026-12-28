import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const theme of ['morning', 'night']) {
  for (const state of ['saving', 'failed', 'saved']) {
    test(`${theme} 跑后记录 ${state} 布局与入口`, async ({ page }) => {
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme, state }) => {
          const snapshot = fixture.payload.snapshot;
          snapshot.theme = theme;
          snapshot.session.state = 'finished';
          snapshot.persistenceState = state;
          snapshot.healthSync = {
            state: state === 'saved' ? 'synced' : state === 'failed' ? 'failed' : 'syncing',
            routeWritten: state === 'saved' ? false : null,
          };
          snapshot.completedRun = {
            endedAt: '2026-10-29T12:00:00Z',
            distanceMeters: 5000,
            durationSeconds: 1800,
            averagePaceSecPerKm: 360,
            averageHeartRate: 140,
            averageCadence: 170,
          };
          const calls: string[] = [];
          const port = {
            onmessage: null as ((event: { data: string }) => void) | null,
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              if (request.type !== 'hello') {
                calls.push(request.payload.name);
                throw new Error('跑后布局验证禁止业务命令');
              }
              queueMicrotask(() =>
                port.onmessage?.({
                  data: JSON.stringify({
                    ...fixture,
                    payload: { ...fixture.payload, helloId: request.id },
                  }),
                }),
              );
            },
          };
          Object.assign(window, { LiuyingNative: port, finishedLayoutCalls: calls });
        },
        { fixture, theme, state },
      );
      await page.goto('/#/run');
      const panel = page.getByTestId('running-finished-scorecard');
      const review = panel.getByRole('link', { name: '让流萤复盘本次跑步' });
      const primary =
        state === 'saved'
          ? review
          : panel.getByRole('button', {
              name: state === 'saving' ? '正在保存记录' : '记录保存失败',
              exact: true,
            });
      await expect(panel).toBeVisible();
      if (state === 'saved') {
        await expect(review).toHaveAttribute('href', '#/agent');
        await expect(panel.getByRole('link', { name: '查看本次总结' })).toHaveAttribute(
          'href',
          '#/history/10000000-0000-4000-8000-000000000001',
        );
        await expect(panel.getByText('已同步，本次未写入路线', { exact: true })).toBeVisible();
      } else {
        await expect(review).toHaveCount(0);
        await expect(primary).toBeDisabled();
        await expect(panel.getByRole('link')).toHaveCount(0);
      }
      const rail = panel.getByRole(state === 'failed' ? 'alert' : 'status');
      await expect(rail).toBeVisible();
      if (state === 'saving' || state === 'failed') {
        const targets = rail.locator(state === 'saving' ? ':scope > span > i' : ':scope > span');
        const property = state === 'saving' ? 'background-color' : 'color';
        const token = state === 'saving' ? '--run-status-warning' : '--finished-danger';
        const original = state === 'saving' ? 'rgb(255, 195, 143)' : 'rgb(255, 194, 189)';
        await expect(targets).toHaveCount(2);
        for (const target of await targets.all())
          await expect(target).toHaveCSS(property, original);
        await page.evaluate(
          (token) => document.documentElement.style.setProperty(token, 'rgb(250, 200, 150)'),
          token,
        );
        for (const target of await targets.all())
          await expect(target).toHaveCSS(property, 'rgb(250, 200, 150)');
        await page.evaluate((token) => document.documentElement.style.removeProperty(token), token);
        for (const target of await targets.all())
          await expect(target).toHaveCSS(property, original);
      }
      await expect(rail.locator('strong').first()).toHaveText(
        state === 'saved' ? '已保存' : state === 'failed' ? '保存失败' : '正在保存',
      );
      const contrast = await rail.locator(':scope > span').evaluateAll((badges) => {
        const rgba = (value: string) => {
          const channels = value.match(/[\d.]+/g)!.map(Number);
          return [...channels.slice(0, 3), channels[3] ?? 1];
        };
        const luminance = (channels: number[]) =>
          channels.slice(0, 3).reduce((sum, value, index) => {
            const channel = value / 255;
            return (
              sum +
              (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) *
                [0.2126, 0.7152, 0.0722][index]
            );
          }, 0);
        return badges.map((badge) => {
          let background = [0, 0, 0, 0];
          let current: Element | null = badge;
          while (current) {
            const style = getComputedStyle(current);
            if (style.opacity !== '1' || style.backgroundImage !== 'none')
              throw new Error('状态对比度需要人工检查透明度或背景图');
            const behind = rgba(style.backgroundColor);
            const alpha = background[3] + behind[3] * (1 - background[3]);
            if (alpha > 0) {
              background = [
                ...background
                  .slice(0, 3)
                  .map(
                    (value, index) =>
                      (value * background[3] + behind[index] * behind[3] * (1 - background[3])) /
                      alpha,
                  ),
                alpha,
              ];
            }
            if (alpha === 1) break;
            current = current.parentElement;
          }
          if (background[3] !== 1) throw new Error('状态提示缺少不透明底色');
          const color = rgba(getComputedStyle(badge).color);
          if (color[3] !== 1) throw new Error('状态文字为半透明');
          const values = [luminance(color), luminance(background)].sort((a, b) => b - a);
          return {
            text: badge.textContent,
            color,
            background,
            ratio: (values[0] + 0.05) / (values[1] + 0.05),
          };
        });
      });
      expect(contrast).toHaveLength(2);
      for (const sample of contrast) expect(sample.ratio).toBeGreaterThanOrEqual(4.5);
      await test.info().attach('跑后状态文字合成背景对比度', {
        body: JSON.stringify(contrast, null, 2),
        contentType: 'application/json',
      });
      for (const width of [320, 393]) {
        for (const size of [16, 20]) {
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          for (const height of [800, 460]) {
            await page.setViewportSize({ width, height });
            await primary.scrollIntoViewIfNeeded();
            await expect(primary).toBeInViewport();
            const box = await primary.boundingBox();
            expect(box).not.toBeNull();
            expect(box!.x).toBeGreaterThanOrEqual(0);
            expect(box!.x + box!.width).toBeLessThanOrEqual(width);
            await expect(primary).toHaveCSS('color', 'rgb(7, 41, 30)');
            await page.evaluate(() =>
              document.documentElement.style.setProperty(
                '--run-panel-accent-ink',
                'rgb(12, 45, 35)',
              ),
            );
            await expect(primary).toHaveCSS('color', 'rgb(12, 45, 35)');
            await page.evaluate(() =>
              document.documentElement.style.removeProperty('--run-panel-accent-ink'),
            );
            await expect(primary).toHaveCSS('color', 'rgb(7, 41, 30)');
            await rail.scrollIntoViewIfNeeded();
            await expect(rail).toBeInViewport();
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `build/finished-${state}-${theme}-${width}-${size}-${height}.png`,
              fullPage: true,
            });
          }
        }
      }
      expect(
        await page.evaluate(
          () => (window as unknown as { finishedLayoutCalls: string[] }).finishedLayoutCalls,
        ),
      ).toEqual([]);
    });
  }
}
