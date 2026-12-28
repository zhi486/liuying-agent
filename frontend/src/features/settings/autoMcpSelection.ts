const key = 'liuying.mcp.auto-select';

export function getAutoMcpSelection() {
  return localStorage.getItem(key) === '1';
}

export function setAutoMcpSelection(enabled: boolean) {
  localStorage.setItem(key, enabled ? '1' : '0');
}
