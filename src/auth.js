'use strict';

const FACEBOOK_PATH = /^\/(dialog\/oauth|login|checkpoint|v\d+\.\d+\/dialog\/oauth)(?:\/|$)/;

const AUTH_HOSTS = Object.freeze([
  { host: 'accounts.google.com' },
  { host: 'accounts.youtube.com' },
  { host: 'appleid.apple.com' },
  { host: 'login.microsoftonline.com' },
  { host: 'login.live.com' },
  { host: 'login.microsoft.com' },
  { host: 'github.com', path: /^\/(login|oauth|sessions)(?:\/|$)/ },
  { host: 'gitlab.com', path: /^\/oauth(?:\/|$)/ },
  { host: 'facebook.com', path: FACEBOOK_PATH },
  { host: 'www.facebook.com', path: FACEBOOK_PATH },
  { host: 'web.facebook.com', path: FACEBOOK_PATH },
  { host: 'm.facebook.com', path: FACEBOOK_PATH },
  { host: 'api.twitter.com', path: /^\/oauth(?:\/|$)/ },
  { host: 'twitter.com', path: /^\/oauth(?:\/|$)/ },
  { host: 'x.com', path: /^\/i\/oauth2(?:\/|$)/ },
  { host: 'discord.com', path: /^\/oauth2(?:\/|$)/ },
  { host: 'slack.com', path: /^\/openid\/connect(?:\/|$)/ },
]);

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isAuthProviderUrl(rawUrl) {
  const url = parseUrl(rawUrl);
  if (!url || url.protocol !== 'https:') return false;

  return AUTH_HOSTS.some(({ host, path }) => (
    url.hostname === host && (!path || path.test(url.pathname))
  ));
}

function isBlankUrl(rawUrl) {
  return rawUrl === '' || rawUrl === 'about:blank' || rawUrl.startsWith('about:blank#');
}

function isAuthPopupUrl(rawUrl, appUrl) {
  if (typeof rawUrl !== 'string') return false;
  if (isBlankUrl(rawUrl)) return true;

  const url = parseUrl(rawUrl);
  if (!url || url.protocol !== 'https:') return false;

  const app = parseUrl(appUrl);
  if (app && url.origin === app.origin) return true;

  return isAuthProviderUrl(rawUrl);
}

function isSafePopupNavigation(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  if (isBlankUrl(rawUrl)) return true;

  const url = parseUrl(rawUrl);
  return Boolean(url && url.protocol === 'https:');
}

module.exports = {
  AUTH_HOSTS,
  isAuthPopupUrl,
  isAuthProviderUrl,
  isSafePopupNavigation,
};
