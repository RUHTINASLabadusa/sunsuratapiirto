/** Suomalainen lukumuoto: välilyönti tuhaterottimena, pilkku desimaalina. */
export function formatNumber(n: number, decimals = 0): string {
  return n.toLocaleString('fi-FI', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).replace(/−/g, '−');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} t`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 0)} kt`;
  return `${formatNumber(bytes / (1024 * 1024), 1)} Mt`;
}
