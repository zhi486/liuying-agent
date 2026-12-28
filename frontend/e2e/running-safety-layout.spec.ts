import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
const message = '合成安全提醒：当前身体状态需要关注，请减速并评估是否停止运动。'.repeat(6);

for (const theme of ['morning', 'night']) {
  for (const phase of ['running', 'paused', 'finished']) {
    test(`${theme} ${phase} 长安全提醒完整可达且不发业务命令`, async ({ page }) => {
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme, phase, message }) => {
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.session.state = phase;
          fixture.payload.snapshot.safetyState = { level: 'warning', message };
          const calls: string[] = [];
          const port = {
            onmessage: null as ((event: { data: string }) => void) | null,
            postMessage(raw: string) {
              const request = JSON.parse(raw);
              if (request.type !== 'hello') {
                calls.push(request.payload.name);
                throw new Error('安全提醒验证禁止业务命令');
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
          Object.assign(window, { LiuyingNative: port, safetyLayoutCalls: calls });
        },
        { fixture, theme, phase, message },
      );
      await page.goto('/#/run');
      const alert = page.getByRole('alert');
      await expect(alert.getByText('安全提醒', { exact: true })).toBeVisible();
      const paragraph = alert.locator('p');
      await expect(paragraph).toHaveText(message);
      await expect(alert).toHaveCSS('background-color', 'rgba(207, 93, 83, 0.16)');
      await expect(paragraph).toHaveCSS('color', 'rgb(241, 181, 176)');
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          '--run-safety-surface',
          'rgba(210, 100, 90, 0.2)',
        );
        document.documentElement.style.setProperty('--run-safety-text', 'rgb(245, 200, 195)');
      });
      await expect(alert).toHaveCSS('background-color', 'rgba(210, 100, 90, 0.2)');
      await expect(paragraph).toHaveCSS('color', 'rgb(245, 200, 195)');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--run-safety-surface');
        document.documentElement.style.removeProperty('--run-safety-text');
      });
      await expect(alert).toHaveCSS('background-color', 'rgba(207, 93, 83, 0.16)');
      await expect(paragraph).toHaveCSS('color', 'rgb(241, 181, 176)');
      const contrast = await paragraph.evaluate((element) => {
        const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
        const layers: number[][] = [];
        let ancestor: Element | null = element;
        while (ancestor) {
          const style = getComputedStyle(ancestor);
          if (Number(style.opacity) !== 1 || style.backgroundImage !== 'none')
            throw new Error('透明度或背景图需要单独像素审计');
          const color = parse(style.backgroundColor);
          layers.push(color);
          if ((color[3] ?? 1) === 1) break;
          ancestor = ancestor.parentElement;
        }
        if ((layers.at(-1)?.[3] ?? 1) !== 1) throw new Error('缺少不透明底色');
        let background = layers.pop()!.slice(0, 3);
        for (const layer of layers.reverse()) {
          const alpha = layer[3] ?? 1;
          background = background.map((value, i) => layer[i] * alpha + value * (1 - alpha));
        }
        const foreground = parse(getComputedStyle(element).color);
        if ((foreground[3] ?? 1) !== 1) throw new Error('文字颜色需先合成');
        const luminance = (color: number[]) =>
          color
            .slice(0, 3)
            .map((value) => {
              const channel = value / 255;
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
        const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
        return { foreground, background, ratio: (values[1] + 0.05) / (values[0] + 0.05) };
      });
      expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
      await test.info().attach('安全提醒合成对比度', {
        body: JSON.stringify(contrast),
        contentType: 'application/json',
      });
      for (const width of [320, 393]) {
        for (const size of [16, 20]) {
          for (const height of [800, 460]) {
            await page.setViewportSize({ width, height });
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = `${size}px`;
            }, size);
            for (const end of [false, true]) {
              const edges = await paragraph.evaluate((element, end) => {
                const text = element.firstChild!;
                const range = document.createRange();
                const length = text.textContent!.length;
                range.setStart(text, end ? length - 1 : 0);
                range.setEnd(text, end ? length : 1);
                const rect = range.getBoundingClientRect();
                window.scrollBy(0, rect.top - innerHeight / 2);
                const bounds = range.getBoundingClientRect();
                return {
                  left: bounds.left,
                  right: bounds.right,
                  top: bounds.top,
                  bottom: bounds.bottom,
                };
              }, end);
              expect(edges.left).toBeGreaterThanOrEqual(0);
              expect(edges.right).toBeLessThanOrEqual(width);
              expect(edges.top).toBeGreaterThanOrEqual(0);
              expect(edges.bottom).toBeLessThanOrEqual(height);
              if (phase !== 'finished') {
                const controls = await page
                  .getByRole('button', { name: phase === 'paused' ? '继续' : '暂停', exact: true })
                  .locator('..')
                  .boundingBox();
                expect(controls).not.toBeNull();
                expect(edges.bottom).toBeLessThanOrEqual(controls!.y);
              }
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
            ).toBe(true);
            await page.screenshot({
              path: `build/safety-${phase}-${theme}-${width}-${size}-${height}.png`,
            });
          }
        }
      }
      expect(
        await page.evaluate(
          () => (window as unknown as { safetyLayoutCalls: string[] }).safetyLayoutCalls,
        ),
      ).toEqual([]);
    });
  }
}
