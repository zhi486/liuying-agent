import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const readyFixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);
const longTitle =
  '合成会话长标题用于检查归档管理与永久删除确认在窄屏和大字体下不会挤压操作按钮或横向溢出';

async function openSyntheticChat(
  page: Page,
  theme: string,
  duplicateCount = 0,
  delaySelection = false,
) {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.addInitScript(
    ({ fixture, theme, longTitle, duplicateCount, delaySelection }) => {
      fixture.payload.snapshot.theme = theme;
      fixture.payload.snapshot.session.state = 'finished';
      const id = '11111111-1111-4111-8111-111111111111';
      const archivedId = '22222222-2222-4222-8222-222222222222';
      const requestId = '33333333-3333-4333-8333-333333333333';
      const row = {
        requestId,
        prompt: '合成聊天正文',
        answer: '合成历史回答，未调用模型。',
        busy: false,
        attempted: true,
        status: 'completed',
        resultState: 'acknowledged',
        reason: null,
        error: null,
        pendingControl: null,
        confirmedControl: null,
        memoryRefs: [],
      };
      const calls: { name: string; body: unknown }[] = [];
      let listing = {
        configured: true,
        configuring: false,
        origin: 'https://agent.example.com',
        conversationId: id as string | null,
        conversationArchived: false,
        legacyAvailable: true,
        legacyArchived: false,
        conversations: [
          { id, title: longTitle, archived: false, updatedAtMillis: Date.now() },
          { id: archivedId, title: '合成归档对话', archived: true, updatedAtMillis: Date.now() },
          ...Array.from({ length: duplicateCount }, (_, index) => ({
            id: `44444444-4444-4444-8444-${String(index).padStart(12, '0')}`,
            title: '同名合成会话',
            archived: false,
            updatedAtMillis: Date.now(),
          })),
          ...Array.from({ length: duplicateCount }, (_, index) => ({
            id: `55555555-5555-4555-8555-${String(index).padStart(12, '0')}`,
            title: '同名合成会话',
            archived: true,
            updatedAtMillis: Date.now(),
          })),
        ],
        items: [row],
        cleanupPending: 0,
        cleanupBusy: false,
        retainedUsage: [] as { requestId: string; atMillis: number; cost: null }[],
      };
      const port = {
        onmessage: null as ((event: { data: string }) => void) | null,
        postMessage(raw: string) {
          const request = JSON.parse(raw);
          const emit = (response: unknown) =>
            queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(response) }));
          if (request.type === 'hello') {
            emit({ ...fixture, payload: { ...fixture.payload, helloId: request.id } });
            return;
          }
          const { name, body } = request.payload;
          calls.push({ name, body });
          if ((name === 'cloud.archiveConversation' && rejectArchive) || name === rejectCommand) {
            const reject = () =>
              emit({
                contractVersion: 1,
                type: 'result',
                id: request.id,
                sentAt: new Date().toISOString(),
                payload: {
                  status: 'rejected',
                  error: { code: 'RESOURCE_UNAVAILABLE', message: '合成会话操作失败' },
                },
              });
            Object.assign(window, {
              rejectSyntheticArchive: reject,
              rejectSyntheticMutation: reject,
            });
            return;
          }
          if (name === 'cloud.selectConversation')
            listing = {
              ...listing,
              conversationId: body.conversationId,
              conversationArchived: listing.conversations.some(
                (item) => item.id === body.conversationId && item.archived,
              ),
            };
          else if (name === 'cloud.restoreConversation')
            listing = {
              ...listing,
              conversationArchived: false,
              conversations: listing.conversations.map((item) =>
                item.id === body.conversationId ? { ...item, archived: false } : item,
              ),
            };
          else if (name === 'cloud.archiveConversation')
            listing = {
              ...listing,
              conversationId: null,
              items: [],
              conversations: listing.conversations.map((item) =>
                item.id === body.conversationId ? { ...item, archived: true } : item,
              ),
            };
          else if (name === 'cloud.deleteConversation')
            listing = {
              ...listing,
              conversationId: null,
              conversationArchived: false,
              conversations: listing.conversations.filter(
                (item) => item.id !== body.conversationId,
              ),
              items: [],
              cleanupPending: 1,
              retainedUsage: [{ requestId, atMillis: 1000, cost: null }],
            };
          else if (name === 'cloud.retryConversationCleanup')
            listing = { ...listing, cleanupPending: 0 };
          else if (!['cloud.list', 'agent.list'].includes(name))
            throw new Error(`合成测试禁止命令：${name}`);
          const data =
            name === 'agent.list'
              ? { commandId: request.id, offset: 0, limit: 20, totalItems: 0, items: [] }
              : { commandId: request.id, ...listing };
          const reply = {
            contractVersion: 1,
            type: 'result',
            id: request.id,
            sentAt: new Date().toISOString(),
            payload: { status: 'accepted', data },
          };
          if (delaySelection && name === 'cloud.selectConversation') {
            window.addEventListener('test-select-conversation', () => emit(reply), { once: true });
          } else emit(reply);
        },
      };
      Object.assign(window, { LiuyingNative: port, lifecycleCalls: calls });
    },
    { fixture: readyFixture, theme, longTitle, duplicateCount, delaySelection },
  );
  await page.goto('/#/agent');
  await expect(
    page.getByTestId('message-user-bubble').filter({ hasText: '合成聊天正文' }).first(),
  ).toBeVisible();
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 重命名拒绝保留草稿与原标题`, async ({ page }) => {
    await openSyntheticChat(page, theme, 0, false, 'cloud.renameConversation');
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
    const operation = sidebar.getByRole('button', { name: `管理对话：${longTitle}`, exact: true });
    await operation.click();
    await sidebar.getByRole('button', { name: '重命名对话', exact: true }).click();
    const input = sidebar.getByRole('textbox', { name: '重命名当前对话', exact: true });
    const form = input.locator('..').locator('..');
    const save = form.getByRole('button', { name: '保存名称', exact: true });
    const cancel = form.getByRole('button', { name: '取消', exact: true });
    const draft = '合成重命名失败后需要保留的长名称草稿，不应替换原会话标题';
    await input.fill(draft);
    await save.click();
    await expect(save).toBeDisabled();
    await save.evaluate((button) => (button as HTMLButtonElement).click());
    await page.evaluate(() => {
      (window as unknown as { rejectSyntheticMutation: () => void }).rejectSyntheticMutation();
    });
    await expect(save).toBeEnabled();
    const alert = sidebar.getByRole('alert');
    await expect(alert).toContainText('会话操作未完成');
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          await expect(input).toHaveValue(draft);
          for (const control of [alert, input, save, cancel]) {
            await control.scrollIntoViewIfNeeded();
            await expect(control).toBeInViewport();
          }
          expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          const saveBox = (await save.boundingBox())!;
          const cancelBox = (await cancel.boundingBox())!;
          expect(saveBox.width).toBeCloseTo(cancelBox.width, 1);
          expect(saveBox.y).toBeCloseTo(cancelBox.y, 1);
          await page.screenshot({
            path: `build/lifecycle-rename-error-${theme}-${width}-${height}-${size}.png`,
          });
        }
      }
    }
    await cancel.click();
    const back = sidebar.getByRole('button', { name: '返回对话列表', exact: true });
    await expect(back).toBeFocused();
    await back.click();
    await expect(operation).toBeFocused();
    await expect(
      sidebar.getByRole('button', { name: `打开会话：${longTitle}`, exact: true }),
    ).toBeVisible();
    const mutations = await page.evaluate(() =>
      (
        window as unknown as { lifecycleCalls: { name: string; body: unknown }[] }
      ).lifecycleCalls.filter(({ name }) => !['cloud.list', 'agent.list'].includes(name)),
    );
    expect(mutations).toEqual([
      {
        name: 'cloud.renameConversation',
        body: { conversationId: '11111111-1111-4111-8111-111111111111', title: draft },
      },
    ]);
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 删除失败保留会话且确认操作可恢复`, async ({ page }) => {
    await openSyntheticChat(page, theme, 0, false, 'cloud.deleteConversation');
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
    const operation = sidebar.getByRole('button', { name: `管理对话：${longTitle}`, exact: true });
    await operation.click();
    await sidebar.getByRole('button', { name: '删除对话', exact: true }).click();
    const sheet = sidebar.getByRole('region', { name: '确认删除对话', exact: true });
    const cancel = sheet.getByRole('button', { name: '取消删除', exact: true });
    await sheet.getByRole('button', { name: '确认永久删除', exact: true }).click();
    const pending = sheet.getByRole('button', { name: '正在删除…', exact: true });
    await expect(pending).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await pending.evaluate((button) => (button as HTMLButtonElement).click());
    await page.evaluate(() => {
      (window as unknown as { rejectSyntheticMutation: () => void }).rejectSyntheticMutation();
    });
    const confirm = sheet.getByRole('button', { name: '确认永久删除', exact: true });
    await expect(confirm).toBeEnabled();
    await expect(cancel).toBeEnabled();
    const alert = sidebar.getByRole('alert');
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          await expect(alert).toContainText('会话操作未确认完成');
          for (const element of [alert, confirm, cancel]) {
            await element.scrollIntoViewIfNeeded();
            await expect(element).toBeInViewport();
          }
          expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          await page.screenshot({
            path: `build/lifecycle-delete-error-${theme}-${width}-${height}-${size}.png`,
          });
        }
      }
    }
    await cancel.click();
    await expect(operation).toBeFocused();
    await expect(
      sidebar.getByRole('button', { name: `打开会话：${longTitle}`, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByTestId('message-user-bubble').filter({ hasText: '合成聊天正文' }).first(),
    ).toBeAttached();
    const mutations = await page.evaluate(() =>
      (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls
        .filter(({ name }) => !['cloud.list', 'agent.list'].includes(name))
        .map(({ name }) => name),
    );
    expect(mutations).toEqual(['cloud.deleteConversation']);
  });
}

for (const theme of ['morning', 'night']) {
  test(theme + ' 永久删除文字对比度与取消保护', async ({ page }) => {
    await openSyntheticChat(page, theme);
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
    await sidebar.getByRole('button', { name: '管理对话：' + longTitle, exact: true }).click();
    await sidebar.getByRole('button', { name: '删除对话', exact: true }).click();
    const confirm = sidebar.getByRole('button', { name: '确认永久删除', exact: true });
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 460 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = size + 'px';
        }, size);
        await confirm.scrollIntoViewIfNeeded();
        await expect(confirm).toBeInViewport();
        const sample = await confirm.evaluate((element) => {
          const style = getComputedStyle(element);
          const luminance = (color: string) => {
            const channels = color.match(/[\d.]+/g)!.map(Number);
            if (channels.length === 4 && channels[3] !== 1)
              throw new Error('删除按钮颜色需先合成透明度');
            return channels.slice(0, 3).reduce((sum, value, index) => {
              const channel = value / 255;
              return (
                sum +
                (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) *
                  [0.2126, 0.7152, 0.0722][index]
              );
            }, 0);
          };
          if (style.opacity !== '1' || style.backgroundImage !== 'none')
            throw new Error('删除按钮不是普通实色状态');
          const values = [luminance(style.color), luminance(style.backgroundColor)].sort(
            (a, b) => b - a,
          );
          return {
            color: style.color,
            background: style.backgroundColor,
            fontSize: style.fontSize,
            ratio: (values[0] + 0.05) / (values[1] + 0.05),
          };
        });
        await test.info().attach('删除动作-' + width + '-' + size, {
          body: JSON.stringify(sample),
          contentType: 'application/json',
        });
        expect.soft(sample.ratio, JSON.stringify(sample)).toBeGreaterThanOrEqual(4.5);
      }
    }
    await sidebar.getByRole('button', { name: '取消删除', exact: true }).click();
    expect(
      await page.evaluate(() =>
        (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls.every(
          ({ name }) => ['cloud.list', 'agent.list'].includes(name),
        ),
      ),
    ).toBe(true);
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 操作处理中锁定且失败保留原会话`, async ({ page }) => {
    await openSyntheticChat(page, theme, 0, true);
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
    const operation = sidebar.getByRole('button', { name: `管理对话：${longTitle}`, exact: true });
    await operation.click();
    const archive = sidebar.getByRole('button', { name: '归档对话', exact: true });
    await archive.click();
    const matrix = async (state: string) => {
      for (const width of [320, 393]) {
        for (const size of [16, 20]) {
          for (const height of [800, 420]) {
            await page.setViewportSize({ width, height });
            await page.evaluate((size) => {
              document.documentElement.style.fontSize = `${size}px`;
            }, size);
            if (state === 'pending') {
              for (const name of ['归档对话', '重命名对话', '删除对话'])
                await expect(sidebar.getByRole('button', { name, exact: true })).toBeDisabled();
            } else {
              const alert = sidebar.getByRole('alert');
              await expect(alert).toContainText('会话操作未确认完成');
              await alert.scrollIntoViewIfNeeded();
              await expect(alert).toBeInViewport();
              await expect(archive).toBeEnabled();
            }
            const back = sidebar.getByRole('button', { name: '返回对话列表', exact: true });
            await back.scrollIntoViewIfNeeded();
            await expect(back).toBeInViewport();
            expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({
              path: `build/lifecycle-archive-${state}-${theme}-${width}-${height}-${size}.png`,
            });
          }
        }
      }
    };
    await matrix('pending');
    await archive.evaluate((button) => (button as HTMLButtonElement).click());
    await page.evaluate(() => {
      (window as unknown as { rejectSyntheticArchive: () => void }).rejectSyntheticArchive();
    });
    await matrix('error');
    await sidebar.getByRole('button', { name: '返回对话列表', exact: true }).click();
    await expect(operation).toBeFocused();
    await expect(
      sidebar.getByRole('button', { name: `打开会话：${longTitle}`, exact: true }),
    ).toBeVisible();
    const mutations = await page.evaluate(() =>
      (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls
        .filter(({ name }) => !['cloud.list', 'agent.list'].includes(name))
        .map(({ name }) => name),
    );
    expect(mutations).toEqual(['cloud.archiveConversation']);
  });
}

test('同名多条会话在滚动取消与归档阅读返回后恢复原行焦点', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openSyntheticChat(page, 'night', 24);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '20px';
  });
  await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
  const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
  const lastAction = sidebar
    .getByRole('button', { name: '管理对话：同名合成会话', exact: true })
    .last();
  await lastAction.scrollIntoViewIfNeeded();
  const scrollBefore = await lastAction.evaluate(
    (el) => el.closest('ul')!.parentElement!.scrollTop,
  );
  expect(scrollBefore).toBeGreaterThan(200);
  await lastAction.click();
  await sidebar.getByRole('button', { name: '删除对话', exact: true }).click();
  await sidebar.getByRole('button', { name: '取消删除', exact: true }).click();
  await expect(lastAction).toBeFocused();
  await expect(lastAction).toBeInViewport();
  await expect(lastAction).toHaveAttribute(
    'data-conversation-action',
    '44444444-4444-4444-8444-000000000023',
  );
  expect(await lastAction.evaluate((el) => el.closest('ul')!.parentElement!.scrollTop)).toBeCloseTo(
    scrollBefore,
    0,
  );
  await page.screenshot({ path: 'build/lifecycle-duplicate-cancel-focus.png' });
  await sidebar.getByRole('button', { name: '设置与管理', exact: true }).click();
  await sidebar.getByRole('button', { name: '已归档对话', exact: true }).click();
  await sidebar.getByRole('textbox', { name: '搜索已归档会话标题' }).fill('同名');
  const source = sidebar
    .getByRole('button', { name: '打开会话：同名合成会话', exact: true })
    .last();
  await source.scrollIntoViewIfNeeded();
  const sourceScroll = await source.evaluate((el) => el.closest('ul')!.parentElement!.scrollTop);
  expect(sourceScroll).toBeGreaterThan(200);
  await source.click();
  await expect(page.getByRole('region', { name: '归档对话只读' })).toBeVisible();
  await page.getByRole('button', { name: '返回已归档对话' }).click();
  await expect(source).toBeFocused();
  await expect(source).toBeInViewport();
  await expect(source).toHaveAttribute(
    'data-conversation-open',
    '55555555-5555-4555-8555-000000000023',
  );
  await expect(sidebar.getByRole('textbox', { name: '搜索已归档会话标题' })).toHaveValue('同名');
  expect(await source.evaluate((el) => el.closest('ul')!.parentElement!.scrollTop)).toBeCloseTo(
    sourceScroll,
    0,
  );
  await page.screenshot({ path: 'build/lifecycle-duplicate-archive-source-focus.png' });
  const mutations = await page.evaluate(() =>
    (
      window as unknown as { lifecycleCalls: { name: string; body: unknown }[] }
    ).lifecycleCalls.filter(({ name }) => !['cloud.list', 'agent.list'].includes(name)),
  );
  expect(mutations).toEqual([
    {
      name: 'cloud.selectConversation',
      body: { conversationId: '55555555-5555-4555-8555-000000000023' },
    },
  ]);
});

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width}px 归档阅读、恢复、确认取消与清理待办布局`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await openSyntheticChat(page, theme);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
      await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
      const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
      await expect(
        sidebar.getByRole('button', { name: '打开会话：合成归档对话', exact: true }),
      ).toHaveCount(0);
      await expect(
        sidebar.getByRole('button', { name: `管理对话：${longTitle}`, exact: true }),
      ).toBeInViewport();
      await expect
        .poll(() => sidebar.evaluate((el) => Math.abs(el.getBoundingClientRect().x)))
        .toBeLessThan(1);
      expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.locator('html').evaluate((node) => {
        node.style.setProperty('--radius-input', '23px');
        node.style.setProperty('--radius-button', '25px');
      });
      await expect(sidebar.getByRole('textbox', { name: '搜索会话标题' }).locator('..')).toHaveCSS(
        'border-radius',
        '23px',
      );
      await expect(sidebar.getByRole('button', { name: '新建对话', exact: true })).toHaveCSS(
        'border-radius',
        '25px',
      );
      await page.screenshot({ path: `build/lifecycle-${theme}-${width}-list.png` });
      await sidebar.getByRole('button', { name: '设置与管理', exact: true }).click();
      const rename = sidebar.getByRole('textbox', { name: '重命名当前对话' });
      await expect(rename).toHaveCSS('border-radius', '23px');
      await expect(sidebar.getByRole('button', { name: '保存名称', exact: true })).toHaveCSS(
        'border-radius',
        '25px',
      );
      await rename.focus();
      await page.setViewportSize({ width, height: 420 });
      await rename.scrollIntoViewIfNeeded();
      await expect(rename).toBeInViewport();
      expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.setViewportSize({ width, height: 740 });
      await sidebar.getByRole('button', { name: '已归档对话', exact: true }).click();
      await sidebar.getByRole('textbox', { name: '搜索已归档会话标题' }).fill('合成');
      await sidebar.getByRole('button', { name: '打开会话：合成归档对话', exact: true }).click();
      await expect(page.getByRole('region', { name: '归档对话只读' })).toBeInViewport();
      await expect(page.getByRole('button', { name: '在线执行' })).toHaveCount(0);
      await page.screenshot({ path: `build/lifecycle-${theme}-${width}-readonly.png` });
      await page.getByRole('button', { name: '返回已归档对话' }).click();
      await expect(sidebar.getByRole('textbox', { name: '搜索已归档会话标题' })).toHaveValue(
        '合成',
      );
      await sidebar.getByRole('button', { name: '管理对话：合成归档对话' }).click();
      await sidebar.getByRole('button', { name: '恢复对话', exact: true }).click();
      await expect(sidebar.getByText('已恢复，可继续对话。')).toBeVisible();
      await sidebar.getByRole('button', { name: '返回设置与管理' }).click();
      await sidebar.getByRole('button', { name: '返回会话列表' }).click();
      await sidebar.getByRole('button', { name: `打开会话：${longTitle}`, exact: true }).click();
      await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
      const operation = sidebar.getByRole('button', {
        name: `管理对话：${longTitle}`,
        exact: true,
      });
      const open = sidebar.getByRole('button', { name: `打开会话：${longTitle}`, exact: true });
      await expect(operation).toHaveCSS('width', '55px');
      await expect(operation).toHaveCSS('min-height', '57px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--control-min', '60px');
        document.documentElement.style.setProperty('--focus-ring-width', '4px');
      });
      await expect(operation).toHaveCSS('width', '60px');
      await expect(operation).toHaveCSS('min-height', '57px');
      const row = operation.locator('..');
      expect(
        await row.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').at(-1)),
      ).toBe('60px');
      for (const control of [open, operation]) {
        await control.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS('outline-width', '4px');
        await expect(control).toHaveCSS('outline-offset', '-2px');
      }
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--control-min');
        document.documentElement.style.removeProperty('--focus-ring-width');
      });
      await expect(operation).toHaveCSS('width', '55px');
      await expect(operation).toHaveCSS('min-height', '57px');
      await expect(operation).toHaveCSS('outline-width', '2px');
      await operation.click();
      await sidebar.getByRole('button', { name: '重命名对话', exact: true }).click();
      const operationBack = sidebar.getByRole('button', { name: '返回对话列表', exact: true });
      await expect(operationBack).toHaveCSS('min-height', '55px');
      await page.evaluate(() =>
        document.documentElement.style.setProperty('--control-min', '60px'),
      );
      await expect(operationBack).toHaveCSS('min-height', '60px');
      await page.evaluate(() => document.documentElement.style.removeProperty('--control-min'));
      await expect(operationBack).toHaveCSS('min-height', '55px');
      const operationGroup = sidebar.getByRole('region', { name: '会话操作', exact: true });
      await expect(operationGroup).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.08)');
      await page.evaluate(() => document.documentElement.style.setProperty('--blur-glass', '12px'));
      await expect(operationGroup).toHaveCSS('backdrop-filter', 'blur(12px) saturate(1.08)');
      await page.evaluate(() => document.documentElement.style.removeProperty('--blur-glass'));
      await expect(operationGroup).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.08)');
      const rename = sidebar.getByRole('textbox', { name: '重命名当前对话', exact: true });
      const renameForm = rename.locator('..').locator('..');
      const saveName = renameForm.getByRole('button', { name: '保存名称', exact: true });
      const cancelName = renameForm.getByRole('button', { name: '取消', exact: true });
      await expect(rename).toBeFocused();
      await rename.fill('   ');
      await expect(saveName).toBeDisabled();
      await rename.fill(longTitle);
      await expect(saveName).toBeEnabled();
      for (const control of [rename, saveName, cancelName])
        await expect(control).toHaveCSS('min-height', '55px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--control-min', '60px');
        document.documentElement.style.setProperty('--focus-ring-width', '4px');
      });
      for (const control of [rename, saveName, cancelName]) {
        await expect(control).toHaveCSS('min-height', '60px');
        await control.focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Shift+Tab');
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS('outline-width', '4px');
      }
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--control-min');
        document.documentElement.style.removeProperty('--focus-ring-width');
      });
      for (const control of [rename, saveName, cancelName])
        await expect(control).toHaveCSS('min-height', '55px');
      await expect(cancelName).toHaveCSS('outline-width', '2px');
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          for (const control of [rename, saveName, cancelName]) {
            await control.scrollIntoViewIfNeeded();
            await expect(control).toBeInViewport();
          }
          await expect(rename).toHaveValue(longTitle);
          expect(await renameForm.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          const saveBox = (await saveName.boundingBox())!;
          const cancelBox = (await cancelName.boundingBox())!;
          expect(saveBox.width).toBeCloseTo(cancelBox.width, 1);
          expect(saveBox.y).toBeCloseTo(cancelBox.y, 1);
          await page.screenshot({
            path: `build/lifecycle-rename-${theme}-${width}-${height}-${size}.png`,
          });
        }
      }
      await cancelName.click();
      await expect(rename).toHaveCount(0);
      await expect(
        sidebar.getByRole('button', { name: '返回对话列表', exact: true }),
      ).toBeFocused();
      expect(
        await page.evaluate(() =>
          (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls.some(
            ({ name }) => name === 'cloud.renameConversation',
          ),
        ),
      ).toBe(false);
      await page.setViewportSize({ width, height: 740 });
      await sidebar.getByRole('button', { name: '删除对话', exact: true }).click();
      await expect(sidebar.getByRole('button', { name: '取消删除' })).toBeFocused();
      const confirm = sidebar.getByRole('button', { name: '确认永久删除' });
      await expect(confirm).toHaveCSS('min-height', '55px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--control-min', '60px');
        document.documentElement.style.setProperty('--focus-ring-width', '4px');
      });
      await expect(confirm).toHaveCSS('min-height', '60px');
      await confirm.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(confirm).toBeFocused();
      await expect(confirm).toHaveCSS('outline-width', '4px');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--control-min');
        document.documentElement.style.removeProperty('--focus-ring-width');
      });
      await expect(confirm).toHaveCSS('min-height', '55px');
      await expect(confirm).toHaveCSS('outline-width', '2px');
      const sheet = sidebar.getByRole('region', { name: '确认删除对话', exact: true });
      await expect(sheet).toHaveCSS('border-top-left-radius', '24px');
      await page.evaluate(() => {
        document.documentElement.style.setProperty('--radius-sheet', '28px');
        document.documentElement.style.setProperty('--blur-sheet', '12px');
      });
      await expect(sheet).toHaveCSS('border-top-left-radius', '28px');
      await expect(sheet).toHaveCSS('backdrop-filter', 'blur(12px)');
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--radius-sheet');
        document.documentElement.style.removeProperty('--blur-sheet');
      });
      await confirm.scrollIntoViewIfNeeded();
      await expect(confirm).toBeInViewport();
      expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.screenshot({ path: `build/lifecycle-${theme}-${width}-confirm.png` });
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          const warning = sheet.getByRole('heading', { name: '永久删除这条对话？' });
          await warning.scrollIntoViewIfNeeded();
          await expect(warning).toBeInViewport();
          for (const button of [confirm, sidebar.getByRole('button', { name: '取消删除' })]) {
            await button.scrollIntoViewIfNeeded();
            await expect(button).toBeInViewport();
          }
          expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `build/lifecycle-delete-${theme}-${width}-${height}-${size}.png`,
          });
        }
      }
      await sidebar.getByRole('button', { name: '取消删除' }).click();
      await expect(operation).toBeFocused();
      await page.setViewportSize({ width, height: 740 });
      expect(
        await page.evaluate(() =>
          (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls.some(
            ({ name }) => name === 'cloud.deleteConversation',
          ),
        ),
      ).toBe(false);
      await operation.click();
      await sidebar.getByRole('button', { name: '删除对话', exact: true }).click();
      await confirm.click();
      await expect(sidebar.getByText('本机聊天内容已删除。')).toBeVisible();
      await sidebar.getByRole('button', { name: '设置与管理', exact: true }).click();
      const retry = sidebar.getByRole('button', { name: '重试清理', exact: true });
      await expect(retry).toHaveCSS('border-radius', '25px');
      await page.locator('html').evaluate((node) => {
        node.style.removeProperty('--radius-input');
        node.style.removeProperty('--radius-button');
      });
      await retry.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `build/lifecycle-${theme}-${width}-cleanup.png` });
      await retry.click();
      await expect(sidebar.getByRole('region', { name: '云端清理待办' })).toHaveCount(0);
      await sidebar.getByRole('button', { name: '展开设置入口', exact: true }).click();
      await sidebar.getByRole('link', { name: '账单与用量' }).click();
      await expect(page.getByRole('region', { name: '删除后保留的必要用量' })).toContainText(
        '待确认',
      );
      await expect(page.getByText('合成聊天正文', { exact: true })).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(0);
      await page.screenshot({ path: `build/lifecycle-${theme}-${width}-usage.png` });
      const names = await page.evaluate(() =>
        (window as unknown as { lifecycleCalls: { name: string }[] }).lifecycleCalls.map(
          ({ name }) => name,
        ),
      );
      expect(
        names.every((name) =>
          [
            'cloud.list',
            'agent.list',
            'cloud.selectConversation',
            'cloud.restoreConversation',
            'cloud.deleteConversation',
            'cloud.retryConversationCleanup',
          ].includes(name),
        ),
      ).toBe(true);
    });
  }
}

test('历史会话切换等待期间显示读取状态，回包后恢复输入', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openSyntheticChat(page, 'night', 1, true);
  await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
  const sidebar = page.getByRole('dialog', { name: '流萤', exact: true });
  await sidebar.getByRole('button', { name: '打开会话：同名合成会话', exact: true }).click();
  await expect(sidebar.getByRole('heading', { name: '正在读取对话…' })).toBeVisible();
  const input = page.getByRole('textbox', { name: '给流萤的消息', includeHidden: true });
  await expect(input).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath('conversation-switch-loading.png') });
  await page.evaluate(() => window.dispatchEvent(new Event('test-select-conversation')));
  await expect(sidebar).toBeHidden();
  await expect(input).toBeEnabled();
});
