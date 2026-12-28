import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

async function dispatchTouch(target: Locator, type: string, x: number, y: number) {
  await target.evaluate(
    (element, data) => {
      const touch = new Touch({
        identifier: 1,
        target: element,
        clientX: data.x,
        clientY: data.y,
      });
      element.dispatchEvent(
        new TouchEvent(data.type, {
          bubbles: true,
          touches: ['touchend', 'touchcancel'].includes(data.type) ? [] : [touch],
          changedTouches: [touch],
        }),
      );
    },
    { type, x, y },
  );
}

async function radiusToken(page: Page, name: string) {
  return page.evaluate((tokenName) => {
    const probe = document.createElement('div');
    probe.style.borderRadius = `var(--radius-${tokenName})`;
    document.body.append(probe);
    const value = getComputedStyle(probe).borderRadius;
    probe.remove();
    return value;
  }, name);
}

const readyFixture = JSON.parse(
  readFileSync(new URL('../../contracts/v1/fixtures/valid/ready.json', import.meta.url), 'utf8'),
);

async function openChat(
  page: Page,
  theme = 'morning',
  running = false,
  empty = false,
  voiceState = 'failed',
  interrupted = false,
  mode = 'completed',
) {
  // 只用合成 Bridge 回包，任何外部网络和真实命令都不可达。
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.addInitScript(
    ({ fixture, theme, running, empty, voiceState, interrupted, mode }) => {
      const scopeDenied = mode === 'scope-denied';
      let saved = false;
      const markdown =
        '**合成文件回答**\n\n- 红色圆形\n- 蓝色方块\n\n`Q7M42`\n\n![图片](https://fixture.invalid/a.png)<img src=x>';
      const snapshot = fixture.payload.snapshot;
      snapshot.theme = theme;
      snapshot.session.state = running ? 'running' : 'finished';
      const calls: string[] = [];
      const port = {
        onmessage: null as ((event: { data: string }) => void) | null,
        postMessage(raw: string) {
          const request = JSON.parse(raw);
          const emit = (response: unknown) =>
            queueMicrotask(() => port.onmessage?.({ data: JSON.stringify(response) }));
          if (request.type === 'hello') {
            emit({
              ...fixture,
              payload: { ...fixture.payload, helloId: request.id },
            });
            return;
          }
          const name = request.payload.name;
          calls.push(name);
          const common = { commandId: request.id };
          let data: unknown;
          if (name === 'cloud.list' || name === 'cloud.newConversation') {
            if (name === 'cloud.newConversation') empty = true;
            data = {
              ...common,
              configured: true,
              configuring: false,
              origin: 'https://agent.example.com',
              conversationId: '33333333-3333-4333-8333-333333333333',
              legacyAvailable: true,
              conversations: [
                {
                  id: '33333333-3333-4333-8333-333333333333',
                  title: '我想通过跑步改善体能，这是用于检查侧栏长标题省略的合成对话',
                  updatedAtMillis: Date.now(),
                },
                ...[
                  '夜跑后的拉伸安排',
                  '流萤的故事',
                  '下周训练计划',
                  '今天想轻松跑',
                  '第一次五公里',
                ].map((title, index) => ({
                  id: `44444444-4444-4444-8444-${String(index).padStart(12, '0')}`,
                  title,
                  updatedAtMillis: Date.now() - (index + 1) * 15 * 24 * 60 * 60 * 1000,
                })),
              ],
              items: Array.from(
                {
                  length: saved
                    ? 1
                    : empty
                      ? 0
                      : interrupted || scopeDenied || mode === 'sources' || mode === 'delayed'
                        ? 1
                        : 10,
                },
                (_, index) => ({
                  requestId: `22222222-2222-4222-8222-${String(index).padStart(12, '0')}`,
                  prompt: scopeDenied ? '我刚才那次跑步用了多久' : `合成对话 ${index + 1}`,
                  answer:
                    interrupted || scopeDenied
                      ? null
                      : mode === 'delayed'
                        ? '先安排轻松跑。\n再根据恢复情况调整。'
                        : mode === 'sources'
                          ? '建议先安排一次轻松跑，再根据恢复情况调整。'
                          : '这是一段用于布局回归的合成回答，不是真实用户数据。\n'.repeat(30),
                  attempted: true,
                  busy: false,
                  status: scopeDenied ? 'blocked' : interrupted ? 'running' : 'completed',
                  resultState: interrupted ? 'none' : 'acknowledged',
                  reason: scopeDenied ? 'scope_denied' : null,
                  pendingControl: null,
                  confirmedControl: null,
                  error: interrupted
                    ? '连接或读取在线服务超时。可恢复查询原任务；不会自动重发问题。'
                    : null,
                  memoryRefs: [],
                  ...(saved && {
                    attachmentName: '合成训练报告.pdf',
                    prompt: '请总结',
                    answer: markdown,
                    resultState: 'available',
                  }),
                  ...(mode === 'no-sources' && { sources: [] }),
                  ...(mode === 'sources' && {
                    knowledge: {
                      version: 'curated_knowledge_v1',
                      library: 'firefly',
                      allowSpoilers: false,
                    },
                    sources: [
                      {
                        citationId: 'official_v1_1',
                        title: '合成训练资料',
                        url: 'https://hsr.hoyoverse.com/zh-tw/character',
                        publishedAt: null,
                        checkedAtMillis: Date.UTC(2026, 8, 23),
                      },
                    ],
                  }),
                }),
              ),
            };
          } else if (['agent.list', 'history.query'].includes(name)) {
            data =
              name === 'agent.list'
                ? { ...common, offset: 0, limit: 20, totalItems: 0, items: [] }
                : {
                    ...common,
                    page: 1,
                    pageSize: 10,
                    totalItems: 0,
                    hasNextPage: false,
                    items: [],
                  };
          } else if (name === 'attachment.pick') {
            data = {
              ...common,
              token: '33333333-3333-4333-8333-333333333333',
              filename: '合成训练报告'.repeat(8) + '.pdf',
              size: 320,
              origin: 'https://agent.example.com',
            };
          } else if (name === 'attachment.discard') {
            data = common;
          } else if (name === 'attachment.ask') {
            saved = mode !== 'attachment-error';
            data = { ...common, answer: markdown };
          } else if (name.startsWith('voice.')) {
            const state = name === 'voice.cancel' ? 'idle' : voiceState;
            data = {
              ...common,
              sessionId: request.payload.body.sessionId,
              state,
              text: state === 'completed' ? '合成识别文字' : null,
              preview: state === 'recording' ? '合成中间文字'.repeat(50) : null,
              error: state === 'failed' ? '模拟识别失败，可继续文字输入' : null,
            };
          } else {
            throw new Error(`布局测试禁止命令：${name}`);
          }
          const reply = {
            contractVersion: 1,
            type: 'result',
            id: request.id,
            sentAt: new Date().toISOString(),
            payload:
              name === 'attachment.ask' && mode === 'attachment-error'
                ? {
                    status: 'rejected',
                    error: {
                      code: 'RESOURCE_UNAVAILABLE',
                      message: '附件服务未启用或处理失败，请核实后重新选择',
                    },
                  }
                : { status: 'accepted', data },
          };
          if (mode === 'delayed' && name === 'cloud.list') {
            window.addEventListener('test-conversation-loaded', () => emit(reply), { once: true });
          } else emit(reply);
        },
      };
      Object.assign(window, { LiuyingNative: port, layoutCalls: calls });
    },
    {
      fixture: readyFixture,
      theme,
      running,
      empty,
      voiceState,
      interrupted,
      mode,
    },
  );
  await page.goto('/#/agent');
  if (mode === 'delayed') return;
  await expect(page.getByRole('article', { name: '在线任务' })).toHaveCount(
    empty ? 0 : interrupted || mode === 'scope-denied' || mode === 'sources' ? 1 : 10,
  );
}

for (const theme of ['morning', 'night']) {
  test(theme + ' 附件结果完整显示并可关闭', async ({ page }) => {
    await openChat(page, theme, false, true, 'failed', false, 'attachment-error');
    await page.getByRole('button', { name: '文件与图片' }).click();
    await page.locator('#agent-draft').fill('请描述图片');
    await page.locator('#agent-draft').press('Enter');
    await page.getByText('上传原件并提问').click();
    const dialog = page.getByRole('dialog', { name: '附件处理' });
    await expect(dialog.getByRole('status')).toContainText('附件服务未启用');
    for (const width of [393, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 420 : 800 });
      await page.evaluate(
        (size) => (document.documentElement.style.fontSize = size),
        width === 320 ? '20px' : '16px',
      );
      await page.screenshot({ path: 'build/dialog-' + theme + width + '.png' });
      expect(await dialog.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(
        1,
      );
    }
    // 模拟移动端视口切换时面板高度上限异常收缩。
    await dialog.evaluate((el) => (el.style.maxHeight = '0px'));
    const close = dialog.getByRole('button', { name: '关闭' });
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole('status')).toBeInViewport({ ratio: 1 });
    await close.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('article', { name: '附件问答' })).toHaveCount(0);
    await expect(page.locator('#agent-draft')).toHaveValue('请描述图片');
    await expect(page.locator('#agent-draft')).toHaveValue('请描述图片');
  });
  test(theme + ' 附件选择移除与确认', async ({ page }) => {
    await openChat(page, theme, false, true);
    await page.getByRole('button', { name: '文件与图片' }).click();

    await page.getByRole('button', { name: '移除附件' }).click();
    await page.getByRole('button', { name: '文件与图片' }).click();
    await page.locator('#agent-draft').fill('请总结');
    for (const width of [393, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 520 : 800 });
      await page.evaluate(
        (size) => {
          document.documentElement.style.fontSize = size;
        },
        width === 320 ? '20px' : '16px',
      );
      await expect(page.getByRole('dialog')).toHaveCount(0);
      const clip = (await page.getByRole('button', { name: '文件与图片' }).boundingBox())!;
      const mic = (await page
        .getByRole('button', { name: '语音输入', exact: true })
        .boundingBox())!;
      const draft = (await page.locator('#agent-draft').boundingBox())!;
      expect(clip.x + clip.width).toBeLessThanOrEqual(mic.x + 1);
      expect(Math.abs(clip.y - mic.y)).toBeLessThan(2);
      expect(draft.y + draft.height).toBeLessThanOrEqual(clip.y + 1);
      await expect(page.getByText('PDF · 320 B')).toBeVisible();
      const remove = page.getByRole('button', { name: '移除附件' });
      await expect(remove).toBeVisible();
      expect(await remove.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
        width,
      );
      await page.screenshot({ path: 'build/attachment-' + theme + width + '.png' });
    }
    await page.getByRole('button', { name: '在线执行', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: '附件处理' });
    await expect(confirmation).toBeVisible();
    await confirmation.evaluate((el) => el.style.setProperty('--chat-viewport-height', '0px'));
    expect(
      await confirmation.locator('p').evaluate((p) => p.parentElement!.clientHeight),
    ).toBeGreaterThan(100);
    await page.screenshot({ path: 'build/attachment-confirm-' + theme + '.png' });
    await page.getByRole('button', { name: '取消', exact: true }).click();
    await expect(page.locator('#agent-draft')).toHaveValue('请总结');
    await page.locator('#agent-draft').press('Enter');
    await page.getByText('上传原件并提问').click();
    await expect(confirmation).toBeHidden();
    const turn = page.getByRole('article', { name: '附件问答' });
    await expect(turn).toContainText('合成训练报告.pdf');
    await expect(turn).toContainText('请总结');
    await expect(turn.locator('strong')).toHaveText('合成文件回答');
    await expect(turn.locator('li')).toHaveCount(2);
    await expect(turn.locator('code')).toHaveText('Q7M42');
    await expect(turn.locator('img')).toHaveCount(0);
    await expect(page.locator('#agent-draft')).toHaveValue('');
    for (const width of [320, 393]) {
      await page.setViewportSize({ width, height: width === 320 ? 520 : 800 });
      await page.evaluate(
        (size) => (document.documentElement.style.fontSize = size),
        width === 320 ? '20px' : '16px',
      );
      expect(await turn.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: 'build/markdown-' + theme + width + '.png' });
    }
    expect(
      await page.evaluate(() =>
        (window as unknown as { layoutCalls: string[] }).layoutCalls.filter((s) =>
          s.startsWith('attachment.'),
        ),
      ),
    ).toEqual(['attachment.pick', 'attachment.discard', 'attachment.pick', 'attachment.ask']);
  });
  test(`${theme} 来源展开在双宽双字号下可读且保持纯文本地址`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await openChat(page, theme, false, false, 'failed', false, 'sources');
    const sources = page.getByRole('region', { name: '知识来源' });
    const first = page.getByLabel('查看来源 1', { exact: true });
    const second = page.getByLabel('查看来源 2', { exact: true });
    await expect(sources.locator('details[open]')).toHaveCount(0);
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
          document.documentElement.style.setProperty('--focus-ring-width', '4px');
        }, size);
        await first.focus();
        await page.keyboard.press('Enter');
        await expect(first).toBeFocused();
        await expect(first).toHaveCSS('outline-width', '4px');
        await expect(first).toHaveCSS('width', '12px');
        await expect(first).toHaveCSS('height', '12px');
        await expect(first).toHaveCSS('padding', '0px');
        await expect(first).toHaveCSS('font-size', `${size * 0.4}px`);
        await second.focus();
        await page.keyboard.press('Enter');
        await expect(sources.locator('details[open]')).toHaveCount(2);
        await sources.scrollIntoViewIfNeeded();
        await expect(
          sources.getByText('合成来源1：长标题用于检查窄屏换行与信息层级'),
        ).toBeVisible();
        await expect(sources.getByText(/发布：未提供/).first()).toBeVisible();
        await expect(sources.locator('a')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({ path: `build/chat-sources-${theme}-${width}-${size}.png` });
        await first.focus();
        await page.keyboard.press('Enter');
        await second.focus();
        await page.keyboard.press('Enter');
        await expect(sources.locator('details[open]')).toHaveCount(0);
        await page.evaluate(() =>
          document.documentElement.style.removeProperty('--focus-ring-width'),
        );
      }
    }
    expect(errors).toEqual([]);
  });

  test(`${theme} 图标操作共享尺寸且回到最新不发送`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await openChat(page, theme);
    const conversation = page.getByRole('region', { name: '聊天内容', exact: true });
    await conversation.evaluate((element) => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    const latest = page.getByRole('button', { name: '回到最新消息', exact: true });
    const copy = page.getByRole('button', { name: '复制回答', exact: true }).first();
    await expect(latest).toBeVisible();
    for (const button of [latest, copy]) {
      await expect(button).toHaveCSS('width', '44px');
      await expect(button).toHaveCSS('height', '44px');
    }
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--icon-button-size', '48px'),
    );
    for (const button of [latest, copy]) {
      await expect(button).toHaveCSS('width', '48px');
      await expect(button).toHaveCSS('height', '48px');
    }
    await page.evaluate(() => document.documentElement.style.removeProperty('--icon-button-size'));
    await latest.focus();
    await expect(latest).toHaveCSS('outline-style', 'solid');
    await expect(latest).toHaveCSS('outline-offset', '3px');
    await page.evaluate(() =>
      document.documentElement.style.setProperty('--focus-ring-offset', '5px'),
    );
    await expect(latest).toHaveCSS('outline-offset', '5px');
    await page.evaluate(() => document.documentElement.style.removeProperty('--focus-ring-offset'));
    await expect(latest).toHaveCSS('outline-offset', '3px');
    await expect(latest).toHaveCSS('border-radius', '50%');
    await expect(latest).toHaveCSS('box-shadow', 'none');
    await expect(latest).toHaveCSS('border-top-width', '1px');
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--radius-circle', '100px');
      document.documentElement.style.setProperty('--focus-ring-width', '4px');
    });
    await expect(latest).toHaveCSS('border-radius', '100px');
    await expect(latest).toHaveCSS('outline-width', '4px');
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('--radius-circle');
      document.documentElement.style.removeProperty('--focus-ring-width');
    });
    await page.screenshot({ path: `build/ds-icon-actions-${theme}.png` });
    await latest.click();
    await expect
      .poll(() =>
        conversation.evaluate(
          (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
        ),
      )
      .toBeLessThan(2);
    await expect(latest).toBeHidden();
    await expect(page.getByRole('group', { name: '本次知识库' })).toHaveCount(0);
    await page.getByRole('button', { name: '更多输入选项' }).click();
    const sheet = page.getByRole('dialog', { name: '添加到对话' });
    const knowledge = sheet.locator('summary').filter({ hasText: '知识库' });
    const notices = sheet.getByRole('link', { name: '查看用户须知' });
    await knowledge.click();
    await expect(notices).toBeVisible();
    await knowledge.click();
    await expect(notices).toBeHidden();
    const calls = await page.evaluate(
      () => (window as unknown as { layoutCalls: string[] }).layoutCalls,
    );
    expect(calls).not.toContain('cloud.send');
    expect(errors).toEqual([]);
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 未授权跑步提示可读且技术原因保持折叠`, async ({ page }) => {
    await page.setViewportSize({
      width: theme === 'night' ? 320 : 393,
      height: theme === 'night' ? 420 : 800,
    });
    await openChat(page, theme, false, false, 'failed', false, 'scope-denied');
    if (theme === 'night')
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    const guidance = page.getByText(
      '本次未获准读取这条跑步记录。请前往“跑步记录”，选择一条记录后点击“让流萤复盘本次跑步”。',
    );
    await expect(guidance).toBeVisible();
    await guidance.scrollIntoViewIfNeeded();
    await expect(guidance).toBeInViewport();
    const reason = page.getByText('原因：scope_denied');
    await expect(reason).toBeHidden();
    await expect(page.getByRole('textbox', { name: '给流萤的消息' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/scope-denied-${theme}.png` });
    await page.getByText('更多操作').click();
    await expect(reason).toBeVisible();
  });

  test(`${theme} 查询中断时恢复入口直接可见且不遮挡输入框`, async ({ page }) => {
    await page.setViewportSize({
      width: theme === 'night' ? 320 : 393,
      height: 420,
    });
    await openChat(page, theme, false, false, 'failed', true);
    const execution = page.getByRole('list', { name: '任务执行状态' });
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        await page.setViewportSize({ width, height: 460 });
        await page.evaluate((size) => {
          document.documentElement.style.fontSize = `${size}px`;
        }, size);
        await expect(execution).toHaveCSS('font-size', `${size * 0.75}px`);
        await page.evaluate(() =>
          document.documentElement.style.setProperty('--text-caption', '1rem'),
        );
        await expect(execution).toHaveCSS('font-size', `${size}px`);
        await page.evaluate(() => document.documentElement.style.removeProperty('--text-caption'));
        await execution.scrollIntoViewIfNeeded();
        await expect(execution).toBeInViewport();
        await execution.screenshot({
          path: `build/chat-execution-component-${theme}-${width}-${size}.png`,
        });
        const recovery = page.getByRole('button', { name: '恢复查询' });
        await recovery.scrollIntoViewIfNeeded();
        await expect(recovery).toBeInViewport();
        await expect(page.getByRole('textbox', { name: '给流萤的消息' })).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.screenshot({
          path: `build/chat-execution-${theme}-${width}-${size}.png`,
        });
      }
    }
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 420 });
    if (theme === 'night')
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    await expect(page.getByText('查询已中断，结果待同步')).toBeVisible();
    await expect(page.getByText('流萤正在思考', { exact: true })).toHaveCount(0);
    const recovery = page.getByRole('button', { name: '恢复查询' });
    await recovery.scrollIntoViewIfNeeded();
    await expect(recovery).toBeInViewport();
    await expect(page.getByRole('textbox', { name: '给流萤的消息' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/query-interrupted-${theme}.png` });
  });
}

test('正文旧消息在上且初次定位最新，查看历史时轮询不抢滚动', async ({ page }) => {
  await openChat(page);
  const turns = page.getByRole('article', { name: '在线任务' });
  await expect(turns.first()).toContainText('合成对话 10');
  await expect(turns.last()).toContainText('合成对话 1');
  const conversation = page.getByRole('region', {
    name: '聊天内容',
    exact: true,
  });
  await expect
    .poll(() => conversation.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(2);
  await conversation.evaluate((el) => {
    el.scrollTop = 100;
    el.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  // 跨过一次本机状态轮询，确保不会把查看历史的用户拉回底部。
  await page.waitForTimeout(2400);
  expect(await conversation.evaluate((el) => el.scrollTop)).toBeCloseTo(100, 0);
  const latest = page.getByRole('button', { name: '回到最新消息', exact: true });
  await latest.click();
  await expect(latest).toBeHidden();
  await expect
    .poll(() => conversation.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(2);
  const calls = await page.evaluate(
    () => (window as unknown as { layoutCalls: string[] }).layoutCalls,
  );
  expect(calls).not.toContain('cloud.send');
});

for (const theme of ['morning', 'night']) {
  test(`${theme} 会话侧栏底部管理入口可打开跑步记录`, async ({ page }) => {
    await openChat(page, theme);
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    await expect(page.locator('.app-shell')).toHaveAttribute('inert', '');
    const dialog = page.getByRole('dialog', { name: '流萤', exact: true });
    await expectPortalTheme(page, dialog);
    await dialog.getByRole('button', { name: '设置与管理' }).click();
    const history = dialog.getByRole('link', { name: '跑步记录', exact: true });
    await expect
      .poll(() => dialog.evaluate((el) => Math.abs(el.getBoundingClientRect().x)))
      .toBeLessThan(1);
    await expect(history).toBeInViewport();
    await expect(dialog.getByRole('link', { name: '设置', exact: true })).toBeInViewport();
    await expect(dialog.getByRole('button', { name: '配置在线 Agent' })).toBeInViewport();
    const bounds = await history.boundingBox();
    expect(bounds!.y).toBeLessThan(180);
    expect(
      await history.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        );
      }),
    ).toBe(true);
    await page.screenshot({ path: `build/sidebar-${theme}.png` });
    await history.click();
    await expect(page).toHaveURL(/#\/history$/);
    await expect(page.getByRole('heading', { name: '还没有跑步记录', exact: true })).toBeVisible();
    await expect(page.locator('.app-shell')).not.toHaveAttribute('inert');
    await page.getByRole('link', { name: '返回设置与管理', exact: true }).click();
    await expect(page).toHaveURL(/#\/agent$/);
    await expect(page.getByRole('navigation', { name: '账户与管理' })).toBeVisible();
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 会话侧栏采用 C 双行预览并保留 44px 管理入口`, async ({ page }) => {
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await openChat(page, theme);
    if (theme === 'night') {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    }
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '流萤', exact: true });
    const rows = dialog.getByTestId('conversation-row-c');
    await expect(rows).toHaveCount(6);

    const current = dialog.locator('[data-testid="conversation-row-c"][data-current="true"]');
    const rowRadius = await radiusToken(page, 'row');
    await expect(current).toHaveCount(1);
    await expect(current.getByTestId('conversation-preview-c')).toHaveText('合成对话 1');
    await expect(current).toHaveCSS('border-top-left-radius', rowRadius);
    const rowMetrics = await rows.evaluateAll((elements) =>
      elements.map((row) => {
        const open = row.querySelector('[data-testid="conversation-open-c"]');
        const action = row.querySelector('button[aria-label^="管理对话："]');
        const rowRect = row.getBoundingClientRect();
        const openRect = open?.getBoundingClientRect();
        const actionRect = action?.getBoundingClientRect();
        return {
          height: rowRect.height,
          openHeight: openRect?.height ?? 0,
          actionWidth: actionRect?.width ?? 0,
          actionHeight: actionRect?.height ?? 0,
        };
      }),
    );
    for (const row of rowMetrics) {
      expect(row.height).toBeGreaterThanOrEqual(44);
      expect(row.openHeight).toBeGreaterThanOrEqual(44);
      expect(row.actionWidth).toBeGreaterThanOrEqual(44);
      expect(row.actionHeight).toBeGreaterThanOrEqual(44);
    }
    await expect(dialog.getByText(/^最近更新 · /).first()).toBeVisible();
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/sidebar-conversations-c-${theme}.png` });
  });
}

test('横向拖动带动主页面，纵向滚动不打开抽屉', async ({ page }) => {
  await openChat(page);
  const chat = page.getByRole('region', { name: '聊天内容', exact: true });
  const touch = (type: string, x: number, y: number) => dispatchTouch(chat, type, x, y);
  await touch('touchstart', 30, 300);
  await touch('touchmove', 34, 430);
  await touch('touchend', 34, 430);
  await expect(page.getByRole('dialog', { name: '流萤', exact: true })).toHaveCount(0);
  await touch('touchstart', 30, 300);
  await touch('touchmove', 190, 305);
  await expect
    .poll(() => page.locator('.app-shell').evaluate((el) => el.getBoundingClientRect().x))
    .toBe(160);
  await page.screenshot({ path: 'build/drawer-mid-drag.png' });
  await touch('touchend', 290, 305);
  const dialog = page.getByRole('dialog', { name: '流萤', exact: true });
  await expect(dialog).toBeVisible();
  await expect
    .poll(() => page.locator('.app-shell').evaluate((el) => el.getBoundingClientRect().x))
    .toBeGreaterThan(300);
  await dispatchTouch(dialog, 'touchstart', 270, 300);
  await dispatchTouch(dialog, 'touchmove', 35, 302);
  await dispatchTouch(dialog, 'touchend', 35, 302);
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() => page.locator('.app-shell').evaluate((el) => el.getBoundingClientRect().x))
    .toBe(0);
});

test('首次挂载聊天页前应用本地夜间偏好，不单独请求偏好脚本', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('liuying-theme', 'night');
    const observer = new MutationObserver(() => {
      if (!document.querySelector('#root > *')) return;
      observer.disconnect();
      document.documentElement.dataset.firstTheme = document.documentElement.dataset.theme;
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  await openChat(page, 'night');
  await expect(page.locator('html')).toHaveAttribute('data-first-theme', 'night');
  const resources = await page.evaluate(() =>
    performance.getEntriesByType('resource').map((entry) => new URL(entry.name).pathname),
  );
  expect(resources).not.toContain('/preload-preferences.js');
});

test('同一帧连续编辑只检查一次折行，使用最后的草稿', async ({ page }) => {
  await openChat(page);
  const input = page.getByRole('textbox', { name: '给流萤的消息' });
  await input.fill('准备');
  const reads = await input.evaluate(async (el: HTMLTextAreaElement) => {
    await new Promise(requestAnimationFrame);
    const height = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')!.get!;
    const setText = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    let count = 0;
    Object.defineProperty(el, 'scrollHeight', {
      configurable: true,
      get() {
        count++;
        return height.call(el);
      },
    });
    for (const text of ['输入'.repeat(100), '修改', '最后一句']) {
      setText.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await new Promise(requestAnimationFrame);
    Reflect.deleteProperty(el, 'scrollHeight');
    return count;
  });
  expect(reads).toBe(1);
  await expect(input).toHaveValue('最后一句');
  await expect(input).not.toHaveAttribute('data-multiline', 'true');
});

test('连续输入短句不重设高度，自动折行后可缩回单行', async ({ page }) => {
  await openChat(page);
  const input = page.getByRole('textbox', { name: '给流萤的消息' });
  await input.fill('短句');
  const height = await input.evaluate((el) => el.clientHeight);
  await input.evaluate((el) => {
    new MutationObserver(() => el.setAttribute('data-resized', 'true')).observe(el, {
      attributeFilter: ['style'],
    });
  });
  await input.fill('第二句');
  await expect(input).not.toHaveAttribute('data-resized', 'true');
  await input.fill('自动换行'.repeat(60));
  await expect(input).toHaveAttribute('data-multiline', 'true');
  expect(await input.evaluate((el) => el.clientHeight)).toBeGreaterThan(height);
  await input.fill('短句');
  await expect(input).not.toHaveAttribute('data-multiline', 'true');
  expect(await input.evaluate((el) => el.clientHeight)).toBe(height);
});

test('键盘可视区域偏移时输入框仍贴底并保留草稿', async ({ page }) => {
  await openChat(page);
  const input = page.getByRole('textbox', { name: '给流萤的消息' });
  await input.fill('键盘测试草稿，不发送');
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', {
      configurable: true,
      value: 420,
    });
    Object.defineProperty(window.visualViewport, 'offsetTop', {
      configurable: true,
      value: 40,
    });
    window.visualViewport!.dispatchEvent(new Event('resize'));
    window.visualViewport!.dispatchEvent(new Event('scroll'));
  });
  await expect
    .poll(() => page.locator('.app-shell').evaluate((el) => el.getBoundingClientRect().bottom))
    .toBe(460);
  const composer = input.locator('..');
  expect(
    (await composer.boundingBox())!.y + (await composer.boundingBox())!.height,
  ).toBeLessThanOrEqual(460);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('键盘测试草稿，不发送');
  await page.screenshot({ path: 'build/keyboard-offset.png' });
});

test('长回答、缩小视口和跑步状态条都不挤走底部输入框', async ({ page }) => {
  await openChat(page, 'morning', true);
  const runningLink = page.locator('.app-content-agent > .active-run-link');
  await expect(runningLink).toHaveCount(1);
  await expect(runningLink).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.12)');
  await page.evaluate(() => document.documentElement.style.setProperty('--blur-glass', '12px'));
  await expect(runningLink).toHaveCSS('backdrop-filter', 'blur(12px) saturate(1.12)');
  await page.evaluate(() => document.documentElement.style.removeProperty('--blur-glass'));
  await expect(runningLink).toHaveCSS('backdrop-filter', 'blur(18px) saturate(1.12)');
  for (const size of [
    { width: 393, height: 800 },
    { width: 320, height: 568 },
    { width: 393, height: 420 },
    { width: 800, height: 393 },
  ]) {
    await page.setViewportSize(size);
    await expect
      .poll(() =>
        page.locator('.app-shell-agent').evaluate((el) => el.getBoundingClientRect().height),
      )
      .toBe(size.height);
    const input = page.getByRole('textbox', { name: '给流萤的消息' });
    await expect(input).toBeInViewport();
    const send = page.getByRole('button', { name: '在线执行', exact: true });
    await expect(send).toBeInViewport();
    const before = await input.boundingBox();
    const conversation = page.getByRole('region', {
      name: '聊天内容',
      exact: true,
    });
    await conversation.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const after = await input.boundingBox();
    // 断言目标是输入区不被挤走；允许浏览器布局取整造成不超过 1px 的抖动。
    expect(
      Math.abs(after!.y - before!.y),
      `${size.width}×${size.height}: ${before!.y} → ${after!.y}`,
    ).toBeLessThanOrEqual(1);
    // 等待浏览器完成视口缩放重排，仍严格要求文档不溢出。
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollHeight))
      .toBeLessThanOrEqual(size.height + 1);
    await input.fill('布局测试草稿，不发送');
    await expect(input).toBeFocused();
    await expect(input).toHaveCSS('outline-style', 'none');
    await expect(send).toBeInViewport();
    await page.screenshot({
      path: `build/chat-${size.width}-${size.height}.png`,
    });
  }
});

for (const theme of ['morning', 'night']) {
  test(`${theme} 消息流保留左右气泡和消息操作，正文无头像`, async ({ page }) => {
    await page.setViewportSize({ width: theme === 'night' ? 320 : 393, height: 800 });
    await openChat(page, theme);
    if (theme === 'night') {
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
    }

    const turn = page.getByRole('article', { name: '在线任务', exact: true }).first();
    const user = turn.getByTestId('message-user-bubble');
    const assistant = turn.getByTestId('message-assistant-bubble');
    const expectedRadius = await radiusToken(page, 'message');
    const expectedTail = await radiusToken(page, 'message-tail');

    await expect(user).toHaveCSS('border-top-left-radius', expectedRadius);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--leading-message', '2');
    });
    // 等待现有样式过渡结束，验证最终计算值而非过渡起点。
    await expect
      .poll(() =>
        user.evaluate((element) => {
          const style = getComputedStyle(element);
          return Number.parseFloat(style.lineHeight) / Number.parseFloat(style.fontSize);
        }),
      )
      .toBe(2);
    await page.evaluate(() => document.documentElement.style.removeProperty('--leading-message'));
    await expect(user).toHaveCSS('border-bottom-right-radius', expectedTail);
    await expect(assistant).toHaveCSS('border-top-left-radius', expectedRadius);
    await expect(assistant).toHaveCSS('border-bottom-left-radius', expectedTail);
    await expect(turn.getByTestId('assistant-mark')).toHaveCount(0);

    const [turnBox, userBox, assistantBox, moreBox] = await Promise.all([
      turn.boundingBox(),
      user.boundingBox(),
      assistant.boundingBox(),
      turn.getByText('更多操作', { exact: true }).boundingBox(),
    ]);
    expect(turnBox).not.toBeNull();
    expect(userBox).not.toBeNull();
    expect(assistantBox).not.toBeNull();
    expect(moreBox).not.toBeNull();
    expect(userBox!.x).toBeGreaterThan(assistantBox!.x);
    expect(
      turnBox!.x + turnBox!.width - (userBox!.x + userBox!.width),
      '用户气泡应贴齐右侧消息列',
    ).toBeLessThanOrEqual(24);
    expect(moreBox!.y).toBeGreaterThanOrEqual(assistantBox!.y + assistantBox!.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await user.scrollIntoViewIfNeeded();
    await expect(user).toBeInViewport();
    await page.screenshot({ path: `build/message-bubbles-${theme}.png` });
  });
}

test('大字体下仍可关闭菜单，背景不能截获点击', async ({ page }) => {
  await openChat(page);
  await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
  const trigger = page.getByRole('button', { name: '打开侧边栏', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '流萤', exact: true });
  await expect(dialog.getByRole('button', { name: '设置与管理' })).toBeInViewport();
  await dialog.getByRole('button', { name: '关闭侧边栏', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('button', { name: '在线执行' })).toBeInViewport();

  await page.setViewportSize({ width: 900, height: 800 });
  await trigger.click();
  await expect(dialog.getByRole('button', { name: '设置与管理' })).toBeInViewport();
  await page.getByRole('button', { name: '关闭侧边栏背景' }).click({
    position: { x: 880, y: 300 },
  });
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const theme of ['morning', 'night']) {
  test(`${theme} 输入工具使用底部 Sheet、可双向关闭且大字体不溢出`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openChat(page, theme);
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    const input = page.getByRole('textbox', { name: '给流萤的消息' });
    const composerRadius = await radiusToken(page, 'panel');
    const sheetRadius = await radiusToken(page, 'sheet');
    await input.fill('准备保存的合成草稿');
    await input.focus();
    const composer = input.locator('..');
    await expect(composer).toHaveCSS('border-radius', composerRadius);
    const send = page.getByRole('button', { name: '在线执行', exact: true });
    await expect(send).toHaveCSS('width', '44px');
    await expect(send).toHaveCSS('height', '44px');
    await expect(send).toHaveCSS('background-clip', 'padding-box');
    await expect(send).toHaveCSS('border-top-width', '3px');
    await expect(composer).toHaveCSS('outline-style', 'solid');
    await expect(input).toHaveCSS('outline-style', 'none');

    const trigger = page.getByRole('button', {
      name: '更多输入选项',
      exact: true,
    });
    const triggerBox = (await trigger.boundingBox())!;
    expect(triggerBox.width).toBe(44);
    expect(triggerBox.height).toBe(44);
    await trigger.click();

    const dialog = page.getByRole('dialog', { name: '添加到对话', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS('border-top-left-radius', sheetRadius);
    await expect(dialog).toHaveCSS('border-top-right-radius', sheetRadius);
    expect(
      await dialog.evaluate((element) => element.parentElement?.parentElement === document.body),
    ).toBe(true);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await expect(page.getByRole('button', { name: '关闭输入选项', exact: true })).toBeFocused();
    await page.screenshot({ path: `build/chat-tools-sheet-${theme}.png` });
    const viewportHeight = await page.evaluate(() => window.visualViewport!.height);
    await expect
      .poll(async () => (await dialog.boundingBox())!.height)
      .toBeCloseTo(viewportHeight / 2, 0);
    const handle = page.getByRole('button', { name: '展开输入选项' });
    const point = (await handle.boundingBox())!;
    await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
    await page.mouse.down();
    await page.mouse.move(point.x + point.width / 2, point.y - 50);
    await page.mouse.up();
    await expect
      .poll(async () => (await dialog.boundingBox())!.height)
      .toBeCloseTo(viewportHeight, 0);
    const expandedHandle = page.getByRole('button', { name: '收起到半屏' });
    const expandedPoint = (await expandedHandle.boundingBox())!;
    await page.mouse.move(
      expandedPoint.x + expandedPoint.width / 2,
      expandedPoint.y + expandedPoint.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(expandedPoint.x + expandedPoint.width / 2, expandedPoint.y + 90);
    await page.mouse.up();
    await expect
      .poll(async () => (await dialog.boundingBox())!.height)
      .toBeCloseTo(viewportHeight / 2, 0);

    const halfPoint = (await handle.boundingBox())!;
    await page.mouse.move(halfPoint.x + halfPoint.width / 2, halfPoint.y + halfPoint.height / 2);
    await page.mouse.down();
    await page.mouse.move(halfPoint.x + halfPoint.width / 2, halfPoint.y + 90);
    await page.mouse.up();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await handle.focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await dialog.boundingBox())!.height)
      .toBeCloseTo(viewportHeight, 0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await page
      .getByRole('button', { name: '关闭输入选项背景', exact: true })
      .click({ position: { x: 160, y: 24 } });
    await expect(page.getByRole('dialog', { name: '添加到对话', exact: true })).toHaveCount(0);
    await expect(trigger).toBeFocused();
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          await trigger.click();
          await expect(dialog).toBeVisible();
          const close = dialog.getByRole('button', { name: '关闭输入选项', exact: true });
          await expect(close).toBeFocused();
          await close.scrollIntoViewIfNeeded();
          await expect(close).toBeInViewport();
          expect(
            await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
          ).toBe(true);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `build/chat-tools-sheet-${theme}-${width}-${height}-${size}.png`,
          });
          await close.click();
          await expect(dialog).toHaveCount(0);
          await expect(trigger).toBeFocused();
          await expect(input).toHaveValue('准备保存的合成草稿');
        }
      }
    }
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 会话侧栏控件统一对齐且窄屏大字体不溢出`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openChat(page, theme);
    await page.evaluate(() => (document.documentElement.style.fontSize = '22px'));
    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '流萤', exact: true });
    const create = dialog.getByRole('button', {
      name: '新建对话',
      exact: true,
    });
    const panel = dialog.locator('#agent-sidebar');
    const drawerRadius = await radiusToken(page, 'drawer');
    const noRadius = await radiusToken(page, 'none');
    await expect(panel).toHaveCSS('border-top-right-radius', drawerRadius);
    await expect(panel).toHaveCSS('border-bottom-right-radius', drawerRadius);
    await expect(panel).toHaveCSS('border-top-left-radius', noRadius);
    await expect(panel).toHaveCSS('border-bottom-left-radius', noRadius);
    await expect(panel).toHaveCSS('overflow-x', 'hidden');
    const legacy = dialog.getByRole('button', {
      name: '打开会话：旧版历史记录',
      exact: true,
    });
    const selected = dialog.locator('button[aria-current="page"]');
    await expect
      .poll(() => panel.evaluate((el) => Math.abs(el.getBoundingClientRect().x)))
      .toBeLessThan(0.01);
    const createBox = (await create.boundingBox())!;
    const selectedBox = (await selected.boundingBox())!;
    expect(Math.abs(selectedBox.x - createBox.x)).toBeLessThanOrEqual(1);
    const selectedRowBox = (await selected.locator('..').boundingBox())!;
    expect(selectedRowBox.width).toBeCloseTo(createBox.width, 1);
    await page.screenshot({ path: `build/conversation-sidebar-${theme}.png` });
    await dialog.getByRole('button', { name: '设置与管理' }).click();
    const input = dialog.getByRole('textbox', { name: '重命名当前对话' });
    const save = dialog.getByRole('button', { name: '保存名称' });
    await expect(save).toBeDisabled();
    await input.fill('新的对话名称');
    await expect(save).toBeEnabled();
    await expect
      .poll(() => dialog.evaluate((el) => Math.abs(el.getBoundingClientRect().x)))
      .toBeLessThan(0.01);
    for (const control of [legacy]) {
      const box = (await control.boundingBox())!;
      expect(Math.abs(box.x - createBox.x)).toBeLessThanOrEqual(1);
      const rowBox = (await control.locator('..').boundingBox())!;
      expect(rowBox.width).toBeCloseTo(createBox.width, 1);
      await expect(control).toHaveCSS('border-top-width', '0px');
    }
    const inputBox = (await input.boundingBox())!;
    const saveBox = (await save.boundingBox())!;
    expect(saveBox.x).toBeCloseTo(inputBox.x, 1);
    expect(saveBox.width).toBeCloseTo(inputBox.width, 1);
    expect(saveBox.y).toBeGreaterThanOrEqual(inputBox.y + inputBox.height);
    expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await input.locator('..').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({
      path: `build/conversation-management-${theme}.png`,
    });
    await input.fill('合成长名称用于验证大字体和窄屏管理表单，不保存也不发送请求');
    for (const width of [320, 393]) {
      for (const size of [16, 20]) {
        for (const height of [800, 420]) {
          await page.setViewportSize({ width, height });
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = `${size}px`;
          }, size);
          await input.focus();
          await input.scrollIntoViewIfNeeded();
          await expect(input).toBeInViewport();
          await expect(input).toHaveValue(
            '合成长名称用于验证大字体和窄屏管理表单，不保存也不发送请求',
          );
          await save.scrollIntoViewIfNeeded();
          await expect(save).toBeInViewport();
          await expect(save).toBeEnabled();
          const fieldBox = (await input.boundingBox())!;
          const actionBox = (await save.boundingBox())!;
          expect(actionBox.x).toBeCloseTo(fieldBox.x, 1);
          expect(actionBox.width).toBeCloseTo(fieldBox.width, 1);
          expect(actionBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
          expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page.screenshot({
            path: `build/conversation-management-${theme}-${width}-${height}-${size}.png`,
          });
        }
      }
    }
  });
}

test('搜索仅过滤已加载会话标题，管理入口保持可见', async ({ page }) => {
  await openChat(page);
  await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
  const search = page.getByRole('textbox', { name: '搜索会话标题' });
  await search.fill('不存在的标题');
  await expect(page.getByText('没有匹配的会话标题')).toBeVisible();
  await expect(page.getByRole('button', { name: '设置与管理' })).toBeInViewport();
  await search.fill('体能');
  await expect(page.locator('button[aria-current="page"]')).toBeVisible();
});

test('新对话留白与紧凑输入区在窄屏和深色主题下保持完整', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openChat(page, 'night', false, true);
  await expect(page.getByRole('heading', { name: '今天想聊什么？' })).toBeInViewport();
  await expect(page.getByRole('button', { name: '开始新对话' })).toBeInViewport();
  await expect(page.getByRole('button', { name: '在线执行', exact: true })).toBeInViewport();
  await page.screenshot({ path: 'build/chat-empty-night.png' });
});

test('320×568 空态任务可见，常规状态对辅助技术可读', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openChat(page, 'morning', false, true);

  const prompts = page.getByRole('group', { name: '任务起点', exact: true });
  const status = page.getByRole('region', { name: '当前工作状态', exact: true });
  const input = page.getByRole('textbox', { name: '给流萤的消息' });

  await expect(prompts).toBeInViewport({ ratio: 1 });
  const conversation = page.getByRole('region', { name: '聊天内容', exact: true });
  expect(await conversation.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  await expect(input).toBeInViewport();
  await expect(status).toHaveCSS('clip-path', 'inset(50%)');
  await expect(status.getByText('本机已连接', { exact: true })).toBeAttached();
  await expect(status.getByText('已配置', { exact: true })).toBeAttached();
  await expect(status.getByText('发送前确认', { exact: true })).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'build/chat-empty-320x568.png' });
});

for (const theme of ['morning', 'night']) {
  test(`${theme} 393×800 新对话任务入口统一图标、圆角及短屏布局`, async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 800 });
    await openChat(page, theme, false, true);

    const prompts = page.getByRole('group', { name: '任务起点', exact: true });
    const status = page.getByRole('region', { name: '当前工作状态', exact: true });
    const input = page.getByRole('textbox', { name: '给流萤的消息' });

    await expect(status).toHaveCSS('clip-path', 'inset(50%)');
    const buttons = prompts.getByRole('button');
    const cardRadius = await radiusToken(page, 'row');
    expect(parseFloat(cardRadius)).toBeGreaterThan(0);
    await expect(buttons).toHaveCount(2);
    for (const button of await buttons.all()) {
      await expect(button).toHaveCSS('border-radius', cardRadius);
      await expect(button.locator('svg')).toHaveCount(2);
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }

    const promptBox = (await prompts.boundingBox())!;
    const conversationBox = (await page
      .getByRole('region', { name: '聊天内容', exact: true })
      .boundingBox())!;
    const introBox = (await page
      .getByRole('heading', { name: '今天想聊什么？' })
      .locator('..')
      .boundingBox())!;
    expect(introBox.y - conversationBox.y).toBeGreaterThanOrEqual(16);
    expect(introBox.y - conversationBox.y).toBeGreaterThanOrEqual(44);
    expect(introBox.y - conversationBox.y).toBeLessThanOrEqual(76);
    expect(promptBox.y - introBox.y - introBox.height).toBeLessThanOrEqual(24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/welcome-position-${theme}-393x800.png` });

    await page.setViewportSize({ width: 393, height: 420 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    await expect
      .poll(() => page.locator('.app-shell-agent').evaluate((el) => el.clientHeight))
      .toBe(420);
    await expect(input).toBeInViewport();
    await expect(page.getByRole('button', { name: '在线执行', exact: true })).toBeInViewport();
    await expect(prompts).toBeInViewport({ ratio: 1 });
    const conversation = page.getByRole('region', { name: '聊天内容', exact: true });
    expect(await conversation.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/welcome-position-${theme}-393x420.png` });
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 1440×900 空态使用统一任务组件且侧栏可正常关闭`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChat(page, theme, false, true);

    const shell = page.locator('.app-shell-agent');
    const heading = page.getByRole('heading', { name: '今天想聊什么？' });
    const prompts = page.getByRole('group', { name: '任务起点' });
    const status = page.getByRole('region', { name: '当前工作状态', exact: true });
    const input = page.getByRole('textbox', { name: '给流萤的消息' });

    expect((await shell.boundingBox())!.width).toBeGreaterThanOrEqual(1439);
    const headingBox = (await heading.boundingBox())!;
    const promptBox = (await prompts.boundingBox())!;
    expect(promptBox.width).toBeGreaterThan(360);
    const promptButtons = await prompts.getByRole('button').all();
    const firstPrompt = (await promptButtons[0].boundingBox())!;
    const lastPrompt = (await promptButtons[1].boundingBox())!;
    expect(lastPrompt.x).toBeGreaterThan(firstPrompt.x + firstPrompt.width);
    expect(lastPrompt.y).toBeCloseTo(firstPrompt.y, 0);
    expect((await input.boundingBox())!.width).toBeGreaterThan(700);

    await expect(heading).toBeVisible();
    await expect(prompts).toBeVisible();
    await expect(status).toBeVisible();
    await expect(input).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `build/chat-empty-desktop-${theme}.png` });

    await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
    const drawer = page.locator('#agent-sidebar');
    await expect
      .poll(() => drawer.evaluate((el) => Math.abs(el.getBoundingClientRect().x)))
      .toBeLessThan(0.01);
    await page.getByRole('button', { name: '关闭侧边栏', exact: true }).click();
    await expect
      .poll(() => drawer.evaluate((el) => el.getBoundingClientRect().right))
      .toBeLessThanOrEqual(1);
    const restoredHeadingBox = (await heading.boundingBox())!;
    expect(restoredHeadingBox.width).toBeGreaterThanOrEqual(headingBox.width - 1);
  });
}

test('浅色新对话比例及会话列表截图', async ({ page }) => {
  await openChat(page, 'morning', false, true);
  await expect(page.getByRole('button', { name: '开始新对话' })).toBeEnabled();
  await page.screenshot({ path: 'build/chat-empty-morning.png' });
  await page.getByRole('button', { name: '打开侧边栏', exact: true }).click();
  await expect(page.getByRole('heading', { name: '今天', exact: true })).toBeVisible();
  await expect
    .poll(() =>
      page
        .getByRole('dialog', { name: '流萤', exact: true })
        .evaluate((el) => Math.abs(el.getBoundingClientRect().x)),
    )
    .toBeLessThan(0.01);
  await page.screenshot({ path: 'build/chat-list-morning.png' });
});

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width}px 新建聊天后固定空态、任务入口只起草且键盘不挤走输入框`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await openChat(page, theme);
      const conversation = page.getByRole('region', { name: '聊天内容', exact: true });
      expect(await conversation.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await page.getByRole('button', { name: '开始新对话', exact: true }).click();
      await expect(page.getByRole('article', { name: '在线任务' })).toHaveCount(0);
      await expect(conversation).toHaveAttribute('data-empty', 'true');
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
      const prompts = page.getByRole('group', { name: '任务起点', exact: true });
      const input = page.getByRole('textbox', { name: '给流萤的消息' });
      const composer = input.locator('..');
      const before = (await composer.boundingBox())!;
      const heading = page.getByRole('heading', { name: '今天想聊什么？' });
      const introBox = (await heading.locator('..').boundingBox())!;
      const conversationBox = (await conversation.boundingBox())!;
      await expect(page.getByRole('region', { name: '当前工作状态', exact: true })).toHaveCSS(
        'clip-path',
        'inset(50%)',
      );
      expect(introBox.y - conversationBox.y).toBeGreaterThanOrEqual(44);
      expect(introBox.y - conversationBox.y).toBeLessThanOrEqual(76);
      expect((await prompts.boundingBox())!.y).toBeGreaterThan(introBox.y + introBox.height);
      await conversation.hover();
      await page.mouse.wheel(0, 500);
      await page.mouse.wheel(0, -500);
      expect(await conversation.evaluate((el) => el.scrollTop)).toBe(0);
      expect(await conversation.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(
        true,
      );
      expect((await composer.boundingBox())!.y).toBeCloseTo(before.y, 0);
      await page.screenshot({ path: `build/welcome-position-${theme}-${width}-large.png` });

      for (const button of await prompts.getByRole('button').all()) {
        await button.click();
        await expect(input).toBeFocused();
        expect(await input.inputValue()).not.toBe('');
        await input.fill('');
      }
      await page.setViewportSize({ width, height: 420 });
      await expect(prompts).toBeInViewport({ ratio: 1 });
      await expect(input).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: '在线执行', exact: true })).toBeInViewport({
        ratio: 1,
      });
      expect(await conversation.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(
        true,
      );
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1))
        .toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: `build/welcome-position-${theme}-${width}-short.png` });
      const calls = await page.evaluate(
        () => (window as unknown as { layoutCalls: string[] }).layoutCalls,
      );
      expect(calls.filter((name) => name === 'cloud.newConversation')).toHaveLength(1);
      expect(
        calls.every((name) => ['cloud.list', 'agent.list', 'cloud.newConversation'].includes(name)),
      ).toBe(true);
    });
  }
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 语音授权处理中及结果提示不遮挡输入框`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 420 });
    for (const state of ['recording', 'completed', 'failed']) {
      await page.goto('about:blank');
      await openChat(page, theme, false, true, state);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '20px';
      });
      const input = page.getByRole('textbox', { name: '给流萤的消息' });
      await input.fill('原草稿');
      await page.getByRole('button', { name: '语音输入', exact: true }).click();
      const assertClear = async () => {
        await expect(input).toBeInViewport();
        await expect(page.getByRole('button', { name: '在线执行', exact: true })).toBeInViewport();
        const slot = page.getByTestId('voice-status-slot');
        const a = (await slot.boundingBox())!;
        const b = (await input.boundingBox())!;
        expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);
        expect(
          await input.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el;
          }),
        ).toBe(true);
      };
      const checkSizes = async (stage: 'consent' | 'result') => {
        for (const width of [320, 393]) {
          for (const size of [16, 20]) {
            for (const height of [800, 420]) {
              await page.setViewportSize({ width, height });
              await page.evaluate((size) => {
                document.documentElement.style.fontSize = `${size}px`;
              }, size);
              await assertClear();
              if (stage === 'result' && state === 'recording') {
                const preview = page.getByLabel('实时识别预览');
                await expect(preview).toHaveText('合成中间文字'.repeat(50));
                for (const edge of ['start', 'end'] as const) {
                  const visible = await preview.evaluate((element, edge) => {
                    const slot = element.closest('[data-testid="voice-status-slot"]')!;
                    slot.scrollTop = edge === 'start' ? element.offsetTop : slot.scrollHeight;
                    if (edge === 'start') element.scrollIntoView({ block: 'start' });
                    const node = element.firstChild!;
                    const offset = edge === 'start' ? 0 : node.textContent!.length - 1;
                    const range = document.createRange();
                    range.setStart(node, offset);
                    range.setEnd(node, offset + 1);
                    const rect = range.getBoundingClientRect();
                    const frame = slot.getBoundingClientRect();
                    return {
                      top: rect.top,
                      bottom: rect.bottom,
                      frameTop: frame.top,
                      frameBottom: frame.bottom,
                      left: rect.left,
                      right: rect.right,
                      frameLeft: frame.left,
                      frameRight: frame.right,
                    };
                  }, edge);
                  expect(visible.top).toBeGreaterThanOrEqual(visible.frameTop);
                  expect(visible.bottom).toBeLessThanOrEqual(visible.frameBottom);
                  expect(visible.left).toBeGreaterThanOrEqual(visible.frameLeft);
                  expect(visible.right).toBeLessThanOrEqual(visible.frameRight);
                }
              }
              const action = page.getByRole('button', {
                name:
                  stage === 'consent'
                    ? '同意本次录音并识别'
                    : state === 'recording'
                      ? '取消语音输入'
                      : '关闭语音提示',
                exact: true,
              });
              await action.scrollIntoViewIfNeeded();
              await expect(action).toBeInViewport();
              await expect(action).toHaveCSS('min-height', '44px');
              await page.evaluate(() =>
                document.documentElement.style.setProperty('--button-compact-min-height', '48px'),
              );
              await expect(action).toHaveCSS('min-height', '48px');
              await page.evaluate(() =>
                document.documentElement.style.removeProperty('--button-compact-min-height'),
              );
              await expect(action).toHaveCSS('min-height', '44px');
              const bounds = (await action.boundingBox())!;
              expect(
                await action.evaluate(
                  (element, point) => element.contains(document.elementFromPoint(point.x, point.y)),
                  { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
                ),
              ).toBe(true);
              expect(
                await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
              ).toBe(true);
              if (width === 320 && size === 20 && height === 420)
                await page.screenshot({
                  path: `build/voice-matrix-${theme}-${state}-${stage}.png`,
                });
            }
          }
        }
      };
      await assertClear();
      await checkSizes('consent');
      await expect(page.getByRole('button', { name: '取消当前语音输入' })).toBeInViewport();
      expect(
        await page
          .getByTestId('voice-status-slot')
          .evaluate(
            (el) => el.parentElement === document.getElementById('agent-draft')?.parentElement,
          ),
      ).toBe(true);
      await page.getByRole('button', { name: '同意本次录音并识别' }).click();
      if (state === 'recording') await expect(page.getByLabel('实时识别预览')).toBeVisible();
      else await expect(page.getByRole('button', { name: '关闭语音提示' })).toBeVisible();
      await assertClear();
      await checkSizes('result');
      await page.screenshot({ path: `build/voice-${theme}-${state}.png` });
      if (state === 'recording') await page.getByRole('button', { name: '取消语音输入' }).click();
      await page.getByRole('button', { name: '关闭语音提示' }).click();
      await expect(input).toBeEnabled();
      await expect(input).toHaveValue(state === 'completed' ? '原草稿\n合成识别文字' : '原草稿');
      await input.fill('仍可继续打字');
    }
  });
}

test('语音确认跨轮询仍可见，常驻取消后立即恢复打字且不会录音', async ({ page }) => {
  await openChat(page, 'morning', false, true);
  const input = page.getByRole('textbox', { name: '给流萤的消息' });
  await page.getByRole('button', { name: '语音输入', exact: true }).click();
  await page.waitForTimeout(2500);
  await expect(page.getByRole('button', { name: '同意本次录音并识别' })).toBeInViewport();
  await page.getByRole('button', { name: '取消当前语音输入' }).click();
  await expect(input).toBeEnabled();
  await input.fill('取消后可打字，不发送');
  await expect(input).toHaveValue('取消后可打字，不发送');
  await expect(page.getByRole('button', { name: '语音输入', exact: true })).toBeVisible();
  await page.screenshot({ path: 'build/voice-cancel-recovered.png' });
});

test('语音面板高度来源异常时仍可滚动访问授权操作', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 420 });
  await openChat(page, 'night', false, true);
  await page.getByRole('button', { name: '语音输入', exact: true }).click();
  const slot = page.getByTestId('voice-status-slot');
  await slot.evaluate((el) => {
    el.style.setProperty('--chat-viewport-height', '0px');
  });
  expect((await slot.boundingBox())!.height).toBeGreaterThanOrEqual(79);
  const consent = page.getByRole('button', { name: '同意本次录音并识别' });
  await consent.scrollIntoViewIfNeeded();
  await expect(consent).toBeInViewport();
  await page.screenshot({ path: 'build/voice-height-fallback.png' });
  await page.getByRole('button', { name: '取消当前语音输入' }).click();
  await expect(page.getByRole('textbox', { name: '给流萤的消息' })).toBeEnabled();
});

for (const theme of ['morning', 'night']) {
  test(`${theme} 无知识来源时隐藏查看依据并保留回答操作`, async ({ page }, testInfo) => {
    await openChat(page, theme, false, false, 'failed', false, 'no-sources');
    await expect(page.getByTestId('message-assistant-bubble').last()).toBeVisible();
    await expect(page.getByText(/查看依据/)).toHaveCount(0);
    await expect(page.getByRole('group', { name: '回答操作' }).last()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('empty-sources.png') });
  });
  test(`${theme} 回复卡片内的依据可展开并收起`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openChat(page, theme, false, false, 'failed', false, 'sources');
    await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
    const input = page.getByRole('textbox', { name: '给流萤的消息' });
    await expect(input).toHaveAttribute('placeholder', '继续聊…');
    expect(
      await input.evaluate((element) => element.scrollHeight <= element.clientHeight + 1),
    ).toBe(true);
    const card = page.getByTestId('message-assistant-bubble');
    const entry = card.getByText('查看依据（1）', { exact: true });
    await expect(entry).toBeVisible();
    await entry.click();
    const sources = card.getByRole('region', { name: '知识来源' });
    await expect(sources).toContainText('合成训练资料');
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('answer-sources.png') });
    await entry.click();
    await expect(sources).toBeHidden();
  });
}

for (const theme of ['morning', 'night']) {
  test(`${theme} 冷启动显示对话骨架并禁用输入直到回包`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openChat(page, theme, false, false, 'failed', false, 'delayed');
    await page.evaluate(() => (document.documentElement.style.fontSize = '20px'));
    const conversation = page.getByRole('region', { name: '聊天内容', exact: true });
    const input = page.getByRole('textbox', { name: '给流萤的消息' });
    await expect(conversation).toHaveAttribute('aria-busy', 'true');
    await expect(input).toBeDisabled();
    await expect(page.getByRole('heading', { name: '今天想聊什么？' })).toHaveCount(0);
    const skeletonLines = page.getByRole('status').locator('p:has(br)');
    const beforeLines = (await skeletonLines.boundingBox())!;
    const beforeInput = (await input.boundingBox())!;
    const beforeConversation = (await conversation.boundingBox())!;
    await page.screenshot({ path: testInfo.outputPath('chat-skeleton.png') });
    await page.evaluate(() => window.dispatchEvent(new Event('test-conversation-loaded')));
    await expect(page.getByRole('article', { name: '在线任务' })).toHaveCount(1);
    await expect(conversation).not.toHaveAttribute('aria-busy', 'true');
    await expect(input).toBeEnabled();
    await expect(input).toBeInViewport();
    const afterInput = (await input.boundingBox())!;
    const afterConversation = (await conversation.boundingBox())!;
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      expect(afterInput[key], `输入框 ${key}`).toBeCloseTo(beforeInput[key], 0);
      expect(afterConversation[key], `对话区域 ${key}`).toBeCloseTo(beforeConversation[key], 0);
    }
    const answer = page.getByTestId('message-assistant-bubble').locator('p').first();
    const afterLines = (await answer.boundingBox())!;
    expect(afterLines.height).toBeCloseTo(beforeLines.height, 0);
    await page.screenshot({ path: testInfo.outputPath('chat-loaded.png') });
  });
}

for (const theme of ['morning', 'night']) {
  for (const width of [320, 393]) {
    test(`${theme} ${width}px 首页居中标题通往跑步，顶栏和输入区互不遮挡`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openChat(page, theme, false, true);
      if (width === 320) {
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '20px';
        });
      }
      const title = page.getByRole('link', { name: '流萤，切换到跑步' });
      const fresh = page.getByRole('button', { name: '开始新对话' });
      const box = (await title.boundingBox())!;
      const action = (await fresh.boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(2);
      expect(box.x + box.width).toBeLessThanOrEqual(action.x);
      await expect(page.getByPlaceholder('给流萤发消息')).toBeInViewport();
      await expect(page.getByRole('button', { name: '在线执行' })).toBeDisabled();
      await page.screenshot({ path: `build/chat-home-reference-${theme}-${width}.png` });
      await title.click();
      await expect(page).toHaveURL(/#\/run$/);
    });
  }
}
