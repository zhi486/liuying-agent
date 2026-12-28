import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const theme of ['morning', 'night']) {
  for (const scenario of ['connecting', 'error', 'unsupported', 'stale']) {
    test(`${theme} 设备状态 ${scenario} 在双宽双字号下可读`, async ({ page }) => {
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme, scenario }) => {
          const snapshot = fixture.payload.snapshot;
          snapshot.theme = theme;
          snapshot.session.state = scenario === 'stale' ? 'running' : 'idle';
          snapshot.wearable.supported = scenario !== 'unsupported';
          snapshot.wearable.state =
            scenario === 'stale'
              ? 'connected'
              : scenario === 'unsupported'
                ? 'disconnected'
                : scenario;
          if (scenario === 'stale') {
            snapshot.dataQuality.heartRate = 'stale';
            snapshot.dataQuality.gps = 'stale';
          }
          const calls: string[] = [];
          const port = {
            onmessage: null as ((event: { data: string }) => void) | null,
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              if (request.type !== 'hello') {
                calls.push(request.payload.name);
                throw new Error('设备布局验证禁止业务命令');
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
          Object.assign(window, { LiuyingNative: port, deviceLayoutCalls: calls });
        },
        { fixture, theme, scenario },
      );
      await page.goto('/#/run');
      for (const width of [320, 393]) {
        for (const size of [16, 20]) {
          await page.setViewportSize({ width, height: 800 });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          if (scenario === 'stale') {
            await expect(page.getByText('心率延迟', { exact: true })).toBeVisible();
            await expect(page.getByText('定位延迟', { exact: true })).toBeVisible();
            const warnings = page.locator('[aria-label="数据源状态"] > span[data-tone="warning"]');
            await expect(warnings).toHaveCount(2);
            for (const warning of await warnings.all())
              await expect(warning).toHaveCSS('color', 'rgb(255, 195, 143)');
            await page.evaluate(() =>
              document.documentElement.style.setProperty(
                '--run-status-warning',
                'rgb(250, 200, 150)',
              ),
            );
            for (const warning of await warnings.all())
              await expect(warning).toHaveCSS('color', 'rgb(250, 200, 150)');
            await page.evaluate(() =>
              document.documentElement.style.removeProperty('--run-status-warning'),
            );
            for (const warning of await warnings.all())
              await expect(warning).toHaveCSS('color', 'rgb(255, 195, 143)');
            await expect(page.getByText('心率 142', { exact: true })).toHaveCount(0);
            await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
          } else {
            const orb = page.getByTestId('running-connect-orb');
            if (scenario === 'unsupported') {
              await expect(orb).toHaveCount(0);
              await expect(page.getByText('此设备未启用手环接入', { exact: true })).toBeVisible();
            } else {
              await expect(orb).toHaveAccessibleName(
                scenario === 'error' ? '重试连接手环' : '正在连接手环…',
              );
              if (scenario === 'connecting') await expect(orb).toBeDisabled();
              else await expect(orb).toBeEnabled();
              const box = await orb.boundingBox();
              expect(box).not.toBeNull();
              expect(box!.width).toBeCloseTo(box!.height, 1);
              expect(box!.width).toBeGreaterThanOrEqual(44);
            }
            await page
              .getByRole('button', { name: '开始跑步', exact: true })
              .scrollIntoViewIfNeeded();
            await expect(
              page.getByRole('button', { name: '开始跑步', exact: true }),
            ).toBeInViewport();
          }
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `build/device-${scenario}-${theme}-${width}-${size}.png`,
            fullPage: true,
          });
        }
      }
      expect(
        await page.evaluate(
          () => (window as unknown as { deviceLayoutCalls: string[] }).deviceLayoutCalls,
        ),
      ).toEqual([]);
      if (scenario === 'stale') {
        await page.setViewportSize({ width: 320, height: 460 });
        await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeInViewport();
        const stop = page.getByRole('button', { name: /结束$/ });
        await expect(stop).toBeInViewport();
        await stop.focus();
        await page.keyboard.down('Enter');
        await expect(stop.locator('circle')).toBeVisible();
        await page.keyboard.up('Enter');
        await expect(stop).toHaveAttribute('data-holding', 'false');
        await expect(stop).toBeFocused();
        expect(
          await page.evaluate(
            () => (window as unknown as { deviceLayoutCalls: string[] }).deviceLayoutCalls,
          ),
        ).toEqual([]);
      }
    });
  }
}
