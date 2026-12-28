try {
  const theme = globalThis.localStorage.getItem('liuying-theme');
  const motion = globalThis.localStorage.getItem('liuying-motion');

  if (window.LiuyingNative && (theme === 'morning' || theme === 'night')) {
    globalThis.document.documentElement.dataset.theme = theme;
  }
  if (motion && ['balanced', 'expressive', 'reduced', 'off'].includes(motion)) {
    globalThis.document.documentElement.dataset.motion = motion;
  }
} catch {
  globalThis.document.documentElement.dataset.motion = 'reduced';
}
