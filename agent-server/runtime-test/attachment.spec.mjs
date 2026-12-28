import { expect, test, vi } from 'vitest';
import { attachment } from '../src/attachments.ts';
import { deepseekAttachments } from '../src/deepseek-attachments.ts';

const content = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL4sAAAAASUVORK5CYII=';
function imageRequest() {
  return new Request('https://fixture.invalid/v1/agent/attachments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ approved: true, extension: 'png', content, question: '描述图片' }),
  });
}

test('在 Workers 中构造内外两层附件请求并原样传递图片', async () => {
  const send = vi.fn(async (url, init) => {
    const request = new Request(url, init);
    expect(request.redirect).toBe('manual');
    expect((await request.json()).messages[1].content[0].image_url.url).toBe('data:image/png;base64,' + content);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '合成回答' } }] });
  });
  const result = await attachment(imageRequest(), deepseekAttachments('fixture', send));
  expect(await result.json()).toEqual({ answer: '合成回答' });
  expect(send).toHaveBeenCalledTimes(1);
});

test('重定向仅记录阶段和状态码，不重发、不输出原件或凭据', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const send = vi.fn(async () => Response.redirect('https://other.invalid/', 307));
    const result = await attachment(imageRequest(), deepseekAttachments('fixture', send));
    expect(result.status).toBe(503);
    expect(send).toHaveBeenCalledTimes(1);
    expect(log.mock.calls).toEqual([[{ event: 'attachment_failed', stage: 'completion', status: 307, timeout: false }]]);
  } finally { log.mockRestore(); }
});
