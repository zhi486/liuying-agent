import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectOpaqueTextContrast } from './helpers/text-contrast';
const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width} 授权 B 与须知 A 布局及确认边界`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.route('**/*', (route) =>
        new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
      );
      await page.addInitScript(
        ({ fixture, theme }) => {
          fixture.payload.snapshot.theme = theme;
          fixture.payload.snapshot.session.state = 'finished';
          let authorized = false;
          const calls: string[] = [];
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
              const name = request.payload.name;
              calls.push(name);
              if (name === 'cloud.chatConsent' && Reflect.get(window, 'holdConsent')) {
                Object.assign(window, {
                  releaseConsent: () =>
                    emit({
                      contractVersion: 1,
                      type: 'result',
                      id: request.id,
                      sentAt: new Date().toISOString(),
                      payload: { status: 'accepted', data: {} },
                    }),
                });
                return;
              }
              if (name === 'cloud.chatConsent') authorized = request.payload.body.enabled;
              else if (name !== 'cloud.list') throw new Error('禁止无关命令');
              emit({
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
                    items: [],
                    chatAuthorized: authorized,
                    chatConsentContext: 'a'.repeat(64),
                  },
                },
              });
            },
          };
          Object.assign(window, { LiuyingNative: port, consentCalls: calls });
        },
        { fixture, theme },
      );
      await page.goto('/agent#/settings/chat');
      await expect(page.getByText('持续授权未开启', { exact: true })).toBeVisible();
      await expectOpaqueTextContrast(page.locator('main .standard-page'));
      await expect(page.getByText('持续授权未开启', { exact: true })).toHaveCSS(
        'font-size',
        '16px',
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `build/consent-live-${theme}-${width}-16.png`,
        fullPage: true,
      });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
      const statusTitle = page.getByText('持续授权未开启', { exact: true });
      const statusPanel = statusTitle.locator('..');
      const scope = page.getByRole('region', { name: '持续授权范围', exact: true });
      const scopeTitle = scope.getByRole('heading', { name: '普通文字消息点击即发送' });
      const scopeNote = scope.locator(':scope > p');
      const actions = page.getByRole('region', { name: '当前聊天授权', exact: true });
      await expect(scopeTitle).toHaveCSS('font-size', '21px');
      await expect(scope).toHaveCSS('margin-top', '20px');
      await expect(scope).toHaveCSS('margin-bottom', '30px');
      await expect(scopeTitle).toHaveCSS('margin-bottom', '20px');
      await expect(scopeNote).toHaveCSS('margin-top', '20px');
      await expect(actions).toHaveCSS('margin-top', '20px');
      await expect(actions).toHaveCSS('margin-bottom', '20px');
      await expect(statusPanel).toHaveCSS('border-radius', '18px');
      await page.evaluate(() =>
        document.documentElement.style.setProperty('--radius-summary', '22px'),
      );
      await expect(statusPanel).toHaveCSS('border-radius', '22px');
      await page.evaluate(() => document.documentElement.style.removeProperty('--radius-summary'));
      await expect(statusPanel).toHaveCSS('border-radius', '18px');
      const consentRow = page.getByRole('checkbox').locator('..');
      await expect(consentRow).toHaveCSS('min-height', '55px');
      await page.evaluate(() =>
        document.documentElement.style.setProperty('--control-min', '60px'),
      );
      await expect(consentRow).toHaveCSS('min-height', '60px');
      await page.evaluate(() => document.documentElement.style.removeProperty('--control-min'));
      await expect(consentRow).toHaveCSS('min-height', '55px');
      await expect(statusPanel).toHaveCSS('padding-top', '20px');
      await expect(statusPanel).toHaveCSS('margin-bottom', '30px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--space-4', '23px');
        document.documentElement.style.setProperty('--space-6', '35px');
      });
      await expect(statusPanel).toHaveCSS('padding-top', '23px');
      await expect(statusPanel).toHaveCSS('margin-bottom', '35px');
      await expect(scope).toHaveCSS('margin-top', '23px');
      await expect(scope).toHaveCSS('margin-bottom', '35px');
      await expect(scopeTitle).toHaveCSS('margin-bottom', '23px');
      await expect(scopeNote).toHaveCSS('margin-top', '23px');
      await expect(actions).toHaveCSS('margin-top', '23px');
      await expect(actions).toHaveCSS('margin-bottom', '23px');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--space-4');
        document.documentElement.style.removeProperty('--space-6');
      });
      await expect(scope).toHaveCSS('margin-top', '20px');
      await expect(scope).toHaveCSS('margin-bottom', '30px');
      await expect(scopeTitle).toHaveCSS('margin-bottom', '20px');
      await expect(scopeNote).toHaveCSS('margin-top', '20px');
      await expect(actions).toHaveCSS('margin-top', '20px');
      await expect(actions).toHaveCSS('margin-bottom', '20px');
      await expect(statusTitle).toHaveCSS('font-size', '20px');
      await expectOpaqueTextContrast(page.locator('main .standard-page'));
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--text-section-title', '22px');
      });
      await expect(statusTitle).toHaveCSS('font-size', '22px');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--text-section-title');
      });
      await expect(page.getByRole('button', { name: '开启持续授权' })).toBeDisabled();
      const compact = page.getByRole('button', { name: '开启持续授权' });
      await expect(compact).toHaveCSS('min-height', '44px');
      await expect(compact).toHaveCSS('border-radius', '16px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--button-compact-min-height', '48px');
        document.documentElement.style.setProperty('--button-compact-radius', '18px');
      });
      await expect(compact).toHaveCSS('min-height', '48px');
      await expect(compact).toHaveCSS('border-radius', '18px');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--button-compact-min-height');
        document.documentElement.style.removeProperty('--button-compact-radius');
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({
        path: `build/consent-live-${theme}-${width}-20.png`,
        fullPage: true,
      });
      await page.getByRole('checkbox').check();
      await page.keyboard.press('Tab');
      await page.getByRole('checkbox').focus();
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--focus-ring-width', '4px');
        document.documentElement.style.setProperty('--focus-ring-offset', '5px');
      });
      await expect(page.getByRole('checkbox')).toHaveCSS('outline-width', '4px');
      await expect(page.getByRole('checkbox')).toHaveCSS('outline-offset', '5px');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--focus-ring-width');
        document.documentElement.style.removeProperty('--focus-ring-offset');
      });
      await expect(page.getByRole('checkbox')).toHaveCSS('outline-offset', '3px');
      await page.getByRole('button', { name: '开启持续授权' }).click();
      await expect(page.getByText('持续授权已开启', { exact: true })).toBeVisible();
      await page.getByRole('button', { name: '关闭持续授权' }).click();
      await expect(page.getByRole('checkbox')).not.toBeChecked();
      await page.evaluate(() => Object.assign(window, { holdConsent: true }));
      await page.getByRole('checkbox').check();
      await page.getByRole('button', { name: '开启持续授权' }).click();
      await expect(page.getByText('正在保存授权…', { exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox')).toBeDisabled();
      await expect(page.getByRole('button', { name: '开启持续授权' })).toBeDisabled();
      await expect(page.getByRole('button', { name: '重新读取授权状态' })).toBeDisabled();
      await page.setViewportSize({ width, height: 460 });
      await page.getByText('正在保存授权…', { exact: true }).scrollIntoViewIfNeeded();
      await expect(page.getByText('正在保存授权…', { exact: true })).toBeInViewport();
      await page.screenshot({
        path: `build/consent-pending-${theme}-${width}.png`,
        fullPage: true,
      });
      await page.evaluate(() => {
        (Reflect.get(window, 'releaseConsent') as () => void)();
      });
      const error = page.getByRole('alert');
      await expect(error).toHaveText('操作结果尚未确认，请重新读取授权状态；不会自动重试。');
      await error.scrollIntoViewIfNeeded();
      await expect(error).toBeInViewport();
      await expect(page.getByRole('checkbox')).toHaveCount(0);
      await expect(page.getByRole('button', { name: '开启持续授权' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: '重新读取授权状态' })).toBeEnabled();
      await page.getByRole('button', { name: '重新读取授权状态' }).scrollIntoViewIfNeeded();
      await expect(page.getByRole('button', { name: '重新读取授权状态' })).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: `build/consent-error-${theme}-${width}.png`, fullPage: true });
      expect(await page.evaluate(() => Reflect.get(window, 'consentCalls'))).toEqual([
        'cloud.list',
        'cloud.chatConsent',
        'cloud.chatConsent',
        'cloud.chatConsent',
      ]);
      await page.getByRole('button', { name: '重新读取授权状态' }).click();
      await expect(page.getByText('持续授权未开启', { exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox')).not.toBeChecked();
      await expect(page.getByRole('button', { name: '开启持续授权' })).toBeDisabled();
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/agent#/settings/notices');
      await expect(page.getByRole('heading', { name: '费用与网络异常' })).toBeVisible();
      for (const fontSize of [16, 20]) {
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, fontSize);
        await expect(page.getByRole('heading', { name: '费用与网络异常' })).toHaveCSS(
          'font-size',
          `${fontSize}px`,
        );
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        const lastParagraph = page.getByText(/超时不代表云端没有执行/);
        const notices = lastParagraph.locator('../..');
        await expectOpaqueTextContrast(notices);
        await expect(notices).toHaveCSS('padding-bottom', `${fontSize * 2}px`);
        await page.evaluate(() => document.documentElement.style.setProperty('--space-8', '45px'));
        await expect(notices).toHaveCSS('padding-bottom', '45px');
        await page.evaluate(() => document.documentElement.style.removeProperty('--space-8'));
        const paragraphSize = await lastParagraph.evaluate((element) =>
          parseFloat(getComputedStyle(element).fontSize),
        );
        await expect(lastParagraph).toHaveCSS(
          'line-height',
          `${Number((paragraphSize * 1.8).toFixed(2))}px`,
        );
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--leading-reading', '2'),
        );
        await expect(lastParagraph).toHaveCSS('line-height', `${paragraphSize * 2}px`);
        await page.evaluate(() =>
          document.documentElement.style.removeProperty('--leading-reading'),
        );
        await lastParagraph.scrollIntoViewIfNeeded();
        await expect(lastParagraph).toBeInViewport();
        await page.screenshot({
          path: `build/notices-live-${theme}-${width}-${fontSize}.png`,
          fullPage: true,
        });
      }
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--text-section-title', '22px');
      });
      await expect(page.getByRole('heading', { name: '费用与网络异常' })).toHaveCSS(
        'font-size',
        '22px',
      );
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--text-section-title');
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      expect(
        await page.evaluate(() => (window as Window & { consentCalls?: string[] }).consentCalls),
      ).toEqual([
        'cloud.list',
        'cloud.chatConsent',
        'cloud.chatConsent',
        'cloud.chatConsent',
        'cloud.list',
      ]);
    });
    await expect(page.getByRole('switch', { name: '持续聊天授权' })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/consent-live-${theme}.png`, fullPage: true });
    await page.getByRole('checkbox').check();
    await page.getByRole('switch', { name: '持续聊天授权' }).click();
    await expect(page.getByText('持续授权已开启', { exact: true })).toBeVisible();
    await page.getByRole('switch', { name: '持续聊天授权' }).click();
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await page.getByRole('link', { name: '用户须知' }).click();
    await expect(page).toHaveURL(/#\/settings\/notices$/);
    await expect(page.getByRole('heading', { name: '费用与网络异常' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/notices-live-${theme}.png`, fullPage: true });
    expect(
      await page.evaluate(() => (window as Window & { consentCalls?: string[] }).consentCalls),
    ).toEqual(['cloud.list', 'cloud.chatConsent', 'cloud.chatConsent']);
    await page.getByRole('link', { name: '返回上一级' }).click();
    await expect(page).toHaveURL(/#\/settings\/chat$/);
    await expect(page.getByRole('switch', { name: '持续聊天授权' })).not.toBeChecked();
  });
}
