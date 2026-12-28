import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width}px 跑步记录标题唯一且演示记录可达`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.goto('/#/history');
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.fontSize = '20px';
      }, theme);
      const title = page.getByRole('heading', { level: 1, name: '跑步记录', exact: true });
      await expect(title).toHaveCount(1);
      await expect(title).toBeInViewport();
      const back = page.getByRole('link', { name: '返回聊天', exact: true });
      await expect(back).toBeInViewport();
      expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      const demo = page.getByRole('link', { name: '演示记录', exact: true });
      await expect(demo).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: `build/frontend-gate-20261115/history-${theme}-${width}.png` });
      await demo.click();
      await expect(page.getByRole('heading', { name: '模拟跑步记录', exact: true })).toBeVisible();
      await page
        .getByRole('group', { name: '曲线指标' })
        .getByRole('button', { name: '心率', exact: true })
        .click();
      await page.getByRole('button', { name: '查看跑步心率区间详情', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: '跑步心率区间', exact: true });
      await expect(dialog.getByText(/模拟数据/)).toBeVisible();
      await page.screenshot({ path: `build/frontend-gate-20261115/heart-${theme}-${width}.png` });
      await dialog.getByRole('button', { name: '关闭详情', exact: true }).click();
      await page.getByRole('link', { name: '返回跑步记录', exact: true }).click();
      await expect(title).toHaveCount(1);
      await expect(title).toBeVisible();
    });
  }
}

const readyFixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const [theme, width] of [
  ['morning', 320],
  ['night', 393],
] as const) {
  test(`${theme} ${width}px 跑步记录首卡骨架原位填充`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ fixture, theme }) => {
        fixture.payload.snapshot.theme = theme;
        const bridge = {
          onmessage: null as ((event: { data: string }) => void) | null,
          postMessage(raw: string) {
            const request = JSON.parse(raw);
            const emit = (message: unknown) =>
              queueMicrotask(() => bridge.onmessage?.({ data: JSON.stringify(message) }));
            if (request.type === 'hello') {
              emit({ ...fixture, payload: { ...fixture.payload, helloId: request.id } });
            } else if (request.payload.name === 'history.query') {
              window.addEventListener(
                'test-history-ready',
                () =>
                  emit({
                    contractVersion: 1,
                    type: 'result',
                    id: request.id,
                    sentAt: new Date().toISOString(),
                    payload: {
                      status: 'accepted',
                      data: {
                        commandId: request.id,
                        page: 1,
                        pageSize: 10,
                        totalItems: 1,
                        hasNextPage: false,
                        items: [
                          {
                            id: 'synthetic-run',
                            startedAt: '2026-09-01T11:14:00Z',
                            endedAt: '2026-09-01T11:44:18Z',
                            distanceMeters: 5020,
                            durationSeconds: 1818,
                            averagePaceSecPerKm: 362,
                            averageHeartRate: 144,
                            averageCadence: 172,
                          },
                        ],
                      },
                    },
                  }),
                { once: true },
              );
            }
          },
        };
        Object.assign(window, { LiuyingNative: bridge });
      },
      { fixture: readyFixture, theme },
    );
    await page.goto('/#/history');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    const skeleton = page.getByRole('status', { name: '正在读取本地记录' });
    await expect(skeleton).toBeVisible();
    const before = (await skeleton.boundingBox())!;
    const beforeRows = await skeleton
      .locator(':scope > [aria-hidden="true"] > span')
      .evaluateAll((rows) =>
        rows.map((row) => {
          const { x, y, width, height } = row.getBoundingClientRect();
          return { x, y, width, height };
        }),
      );
    await page.screenshot({ path: testInfo.outputPath('history-skeleton.png') });
    await page.evaluate(() => window.dispatchEvent(new Event('test-history-ready')));
    const record = page.getByRole('link', { name: /跑步总结，5.02 公里/ });
    await expect(record).toBeVisible();
    await expect(skeleton).toHaveCount(0);
    const after = (await record.boundingBox())!;
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(after[key], key).toBeCloseTo(before[key], 0);
    }
    const afterRows = await record.locator(':scope > span').evaluateAll((rows) =>
      rows.map((row) => {
        const { x, y, width, height } = row.getBoundingClientRect();
        return { x, y, width, height };
      }),
    );
    expect(beforeRows).toHaveLength(4);
    expect(afterRows).toHaveLength(4);
    for (const [index, row] of afterRows.entries()) {
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(row[key], `第 ${index + 1} 行 ${key}`).toBeCloseTo(beforeRows[index][key], 0);
      }
    }
    await page.screenshot({ path: testInfo.outputPath('history-loaded.png') });
  });
}
