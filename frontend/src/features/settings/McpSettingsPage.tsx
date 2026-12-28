import documentationIcon from './plugin-documentation.svg';
import { MagnifyingGlass, PlusCircle, PlugsConnected } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { sendNativeCommand, useBridgeStore } from '../../bridge/bridgeStore';
import {
  mcpDetailSchema,
  mcpEndpointSchema,
  mcpListSchema,
  mcpRemovedSchema,
  mcpStatusSchema,
} from '../../bridge/mcp';
import type { McpCommandBodies, McpDetail, McpListing, McpStatus } from '../../bridge/mcp';
import type { CommandBodyMap } from '../../bridge/contract';
import styles from './AgentSettings.module.css';
import { SkillManager } from '../skills/SkillManager';
import mcpStyles from './McpSettingsPage.module.css';
import { ChoiceInput } from '../../design-system/ChoiceInput';
import { getAutoMcpSelection, setAutoMcpSelection } from './autoMcpSelection';

const cloudflareDocsHost = 'docs.mcp.cloudflare.com';
function pluginName(endpoint: string) {
  const host = new URL(endpoint).hostname;
  return host === cloudflareDocsHost ? 'Cloudflare 文档' : host;
}

const operationNames = {
  unknown: '尚未确认收到',
  running: '上次确认仍在进行',
  completed: '目录已保存',
  unconfirmed: '发现未完成',
};
export function McpSettingsPage() {
  const bridge = useBridgeStore((state) => state.status);
  const [automatic, setAutomatic] = useState(getAutoMcpSelection);
  const [local, setLocal] = useState<McpStatus | null>(null);
  const [listing, setListing] = useState<McpListing | null>(null);
  const [detail, setDetail] = useState<McpDetail | null>(null);
  const [query, setQuery] = useState('');
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const addService = useRef<HTMLDetailsElement>(null);
  const permissionsHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (permissionsOpen) permissionsHeading.current?.focus();
  }, [permissionsOpen]);
  const [endpoint, setEndpoint] = useState('');
  const [editedEndpoint, setEditedEndpoint] = useState('');
  const [endpointAgreed, setEndpointAgreed] = useState(false);
  const [removeAgreed, setRemoveAgreed] = useState(false);
  const [listRemovalAgreed, setListRemovalAgreed] = useState<string | null>(null);
  const [selection, setSelection] = useState<Record<string, 'off' | 'read' | 'confirm'>>({});
  const [discoveryAgreed, setDiscoveryAgreed] = useState(false);
  const [approvalAgreed, setApprovalAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const epoch = useRef(0);
  const locked = useRef(false);
  useEffect(() => {
    const current = ++epoch.current;
    setLocal(null);
    setListing(null);
    setDetail(null);
    setPermissionsOpen(false);
    setSelection({});
    setDiscoveryAgreed(false);
    setApprovalAgreed(false);
    setEditedEndpoint('');
    setEndpointAgreed(false);
    setRemoveAgreed(false);
    setListRemovalAgreed(null);
    setError('');
    setNotice('');
    setBusy(false);
    locked.current = false;
    if (bridge === 'ready') {
      void (async () => {
        const response = await sendNativeCommand('mcp.status', {});
        if (current !== epoch.current) return;
        if (response.status !== 'accepted') throw new Error();
        const status = mcpStatusSchema.parse(response.data);
        setLocal(status);
        if (!status.identityToken) return;
        const result = await sendNativeCommand('mcp.list', {
          identityToken: status.identityToken,
          after: null,
        });
        if (current !== epoch.current) return;
        if (result.status !== 'accepted') throw new Error();
        const list = mcpListSchema.parse(result.data);
        if (list.identityToken !== status.identityToken) throw new Error();
        setListing(list);
      })().catch(() => {
        if (current === epoch.current)
          setError('无法读取插件配置。云端可能尚未支持此入口，请稍后重新读取；不会自动重试。');
      });
    }
    return () => {
      epoch.current = current + 1;
    };
  }, [bridge, revision]);

  async function perform<N extends keyof McpCommandBodies>(
    name: N,
    body: CommandBodyMap[N],
    apply: (value: unknown) => void,
  ) {
    if (bridge !== 'ready' || locked.current || !local?.identityToken) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    const current = epoch.current;
    try {
      const result = await sendNativeCommand(name, body);
      if (current !== epoch.current) return;
      if (result.status !== 'accepted') throw new Error();
      const data = result.data as { identityToken?: unknown } | undefined;
      if (data?.identityToken !== local.identityToken) throw new Error();
      apply(data);
    } catch {
      if (current === epoch.current) {
        // 详情目录可能损坏，保留上次读取的服务元数据供明确移除；原生仍重读版本。
        if (name !== 'mcp.detail') setListing(null);
        setDetail(null);
        setPermissionsOpen(false);
        setListRemovalAgreed(null);
        setDiscoveryAgreed(false);
        setApprovalAgreed(false);
        setError(
          '操作结果未确认。请重新读取配置，发现请求请先查询原记录；若已开始修改地址或移除，手机私密配置可能已撤销。不会自动重试或启用工具。',
        );
        // 此处只读本机操作记录，不查询云端、不补发发现，保留超时操作的恢复入口。
        const result = await sendNativeCommand('mcp.status', {}).catch(() => null);
        if (current === epoch.current && result?.status === 'accepted') {
          const parsed = mcpStatusSchema.safeParse(result.data);
          if (parsed.success && parsed.data.identityToken === local.identityToken)
            setLocal(parsed.data);
        }
      }
    } finally {
      if (current === epoch.current) {
        locked.current = false;
        setBusy(false);
      }
    }
  }
  const identityToken = local?.identityToken ?? '';
  function showDetail(value: unknown) {
    const next = mcpDetailSchema.parse(value);
    setDetail(next);
    setSelection({});
    setDiscoveryAgreed(false);
    setApprovalAgreed(false);
    setEditedEndpoint(next.service.endpoint);
    setEndpointAgreed(false);
    setRemoveAgreed(false);
    setListRemovalAgreed(null);
    setListing(
      (previous) =>
        previous && {
          ...previous,
          services: previous.services.map((service) =>
            service.id === next.service.id
              ? { ...service, ...next.service, private: next.private }
              : service,
          ),
        },
    );
  }
  const selected =
    detail?.service.catalog?.tools.flatMap((tool) => {
      const mode = selection[tool.name];
      return mode === 'read' || mode === 'confirm' ? [{ name: tool.name, mode }] : [];
    }) ?? [];
  const reviewed = detail
    ? { identityToken, id: detail.service.id, revision: detail.service.revision }
    : null;
  const matchingServices = listing?.services.filter((service) =>
    service.endpoint.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const needsConnection = !detail?.private.configured || !detail.private.endpointMatches;
  const nextStep = needsConnection
    ? { label: '配置连接', target: 'mcp-private' }
    : detail?.service.catalog
      ? { label: '管理工具权限', target: 'mcp-permissions' }
      : { label: '查看如何读取工具', target: 'mcp-discovery' };
  const permissionsPanel = detail && reviewed && (
    <>
      <h2
        id="mcp-permissions"
        ref={permissionsHeading}
        tabIndex={-1}
        className={`${mcpStyles.permissionHeading} ${mcpStyles.stepHeading}`}
      >
        工具权限
      </h2>
      <p>选择流萤可以在聊天中使用的工具。</p>
      {!detail.service.catalog ? (
        <p>尚无已确认目录。</p>
      ) : detail.service.catalog.tools.length === 0 ? (
        <p>此目录没有工具。</p>
      ) : (
        <>
          <ul className={mcpStyles.list}>
            {detail.service.catalog.tools.map((tool, index) => (
              <li className={mcpStyles.tool} key={tool.name}>
                <div className={mcpStyles.toolHeading}>
                  <h3>{tool.name}</h3>
                  <p className={mcpStyles.currentPermission}>
                    当前权限：
                    {detail.service.grants.find((grant) => grant.name === tool.name)?.mode ===
                    'read'
                      ? '允许只读调用'
                      : detail.service.grants.some((grant) => grant.name === tool.name)
                        ? '每次执行需确认'
                        : '未授权'}
                  </p>
                </div>
                {typeof tool.definition.description === 'string' && (
                  <p>{tool.definition.description}</p>
                )}
                <div className={mcpStyles.toolSelection}>
                  <label htmlFor={`mcp-mode-${index}`}>本次选择</label>
                  <select
                    id={`mcp-mode-${index}`}
                    value={
                      selection[tool.name] === 'read' || selection[tool.name] === 'confirm'
                        ? selection[tool.name]
                        : 'off'
                    }
                    disabled={busy}
                    onChange={(event) => {
                      setSelection((previous) => ({
                        ...previous,
                        [tool.name]: event.target.value as 'off' | 'read' | 'confirm',
                      }));
                      setApprovalAgreed(false);
                    }}
                  >
                    <option value="off">不授权</option>
                    <option value="read">允许只读调用</option>
                    <option value="confirm">每次执行需确认</option>
                  </select>
                </div>
                <details>
                  <summary>查看工具定义（第三方提供）</summary>
                  <pre>{JSON.stringify(tool.definition, null, 2)}</pre>
                </details>
              </li>
            ))}
          </ul>
          <label className={styles.consentCheck}>
            <ChoiceInput
              checked={approvalAgreed}
              disabled={busy}
              onChange={(event) => setApprovalAgreed(event.target.checked)}
            />
            <span>我已审核所选工具。保存后将替换原有权限，未选工具会停用。</span>
          </label>
          <button
            className="primary-button"
            type="button"
            disabled={busy || !approvalAgreed || selected.length === 0}
            onClick={() =>
              void perform(
                'mcp.approve',
                { ...reviewed, selection: selected, confirmed: true },
                (value) => {
                  showDetail(value);
                  setNotice('工具权限已保存；可到聊天选择本次使用的插件。');
                },
              )
            }
          >
            保存所选权限
          </button>
        </>
      )}
    </>
  );
  const serviceDetail = detail && reviewed && (
    <section
      className={mcpStyles.pluginDetail}
      id="plugin-service-detail"
      aria-label="当前服务管理"
    >
      <button
        type="button"
        className="secondary-button"
        onClick={() => {
          setDetail(null);
          setPermissionsOpen(false);
        }}
      >
        返回插件列表
      </button>
      <div className={mcpStyles.identity}>
        <span className={mcpStyles.pluginIcon}>
          {new URL(detail.service.endpoint).hostname === cloudflareDocsHost ? (
            <img src={documentationIcon} alt="" width={20} height={20} />
          ) : (
            <PlugsConnected aria-hidden="true" size={20} />
          )}
        </span>
        <div className={mcpStyles.identityCopy}>
          <h2>{pluginName(detail.service.endpoint)}</h2>
          <p>
            {new URL(detail.service.endpoint).hostname === cloudflareDocsHost
              ? '查找 Cloudflare 官方文档和迁移指南。'
              : '让流萤在聊天中使用你授权的外部工具。'}
          </p>
          <dl className={mcpStyles.pluginFacts}>
            <div>
              <dt>状态</dt>
              <dd>
                {!detail.private.configured || !detail.private.endpointMatches
                  ? '待连接'
                  : detail.service.enabled
                    ? '可使用'
                    : '待授权'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      {new URL(detail.service.endpoint).hostname === cloudflareDocsHost && (
        <details className={mcpStyles.example}>
          <summary>查看提问示例</summary>
          <p>帮我查一下 Cloudflare Workers 怎么绑定 D1。</p>
        </details>
      )}
      <details id="plugin-management" className={mcpStyles.serviceChanges}>
        <summary>连接与工具设置</summary>
        <nav className={mcpStyles.detailNav} aria-label="插件管理">
          {[
            ['mcp-private', '连接配置'],
            ['mcp-discovery', '工具目录'],
            ['mcp-permissions', '工具权限'],
          ].map(([target, label]) => (
            <button
              key={target}
              type="button"
              className="secondary-button"
              onClick={() => {
                const heading = document.getElementById(target);
                heading?.scrollIntoView({ block: 'start' });
                heading?.focus({ preventScroll: true });
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <details className={mcpStyles.serviceChanges}>
          <summary>连接与权限说明</summary>
          <p className={mcpStyles.endpoint}>{detail.service.endpoint}</p>
          <p>
            密钥留在手机。读取目录时，手机连接服务并把工具列表交给云端。启用工具后，流萤才可以在聊天中调用。会写入或改变外部数据的工具请选择逐次确认。工具说明由服务提供，请先核对用途。
          </p>
        </details>
        <h2 id="mcp-private" tabIndex={-1} className={mcpStyles.stepHeading}>
          连接配置
        </h2>
        <div className={mcpStyles.actions}>
          <button
            className="secondary-button"
            type="button"
            disabled={busy}
            onClick={() =>
              void perform('mcp.configure', reviewed, () =>
                setNotice('请在手机原生窗口填写；关闭后点“重新读取配置”。网页不会接收密钥。'),
              )
            }
          >
            手机私密配置
          </button>
          {detail.private.configured && (
            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              onClick={() =>
                void perform(
                  'mcp.revokePrivate',
                  {
                    identityToken,
                    id: detail.service.id,
                    context: detail.private.context,
                  },
                  () => {
                    setDetail(null);
                    setPermissionsOpen(false);
                    setNotice('手机私密配置已撤销，请重新读取；云端工具权限需另行停用。');
                  },
                )
              }
            >
              撤销手机私密配置
            </button>
          )}
          {detail.service.enabled && (
            <button
              className="secondary-button"
              type="button"
              disabled={busy}
              onClick={() => void perform('mcp.disable', reviewed, showDetail)}
            >
              停用全部工具
            </button>
          )}
        </div>
        <h2 id="mcp-discovery" tabIndex={-1} className={mcpStyles.stepHeading}>
          工具目录
        </h2>
        <label className={styles.consentCheck}>
          <ChoiceInput
            checked={discoveryAgreed}
            disabled={busy}
            onChange={(event) => setDiscoveryAgreed(event.target.checked)}
          />
          <span>同意手机连接服务并将工具列表交给云端。本次只读取目录。</span>
        </label>
        <button
          className="secondary-button"
          type="button"
          disabled={
            busy ||
            !discoveryAgreed ||
            !listing?.phoneDiscoveryAvailable ||
            !detail.private.configured ||
            !detail.private.endpointMatches
          }
          onClick={() =>
            void perform('mcp.discover', { ...reviewed, confirmed: true }, (value) => {
              setLocal(mcpStatusSchema.parse(value));
              setDetail(null);
              setPermissionsOpen(false);
              setNotice('发现操作已结束，请重新读取目录后审核工具。');
            })
          }
        >
          发现工具目录
        </button>
        {!listing?.phoneDiscoveryAvailable && <p>当前云服务未声明支持手机目录发现。</p>}
        {permissionsPanel}
        <details className={mcpStyles.serviceChanges} key={detail.service.revision}>
          <summary>修改地址或移除服务</summary>
          <p>
            修改地址会清除云端目录和工具权限，需要重新配置、发现和审核。两项操作都会先撤销这台手机的私密配置；即使云端变更失败或结果未确认，也不会恢复旧密钥。不能撤回已经发出的外部请求。
          </p>
          <form
            className={mcpStyles.form}
            onSubmit={(event) => {
              event.preventDefault();
              const address = editedEndpoint.trim();
              if (
                !mcpEndpointSchema.safeParse(address).success ||
                address === detail.service.endpoint
              ) {
                setError('请填写与当前不同的规范公开 HTTPS 地址，不能包含查询参数、片段或密钥。');
                return;
              }
              if (!endpointAgreed) return;
              void perform(
                'mcp.endpoint',
                {
                  ...reviewed,
                  context: detail.private.context,
                  confirmed: true,
                  endpoint: address,
                },
                (value) => {
                  showDetail(value);
                  setNotice(
                    '服务地址已修改，旧目录、工具权限和本机私密配置已失效。请重新配置并发现工具。',
                  );
                },
              );
            }}
          >
            <label htmlFor="mcp-edited-endpoint">新的服务地址</label>
            <input
              id="mcp-edited-endpoint"
              type="url"
              value={editedEndpoint}
              maxLength={2048}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => {
                setEditedEndpoint(event.target.value);
                setEndpointAgreed(false);
              }}
            />
            <label className={styles.consentCheck}>
              <ChoiceInput
                checked={endpointAgreed}
                disabled={busy}
                onChange={(event) => setEndpointAgreed(event.target.checked)}
              />
              <span>确认修改地址，并撤销旧连接配置和工具权限。</span>
            </label>
            <button
              className="secondary-button"
              type="submit"
              disabled={
                busy ||
                !endpointAgreed ||
                !editedEndpoint.trim() ||
                editedEndpoint.trim() === detail.service.endpoint
              }
            >
              确认修改地址
            </button>
          </form>
          <div className={mcpStyles.removeService}>
            <p>
              移除会删除此服务的云端登记、目录及工具权限；本机发现记录保留供查询，不会重新连接服务。
            </p>
            <label className={styles.consentCheck}>
              <ChoiceInput
                checked={removeAgreed}
                disabled={busy}
                onChange={(event) => setRemoveAgreed(event.target.checked)}
              />
              <span>确认移除此服务，并撤销这台手机的私密配置。</span>
            </label>
            <button
              className="secondary-button"
              type="button"
              disabled={busy || !removeAgreed}
              onClick={() =>
                void perform(
                  'mcp.remove',
                  { ...reviewed, context: detail.private.context, confirmed: true },
                  (value) => {
                    mcpRemovedSchema.parse(value);
                    setListing(
                      (previous) =>
                        previous && {
                          ...previous,
                          services: previous.services.filter(
                            (service) => service.id !== detail.service.id,
                          ),
                        },
                    );
                    setDetail(null);
                    setPermissionsOpen(false);
                    setSelection({});
                    setDiscoveryAgreed(false);
                    setApprovalAgreed(false);
                    setEndpointAgreed(false);
                    setRemoveAgreed(false);
                    setNotice('服务已移除，这台手机的私密配置已撤销；发现记录仍可只读查询。');
                  },
                )
              }
            >
              确认移除服务
            </button>
          </div>
        </details>
      </details>
      <footer className={mcpStyles.detailFooter}>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            if (nextStep.target === 'mcp-permissions') {
              setPermissionsOpen(true);
              return;
            }
            const management = document.getElementById('plugin-management');
            if (management instanceof HTMLDetailsElement) management.open = true;
            const heading = document.getElementById(nextStep.target);
            heading?.scrollIntoView({ block: 'start' });
            heading?.focus({ preventScroll: true });
          }}
        >
          {nextStep.label}
        </button>
      </footer>
    </section>
  );
  return (
    <section className={`standard-page ${styles.page} ${mcpStyles.page}`}>
      {!detail && <SkillManager />}
      {bridge !== 'ready' ? (
        <p role="status">请在手机连接就绪后管理插件。</p>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {busy && <p role="status">正在处理，请勿重复操作…</p>}
          {!local ? (
            !error && <p>正在读取本机状态…</p>
          ) : !local.configured ? (
            <p>请先配置在线 Agent。</p>
          ) : (
            <>
              <div hidden={!!detail}>
                <div className={mcpStyles.directoryActions}>
                  <button
                    type="button"
                    className={mcpStyles.directoryAdd}
                    aria-controls="mcp-add-service"
                    onClick={() => {
                      const panel = addService.current;
                      if (!panel) return;
                      panel.open = true;
                      panel.querySelector('input')?.focus();
                    }}
                  >
                    <PlusCircle size={18} aria-hidden="true" />
                    添加服务
                  </button>
                </div>
                {((!listing && !error) || !!listing?.services.length) && (
                  <label className={mcpStyles.search}>
                    <span className={mcpStyles.searchLabel}>搜索已登记插件</span>
                    <MagnifyingGlass
                      className={mcpStyles.searchIcon}
                      size={18}
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      placeholder="搜索插件"
                      disabled={!listing}
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                )}
                <section aria-label="已登记服务" aria-busy={(!listing && !error) || undefined}>
                  <h2>我的插件</h2>
                  {!!listing?.services.length && !matchingServices?.length && (
                    <p>没有匹配的插件。</p>
                  )}
                  {listing?.services.length === 0 && <p>还没有插件服务，登记后再选择工具权限。</p>}
                  <ul className={mcpStyles.list}>
                    {!listing && !error && (
                      <li className={mcpStyles.serviceRow}>
                        <div role="status" aria-label="正在读取已登记插件">
                          <div className={mcpStyles.serviceTrigger} aria-hidden="true">
                            <span className={mcpStyles.pluginIcon} />
                            <span className={mcpStyles.serviceInfo}>
                              <strong className={mcpStyles.placeholderLine}>占位插件名称</strong>
                              <small className={mcpStyles.placeholderLine}>占位插件状态</small>
                            </span>
                            <span className={mcpStyles.chevron}>›</span>
                          </div>
                        </div>
                      </li>
                    )}
                    {matchingServices?.map((service) => (
                      <li className={mcpStyles.serviceRow} key={service.id}>
                        <button
                          className={mcpStyles.serviceTrigger}
                          disabled={busy}
                          aria-label={'管理此服务：' + new URL(service.endpoint).hostname}
                          type="button"
                          onClick={() => {
                            if (detail?.service.id === service.id) {
                              setDetail(null);
                              setPermissionsOpen(false);
                              return;
                            }
                            void perform(
                              'mcp.detail',
                              { identityToken, id: service.id },
                              showDetail,
                            );
                          }}
                        >
                          <span className={mcpStyles.pluginIcon}>
                            {new URL(service.endpoint).hostname === cloudflareDocsHost ? (
                              <img src={documentationIcon} alt="" width={24} height={24} />
                            ) : (
                              <PlugsConnected aria-hidden="true" size={22} />
                            )}
                          </span>
                          <span className={mcpStyles.serviceInfo}>
                            <strong>{pluginName(service.endpoint)}</strong>
                            <small>
                              {service.enabled ? '工具权限已保存' : '未启用'} ·{' '}
                              {service.private.configured && service.private.endpointMatches
                                ? service.private.hasCredential
                                  ? '手机已存密钥'
                                  : '手机已存匿名配置'
                                : '手机未配置或端点已变化'}
                            </small>
                          </span>
                          <span className={mcpStyles.chevron} aria-hidden="true">
                            ›
                          </span>
                        </button>

                        <details className={mcpStyles.serviceChanges}>
                          <summary>移除插件</summary>
                          <p>
                            目录无法读取时也可移除。会删除此服务的云端登记、目录和权限，并撤销这台手机的私密配置；发现记录保留，不影响其他服务。
                          </p>
                          <label className={styles.consentCheck}>
                            <ChoiceInput
                              checked={listRemovalAgreed === service.id}
                              disabled={busy}
                              onChange={(event) =>
                                setListRemovalAgreed(event.target.checked ? service.id : null)
                              }
                            />
                            <span>确认从列表移除此服务，并撤销这台手机的私密配置。</span>
                          </label>
                          <button
                            className="secondary-button"
                            type="button"
                            disabled={busy || listRemovalAgreed !== service.id}
                            onClick={() =>
                              void perform(
                                'mcp.remove',
                                {
                                  identityToken,
                                  id: service.id,
                                  revision: service.revision,
                                  context: service.private.context,
                                  confirmed: true,
                                },
                                (value) => {
                                  mcpRemovedSchema.parse(value);
                                  setListing(
                                    (previous) =>
                                      previous && {
                                        ...previous,
                                        services: previous.services.filter(
                                          (item) => item.id !== service.id,
                                        ),
                                      },
                                  );
                                  setDetail(null);
                                  setPermissionsOpen(false);
                                  setListRemovalAgreed(null);
                                  setNotice(
                                    '服务已移除，这台手机的私密配置已撤销；发现记录仍可只读查询。',
                                  );
                                },
                              )
                            }
                          >
                            确认移除列表中的服务
                          </button>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {listing?.nextCursor && (
                    <button
                      className="secondary-button"
                      disabled={busy}
                      type="button"
                      onClick={() =>
                        void perform(
                          'mcp.list',
                          { identityToken, after: listing.nextCursor },
                          (value) => {
                            setListing(mcpListSchema.parse(value));
                            setDetail(null);
                            setPermissionsOpen(false);
                            setListRemovalAgreed(null);
                          },
                        )
                      }
                    >
                      下一页服务
                    </button>
                  )}
                </section>
                <details ref={addService} id="mcp-add-service" className={mcpStyles.addService}>
                  <summary>添加外部插件</summary>
                  <form
                    className={mcpStyles.form}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!mcpEndpointSchema.safeParse(endpoint.trim()).success) {
                        setError(
                          '请填写规范的公开 HTTPS 地址，仅支持 443 端口，不能包含查询参数、片段或密钥。',
                        );
                        return;
                      }
                      void perform(
                        'mcp.register',
                        { identityToken, endpoint: endpoint.trim() },
                        (value) => {
                          showDetail(value);
                          setEndpoint('');
                          setNotice('已登记，尚未启用。请打开下方原生私密配置。');
                        },
                      );
                    }}
                  >
                    <label htmlFor="mcp-endpoint">服务地址（不能包含密钥）</label>
                    <input
                      id="mcp-endpoint"
                      type="url"
                      value={endpoint}
                      maxLength={2048}
                      placeholder="https://tools.example.com/mcp"
                      autoComplete="off"
                      disabled={busy || !listing}
                      onChange={(event) => setEndpoint(event.target.value)}
                    />
                    <button
                      className="primary-button"
                      disabled={busy || !listing || !endpoint.trim()}
                      type="submit"
                    >
                      仅登记服务
                    </button>
                  </form>
                </details>
              </div>
              {permissionsOpen && detail ? (
                <section className={mcpStyles.permissionPage} aria-label="工具权限">
                  <button
                    type="button"
                    className={mcpStyles.backLink}
                    onClick={() => setPermissionsOpen(false)}
                  >
                    ‹ {pluginName(detail.service.endpoint)}
                  </button>
                  {permissionsPanel}
                </section>
              ) : (
                serviceDetail
              )}
            </>
          )}
          {!detail && (
            <details className={mcpStyles.addService}>
              <summary>插件设置</summary>
              <label className={mcpStyles.automatic}>
                <span>
                  <strong>自动选用插件</strong>
                  <small>允许流萤在聊天中选择已授权的工具。</small>
                </span>
                <ChoiceInput
                  variant="switch"
                  role="switch"
                  aria-label="自动选用插件"
                  checked={automatic}
                  onChange={(event) => {
                    setAutoMcpSelection(event.target.checked);
                    setAutomatic(event.target.checked);
                  }}
                />
              </label>
              {local?.configured && (
                <section aria-label="本机发现记录">
                  <h2>发现记录</h2>
                  <p>查看上次读取工具的结果。查询原记录不会重新连接。</p>
                  {!local.operations.length && <p>没有本机发现记录。</p>}
                  <ul className={mcpStyles.list}>
                    {local.operations.map((operation) => (
                      <li className={styles.noticeSection} key={operation.requestId}>
                        <p className={mcpStyles.endpoint}>{operation.endpoint}</p>
                        <p>{operationNames[operation.status]}</p>
                        <button
                          className="secondary-button"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void perform(
                              'mcp.recover',
                              { identityToken, requestId: operation.requestId },
                              (value) => setLocal(mcpStatusSchema.parse(value)),
                            )
                          }
                        >
                          查询原发现记录
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <button
                className="secondary-button"
                type="button"
                disabled={busy}
                onClick={() => setRevision((value) => value + 1)}
              >
                重新读取配置
              </button>
            </details>
          )}
        </>
      )}
    </section>
  );
}
