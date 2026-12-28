import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  checkTokenAliases,
  checkThemeTokenAliases,
  findUnusedTokens,
} from './design-token-aliases.mjs';
import { inspectVariableSources } from './design-variable-sources.mjs';
import { checkStyleContract } from './design-style-contracts.mjs';

const require = createRequire(import.meta.url);
const viteRequire = createRequire(require.resolve('vite'));
const { parse } = viteRequire('postcss');
const root = new URL('../src/', import.meta.url);
const contracts = [
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.sidebar .operationDangerButtonB',
    values: { background: 'var(--danger)', 'border-color': 'var(--danger)' },
    important: { background: true, 'border-color': true },
  },
  ...[
    [".activeSourceRail > span[data-tone='warning']", { color: 'var(--run-status-warning)' }],
    [
      ".finishedSyncRail > span[data-tone='loading'] i",
      { background: 'var(--run-status-warning)' },
    ],
    [".finishedSyncRail > span[data-tone='warning']", { color: 'var(--finished-danger)' }],
  ].map(([selector, values]) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values,
  })),
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.finishedReviewLink',
    values: { color: 'var(--run-panel-accent-ink)' },
  },
  ...[
    [
      ':global(.app-shell-agent) :global(.app-navigation) :global(.view-switch), :global(.app-content-agent) > :global(.active-run-link)',
      '112%',
    ],
    ['.page .agentPromptRail', '112%'],
    ['.page .agentStatusStrip', '108%'],
  ].map(([selector, saturation]) => ({
    file: 'features/agent/AgentPage.module.css',
    selector,
    media: '(max-width: 959px)',
    finalRuleOnly: true,
    values: {
      'backdrop-filter': `blur(var(--blur-glass)) saturate(${saturation})`,
      '-webkit-backdrop-filter': `blur(var(--blur-glass)) saturate(${saturation})`,
    },
  })),
  ...['.activeSafetyAlert, .finishedSafetyAlert'].flatMap((selector) => [
    {
      file: 'features/running/RunningPage.module.css',
      selector,
      values: { background: 'var(--run-safety-surface)' },
    },
    {
      file: 'features/running/RunningPage.module.css',
      selector: '.activeSafetyAlert p, .finishedSafetyAlert p',
      values: { color: 'var(--run-safety-text)' },
    },
  ]),
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.activeSafetyAlert',
    values: { color: 'var(--active-run-theme-danger)' },
  },
  ...['.activeRunMetrics dt', '.activeRunMetrics dd small', '.finishedScoreGrid dt'].map(
    (selector) => ({
      file: 'features/running/RunningPage.module.css',
      selector,
      values: { color: 'var(--run-metric-caption)' },
    }),
  ),
  ...[
    ['.activeRunControls button', 'var(--active-run-theme-text)'],
    ['.activeRunControls button:last-child', 'var(--active-run-theme-danger)'],
  ].map(([selector, color]) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values: { color },
  })),
  ...[
    [
      '.latestRun',
      { background: 'var(--history-summary-surface)', color: 'var(--history-summary-text)' },
    ],
    ['.latestRunLabel', { color: 'var(--history-summary-label)' }],
    ['.latestRunHeading time', { color: 'var(--history-summary-time)' }],
    ['.distanceLockup > span', { color: 'var(--history-summary-unit)' }],
    ['.latestStats small', { color: 'var(--history-summary-caption)' }],
    ['.latestRunAction', { color: 'var(--history-summary-action)' }],
  ].map(([selector, values]) => ({
    file: 'features/history/HistoryPage.module.css',
    selector,
    values,
  })),
  ...[
    ['.composer', 'var(--space-4)'],
    ['.documentEntries li', 'var(--space-4) 0'],
  ].map(([selector, value]) => ({
    file: 'features/memory/MemoriesPage.module.css',
    selector,
    values: { padding: value },
  })),
  ...[
    ['features/settings/AgentChatConsentPage.module.css', '.status'],
    ['features/settings/AgentUsagePage.module.css', '.overview'],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: { 'border-radius': 'var(--radius-summary)' },
  })),
  ...[
    ':global(.app-shell-agent), .sidebarOverlay, .toolsOverlay',
    ":global(:root[data-theme='night']) :global(.app-shell-agent), :global(:root[data-theme='night']) .sidebarOverlay, :global(:root[data-theme='night']) .toolsOverlay",
  ].map((selector) => ({
    file: 'features/agent/AgentPage.module.css',
    selector,
    finalRuleOnly: true,
    values: Object.fromEntries(
      [
        'canvas',
        'surface',
        'surface-strong',
        'raised',
        'line',
        'line-strong',
        'text',
        'text-muted',
        'ink',
        'ink-hover',
        'on-ink',
        'accent',
        'focus',
      ].map((name) => ['--agent-' + name, 'var(--agent-theme-' + name + ')']),
    ),
  })),
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.sidebar .conversationActionC',
    values: {
      width: 'var(--control-min)',
      'min-width': 'var(--control-min)',
    },
  },
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.sidebar .conversationRowC',
    values: { 'grid-template-columns': 'minmax(0, 1fr) var(--control-min)' },
  },
  {
    file: 'features/agent/AgentPage.module.css',
    selector:
      '.sidebar .conversationOpenC:focus-visible, .sidebar .conversationActionC:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--agent-focus)' },
  },
  ...[
    ...['.page .messageAssistantBubble', '.sidebar .operationGroupB'].flatMap((selector) =>
      ['backdrop-filter', '-webkit-backdrop-filter'].map((property) => [
        selector,
        property,
        'blur(var(--blur-glass)) saturate(1.08)',
      ]),
    ),
    ['.sidebar .operationRenameB input', 'min-height', 'var(--control-min)'],
    ['.sidebar .operationBackB', 'min-height', 'var(--control-min)'],
    [
      '.sidebar .operationRenameB button, .sidebar .operationConfirmActionsB button',
      'min-height',
      'var(--control-min)',
    ],
    [
      '.sidebar .operationBackB:focus-visible, .sidebar .operationActionB:focus-visible, .sidebar .operationRenameB button:focus-visible, .sidebar .operationRenameB input:focus-visible, .sidebar .operationConfirmActionsB button:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--agent-focus)',
    ],
  ].map(([selector, property, value]) => ({
    file: 'features/agent/AgentPage.module.css',
    selector,
    values: { [property]: value },
  })),
  ...[
    ['.page', 'padding-bottom', 'var(--space-8)'],
    ['.notice, .noticeSection, .usageList li', 'margin', 'var(--space-4) 0'],
    ['.notice, .noticeSection, .usageList li', 'padding', 'var(--space-4)'],
    ['.consentCheck', 'min-height', 'var(--control-min)'],
  ].map(([selector, property, value]) => ({
    file: 'features/settings/AgentSettings.module.css',
    selector,
    values: { [property]: value },
  })),
  ...[
    '.readinessPage .previewBadge',
    '.readinessGoalContext',
    '.readinessFactGrid > div',
    ".readinessHint[data-tone='error']",
  ].map((selector) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values: { 'border-radius': 'var(--radius-sm)' },
  })),
  ...['.pausedMetrics dt', '.activePaceHero small'].map((selector) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values: { 'font-size': 'var(--text-caption)' },
  })),
  ...['.activeCoachLine', '.finishedCoachStrip'].flatMap((selector) => [
    {
      file: 'features/running/RunningPage.module.css',
      selector,
      values: { background: 'var(--run-coach-surface)' },
    },
    {
      file: 'features/running/RunningPage.module.css',
      selector: selector + ' p',
      values: { color: 'var(--run-coach-text)' },
    },
  ]),
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.activeRunConsole',
    values: {
      background: 'var(--active-run-theme-panel)',
      ...Object.fromEntries(
        ['text', 'muted', 'raised', 'accent', 'danger'].map((name) => [
          '--active-run-' + name,
          'var(--active-run-theme-' + name + ')',
        ]),
      ),
    },
  },
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.finishedScorecard',
    values: { background: 'var(--finished-panel)', color: 'var(--finished-text)' },
  },
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.readinessConsole',
    values: { background: 'var(--readiness-panel)', color: 'var(--readiness-text)' },
  },
  ...[
    ['.pausedPage .activeRunConsole', { background: 'var(--run-paused-surface)' }],
    ['.pausedDistance', { color: 'var(--run-paused-text)' }],
    ['.pausedDistance span', { color: 'var(--run-paused-muted)' }],
    ['.pausedMetrics dt', { color: 'var(--run-paused-muted)' }],
    ['.pausedMetrics dd', { color: 'var(--run-paused-text)' }],
    ['.pausedPage .activeRunControls', { background: 'var(--run-paused-controls)' }],
    [
      '.pausedPage .activeRunControls button',
      { background: 'var(--run-paused-action)', color: 'var(--run-paused-action-ink)' },
    ],
    ['.pausedPage .activeRunControls button span', { color: 'var(--run-paused-text)' }],
    [
      '.pausedPage .activeRunControls button:last-child',
      { background: 'var(--run-paused-danger)', color: 'var(--run-paused-danger-ink)' },
    ],
    [
      '.pausedPage .activeRunControls button:last-child::before',
      { color: 'var(--run-paused-text)' },
    ],
    [
      ".pausedPage .activeRunControls button[data-holding='true']::after",
      { border: '3px solid var(--run-paused-text)' },
    ],
  ].map(([selector, values]) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values,
  })),
  ...[
    ['features/memory/MemoriesPage.module.css', '.page h2'],
    ['features/memory/MemoriesPage.module.css', '.authorizationState'],
    ['features/memory/MemoriesPage.module.css', '.factScope h3'],
    ['features/memory/MemoriesPage.module.css', '.history h3'],
    ['features/settings/AgentUsagePage.module.css', '.copy strong'],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: { 'font-weight': 'var(--weight-medium)' },
  })),
  ...[
    ['design-system/global.css', 'button:focus-visible, a:focus-visible'],
    ['features/agent/AgentPage.module.css', '.page .composer .latestOrb:focus-visible'],
    [
      'features/running/RunningPage.module.css',
      '.readinessConnectionOrb:focus-visible, .readinessStartOrb:focus-visible',
    ],
    [
      'features/history/HistoryPage.module.css',
      '.latestRun:focus-visible, .runRow:focus-visible, .demoLink:focus-visible, .loadMore:focus-visible',
    ],
    ['features/history/RunMetricCharts.module.css', '.metricTabs button:focus-visible'],
    [
      'features/settings/AgentChatConsentPage.module.css',
      '.page button:focus-visible, .page input:focus-visible',
    ],
    ['features/settings/AgentUsagePage.module.css', '.page button:focus-visible'],
    ['features/settings/SettingsPage.module.css', '.voiceToggle:focus-visible'],
    [
      'features/memory/MemoriesPage.module.css',
      '.page :is(button, textarea, input, a):focus-visible',
    ],
    [
      'features/settings/McpSettingsPage.module.css',
      '.page :is(input, select, button, summary):focus-visible',
    ],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: { 'outline-offset': 'var(--focus-ring-offset)' },
  })),
  ...[
    ['features/settings/AgentNoticesPage.module.css', '.page', 'padding-bottom', '--space-8'],
    ['features/settings/AgentUsagePage.module.css', '.page', 'padding-bottom', '--space-8'],
    ['features/settings/AgentUsagePage.module.css', '.overview', 'padding', '--space-4'],
    ['features/settings/AgentChatConsentPage.module.css', '.status', 'padding', '--space-4'],
    ['features/settings/AgentChatConsentPage.module.css', '.status', 'margin-bottom', '--space-6'],
  ].map(([file, selector, property, token]) => ({
    file,
    selector,
    values: { [property]: `var(${token})` },
  })),
  ...[
    ['features/history/RunDetailPage.module.css', '.metrics dd small'],
    ['features/history/RunDetailPage.module.css', '.tableScroll th'],
    ['features/history/RunMetricCharts.module.css', '.distributionTitle'],
    ['features/memory/MemoriesPage.module.css', '.memoryGroup h3 span, .groupHint'],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: { 'font-weight': 'var(--weight-regular)' },
  })),
  {
    file: 'design-system/global.css',
    selector: 'button:focus-visible, a:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--accent)' },
  },
  ...[
    ['.readinessHeader h2', 'font-weight', 'var(--weight-heading)'],
    ['.readinessStatusBadge', 'border-radius', 'var(--radius-round)'],
    ['.readinessGoalContext a', 'font-weight', 'var(--weight-strong)'],
    ['.readinessFactGrid dd', 'font-weight', 'var(--weight-strong)'],
    ['.summary dd', 'font-weight', 'var(--weight-heading)'],
    ['.activeRunHeader time', 'font-weight', 'var(--weight-heading)'],
    ['.activeZoneRail', 'border-radius', 'var(--radius-round)'],
    ['.activeRunControls button', 'font-weight', 'var(--weight-heading)'],
    [
      '.readinessConnectionOrb:focus-visible, .readinessStartOrb:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--readiness-accent)',
    ],
    [
      '.activeRunControls button:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--accent)',
    ],
    [
      '.finishedScorecardActions a:focus-visible, .finishedScorecardActions button:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--finished-accent)',
    ],
  ].map(([selector, property, value]) => ({
    file: 'features/running/RunningPage.module.css',
    selector,
    values: { [property]: value },
  })),
  {
    file: 'features/agent/AgentPage.module.css',
    selector:
      '.page .messageBubbleTurn .messageActions summary:focus-visible, .page .messageBubbleTurn .messageAssistantGroup .messageMeta summary:focus-visible, .page .messageBubbleTurn > .taskControls button:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--agent-focus)' },
  },
  ...[
    ['.executionSteps', 'font-size', 'var(--text-caption)'],
    ['.page .knowledgeSegments button', 'border-radius', 'var(--radius-round)'],
    [
      '.sidebar .conversationOperationB .operationHeaderB h2',
      'font-weight',
      'var(--weight-strong)',
    ],
    [
      '.inlineSource > summary:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--accent)',
    ],
    [
      '.page .knowledgeSegments button:focus-visible',
      'outline',
      'var(--focus-ring-width) solid var(--accent)',
    ],
  ].map(([selector, property, value]) => ({
    file: 'features/agent/AgentPage.module.css',
    selector,
    values: { [property]: value },
  })),
  ...[
    [
      'RunDetailPage',
      '.fastest > :first-child',
      'border-radius',
      'var(--radius-md) 0 0 var(--radius-md)',
    ],
    [
      'RunDetailPage',
      '.fastest > :last-child',
      'border-radius',
      '0 var(--radius-md) var(--radius-md) 0',
    ],
    ['RunDetailPage', '.muted, .notice', 'line-height', 'var(--leading-message)'],
    ['RunDetailPage', '.recap p', 'line-height', 'var(--leading-reading)'],
    ['RunMetricCharts', '.coverage, .notice', 'line-height', 'var(--leading-message)'],
    ['RunMetricCharts', '.explanation', 'line-height', 'var(--leading-message)'],
  ].map(([file, selector, property, value]) => ({
    file: `features/history/${file}.module.css`,
    selector,
    values: { [property]: value },
  })),
  ...[
    ['features/settings/AgentNoticesPage.module.css', '.page'],
    ...[
      '.muted, .scope',
      '.content',
      '.empty',
      '.page label.consentCheck',
      '.documentMetadata',
    ].map((selector) => ['features/memory/MemoriesPage.module.css', selector]),
  ].map(([file, selector]) => ({
    file,
    selector,
    values: { 'line-height': 'var(--leading-reading)' },
  })),
  {
    file: 'features/memory/MemoriesPage.module.css',
    selector: '.dangerSheet .dangerAction',
    values: { background: 'var(--danger-confirm-surface)', color: 'var(--danger-confirm-text)' },
  },
  ...[
    ['.agentLinkCategory', { 'border-radius': 'var(--radius-round)' }],
    [
      '.switchRow input.voiceToggle',
      { 'border-radius': 'var(--radius-round)', height: 'var(--control-min)' },
    ],
    ['.voiceToggle::before', { 'border-radius': 'var(--radius-round)' }],
    ['.voiceToggleState', { 'font-size': 'var(--text-caption)' }],
    ['.stateCard p', { 'font-size': 'var(--text-caption)' }],
    ...[
      '.agentLink:focus-visible',
      '.themeCanvasOption:focus-visible',
      '.voiceToggle:focus-visible',
    ].map((selector) => [selector, { outline: 'var(--focus-ring-width) solid var(--accent)' }]),
  ].map(([selector, values]) => ({
    file: 'features/settings/SettingsPage.module.css',
    selector,
    values,
  })),
  {
    file: 'design-system/global.css',
    selector: '.app-back-button',
    values: {
      'min-height': 'var(--control-min)',
      'border-radius': 'var(--radius-round)',
      'font-weight': 'var(--weight-strong)',
    },
  },
  {
    file: 'design-system/global.css',
    selector: '.app-header-title',
    values: { 'font-weight': 'var(--weight-heading)' },
  },
  ...[
    ['.latestRunAction', { 'font-size': 'var(--text-caption)' }],
    [
      '.statePanel p:last-of-type',
      { 'font-size': 'var(--text-caption)', 'line-height': 'var(--leading-body)' },
    ],
    [
      '.sectionHeading h2',
      { 'font-size': 'var(--text-section-title)', 'font-weight': 'var(--weight-heading)' },
    ],
    ['.runSummary strong', { 'font-weight': 'var(--weight-strong)' }],
  ].map(([selector, values]) => ({
    file: 'features/history/HistoryPage.module.css',
    selector,
    values,
  })),
  ...[
    ['.page h2', 'font-size', 'var(--text-section-title)'],
    ['.page textarea', 'line-height', 'var(--leading-message)'],
    ['.recordDetail .content', 'line-height', 'var(--leading-body)'],
  ].map(([selector, property, value]) => ({
    file: 'features/memory/MemoriesPage.module.css',
    selector,
    values: { [property]: value },
  })),
  ...[
    ['features/settings/AgentChatConsentPage.module.css', '.actions button'],
    [
      'features/settings/McpSettingsPage.module.css',
      '.page :global(.secondary-button), .page :global(.primary-button)',
    ],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: {
      'min-height': 'var(--button-compact-min-height)',
      'border-radius': 'var(--button-compact-radius)',
    },
  })),
  {
    file: 'features/settings/AgentUsagePage.module.css',
    selector: '.page .refresh',
    values: {
      'min-width': 'var(--icon-button-size)',
      'min-height': 'var(--icon-button-size)',
    },
  },
  {
    file: 'features/settings/AgentUsagePage.module.css',
    selector: '.page button:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--accent)' },
  },
  ...['RunDetailPage', 'RunMetricCharts'].map((name) => ({
    file: `features/history/${name}.module.css`,
    selector: '.close',
    values: { width: 'var(--icon-button-size)', height: 'var(--icon-button-size)' },
  })),
  {
    file: 'features/history/RunDetailPage.module.css',
    selector: '.sectionHeader button',
    values: { 'font-size': 'var(--text-caption)' },
  },
  {
    file: 'features/history/RunMetricCharts.module.css',
    selector: '.cardHeader button',
    values: { 'font-size': 'var(--text-caption)' },
  },
  {
    file: 'features/settings/AgentChatConsentPage.module.css',
    selector: '.status strong',
    values: { 'font-size': 'var(--text-section-title)' },
  },
  {
    file: 'features/settings/AgentChatConsentPage.module.css',
    selector: '.page button:focus-visible, .page input:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--accent)' },
  },
  {
    file: 'features/settings/AgentNoticesPage.module.css',
    selector: '.noticeSection h2',
    values: { 'font-size': 'var(--text-section-title)' },
  },
  ...[
    ['features/memory/MemoriesPage.module.css', '.dialog.dangerSheet'],
    ['features/agent/AgentPage.module.css', '.sidebar .conversationOperationB[data-confirming]'],
  ].map(([file, selector]) => ({
    file,
    selector,
    values: {
      'border-radius': 'var(--radius-sheet) var(--radius-sheet) 0 0',
      'backdrop-filter': 'blur(var(--blur-sheet))',
    },
  })),
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.answerToolbar button, .page .composer .latestOrb',
    values: { width: 'var(--icon-button-size)', height: 'var(--icon-button-size)' },
  },
  {
    file: 'features/settings/AgentUsagePage.module.css',
    selector: '.page h2',
    values: { 'font-size': 'var(--text-section-title)' },
  },
  {
    file: 'features/settings/AgentUsagePage.module.css',
    selector: '.overview > span, .overview small',
    values: { 'font-size': 'var(--text-caption)' },
  },
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.page .messageBubbleTurn .messageUserTurn .messageUserBubble',
    values: { 'line-height': 'var(--leading-message)' },
  },
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.activeZoneRail strong',
    values: { 'font-weight': 'var(--weight-strong)' },
  },
  {
    file: 'features/running/RunningPage.module.css',
    selector: '.finishedScorecardActions a, .finishedScorecardActions button',
    values: {
      'min-height': 'var(--control-min)',
      'font-weight': 'var(--weight-heading)',
    },
  },
  {
    file: 'features/memory/MemoriesPage.module.css',
    selector: '.page button',
    values: {
      'min-height': 'var(--control-min)',
      'border-radius': 'var(--radius-control)',
    },
  },
  {
    file: 'features/settings/McpSettingsPage.module.css',
    selector: '.tool h3',
    values: { 'font-size': 'var(--text-section-title)' },
  },
  {
    file: 'features/settings/McpSettingsPage.module.css',
    selector: '.stepHeading:focus-visible',
    values: { outline: 'var(--focus-ring-width) solid var(--accent)' },
  },
  {
    file: 'features/settings/McpSettingsPage.module.css',
    selector: ".page input:not([type='checkbox']), .page select",
    values: {
      'min-height': 'var(--control-min)',
      'border-radius': 'var(--radius-control)',
    },
  },
  {
    file: 'design-system/global.css',
    selector: '.primary-button, .secondary-button, .quiet-button, .danger-button',
    values: {
      'min-height': 'var(--button-min-height)',
      'border-radius': 'var(--button-radius)',
      'font-weight': 'var(--button-weight)',
    },
  },
  {
    file: 'features/agent/AgentPage.module.css',
    selector: '.voicePanel button, .voiceDismiss',
    values: { 'min-height': 'var(--button-compact-min-height)' },
  },
  {
    file: 'features/settings/SettingsPage.module.css',
    selector: ".fieldGrid input:not([type='checkbox']), .fieldGrid select",
    values: {
      'border-radius': 'var(--radius-control)',
      'font-size': 'var(--text-field-value)',
      'min-height': 'var(--control-min)',
    },
  },
];

let failures = 0;
const definitions = new Map();
parse(readFileSync(new URL('design-system/tokens.css', root), 'utf8')).walkDecls((declaration) => {
  if (declaration.prop.startsWith('--')) definitions.set(declaration.prop, declaration.value);
});
for (const error of checkTokenAliases(definitions)) {
  console.error(error);
  failures += 1;
}
for (const error of checkThemeTokenAliases(
  readFileSync(new URL('design-system/themes.css', root), 'utf8'),
  definitions,
)) {
  console.error(error);
  failures += 1;
}
const consumers = new Set();
const variableSources = [];
function collectConsumers(directory = '') {
  for (const entry of readdirSync(new URL(directory, root), { withFileTypes: true })) {
    const file = directory + entry.name;
    if (file === 'features/design-lab') continue;
    if (entry.isDirectory()) {
      collectConsumers(file + '/');
      continue;
    }
    if (!/\.(css|tsx?)$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
    const source = readFileSync(new URL(file, root), 'utf8');
    variableSources.push([file, source]);
    if (!file.endsWith('.css') || file === 'design-system/tokens.css') continue;
    parse(source).walkDecls((declaration) => {
      for (const match of declaration.value.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
        consumers.add(match[1]);
      }
    });
  }
}
collectConsumers();
for (const { name, file, line } of inspectVariableSources(variableSources).missing) {
  console.error(file + ':' + line + ' 变量没有CSS定义或静态运行时写入来源：' + name);
  failures += 1;
}
// 保留既有基础档位，不因尚未消费而删除；新闲置变量需明确审查。
const reserved = new Map([
  ['--space-1', '既有间距阶梯，当前正式布局未消费'],
  ['--space-5', '既有间距阶梯，当前正式布局未消费'],
  ['--space-10', '既有间距阶梯，当前正式布局未消费'],
  ['--radius-xs', '既有基础圆角档位，未强行映射不同用途'],
  ['--radius-card', '既有基础圆角档位，未强行映射不同用途'],
  ['--text-xl', '用户确认B阶梯中的最大档，尚未映射正式用途'],
]);
for (const name of findUnusedTokens(definitions, consumers)) {
  if (reserved.has(name)) continue;
  console.error('基础变量未被正式CSS消费：' + name);
  failures += 1;
}
for (const { file, ...contract } of contracts) {
  for (const error of checkStyleContract(readFileSync(new URL(file, root), 'utf8'), {
    ...contract,
  })) {
    console.error(file + ': ' + error);
    failures += 1;
  }
}
if (failures) process.exitCode = 1;
else console.log('设计系统已迁移样式契约检查通过（不代表全产品迁移完成）。');
