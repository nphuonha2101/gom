'use strict';

const DEFAULT_TITLE_PATTERNS = Object.freeze([
  /\((\d+)\)/,
  /\[(\d+)\]/,
]);

function clampCount(value) {
  const count = Number(value);
  if (!Number.isFinite(count)) return 0;
  return Math.max(0, Math.min(9999, Math.trunc(count)));
}

function extractUnreadCount(title, pattern) {
  if (typeof title !== 'string' || !title) return 0;

  if (typeof pattern === 'string' && pattern.trim()) {
    try {
      const match = title.match(new RegExp(pattern));
      if (match) {
        const source = /\d+/.test(match[1] || '') ? match[1] : match[0];
        const numeric = source.match(/\d+/);
        const count = clampCount(numeric ? numeric[0] : 0);
        if (count > 0) return count;
      }
    } catch {
      // Ignore an invalid per-app pattern and use the defaults.
    }
  }

  for (const regex of DEFAULT_TITLE_PATTERNS) {
    const match = title.match(regex);
    if (!match) continue;
    const count = clampCount(match[1]);
    if (count > 0) return count;
  }

  if (/[•●]/.test(title)) return 1;
  return 0;
}

module.exports = { extractUnreadCount };
