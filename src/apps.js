'use strict';

const { randomUUID } = require('node:crypto');

const BUILTIN_APPS = Object.freeze([
  {
    id: 'zalo',
    name: 'Zalo',
    url: 'https://chat.zalo.me/',
    icon: 'zalo',
    tone: 0,
    custom: false,
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp',
    url: 'https://web.whatsapp.com/',
    icon: 'whatsapp',
    tone: 1,
    custom: false,
  },
  {
    id: 'telegram',
    name: 'Telegram',
    url: 'https://web.telegram.org/a/',
    icon: 'telegram',
    tone: 2,
    custom: false,
  },
  {
    id: 'messenger',
    name: 'Messenger',
    url: 'https://www.messenger.com/',
    icon: 'messenger',
    tone: 3,
    custom: false,
  },
  {
    id: 'facebook',
    name: 'Facebook',
    url: 'https://www.facebook.com/',
    icon: 'facebook',
    tone: 4,
    custom: false,
  },
  {
    id: 'instagram',
    name: 'Instagram',
    url: 'https://www.instagram.com/',
    icon: 'instagram',
    tone: 5,
    custom: false,
  },
  {
    id: 'discord',
    name: 'Discord',
    url: 'https://discord.com/app',
    icon: 'discord',
    tone: 6,
    custom: false,
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    url: 'https://www.linkedin.com/feed/',
    icon: 'linkedin',
    tone: 4,
    custom: false,
  },
]);

function normalizeHttpsUrl(value) {
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error('URL không hợp lệ.');
  }

  if (url.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ URL bắt đầu bằng https://');
  }
  if (url.username || url.password) {
    throw new Error('Không hỗ trợ URL có tên đăng nhập hoặc mật khẩu.');
  }

  return url.toString();
}

function toneForUrl(value) {
  let hash = 0;
  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return hash % 8;
}

function createCustomApp({ name, url }) {
  const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
  if (!cleanName || cleanName.length > 40) {
    throw new Error('Tên app phải có từ 1 đến 40 ký tự.');
  }

  const cleanUrl = normalizeHttpsUrl(url);
  return {
    id: `custom-${randomUUID()}`,
    name: cleanName,
    url: cleanUrl,
    icon: 'custom',
    tone: toneForUrl(cleanUrl),
    custom: true,
  };
}

function isValidCustomApp(value) {
  try {
    if (!value || typeof value !== 'object') return false;
    if (!/^custom-[a-f0-9-]{36}$/.test(value.id)) return false;
    if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 40) return false;
    normalizeHttpsUrl(value.url);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  BUILTIN_APPS,
  createCustomApp,
  isValidCustomApp,
  normalizeHttpsUrl,
};
