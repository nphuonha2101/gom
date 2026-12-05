'use strict';

const MAX_ICON_BYTES = 128 * 1024;
const MAX_ICON_DATA_LENGTH = 200 * 1024;
const ICON_DATA_PATTERN = /^data:image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon|svg\+xml|avif|bmp);base64,/i;

function isIconData(value) {
  return typeof value === 'string'
    && value.length <= MAX_ICON_DATA_LENGTH
    && ICON_DATA_PATTERN.test(value);
}

function pickFaviconUrl(favicons) {
  if (!Array.isArray(favicons)) return null;
  for (const value of favicons) {
    if (typeof value !== 'string') continue;
    if (value.startsWith('https://')) return value;
    if (value.startsWith('data:image/') && isIconData(value)) return value;
  }
  return null;
}

function toIconData(buffer, contentType) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_ICON_BYTES) {
    return null;
  }
  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!/^image\//.test(mime)) return null;
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

module.exports = {
  MAX_ICON_BYTES,
  MAX_ICON_DATA_LENGTH,
  isIconData,
  pickFaviconUrl,
  toIconData,
};
