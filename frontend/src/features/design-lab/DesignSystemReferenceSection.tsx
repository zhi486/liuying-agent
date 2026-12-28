import { useState } from 'react';
import type { CSSProperties } from 'react';
import { ArrowClockwise } from '@phosphor-icons/react';
import styles from './DesignSystemReferenceSection.module.css';
import { zoneColors, zoneNames } from '../history/runMetricChart';

const candidates = [
  {
    id: 'current',
    label: 'A · 当前规格',
    sizes: ['0.75rem', '0.85rem', '0.88rem', '1rem', '1.05rem'],
    radius: ['0.75rem', '1rem', '1.125rem'],
  },
  {
    id: 'compact',
    label: 'B · 紧凑阶梯',
    sizes: ['0.75rem', '0.8125rem', '0.875rem', '1rem', '1.125rem'],
    radius: ['0.75rem', '1rem', '1.25rem'],
  },
  {
    id: 'readable',
    label: 'C · 易读阶梯',
    sizes: ['0.8125rem', '0.875rem', '0.9375rem', '1.0625rem', '1.1875rem'],
    radius: ['0.75rem', '1rem', '1.25rem'],
  },
] as const;

export function DesignSystemReferenceSection() {
  const [large, setLarge] = useState(false);
  const [long, setLong] = useState(false);
  const [metric, setMetric] = useState<'pace' | 'heartRate'>('pace');
  return (
    <details className={styles.root}>
      <summary>设计系统收敛样本</summary>
      <div className={styles.controls}>
        <label>
          <input
            type="checkbox"
            checked={large}
            onChange={(event) => setLarge(event.target.checked)}
          />
          大字体
        </label>
        <label>
          <input
            type="checkbox"
            checked={long}
            onChange={(event) => setLong(event.target.checked)}
          />
          长文案
        </label>
      </div>
      <div className={styles.samples} aria-label="字段说明颜色对照">
        <section aria-label="删除按钮文字对照" className={styles.deleteSample} data-large={large}>
          <h2>删除按钮文字对照</h2>
          <button type="button" data-variant="current">
            确认永久删除
          </button>
          <button type="button" data-variant="candidate">
            确认永久删除
          </button>
        </section>
        {['当前淡色说明', '次要正文色说明'].map((name, index) => (
          <section key={name} aria-label={name} className={styles.captionSample}>
            <h2>{name}</h2>
            <label className={styles.captionField}>
              目标配速
              <input aria-label={`${name}目标配速`} value="6:15" readOnly />
              <small
                data-caption-sample
                className={index === 0 ? styles.faintCaption : styles.mutedCaption}
                data-large={large}
              >
                分:秒 /km，可留空
              </small>
            </label>
          </section>
        ))}
      </div>
      <fieldset className={styles.legendModes}>
        <legend>区间图例对照</legend>
        {(['pace', 'heartRate'] as const).map((kind) => (
          <label key={kind}>
            <input
              type="radio"
              name="legend-metric"
              checked={metric === kind}
              onChange={() => setMetric(kind)}
            />
            {kind === 'pace' ? '配速图例' : '心率图例'}
          </label>
        ))}
      </fieldset>
      <div className={styles.samples}>
        {['中性文字＋色标', '加深同色文字'].map((name, variant) => (
          <section
            key={name}
            aria-label={name}
            className={styles.legendSample}
            style={{ '--legend-scale': large ? '20px' : '16px' } as CSSProperties}
          >
            <h2>{name}</h2>
            <ul>
              {zoneNames[metric].map((zone, index) => (
                <li key={zone}>
                  <span
                    className={variant === 0 ? styles.neutralName : styles.tintedName}
                    style={
                      {
                        '--zone-color': zoneColors[index],
                        '--zone-text': [
                          '#b82a48',
                          '#885000',
                          '#426600',
                          '#006c4b',
                          '#245bc0',
                          '#3e5c91',
                        ][index],
                      } as CSSProperties
                    }
                  >
                    {variant === 0 && <i aria-hidden="true" />}
                    <span data-legend-label>{zone}</span>
                  </span>
                  <span className={styles.legendBar}>
                    <i
                      style={{
                        background: zoneColors[index],
                        width: ([8, 12, 16, 20, 24, 20][index] / 24) * 100 + '%',
                      }}
                    />
                  </span>
                  <span>{[8, 12, 16, 20, 24, 20][index]}%</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className={styles.samples}>
        {candidates.map((candidate) => (
          <section
            key={candidate.id}
            className={styles.candidate}
            aria-label={candidate.label}
            style={
              {
                '--sample-scale': large ? '20px' : '16px',
                ...Object.fromEntries(
                  candidate.sizes.map((size, index) => [
                    '--sample-text-' + index,
                    'calc(var(--sample-scale) * ' + Number.parseFloat(size) + ')',
                  ]),
                ),
                ...Object.fromEntries(
                  candidate.radius.map((radius, index) => ['--sample-radius-' + index, radius]),
                ),
              } as CSSProperties
            }
          >
            <h2>{candidate.label}</h2>
            <div className={styles.preview}>
              <h3>运动与语音设置</h3>
              <p className={styles.body}>
                {long
                  ? '公里播报将在跑步时提供节奏提示，你可以随时关闭语音提醒。'
                  : '公里播报与跑步提醒'}
              </p>
              <label className={styles.field}>
                目标距离
                <input aria-label={candidate.label + '目标距离'} defaultValue="5.00 km" />
              </label>
              <small>仅供比较的合成数据</small>
              <div className={styles.actions}>
                <button type="button">{long ? '保存本次语音提醒设置' : '保存设置'}</button>
                <button
                  type="button"
                  aria-label={candidate.label + '刷新预览'}
                  title="刷新预览"
                  onClick={(event) => {
                    const input = event.currentTarget.closest('section')?.querySelector('input');
                    if (input) input.value = '5.00 km';
                  }}
                >
                  <ArrowClockwise size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        ))}
      </div>
    </details>
  );
}
