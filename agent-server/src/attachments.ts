import { readBody } from './agent-http.ts';

// 仅允许部署时绑定的私有适配服务。客户端不得指定地址、模型或密钥。
export type AttachmentProvider = { fetch(request: Request): Promise<Response> };
export class AttachmentFailure extends Error {
  readonly stage: 'upload' | 'completion' | 'decode';
  readonly status: number | undefined;
  constructor(stage: AttachmentFailure['stage'], status?: number) {
    super(stage);
    this.stage = stage;
    this.status = status;
  }
}
export async function attachment(request: Request, provider?: AttachmentProvider): Promise<Response> {
  const reply = (status: number, data: object) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
  if (!provider) {
    console.warn({ event: 'attachment_failed', stage: 'configuration' });
    return reply(503, { error: 'unavailable' });
  }
  if (request.method !== 'POST' || !request.headers.get('content-type')?.startsWith('application/json'))
    return reply(400, { error: 'invalid_request' });
  const bytes = await readBody(request, 5600000);
  let body;
  try {
    const { extension, question, content, approved } = JSON.parse(new TextDecoder().decode(bytes));
    if (approved !== true || typeof extension !== 'string' || typeof question !== 'string' ||
        !question.trim() || question.length > 2000 || typeof content !== 'string') throw Error();
    const raw = atob(content);
    if (!raw.length || raw.length > 4194304 || btoa(raw) !== content) throw Error();
    const ok = () => {
      switch (extension) {
        case 'pdf': return raw.startsWith('%PDF-');
        case 'docx': return raw.startsWith('PK\x03\x04') && raw.includes('word/document.xml');
        case 'jpg': case 'jpeg': return raw.startsWith('\xff\xd8\xff');
        case 'png': return raw.startsWith('\x89PNG\r\n\x1a\n');
        case 'webp': return raw.startsWith('RIFF') && raw.slice(8, 12) === 'WEBP';
        case 'md': case 'markdown': case 'txt':
          new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(raw, c => c.charCodeAt(0)));
          return !raw.includes('\0');
        default: return false;
      }
    };
    if (!ok()) throw Error();
    body = JSON.stringify({ extension, question, content });
  } catch {
    console.warn({ event: 'attachment_failed', stage: 'validation' });
    return reply(400, { error: 'invalid_request' });
  }
  const signal = AbortSignal.timeout(30000);
  try {
    const response = await provider.fetch(new Request('https://attachment.internal/v1/read', {
      method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body, signal,
    }));
    if (!response.ok) throw Error();
    const { answer } = await response.json() as { answer: unknown };
    if (typeof answer !== 'string' || !answer.trim() || answer.length > 5000) throw Error();
    return reply(200, { answer });
  } catch (error) {
    const failure = error instanceof AttachmentFailure ? error : undefined;
    console.warn({ event: 'attachment_failed', stage: failure?.stage ?? 'adapter',
      status: failure?.status, timeout: signal.aborted });
    return reply(503, { error: 'unavailable' });
  }
}
