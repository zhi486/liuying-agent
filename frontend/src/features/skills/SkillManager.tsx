import { useEffect, useState } from 'react';
import { inspectDependencies } from './dependencies';
import { newerVersion, type Requirements } from './skills';
import {
  importSkillFile,
  installSkills,
  parsePlugin,
  listSkills,
  parseSkill,
  questionLimit,
  readBody,
  removeSkill,
  setSkillEnabled,
  type Skill,
} from './skills';
import styles from './Skills.module.css';

export function SkillManager() {
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.manager} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <strong>技能</strong>
        <span>本机管理</span>
      </summary>
      {open && <Library />}
    </details>
  );
}

function Dependencies({ plugin }: { plugin: Skill['plugin'] }) {
  if (!plugin) return null;
  return (
    <p>
      {plugin.requires.length
        ? plugin.requires.map((r) => (
            <span key={r.endpoint}>
              {r.endpoint}
              <br />
              {r.tools
                .map((t) => t.name + ' · ' + (t.mode === 'read' ? '只读' : '逐次确认'))
                .join('、')}
              <br />
            </span>
          ))
        : '无需外部工具'}
    </p>
  );
}
function DependencyReport({
  requires,
  automatic = false,
}: {
  requires: Requirements;
  automatic?: boolean;
}) {
  const [attempt, retry] = useState(automatic ? 1 : 0);
  const [states, setStates] = useState<string[]>();
  const key = JSON.stringify(requires);
  useEffect(() => {
    if (!attempt || key === '[]') return;
    const controller = new AbortController();
    const reqs: Requirements = JSON.parse(key);
    void inspectDependencies(reqs, controller.signal)
      .then((values) => {
        if (!controller.signal.aborted) setStates(values);
      })
      .catch(() => {
        if (!controller.signal.aborted) setStates(reqs.map(() => '暂时无法核对'));
      });
    return () => controller.abort();
  }, [key, attempt]);
  if (!requires.length) return null;
  const loading = attempt > 0 && !states;
  return (
    <div className={styles.entry}>
      <div role="status">
        {loading
          ? '正在核对工具权限…'
          : states?.map((s, i) => (
              <p key={i}>
                {new URL(requires[i]!.endpoint).hostname} · {s}
              </p>
            ))}
        {states?.some((s) => s !== '已就绪') && (
          <p>可先保存到本机。使用前请在下方服务列表核对连接、目录与授权。</p>
        )}
      </div>
      <button
        type="button"
        disabled={loading}
        onClick={() => {
          setStates(undefined);
          retry((n) => n + 1);
        }}
      >
        {attempt ? '重新检查' : '检查依赖'}
      </button>
    </div>
  );
}
function Library() {
  const [source, setSource] = useState('');
  const [preview, setPreview] = useState<Skill[]>();
  const pack = preview?.[0]?.plugin;
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [view, setView] = useState<{ name: string; body: string }>();
  let rows: ReturnType<typeof listSkills>;
  try {
    rows = listSkills();
  } catch {
    return <p role="alert">无法读取本机技能，请检查浏览器存储。</p>;
  }
  const previous = pack ? rows.filter((r) => r.plugin?.id === pack.id) : [];
  const current = previous[0]?.plugin?.version;
  const blocked = !!(pack && current && !newerVersion(pack.version, current));
  const removed = previous.filter((r) => !preview?.some((s) => s.name === r.name));
  function run(action: () => void) {
    setMessage('');
    try {
      action();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '操作失败，请重试。');
    }
  }
  return (
    <div>
      <p>
        仅导入可信内容。选择同一插件的新版文件即可升级。启用后自动匹配，也可在聊天开头输入
        @技能名。确认发送后，技能正文会保存在对话中。
      </p>
      {rows
        .filter(
          (row, i) => !row.plugin || rows.findIndex((x) => x.plugin?.id === row.plugin?.id) === i,
        )
        .map((row) => (
          <section
            key={row.name + ':' + (row.plugin?.version ?? '')}
            className={styles.entry}
            data-skill={row.name}
          >
            <strong>{row.plugin ? row.plugin.id + ' · ' + row.plugin.version : row.name}</strong>
            {row.plugin ? (
              <p>
                {rows.filter((x) => x.plugin?.id === row.plugin?.id).length} 项技能 ·{' '}
                {row.enabled ? '已启用' : '已停用'}
              </p>
            ) : (
              <p>{row.description}</p>
            )}
            {row.plugin && (
              <DependencyReport
                requires={rows
                  .filter((r) => r.plugin?.id === row.plugin?.id)
                  .flatMap((r) => r.plugin!.requires)}
              />
            )}
            <div className={styles.actions}>
              <button
                type="button"
                aria-pressed={row.enabled}
                onClick={() =>
                  run(() => {
                    setSkillEnabled(row.name, !row.enabled);
                    setMessage(
                      (row.plugin?.id ?? row.name) + (row.enabled ? ' 已停用' : ' 已启用'),
                    );
                  })
                }
              >
                {row.enabled ? '停用' : '启用'}
              </button>
              <button
                type="button"
                onClick={() =>
                  run(() =>
                    setView(
                      view?.name === row.name
                        ? undefined
                        : {
                            name: row.name,
                            body: row.plugin
                              ? rows
                                  .filter((x) => x.plugin?.id === row.plugin?.id)
                                  .map((x) => x.name + '\n' + readBody(x.name))
                                  .join('\n\n')
                              : readBody(row.name),
                          },
                    ),
                  )
                }
              >
                {view?.name === row.name ? '收起' : '查看'}
              </button>
              {pending === row.name ? (
                <>
                  <button type="button" onClick={() => setPending('')}>
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      run(() => {
                        removeSkill(row.name);
                        setPending('');
                        setView(undefined);
                        setMessage('已移除 ' + (row.plugin?.id ?? row.name));
                      })
                    }
                  >
                    确认移除
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setPending(row.name)}>
                  移除
                </button>
              )}
            </div>
            {view?.name === row.name && (
              <>
                {row.plugin &&
                  rows
                    .filter((x) => x.plugin?.id === row.plugin?.id)
                    .map((x) => (
                      <div key={x.name}>
                        <p>
                          {x.name} · {x.description}
                        </p>
                        <Dependencies plugin={x.plugin} />
                      </div>
                    ))}
                <pre>{view.body}</pre>
              </>
            )}
          </section>
        ))}
      <label className={styles.pick}>
        选择技能文件（.md）或插件包（.json）
        <input
          disabled={busy}
          type="file"
          accept=".md,.json,text/markdown,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setBusy(true);
            setMessage('');
            setPreview(undefined);
            try {
              if (/\.json$/i.test(file.name)) {
                if (file.size > 262144) throw Error('插件包不能超过 256 KB。');
                setPreview(
                  parsePlugin(
                    new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
                  ),
                );
              } else setPreview([await importSkillFile(file)]);
              setSource('');
            } catch (error) {
              setMessage(error instanceof Error ? error.message : '读取失败');
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      <label>
        粘贴 SKILL.md
        <textarea
          disabled={busy}
          rows={4}
          value={source}
          placeholder={'---\nname: run-review\ndescription: 跑步复盘\n---\n按配速分段分析。'}
          onChange={(e) => {
            setSource(e.target.value);
            setPreview(undefined);
          }}
        />
      </label>
      {!preview ? (
        <button
          className={styles.primary}
          type="button"
          disabled={busy || !source.trim()}
          onClick={() =>
            run(() =>
              setPreview(
                source.trimStart().startsWith('{') ? parsePlugin(source) : [parseSkill(source)],
              ),
            )
          }
        >
          {busy ? '正在读取…' : '预览技能'}
        </button>
      ) : (
        <section className={styles.entry}>
          {pack && (
            <>
              <strong>
                {pack.id} · {pack.version}
              </strong>
              {current ? (
                <p>
                  {blocked
                    ? '已安装 ' + current + '，请选择更高版本。'
                    : '从 ' +
                      current +
                      ' 升级至 ' +
                      pack.version +
                      '，升级后需重新启用。原有服务和授权不变。'}
                </p>
              ) : (
                <p>安装后默认停用，不会自动授权。</p>
              )}
              {!blocked && removed.length > 0 && (
                <p>新版将移除：{removed.map((x) => x.name).join('、')}</p>
              )}
              {!blocked && (
                <DependencyReport
                  key={JSON.stringify(preview.map((s) => s.plugin))}
                  automatic
                  requires={preview.flatMap((s) => s.plugin!.requires)}
                />
              )}
            </>
          )}
          {preview.map((item) => (
            <div key={item.name}>
              <strong>{item.name}</strong>
              <Dependencies plugin={item.plugin} />
              <p>{item.description}</p>
              {item.keywords.length > 0 && <p>关键词 · {item.keywords.join('、')}</p>}
              <pre>{item.body}</pre>
              <p>
                {questionLimit(item) > 0
                  ? '可搭配最多 ' + questionLimit(item) + ' 字的问题。'
                  : '正文太长，无法随消息发送，请精简后再导入。'}
              </p>
            </div>
          ))}
          <div className={styles.actions}>
            <button type="button" onClick={() => setPreview(undefined)}>
              取消
            </button>
            <button
              type="button"
              className={styles.primary}
              disabled={blocked || preview.some((item) => questionLimit(item) < 1)}
              onClick={() =>
                run(() => {
                  installSkills(preview, current);
                  setPending('');
                  setView(undefined);
                  const first = preview[0]!.name;
                  requestAnimationFrame(() =>
                    document
                      .querySelector('[data-skill="' + first + '"]')
                      ?.scrollIntoView?.({ block: 'start' }),
                  );
                  setPreview(undefined);
                  setSource('');
                  setMessage(current ? '已升级，请重新启用。' : '已安装，请按需启用。');
                })
              }
            >
              {current ? '确认升级' : pack ? '安装插件包' : '安装技能'}
            </button>
          </div>
        </section>
      )}
      <div role="status">{message}</div>
    </div>
  );
}
