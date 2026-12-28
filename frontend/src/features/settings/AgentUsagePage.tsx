import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { Link } from 'react-router-dom';
import { ArrowClockwise, CaretDown } from '@phosphor-icons/react';
import { sendNativeCommand, useBridgeStore } from '../../bridge/bridgeStore';
import { cloudListingSchema, type CloudListing } from '../../bridge/cloudAgent';
import styles from './AgentUsagePage.module.css';

const summaryEstimatesSchema = z
  .object({
    commandId: z.uuid(),
    estimatedMicros: z.number().int().nonnegative().nullable(),
    known: z.number().int().nonnegative().max(10),
    checked: z.number().int().nonnegative().max(10),
  })
  .strict()
  .refine((value) => value.known <= value.checked);

type Cost = CloudListing['items'][number]['cost'];
const money = (cost: Cost | null | undefined) =>
  cost?.estimatedMicros == null ? '待确认' : `$${(cost.estimatedMicros / 1_000_000).toFixed(6)}`;

function UsageRecord({
  title,
  cost,
  tokens,
  date,
}: {
  title: string;
  cost?: Cost | null;
  tokens: boolean;
  date?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <li>
      <button
        type="button"
        className={styles.row}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className={styles.copy}>
          <strong>{title}</strong>
          <small>{date ?? (cost?.usageComplete ? '用量已确认' : '用量不完整，不代表零费用')}</small>
        </span>
        <span className={styles.value}>
          {tokens
            ? cost
              ? (cost.inputTokens + cost.outputTokens).toLocaleString('en-US')
              : '待确认'
            : money(cost)}
          <small>{tokens ? '已知 token' : 'USD'}</small>
        </span>
        <CaretDown size={14} aria-hidden="true" />
      </button>
      {expanded && (
        <div className={styles.detail}>
          <p className={styles.fullTitle}>{title}</p>
          <UsageCost cost={cost ?? null} />
        </div>
      )}
    </li>
  );
}

function UsageCost({ cost }: { cost: CloudListing['items'][number]['cost'] | null }) {
  return (
    <>
      <p className={styles.amount}>
        {!cost || cost.estimatedMicros === null
          ? '待确认'
          : `$${(cost.estimatedMicros / 1_000_000).toFixed(6)} USD`}
      </p>
      {cost ? (
        <>
          <p>
            已确认用量：输入 {cost.inputTokens} / 输出 {cost.outputTokens} token
          </p>
          {!cost.usageComplete && <p>部分用量待确认，不代表零费用。</p>}
          {cost.rateStatus === 'stale' && <p>沿用上次核验费率，可能已过时。</p>}
          {cost.rateStatus === 'reference' && <p>使用内置参考费率，不是实时价格。</p>}
        </>
      ) : (
        <p>尚无可用费用回执，不代表零费用。</p>
      )}
    </>
  );
}

export function AgentUsagePage() {
  const status = useBridgeStore((state) => state.status);
  const [listing, setListing] = useState<CloudListing | null>(null);
  const [error, setError] = useState(false);
  const [summaryEstimate, setSummaryEstimate] = useState<z.infer<
    typeof summaryEstimatesSchema
  > | null>(null);
  const summaryEpoch = useRef(0);
  const summaryLock = useRef(false);
  const [summaryBusy, setSummaryBusy] = useState(false);
  const [summaryError, setSummaryError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<'cost' | 'tokens'>('cost');
  useEffect(() => {
    let active = true;
    summaryEpoch.current++;
    summaryLock.current = false;
    setSummaryBusy(false);
    setListing(null);
    setSummaryEstimate(null);
    setSummaryError(false);
    setError(false);
    if (status === 'ready') {
      // 只读取本机已保存的回执，不恢复任务、不调用模型、不查询供应商。
      void sendNativeCommand('cloud.list', {})
        .then((result) => {
          if (!active) return;
          const parsed = result.status === 'accepted' && cloudListingSchema.safeParse(result.data);
          if (parsed && parsed.success) setListing(parsed.data);
          else setError(true);
        })
        .catch(() => {
          if (active) setError(true);
        });
    }
    return () => {
      active = false;
      summaryEpoch.current++;
    };
  }, [status, revision]);
  async function readSummaryEstimate() {
    if (summaryLock.current) return;
    summaryLock.current = true;
    const epoch = summaryEpoch.current;
    setSummaryBusy(true);
    setSummaryError(false);
    setSummaryEstimate(null);
    try {
      const result = await sendNativeCommand('cloud.summaryEstimates', {});
      if (epoch !== summaryEpoch.current) return;
      if (result.status !== 'accepted') throw new Error();
      setSummaryEstimate(summaryEstimatesSchema.parse(result.data));
    } catch {
      if (epoch === summaryEpoch.current) setSummaryError(true);
    } finally {
      if (epoch === summaryEpoch.current) {
        summaryLock.current = false;
        setSummaryBusy(false);
      }
    }
  }
  const title = listing?.conversations?.find((item) => item.id === listing.conversationId)?.title;
  const items = listing?.items.filter(
    (item) =>
      !item.attachmentName &&
      item.pendingControl !== 'withdraw' &&
      item.resultState !== 'withdrawn' &&
      item.confirmedControl !== 'withdraw',
  );
  const known = items?.filter((item) => item.cost?.estimatedMicros != null) ?? [];
  const subtotal = known.reduce((sum, item) => sum + item.cost!.estimatedMicros!, 0);
  return (
    <section className={`standard-page ${styles.page}`}>
      <p className={styles.notice}>
        当前会话最近 10 条本机记录。仅供估算，不是账单或余额。{' '}
        <Link className="notices-link" to="/settings/notices" state={{ from: '/settings/usage' }}>
          用户须知
        </Link>
      </p>
      {status !== 'ready' ? (
        <p role="status">请在手机连接就绪后查看本机用量。</p>
      ) : error ? (
        <div role="alert">
          <p>暂时无法读取本机用量，没有重新发送问题。</p>
          <button
            className={`secondary-button ${styles.retry}`}
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            重新读取
          </button>
        </div>
      ) : !listing ? (
        <p role="status">正在读取本机用量…</p>
      ) : (
        <>
          <section className={styles.overview} aria-label="当前会话已知费用小计">
            <span>当前会话 · 已知估算小计 · USD</span>
            <strong>
              {known.length ? `$${(subtotal / 1_000_000).toFixed(6)}` : '暂无已知估算'}
            </strong>
            <small>
              {known.length} 笔有估算 · {(items?.length ?? 0) - known.length} 笔待确认
            </small>
          </section>
          <div className={styles.listHeading}>
            <h2>
              {title ??
                (listing.conversationId === null && listing.items.length
                  ? '旧版历史记录'
                  : '当前会话')}
            </h2>
            <button
              className={styles.refresh}
              type="button"
              aria-label="刷新本机用量"
              title="刷新本机用量"
              onClick={() => setRevision((value) => value + 1)}
            >
              <ArrowClockwise size={20} aria-hidden="true" />
            </button>
          </div>
          <div className={styles.tabs} role="group" aria-label="回执视图">
            <button type="button" aria-pressed={tab === 'cost'} onClick={() => setTab('cost')}>
              估算费用
            </button>
            <button type="button" aria-pressed={tab === 'tokens'} onClick={() => setTab('tokens')}>
              Token 用量
            </button>
          </div>
          {!listing.configured ? (
            <p>请先在侧栏配置在线 Agent。</p>
          ) : !items?.length ? (
            <p>{listing.summaryUsage ? '暂无可展示的聊天用量。' : '暂无可展示的用量记录。'}</p>
          ) : (
            <ul className={styles.usageList}>
              {items.map((item) => (
                <UsageRecord
                  key={item.requestId}
                  title={item.prompt}
                  cost={item.cost}
                  tokens={tab === 'tokens'}
                />
              ))}
            </ul>
          )}
          {listing.summaryUsage && (
            <section aria-label="历史摘要用量">
              <h2>历史摘要用量</h2>
              <p>当前设备累计 {listing.summaryUsage.requests} 次摘要请求。</p>
              <p>
                已确认输入 {listing.summaryUsage.inputTokens}、输出{' '}
                {listing.summaryUsage.outputTokens} token。
              </p>
              {listing.summaryUsage.pending > 0 && (
                <p>{listing.summaryUsage.pending} 次用量待确认。</p>
              )}
              {tab === 'cost' && (
                <>
                  {summaryEstimate?.estimatedMicros != null ? (
                    <p>
                      最近 {summaryEstimate.checked} 条中，{summaryEstimate.known} 条估算合计 $
                      {(summaryEstimate.estimatedMicros / 1_000_000).toFixed(6)} USD。
                    </p>
                  ) : (
                    <p>暂无可展示的摘要费用估算。</p>
                  )}
                  {summaryError && <p role="status">暂时无法读取云端摘要费用。</p>}
                  <button
                    className="secondary-button"
                    disabled={summaryBusy}
                    type="button"
                    onClick={() => void readSummaryEstimate()}
                  >
                    {summaryBusy ? '正在读取摘要费用…' : '读取云端摘要费用'}
                  </button>
                </>
              )}
            </section>
          )}
          {!!listing.retainedUsage?.length && (
            <section aria-label="删除后保留的必要用量">
              <h2>删除后保留的必要用量</h2>
              <ul className={styles.usageList}>
                {listing.retainedUsage.map((item) => (
                  <UsageRecord
                    key={item.requestId}
                    title="已删除对话的用量"
                    date={new Date(item.atMillis).toLocaleString('zh-CN')}
                    cost={item.cost}
                    tokens={tab === 'tokens'}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </section>
  );
}
