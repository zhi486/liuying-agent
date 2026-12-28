import { ActionDialog } from '../../design-system/ActionDialog';
import { useState, useRef, useEffect } from 'react';
import { Paperclip, FileText, ImageSquare, X } from '@phosphor-icons/react';
import { z } from 'zod';
import { sendNativeCommand } from '../../bridge/bridgeStore';
import styles from './AgentPage.module.css';
import css from './AttachmentPicker.module.css';

const metadata = z.object({
  token: z.uuidv4(),
  filename: z.string(),
  size: z.number(),
  origin: z.string(),
});
function discard(token: string) {
  void sendNativeCommand('attachment.discard', { token }).catch(() => undefined);
}

export function useAttachment(
  conversationId: string | undefined | null,
  close: () => void,
  saved: () => void,
) {
  const [file, setFile] = useState<z.infer<typeof metadata>>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const current = useRef('');
  const generation = useRef(0);
  useEffect(() => {
    setFile(undefined);
    setNotice('');
    if (dialog.current?.open) dialog.current.close();
    const id = generation.current;
    return () => {
      generation.current = id + 1;
      if (current.current) discard(current.current);
      current.current = '';
    };
  }, [conversationId]);
  function remove() {
    if (current.current) discard(current.current);
    current.current = '';
    setFile(undefined);
  }
  async function pick() {
    const id = generation.current;
    setBusy(true);
    try {
      const result = await sendNativeCommand('attachment.pick', {});
      if (result.status === 'rejected') throw new Error(result.error.message);
      const selected = metadata.safeParse(result.data);
      if (!selected.success) return;
      if (id !== generation.current) {
        discard(selected.data.token);
        return;
      }
      current.current = selected.data.token;
      setFile(selected.data);
      close();
    } catch {
      if (id === generation.current) {
        close();
        setNotice(
          '无法读取文件。请选择 4 MiB 以内的 PDF、DOCX、Markdown、TXT 或 JPG、PNG、WebP 图片。',
        );
        dialog.current?.showModal();
      }
    } finally {
      setBusy(false);
    }
  }
  async function ask(question: string) {
    if (!file || !file.origin || busy || !question.trim()) return;
    const id = generation.current;
    setBusy(true);
    try {
      const result = await sendNativeCommand('attachment.ask', {
        token: file.token,
        question: question.trim(),
        approved: true,
      });
      if (id !== generation.current) return;
      if (result.status === 'rejected') setNotice(result.error.message);
      else {
        z.object({ answer: z.string().min(1) }).parse(result.data);
        dialog.current?.close();
        saved();
      }
    } catch {
      if (id === generation.current) setNotice('未收到处理结果，原件可能已发送。');
    } finally {
      if (id === generation.current) {
        current.current = '';
        setFile(undefined);
      }
      setBusy(false);
    }
  }
  const card = file && (
    <div data-file="" className={[styles.composerContextChip, css.card].join(' ')}>
      <div className={css.preview}>
        {/\.(png|webp|jpe?g)$/i.test(file.filename) ? (
          <ImageSquare size={27} />
        ) : (
          <FileText size={27} />
        )}
      </div>
      <div className={css.caption}>
        <bdi title={file.filename}>{file.filename}</bdi>
        <small>
          {file.filename.split('.').pop()?.toUpperCase()} ·{' '}
          {file.size < 1024
            ? file.size + ' B'
            : file.size < 1048576
              ? (file.size / 1024).toFixed(1) + ' KB'
              : (file.size / 1048576).toFixed(2) + ' MB'}
        </small>
      </div>
      <button type="button" aria-label="移除附件" disabled={busy} onClick={remove}>
        <X size={15} />
      </button>
    </div>
  );
  return {
    file,
    busy,
    card,
    confirm: () => {
      setNotice('');
      dialog.current?.showModal();
    },
    entry: (disabled: boolean) => (
      <button
        type="button"
        className={css.entry}
        aria-label="文件与图片"
        title="文件与图片"
        disabled={disabled || busy || !!file}
        onClick={pick}
      >
        <Paperclip size={21} aria-hidden="true" />
      </button>
    ),
    prompt: (question: string) => (
      <ActionDialog
        ref={dialog}
        title="附件处理"
        busy={busy}
        actions={
          <>
            {!notice && file && (
              <button type="button" disabled={busy || !file.origin} onClick={() => ask(question)}>
                {busy ? '处理中…' : '上传原件并提问'}
              </button>
            )}
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              {notice ? '关闭' : '取消'}
            </button>
          </>
        }
      >
        {notice ? (
          <div role="status">{notice}</div>
        ) : (
          file && (
            <>
              <strong>{file.filename}</strong>
              <p>
                {file.size.toLocaleString()} 字节 ·{' '}
                {file.origin
                  ? '仅将原件和当前问题发送至 ' +
                    file.origin +
                    ' 及其文件处理服务。本机会话保存文件名、问题和回答，不保存原件。'
                  : '请先配置在线 Agent。'}
              </p>
            </>
          )
        )}
      </ActionDialog>
    ),
  };
}
