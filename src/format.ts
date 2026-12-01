/** Suomalainen lukumuoto: välilyönti tuhaterottimena, pilkku desimaalina. */
// toLocaleString luo jokaisella kutsulla uuden muotoilijan, mikä on hidasta, kun karttakohteita
// rakennetaan uudelleen jokaisella hiiren liikkeellä. Muotoilijat luodaan siksi kerran.
const formatters = new Map<number, Intl.NumberFormat>();
export function formatNumber(n: number, decimals = 0): string {
  let f = formatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat('fi-FI', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formatters.set(decimals, f);
  }
  return f.format(n);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} t`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 0)} kt`;
  return `${formatNumber(bytes / (1024 * 1024), 1)} Mt`;
}
