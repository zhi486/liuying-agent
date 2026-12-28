import { ArrowLeft, CaretRight, Eye, FileText } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { sendNativeCommand } from '../../bridge/bridgeStore';
import { memoryHistorySchema, type MemoryRecord, type MemoryRevision } from '../../bridge/memories';
import type { z } from 'zod';
import styles from './MemoriesPage.module.css';

const labels = { manual: '手动编辑', agent: '流萤记住', restored: '恢复版本', legacy: '旧版记录' };
export function MemoryHistory({
  memory,
  ready,
  busy,
  onRestore,
  onClose,
}: {
  memory: MemoryRecord;
  ready: boolean;
  busy: boolean;
  onRestore: (revision: MemoryRevision) => void;
  onClose: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState<z.infer<typeof memoryHistorySchema> | null>(null);
  const [error, setError] = useState('');
  const epoch = useRef(0);
  useEffect(() => {
    const request = ++epoch.current;
    setPage(null);
    setError('');
    if (ready)
      void sendNativeCommand('memory.history', { memoryId: memory.id, offset, limit: 10 })
        .then((result) => {
          if (request !== epoch.current) return;
          if (result.status !== 'accepted') throw new Error();
          const next = memoryHistorySchema.parse(result.data);
          if (
            next.memoryId !== memory.id ||
            next.currentVersion !== memory.version ||
            next.offset !== offset ||
            next.limit !== 10
          )
            throw new Error();
          setPage(next);
        })
        .catch(() => {
          if (request === epoch.current)
            setError('版本历史未确认。可重试；若记忆已变化，请关闭历史并刷新记忆。');
        });
    return () => {
      epoch.current = request + 1;
    };
  }, [ready, memory.id, memory.version, offset, revision]);
  const disabled = !ready || busy || !page;
  return (
    <section className={styles.history} aria-label="记忆版本历史">
      <div className={styles.historyNav}>
        <button type="button" disabled={busy} onClick={onClose} aria-label="返回记忆管理">
          <ArrowLeft size={20} aria-hidden="true" />
        </button>
        <strong>流萤</strong>
      </div>
      <header>
        <h1>记忆历史版本</h1>
        <p className={styles.muted}>查看这条记忆的修改历史与来源</p>
      </header>
      <div className={styles.historySummary}>
        <span className={styles.historyGlyph}>
          <FileText size={24} aria-hidden="true" />
        </span>
        <div className={styles.recordSummaryCopy}>
          <strong>{memory.content}</strong>
          <small>
            {page && <>共 {page.totalItems} 个版本 · </>}
            最近修改{' '}
            <time dateTime={new Date(memory.updatedAtMillis).toISOString()}>
              {new Date(memory.updatedAtMillis).toLocaleString('zh-CN')}
            </time>
          </small>
        </div>
      </div>
      {!ready ? (
        <p role="status">连接断开，重连后重新读取历史。</p>
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <button type="button" disabled={busy} onClick={() => setRevision((value) => value + 1)}>
            重试读取历史
          </button>
        </>
      ) : !page ? (
        <p role="status">正在读取版本历史…</p>
      ) : (
        <>
          {page.totalItems === 0 && <p>没有可用的历史版本。</p>}
          <ol className={styles.revisions}>
            {page.items.map((item) => (
              <li key={item.version} data-current={item.version === memory.version || undefined}>
                <details>
                  <summary aria-label={`查看版本 ${item.version}`}>
                    <span className={styles.revisionCopy}>
                      <span className={styles.revisionTitle}>
                        <strong>v{item.version}</strong>
                        {item.version === memory.version && <span>当前版本</span>}
                      </span>
                      <small>
                        <time dateTime={new Date(item.changedAtMillis).toISOString()}>
                          {new Date(item.changedAtMillis).toLocaleString('zh-CN')}
                        </time>
                        {' · '}
                        {labels[item.changeSource]}
                      </small>
                      <span className={styles.revisionExcerpt}>{item.content}</span>
                    </span>
                    <span className={styles.revisionAction}>
                      查看 <CaretRight size={16} aria-hidden="true" />
                    </span>
                  </summary>
                  <div className={styles.revisionDetail}>
                    <p className={styles.content}>{item.content}</p>
                    {item.version < memory.version && (
                      <button type="button" disabled={disabled} onClick={() => onRestore(item)}>
                        恢复版本 {item.version}
                      </button>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ol>
          {(offset > 0 || page.totalItems > 10) && (
            <div className={styles.controls}>
              <button
                type="button"
                disabled={disabled || offset === 0}
                onClick={() => setOffset((value) => Math.max(0, value - 10))}
              >
                历史上一页
              </button>
              <small>第 {Math.floor(offset / 10) + 1} 页</small>
              <button
                type="button"
                disabled={disabled || offset + 10 >= page.totalItems}
                onClick={() => setOffset((value) => value + 10)}
              >
                历史下一页
              </button>
            </div>
          )}
        </>
      )}
      <details className={styles.currentVersion}>
        <summary>
          <Eye size={21} aria-hidden="true" /> <span>查看当前版本（v{memory.version}）</span>
        </summary>
        <div>
          <h3>当前记忆 · 只读</h3>
          <p className={styles.content}>{memory.content}</p>
          <time className={styles.muted} dateTime={new Date(memory.updatedAtMillis).toISOString()}>
            {new Date(memory.updatedAtMillis).toLocaleString('zh-CN')}
          </time>
        </div>
      </details>
    </section>
  );
}
