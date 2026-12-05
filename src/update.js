'use strict';

function normalizeRepo(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let text = raw
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const match = text.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
  return match ? `${match[1]}/${match[2]}` : '';
}

function normalizeVersion(value) {
  return String(value || '').trim().replace(/^v/i, '').split('+')[0];
}

function compareVersions(leftValue, rightValue) {
  const left = normalizeVersion(leftValue).split('-')[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
  const right = normalizeVersion(rightValue).split('-')[0].split('.').map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index] || 0;
    const b = right[index] || 0;
    if (a > b) return 1;
    if (a < b) return -1;
  }
  return 0;
}

function isNewerVersion(candidate, current) {
  return compareVersions(candidate, current) > 0;
}

module.exports = {
  compareVersions,
  isNewerVersion,
  normalizeRepo,
  normalizeVersion,
};
