import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const theme of ['morning', 'night']) {
  test(theme + ' 无快照握手等待与失败恢复', async ({ page }) => {
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ fixture, theme }) => {
        localStorage.setItem('liuying-theme', theme);
        fixture.payload.snapshot.theme = theme;
        fixture.payload.snapshot.settings.themePreference = theme;
        fixture.payload.snapshot.session.state = 'finished';
        let helloId = '';
        const calls: string[] = [];
        const emit = (value: unknown) =>
          queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(value) }));
        const port = {
          onmessage: null as ((event: { data: string }) => void) | null,
          postMessage(raw: string) {
            const request = JSON.parse(raw);
            if (request.type === 'hello') {
              helloId = request.id;
              return;
            }
            calls.push(request.payload.name);
            if (request.payload.name !== 'settings.query') throw new Error('禁止非读取命令');
            emit({
              contractVersion: 1,
              type: 'result',
              id: request.id,
              sentAt: new Date().toISOString(),
              payload: {
                status: 'accepted',
                data: { commandId: request.id, settings: fixture.payload.snapshot.settings },
              },
            });
          },
        };
        Object.assign(window, {
          LiuyingNative: port,
          handshakeCalls: calls,
          failHandshake: () => emit({ invalid: true }),
          finishHandshake: () => emit({ ...fixture, payload: { ...fixture.payload, helloId } }),
        });
      },
      { fixture, theme },
    );
    await page.goto('/#/settings');
    const loading = page.getByRole('status', { name: '正在读取本地设置' });
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 460 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size + 'px';
        }, size);
        await expect(loading).toBeVisible();
        await expect(page.getByPlaceholder('例如 6:15')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: 'build/settings-handshake-' + theme + '-' + width + '-' + size + '.png',
        });
      }
    }
    await page.evaluate(() => (Reflect.get(window, 'failHandshake') as () => void)());
    const retry = page.getByRole('button', { name: '重新读取', exact: true });
    await expect(page.getByRole('alert')).toContainText('暂时无法读取本地设置');
    await retry.click();
    expect(await page.evaluate(() => Reflect.get(window, 'handshakeCalls'))).toEqual([]);
    await expect(page.getByRole('alert')).toBeVisible();
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 460 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size + 'px';
        }, size);
        await retry.scrollIntoViewIfNeeded();
        await expect(retry).toBeInViewport();
        await expect(retry).toHaveCSS('min-height', Number((size * 3.3).toFixed(2)) + 'px');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: 'build/settings-no-snapshot-error-' + theme + '-' + width + '-' + size + '.png',
        });
      }
    }
    await page.evaluate(() => (Reflect.get(window, 'finishHandshake') as () => void)());
    await expect(page.getByPlaceholder('例如 6:15')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, 'handshakeCalls'))).toEqual([
      'settings.query',
    ]);
  });
}

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width}px 设置表单设计基线`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme }) => {
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.settings.themePreference = theme;
          fixture.payload.snapshot.session.state = 'finished';
          const calls: string[] = [];
          let reads = 0;
          let release: (() => void) | null = null;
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
              if (request.payload.name === 'settings.query' && reads++ === 0) {
                release = () =>
                  emit({
                    contractVersion: 1,
                    type: 'result',
                    id: request.id,
                    sentAt: new Date().toISOString(),
                    payload: { status: 'accepted', data: { commandId: request.id } },
                  });
                return;
              }
              if (request.payload.name === 'settings.query')
                emit({
                  contractVersion: 1,
                  type: 'result',
                  id: request.id,
                  sentAt: new Date().toISOString(),
                  payload: {
                    status: 'accepted',
                    data: {
                      commandId: request.id,
                      settings: fixture.payload.snapshot.settings,
                    },
                  },
                });
            },
          };
          Object.assign(window, {
            LiuyingNative: port,
            designSystemCalls: calls,
            releaseSettingsRead: () => {
              const pending = release;
              release = null;
              pending?.();
            },
          });
        },
        { fixture, theme },
      );
      await page.goto('/#/settings');
      await expect(page.getByText('同步中', { exact: true })).toBeVisible();
      for (const size of [16, 20]) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, size);
        await expect(page.getByPlaceholder('例如 6:15')).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `build/settings-sync-${theme}-${width}-${size}.png`,
          fullPage: true,
        });
      }
      await page.evaluate(() =>
        (window as unknown as { releaseSettingsRead: () => void }).releaseSettingsRead(),
      );
      const readError = page.getByText('设置数据格式无效', { exact: true });
      await expect(readError).toBeVisible();
      for (const size of [16, 20]) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, size);
        await readError.scrollIntoViewIfNeeded();
        await expect(readError).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({ path: `build/settings-read-error-${theme}-${width}-${size}.png` });
      }
      expect(
        await page.evaluate(
          () => (window as unknown as { designSystemCalls: string[] }).designSystemCalls,
        ),
      ).toEqual(['settings.query']);
      await page.getByRole('link', { name: '用户须知', exact: true }).click();
      await page.getByRole('link', { name: '返回设置', exact: true }).click();
      await expect(readError).toHaveCount(0);
      await expect(page.getByText('本机已同步', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: '保存跑步偏好', exact: true })).toBeEnabled();
      const input = page.getByPlaceholder('例如 6:15');
      await expect(input).toBeVisible();
      for (const size of ['16px', '20px']) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size;
        }, size);
        await input.scrollIntoViewIfNeeded();
        const captions = await page.locator('label small').evaluateAll((elements) => {
          const rgb = (value: string) => value.match(/[\d.]+/g)!.map(Number);
          const luminance = (color: string) => {
            const channels = rgb(color)
              .slice(0, 3)
              .map((value) => {
                const channel = value / 255;
                return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
              });
            return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
          };
          return elements
            .filter((element) => element.parentElement?.querySelector('input[placeholder]'))
            .map((element) => {
              const style = getComputedStyle(element);
              const background = getComputedStyle(element.parentElement!).backgroundColor;
              if ((rgb(style.color)[3] ?? 1) !== 1 || (rgb(background)[3] ?? 1) !== 1)
                throw new Error('字段说明须先合成透明颜色后才能计算');
              const values = [luminance(style.color), luminance(background)].sort((a, b) => a - b);
              return {
                text: element.textContent,
                color: style.color,
                background,
                fontSize: style.fontSize,
                contrast: (values[1] + 0.05) / (values[0] + 0.05),
              };
            });
        });
        expect(captions.length).toBeGreaterThan(0);
        await test.info().attach(`字段说明对比度-${theme}-${width}-${size}`, {
          body: JSON.stringify(captions, null, 2),
          contentType: 'application/json',
        });
        for (const caption of captions)
          expect.soft(caption.contrast, JSON.stringify(caption)).toBeGreaterThanOrEqual(4.5);
        await expect(input).toHaveCSS('font-size', size === '16px' ? '14px' : '17.5px');
        await expect(input.locator('..')).toHaveCSS(
          'font-size',
          size === '16px' ? '13px' : '16.25px',
        );
        await input.focus();
        const companion = page.locator('label').filter({ hasText: 'AI 陪伴' });
        await expect(companion).toHaveCSS('display', 'flex');
        await expect(companion.locator('input')).toHaveCSS('appearance', 'none');
        await expect(companion.locator('input')).toBeDisabled();
        await expect(companion.locator('input')).toHaveCSS('border-radius', '999px');
        expect(
          await companion
            .locator('input')
            .evaluate((element) => getComputedStyle(element, '::before').borderRadius),
        ).toBe('999px');
        const toggle = await companion.locator('input').boundingBox();
        expect(toggle!.x).toBeGreaterThanOrEqual(0);
        expect(toggle!.x + toggle!.width).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        const box = await input.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: `build/design-system-${process.env.DS_CAPTURE ?? 'current'}-${theme}-${width}-${size}.png`,
          fullPage: true,
        });
      }
      expect(
        await page.evaluate(() =>
          (window as Window & { designSystemCalls: string[] }).designSystemCalls.every(
            (name) => name === 'settings.query',
          ),
        ),
      ).toBe(true);
      if (process.env.DS_CAPTURE !== 'before') {
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--radius-control', '20px');
          document.documentElement.style.setProperty('--text-field-value', '18px');
          document.documentElement.style.setProperty('--button-radius', '22px');
          document.documentElement.style.setProperty('--button-min-height', '60px');
          document.documentElement.style.setProperty('--button-weight', '700');
          document.documentElement.style.setProperty('--weight-heading', '600');
          document.documentElement.style.setProperty('--leading-heading', '2');
          document.documentElement.style.setProperty('--radius-round', '100px');
          document.documentElement.style.setProperty('--focus-ring-width', '4px');
        });
        const heading = page.locator('#agent-links-title');
        const toggle = page.locator('label').filter({ hasText: 'AI 陪伴' }).locator('input');
        await expect(toggle).toHaveCSS('border-radius', '100px');
        expect(
          await toggle.evaluate((element) => getComputedStyle(element, '::before').borderRadius),
        ).toBe('100px');
        const link = page.getByRole('link', { name: /MCP 插件/ });
        await page.keyboard.press('Tab');
        await link.focus();
        await expect(link).toHaveCSS('outline-width', '4px');
        const voice = page.getByRole('checkbox', { name: '语音提醒', exact: true });
        await voice.focus();
        await expect(voice).toHaveCSS('outline-offset', '3px');
        await page.evaluate(() => {
          document.documentElement.style.setProperty('--focus-ring-offset', '5px');
        });
        await expect(voice).toHaveCSS('outline-offset', '5px');
        await page.evaluate(() => {
          document.documentElement.style.removeProperty('--focus-ring-offset');
        });
        await expect(voice).toHaveCSS('outline-offset', '3px');
        await expect(heading).toHaveCSS('font-weight', '600');
        expect(
          await heading.evaluate((element) => {
            const style = getComputedStyle(element);
            return Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize);
          }),
        ).toBe(2);
        const save = page.getByRole('button', { name: '保存跑步偏好', exact: true });
        await expect(save).toHaveCSS('border-radius', '22px');
        await expect(save).toHaveCSS('min-height', '60px');
        await expect(save).toHaveCSS('font-weight', '700');
        const fields = page.locator('input[placeholder="例如 6:15"], input[placeholder="例如 5"]');
        for (const field of await fields.all()) {
          await expect(field).toHaveCSS('border-radius', '20px');
          await expect(field).toHaveCSS('font-size', '18px');
        }
      }
    });
  }
}
