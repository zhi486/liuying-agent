import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const fixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

for (const { theme, width } of [
  { theme: 'morning', width: 393 },
  { theme: 'morning', width: 320 },
  { theme: 'night', width: 393 },
  { theme: 'night', width: 320 },
]) {
  test(`${theme} ${width}px 记忆授权历史恢复在手机与窄屏大字体下可操作`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.route('**/*', (route) =>
      new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
    );
    await page.addInitScript(
      ({ fixture, theme }) => {
        const snapshot = fixture.payload.snapshot;
        snapshot.theme = theme;
        snapshot.session.state = 'finished';
        const calls: { name: string; body: Record<string, unknown> }[] = [];
        const memoryId = '22222222-2222-4222-8222-222222222222';
        let version = 2;
        let content =
          '我喜欢晚上轻松跑，希望鼓励语气温柔一些。合成测试：长内容不应挤压操作按钮或超出手机边界。';
        const previous = '我更喜欢清晨跑步。';
        let enabled = false;
        let generation = 0;
        let delayNextList = false;
        window.addEventListener('test-delay-memory-list', () => {
          delayNextList = true;
        });
        const token = () => ['a', 'b', 'c'][generation].repeat(64);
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
            const { name, body } = request.payload;
            calls.push({ name, body });
            const commandId = request.id;
            const memory = () => ({
              id: memoryId,
              content,
              source: 'user_explicit',
              createdAtMillis: 1000,
              updatedAtMillis: 2000,
              version,
            });
            let data: unknown;
            if (name === 'cloud.memoryAuthorization' || name === 'cloud.memoryConsent') {
              if (name === 'cloud.memoryConsent') {
                if (
                  body.identityToken !== token() ||
                  typeof body.enabled !== 'boolean' ||
                  body.enabled === enabled
                )
                  throw new Error('合成授权代次无效');
                enabled = body.enabled;
                generation++;
              }
              data = { commandId, configured: true, enabled, context: token() };
            } else if (name === 'memory.list') {
              data = { commandId, offset: 0, limit: 20, totalItems: 1, items: [memory()] };
            } else if (name === 'memory.history') {
              if (body.memoryId !== memoryId || body.offset !== 0 || body.limit !== 10)
                throw new Error('合成历史请求无效');
              data = {
                commandId,
                memoryId,
                currentVersion: version,
                offset: 0,
                limit: 10,
                totalItems: 2,
                items: [
                  {
                    version,
                    content,
                    changedAtMillis: 2000,
                    changeSource: 'agent',
                    turnId: '33333333-3333-4333-8333-333333333333',
                  },
                  {
                    version: 1,
                    content: previous,
                    changedAtMillis: 1000,
                    changeSource: 'manual',
                    turnId: null,
                  },
                ],
              };
            } else if (name === 'memory.restore') {
              if (
                body.memoryId !== memoryId ||
                body.version !== 2 ||
                body.targetVersion !== 1 ||
                body.confirmed !== true
              )
                throw new Error('合成恢复请求无效');
              version = 3;
              content = previous;
              data = { commandId, memory: memory() };
            } else if (name === 'settings.query') data = { commandId, settings: snapshot.settings };
            else throw new Error(`合成测试禁止命令：${name}`);
            const reply = () =>
              emit({
                contractVersion: 1,
                type: 'result',
                id: request.id,
                sentAt: new Date().toISOString(),
                payload: { status: 'accepted', data },
              });
            if (name === 'memory.list' && delayNextList) {
              delayNextList = false;
              window.addEventListener('test-release-memory-list', reply, { once: true });
            } else reply();
          },
        };
        Object.assign(window, { LiuyingNative: port, memoryManagementCalls: calls });
      },
      { fixture, theme },
    );
    await page.goto('/#/memories');
    if (theme === 'night' || width === 320)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('记忆管理');
    await expect(page.getByRole('switch', { name: '自动记忆' })).toBeHidden();
    const search = page.getByRole('searchbox', { name: '搜索当前页' });
    await search.fill('晚上轻松跑');
    await expect(page.getByRole('heading', { name: '搜索结果 · 1 条' })).toBeVisible();
    await expect(page.getByRole('region', { name: '搜索结果' }).getByRole('listitem')).toHaveCount(
      1,
    );
    await page.screenshot({ path: `build/memory-search-${theme}.png` });
    await page.getByRole('button', { name: '清空搜索' }).click();
    await expect(search).toBeFocused();
    const row = page.getByRole('button', { name: /^审阅记忆：/ });
    const list = page.getByRole('region', { name: /^已保存/ });
    const originalBox = await row.boundingBox();
    await page.evaluate(() => window.dispatchEvent(new Event('test-delay-memory-list')));
    await page.getByRole('button', { name: '刷新记忆' }).click();
    await expect(list).toHaveAttribute('aria-busy', 'true');
    expect(await row.boundingBox()).toEqual(originalBox);
    await page.screenshot({ path: 'build/memory-refresh-skeleton-' + theme + '.png' });
    await page.evaluate(() => window.dispatchEvent(new Event('test-release-memory-list')));
    await expect(list).not.toHaveAttribute('aria-busy');
    expect(await row.boundingBox()).toEqual(originalBox);
    await page.getByRole('button', { name: '管理授权' }).click();
    await expect(page.getByRole('switch', { name: '自动记忆' })).toBeInViewport();
    await expect(page.getByText('自动记忆未开启')).toBeVisible();
    const medium = page.getByText('自动记忆未开启', { exact: true });
    await expect(medium).toHaveCSS('font-weight', '550');
    await page.evaluate(() => document.documentElement.style.setProperty('--weight-medium', '500'));
    await expect(medium).toHaveCSS('font-weight', '500');
    await expect(page.getByRole('heading', { name: '自动记忆', exact: true })).toHaveCSS(
      'font-weight',
      '500',
    );
    await page.evaluate(() => document.documentElement.style.removeProperty('--weight-medium'));
    await expect(medium).toHaveCSS('font-weight', '550');
    await expect(page.getByRole('checkbox')).not.toBeChecked();
    await expect(page.getByRole('switch', { name: '自动记忆' })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/memory-authorization-off-${theme}.png`, fullPage: true });
    await page.getByRole('checkbox').check();
    await page.getByRole('switch', { name: '自动记忆' }).click();
    await expect(page.getByText('自动记忆已开启')).toBeVisible();
    const back = page.getByRole('navigation', { name: '页面返回' });
    await expect(back).toHaveCSS('position', 'static');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(back).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(back).not.toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `build/memory-authorization-on-${theme}.png`, fullPage: true });
    await page.getByRole('switch', { name: '自动记忆' }).click();
    await expect(page.getByText('自动记忆未开启')).toBeVisible();

    await page.getByRole('button', { name: /^删除记忆：/ }).click();
    const deletion = page.getByRole('dialog', { name: '删除这条记忆？' });
    await expect(deletion).toBeVisible();
    const dangerAudit = await deletion
      .getByRole('button', { name: '确认删除' })
      .evaluate((element) => {
        const style = getComputedStyle(element);
        const luminance = (color: string) =>
          color
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number)
            .map((channel) => {
              const value = channel / 255;
              return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
        const foreground = luminance(style.color);
        const background = luminance(style.backgroundColor);
        return {
          color: style.color,
          background: style.backgroundColor,
          opacity: style.opacity,
          contrast:
            (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
        };
      });
    expect(dangerAudit.color).toBe('rgb(147, 45, 40)');
    expect(dangerAudit.background).toBe('rgb(251, 228, 226)');
    expect(dangerAudit.opacity).toBe('1');
    expect(dangerAudit.contrast).toBeGreaterThanOrEqual(4.5);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--danger-confirm-text', '#111111');
      document.documentElement.style.setProperty('--danger-confirm-surface', '#eeeeee');
    });
    await expect(deletion.getByRole('button', { name: '确认删除' })).toHaveCSS(
      'color',
      'rgb(17, 17, 17)',
    );
    await expect(deletion.getByRole('button', { name: '确认删除' })).toHaveCSS(
      'background-color',
      'rgb(238, 238, 238)',
    );
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--danger-confirm-text');
      document.documentElement.style.removeProperty('--danger-confirm-surface');
    });
    await expect(deletion.getByRole('button', { name: '确认删除' })).toHaveCSS(
      'color',
      dangerAudit.color,
    );
    await test.info().attach('memory-danger-color', {
      body: JSON.stringify(dangerAudit),
      contentType: 'application/json',
    });
    await expect(deletion).toHaveCSS('border-top-left-radius', '24px');
    const keep = deletion.getByRole('button', { name: '保留记忆' });
    await page.keyboard.press('Tab');
    await keep.focus();
    await expect(keep).toHaveCSS('outline-offset', '3px');
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--focus-ring-offset', '5px'),
    );
    await expect(keep).toHaveCSS('outline-offset', '5px');
    await page.evaluate(() => document.documentElement.style.removeProperty('--focus-ring-offset'));
    await expect(keep).toHaveCSS('outline-offset', '3px');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--radius-sheet', '28px');
      document.documentElement.style.setProperty('--blur-sheet', '12px');
    });
    await expect(deletion).toHaveCSS('border-top-left-radius', '28px');
    await expect(deletion).toHaveCSS('backdrop-filter', 'blur(12px)');
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--radius-sheet');
      document.documentElement.style.removeProperty('--blur-sheet');
    });
    await page.keyboard.press('Escape');
    await expect(deletion).toBeHidden();
    await expect(page.getByRole('button', { name: /^删除记忆：/ })).toBeFocused();
    await page.getByRole('button', { name: /^删除记忆：/ }).click();
    for (const size of [16, 20]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, size);
      for (const height of [800, 460]) {
        await page.setViewportSize({ width, height });
        await expect
          .poll(async () => {
            const box = await deletion.boundingBox();
            return (
              !!box &&
              box.x >= 0 &&
              box.width <= width &&
              box.y >= 0 &&
              Math.abs(box.y + box.height - height) < 2
            );
          })
          .toBe(true);
        await deletion.getByRole('button', { name: '保留记忆' }).scrollIntoViewIfNeeded();
        await expect(deletion.getByRole('button', { name: '保留记忆' })).toBeInViewport();
        await expect(deletion.getByRole('button', { name: '确认删除' })).toBeInViewport();
        const warning = deletion.getByText(/正文及全部版本历史/);
        await warning.scrollIntoViewIfNeeded();
        await expect(warning).toBeInViewport();
        await deletion.evaluate((element) => {
          element.scrollTop = element.scrollHeight;
        });
        const warningBottom = await warning.evaluate(
          (element) => element.getBoundingClientRect().bottom,
        );
        const controlsTop = await deletion
          .getByRole('button', { name: '保留记忆' })
          .evaluate((element) => element.parentElement!.getBoundingClientRect().top);
        expect(warningBottom).toBeLessThanOrEqual(controlsTop + 1);
        await page.screenshot({
          path: `build/final-memory-delete-${theme}-${width}-${height}-${size}.png`,
        });
      }
    }
    await deletion.getByRole('button', { name: '保留记忆' }).click();
    await expect(deletion).not.toBeVisible();
    await expect(page.getByRole('button', { name: /^删除记忆：/ })).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          (
            window as Window & { memoryManagementCalls?: { name: string }[] }
          ).memoryManagementCalls?.filter((call) => call.name === 'memory.delete').length,
      ),
    ).toBe(0);
    await page.setViewportSize({ width, height: 800 });

    await page.getByRole('button', { name: /^版本历史：/ }).click();
    await expect(page.getByRole('heading', { name: '记忆历史版本', level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: '页面返回' })).toBeHidden();
    await page.getByRole('button', { name: '返回记忆管理' }).click();
    await expect(page.getByRole('navigation', { name: '页面返回' })).toBeVisible();
    await page.getByRole('button', { name: /^版本历史：/ }).click();
    await expect(page.getByLabel('查看版本 2').getByText('当前版本')).toBeVisible();
    const current = page.getByText('查看当前版本（v2）', { exact: true });
    await current.click();
    await expect(page.getByRole('heading', { name: '当前记忆 · 只读' })).toBeVisible();
    await current.click();
    await expect(page.getByRole('heading', { name: '当前记忆 · 只读' })).toBeHidden();
    await page.screenshot({ path: 'build/memory-history-timeline-' + theme + '.png' });
    await page.getByLabel('查看版本 1').click();
    await page.getByRole('button', { name: '恢复版本 1' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `build/memory-history-${theme}.png`, fullPage: true });
    await page.getByRole('button', { name: '恢复版本 1' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByText('我更喜欢清晨跑步。')).toBeVisible();
    const restore = page.getByRole('dialog', { name: '恢复到版本 1？', exact: true });
    for (const size of [16, 20]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, size);
      for (const height of [800, 460]) {
        await page.setViewportSize({ width, height });
        const content = restore.getByText('我更喜欢清晨跑步。', { exact: true });
        await content.scrollIntoViewIfNeeded();
        await expect(content).toBeInViewport();
        const cancel = restore.getByRole('button', { name: '取消恢复', exact: true });
        const confirm = restore.getByRole('button', { name: '确认恢复', exact: true });
        await cancel.scrollIntoViewIfNeeded();
        await expect(cancel).toBeInViewport();
        await confirm.scrollIntoViewIfNeeded();
        await expect(confirm).toBeInViewport();
        expect(
          await restore.evaluate((element) => element.scrollWidth <= element.clientWidth),
        ).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `build/memory-restore-confirm-${theme}-${width}-${height}-${size}.png`,
        });
      }
    }
    await page.keyboard.press('Escape');
    await expect(restore).toBeHidden();
    await expect(page.getByRole('button', { name: '恢复版本 1', exact: true })).toBeFocused();
    await page.getByRole('button', { name: '恢复版本 1', exact: true }).click();
    await page.getByRole('button', { name: '取消恢复' }).click();
    await expect(restore).toBeHidden();
    await expect(page.getByRole('button', { name: '恢复版本 1', exact: true })).toBeFocused();
    expect(
      await page.evaluate(
        () =>
          (
            window as Window & { memoryManagementCalls?: { name: string }[] }
          ).memoryManagementCalls?.filter((item) => item.name === 'memory.restore').length,
      ),
    ).toBe(0);
    await page.getByRole('button', { name: '恢复版本 1' }).click();
    await page.getByRole('button', { name: '确认恢复' }).click();
    await expect(page.getByText('已恢复为新版本，原有版本仍保留。')).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText(/^版本 3 ·/)).toBeVisible();

    await page.getByRole('button', { name: /^删除记忆：/ }).click();
    await expect(page.getByRole('dialog').getByText(/正文及全部版本历史/)).toBeVisible();
    await page.getByRole('button', { name: '保留记忆' }).click();
    await page.getByRole('button', { name: /^编辑记忆：/ }).click();
    await page.setViewportSize({ width, height: 450 });
    const input = page.getByRole('textbox', { name: '修改记忆' });
    const editorPanel = input.locator('..');
    const originalPadding = await editorPanel.evaluate(
      (element) => getComputedStyle(element).padding,
    );
    await page.evaluate(() => document.documentElement.style.setProperty('--space-4', '23px'));
    await expect(editorPanel).toHaveCSS('padding', '23px');
    await page.evaluate(() => document.documentElement.style.removeProperty('--space-4'));
    await expect(editorPanel).toHaveCSS('padding', originalPadding);
    await expect(input).toBeFocused();
    const rootSize = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    await expect(input).toHaveCSS('line-height', `${rootSize * 1.7}px`);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--leading-message', '2');
    });
    await expect(input).toHaveCSS('line-height', `${rootSize * 2}px`);
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--leading-message');
    });
    await input.fill('');
    await expect(page.getByRole('button', { name: '保存修改' })).toBeDisabled();
    await input.fill('键盘模拟草稿，不发送不保存');
    await page.getByRole('button', { name: '保存修改' }).click();
    await expect(page.getByRole('button', { name: '保存修改' })).toBeDisabled();
    await expect(page.getByRole('button', { name: '取消编辑' })).toBeDisabled();
    await expect(input).toBeDisabled();
    for (const size of [16, 20]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, size);
      for (const height of [800, 450]) {
        await page.setViewportSize({ width, height });
        await expect(input).toHaveValue('键盘模拟草稿，不发送不保存');
        const save = page.getByRole('button', { name: '保存修改', exact: true });
        await save.scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport();
        await expect(save).toBeDisabled();
        await expect(page.getByRole('button', { name: '取消编辑', exact: true })).toBeDisabled();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `build/memory-update-pending-${theme}-${width}-${height}-${size}.png`,
        });
      }
    }
    await page.evaluate(() =>
      (window as Window & { rejectMemoryUpdate: () => void }).rejectMemoryUpdate(),
    );
    const failure = page.getByRole('alert').filter({ hasText: '操作结果未确认，草稿已保留' });
    await expect(failure).toBeVisible();
    await failure.scrollIntoViewIfNeeded();
    await expect(failure).toBeInViewport();
    await expect(input).toHaveValue('键盘模拟草稿，不发送不保存');
    await expect(input).toBeEnabled();
    await expect(page.getByRole('button', { name: '保存修改' })).toBeEnabled();
    for (const size of [16, 20]) {
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, size);
      for (const height of [800, 450]) {
        await page.setViewportSize({ width, height });
        await failure.scrollIntoViewIfNeeded();
        await expect(failure).toBeInViewport();
        await expect(input).toHaveValue('键盘模拟草稿，不发送不保存');
        await expect(input).toBeEnabled();
        const save = page.getByRole('button', { name: '保存修改', exact: true });
        await save.scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport();
        await expect(save).toBeEnabled();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `build/memory-update-error-${theme}-${width}-${height}-${size}.png`,
        });
      }
    }
    await page.getByRole('button', { name: '保存修改' }).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', { name: '保存修改' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/memory-keyboard-${theme}-${width}.png` });
    await page.getByRole('button', { name: '取消编辑' }).click();
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/settings');
    await page.getByRole('link', { name: '长期记忆', exact: true }).click();
    await expect(page.getByRole('heading', { name: '记忆管理' })).toBeVisible();
    await expect(page.getByRole('link', { name: '返回设置' })).toHaveAttribute(
      'href',
      '#/settings',
    );
    const calls = await page.evaluate(
      () =>
        (window as Window & { memoryManagementCalls?: { name: string }[] }).memoryManagementCalls ??
        [],
    );
    expect(calls.filter((item) => item.name === 'cloud.memoryConsent')).toHaveLength(2);
    expect(calls.filter((item) => item.name === 'memory.restore')).toHaveLength(1);
    expect(calls.filter((item) => item.name === 'memory.update')).toHaveLength(1);
    expect(
      calls.every((item) =>
        [
          'cloud.memoryAuthorization',
          'cloud.memoryConsent',
          'memory.list',
          'memory.history',
          'memory.restore',
          'memory.update',
          'settings.query',
        ].includes(item.name),
      ),
    ).toBe(true);
  });
}
