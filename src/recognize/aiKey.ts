const KEY_STORAGE = 'sunsu.claudeApiKey';

/** Clauden API-avain tämän koneen selaimesta. Avainta ei tallenneta projekteihin eikä profiileihin. */
export function getClaudeKey(): string {
  try {
    return localStorage.getItem(KEY_STORAGE) ?? '';
  } catch {
    return '';
  }
}

export function setClaudeKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* selaimen tallennus ei käytössä */
  }
}
