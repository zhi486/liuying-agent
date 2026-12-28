import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const width of [360, 320]) {
  for (const theme of ['morning', 'night']) {
    test(`未设置目标且手环未连接 ${width} ${theme} 原版准备页按钮可操作`, async ({ page }) => {
      await page.setViewportSize({ width, height: 762 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme }) => {
          fixture.payload.snapshot.session.state = 'idle';
          fixture.payload.snapshot.session.targetPaceSecPerKm = null;
          fixture.payload.snapshot.session.targetDistanceMeters = null;
          fixture.payload.snapshot.settings.targetPaceSecPerKm = null;
          fixture.payload.snapshot.settings.targetDistanceKm = null;
          fixture.payload.snapshot.wearable.state = 'disconnected';
          fixture.payload.snapshot.wearable.deviceName = null;
          fixture.payload.snapshot.wearable.batteryPercent = null;
          fixture.payload.snapshot.theme = theme;
          const port = {
            onmessage: null as null | ((event: { data: string }) => void),
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              if (request.type !== 'hello') throw new Error('禁止真实命令');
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
          Object.assign(window, { LiuyingNative: port });
        },
        { fixture, theme },
      );
      await page.goto('/#/run');
      await expect(page.getByText('今日目标未设置')).toBeVisible();
      await expect(page.getByText('未设置距离和配速目标。')).toBeVisible();
      const start = page.getByRole('button', { name: '开始跑步' });
      const content = page.locator('.app-content');
      const buttonSize = (await start.boundingBox())!;
      expect(Math.abs(buttonSize.width - buttonSize.height)).toBeLessThanOrEqual(1);
      await expect(page.getByLabel('跑前里程 0.00 公里')).toBeVisible();
      await start.scrollIntoViewIfNeeded();
      await expect(start).toBeInViewport();
      await page.screenshot({ path: `build/run-preparation-original-${theme}-${width}.png` });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
      await content.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(page.getByRole('button', { name: '开始跑步' })).toBeInViewport();
    });
  }
}

for (const phase of ['idle', 'running', 'paused', 'finished']) {
  for (const width of [393, 360, 320]) {
    const theme =
      phase === 'paused' || (phase === 'finished' && width !== 393) ? 'night' : 'morning';
    test(phase + ' ' + width + ' ' + theme + ' 连续背景且没有空白滚动', async ({ page }) => {
      await page.setViewportSize({ width, height: 762 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, phase, theme }) => {
          fixture.payload.snapshot.session.state = phase;
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.persistenceState = 'saved';
          fixture.payload.snapshot.completedRun = {
            endedAt: '2026-10-30T04:25:00Z',
            distanceMeters: 10,
            durationSeconds: 20,
            averagePaceSecPerKm: 2101,
            averageHeartRate: 60,
            averageCadence: null,
          };
          const port = {
            onmessage: null as null | ((event: { data: string }) => void),
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              if (phase === 'finished' && request.payload?.name === 'history.detail') {
                const snapshot = fixture.payload.snapshot;
                queueMicrotask(() =>
                  port.onmessage?.({
                    data: JSON.stringify({
                      contractVersion: 1,
                      type: 'result',
                      id: request.id,
                      sentAt: new Date().toISOString(),
                      payload: {
                        status: 'accepted',
                        data: {
                          commandId: request.id,
                          record: {
                            id: snapshot.session.id,
                            startedAt: snapshot.session.startedAt,
                            ...snapshot.completedRun,
                          },
                          splits:
                            theme === 'morning'
                              ? [
                                  {
                                    index: 1,
                                    endDistanceMeters: 10,
                                    durationSeconds: 20,
                                    averagePaceSecPerKm: 2101,
                                    averageHeartRate: null,
                                  },
                                ]
                              : [],
                        },
                      },
                    }),
                  }),
                );
                return;
              }
              if (phase === 'finished' && request.payload?.name === 'history.series') {
                const samples =
                  theme === 'night'
                    ? []
                    : [340, 360, 350].map((pace, index) => ({
                        startElapsedSeconds: index * 5,
                        endElapsedSeconds: (index + 1) * 5,
                        segmentId: 0,
                        averagePaceSecPerKm: pace,
                        averageHeartRate: null,
                        paceValidSeconds: 5,
                        heartRateValidSeconds: 0,
                      }));
                queueMicrotask(() =>
                  port.onmessage?.({
                    data: JSON.stringify({
                      contractVersion: 1,
                      type: 'result',
                      id: request.id,
                      sentAt: new Date().toISOString(),
                      payload: {
                        status: 'accepted',
                        data: {
                          commandId: request.id,
                          sessionId: fixture.payload.snapshot.session.id,
                          offset: 0,
                          totalItems: samples.length,
                          samples,
                        },
                      },
                    }),
                  }),
                );
                return;
              }
              if (request.type !== 'hello') throw new Error('禁止真实命令');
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
          Object.assign(window, { LiuyingNative: port });
        },
        { fixture, phase, theme },
      );
      await page.goto('/#/run');
      const panel = page
        .locator(
          phase === 'idle'
            ? '[class*="readinessPage_"]'
            : phase === 'finished'
              ? '[class*="finishedScorecard_"]'
              : '[class*="activeRunConsole_"]',
        )
        .first();
      await expect(panel).toBeVisible();
      if (phase === 'running' || phase === 'paused') {
        await expect(page.getByLabel('数据源状态')).toBeVisible();
      }
      if (phase === 'finished') {
        await expect(page.getByRole('link', { name: '返回聊天', exact: true })).toBeVisible();
        await expect(panel.getByText('本次距离', { exact: true })).toBeVisible();
        await expect(panel.getByText('跑步完成', { exact: true })).toBeVisible();
        await expect(panel.getByRole('link', { name: '查看本次总结' })).toBeVisible();
        await expect(panel).toHaveCSS('background-color', 'rgb(23, 23, 31)');
        await expect(panel).toHaveCSS('border-radius', '16px');
      } else if (phase === 'idle') {
        await expect(page.getByRole('link', { name: '返回聊天', exact: true })).toBeVisible();
        await expect(page.getByRole('link', { name: '历史记录', exact: true })).toBeVisible();
        await expect(panel.getByText('手机定位')).toBeVisible();
        await expect(panel.getByLabel('跑前里程 0.00 公里')).toBeVisible();
        await expect(panel).toHaveCSS('background-color', 'rgb(23, 23, 31)');
      } else {
        const back = page.getByRole('link', { name: '返回聊天', exact: true });
        await expect(back).toHaveCount(1);
        await expect(back).toBeVisible();
        expect(await panel.locator('a[aria-label="返回聊天"]').count()).toBe(1);
        const background = 'rgb(23, 23, 31)';
        await expect(panel).toHaveCSS('background-color', background);
        await expect(panel).toHaveCSS('border-radius', '0px');
        await expect(page.locator('.app-shell-run')).toHaveCSS('background-color', background);
      }
      expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
        true,
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(
        await page.locator('.app-shell-run').evaluate((el) => el.getBoundingClientRect().height),
      ).toBeGreaterThan(700);
      await page.addStyleTag({
        content: '.app-shell-run { height: 100dvh; height: var(--chat-viewport-height, 100vh); }',
      });
      await expect(panel).toBeInViewport();
      await page.screenshot({ path: 'build/run-first-screen-' + phase + '-' + width + '.png' });
      if (width >= 360 && (phase === 'running' || phase === 'paused')) {
        if (phase === 'running' || phase === 'paused') {
          const bounds = await page.locator('[class*="activeRunControls_"]').boundingBox();
          expect(bounds).not.toBeNull();
          expect(762 - (bounds!.y + bounds!.height)).toBeLessThan(32);
          expect(bounds!.y).toBeGreaterThan(600);
        }
        expect(
          await page
            .locator('.app-content')
            .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
        ).toBe(true);
      } else {
        await page.evaluate((width) => {
          if (width === 320) document.documentElement.style.fontSize = '20px';
        }, width);
        await page.locator('.app-content').evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        const action = page.getByRole('button', {
          name:
            phase === 'finished'
              ? '再跑一次'
              : phase === 'paused'
                ? '继续'
                : phase === 'idle'
                  ? '开始跑步'
                  : '结束',
          exact: true,
        });
        if (await action.count()) await expect(action).toBeInViewport();
      }
      await page.screenshot({ path: 'build/run-fullbleed-' + phase + '-' + width + '.png' });
      if (phase === 'finished') {
        const complete = page.getByRole('button', { name: '完成', exact: true });
        await expect(complete).toBeVisible();
        await complete.click();
        await expect(page).toHaveURL(new RegExp('#/agent$'));
        await page.goto('/#/run');
        await expect(page.getByTestId('running-finished-scorecard')).toHaveCount(0);
      }
    });
  }
}

test('旧版跑中仪表在 320 px 大字体下读数与暂停仍可触达', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 762 });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.addInitScript((fixture) => {
    fixture.payload.snapshot.session.state = 'running';
    fixture.payload.snapshot.session.routePreview = [
      { x: 0.1, y: 1 },
      { x: 0.7, y: 0.4 },
      { x: 0.9, y: 0 },
    ];
    const port = {
      onmessage: null as null | ((event: { data: string }) => void),
      postMessage(raw: string) {
        const request = JSON.parse(raw);
        if (request.type !== 'hello') throw new Error('禁止真实命令');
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
    Object.assign(window, { LiuyingNative: port });
  }, fixture);
  await page.goto('/#/run');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '20px';
  });
  await expect(page.getByRole('region', { name: '本次跑步轨迹' })).toHaveCount(0);
  await expect(page.getByText('当前配速')).toBeVisible();
  const pause = page.getByRole('button', { name: '暂停', exact: true });
  await pause.scrollIntoViewIfNeeded();
  await expect(pause).toBeInViewport({ ratio: 1 });
});
