'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isAuthPopupUrl,
  isAuthProviderUrl,
  isSafePopupNavigation,
} = require('../src/auth');

const APP_URL = 'https://chat.zalo.me/';

test('allows known OAuth providers inside the app', () => {
  const urls = [
    'https://accounts.google.com/o/oauth2/v2/auth?client_id=123',
    'https://accounts.youtube.com/o/oauth2/auth',
    'https://appleid.apple.com/auth/authorize',
    'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    'https://github.com/login/oauth/authorize?client_id=123',
    'https://gitlab.com/oauth/authorize?client_id=123',
    'https://www.facebook.com/v18.0/dialog/oauth?client_id=123',
    'https://web.facebook.com/dialog/oauth?client_id=123',
    'https://api.twitter.com/oauth/authorize',
    'https://x.com/i/oauth2/authorize',
    'https://discord.com/oauth2/authorize',
    'https://slack.com/openid/connect/authorize',
  ];

  for (const url of urls) {
    assert.equal(isAuthPopupUrl(url, APP_URL), true, url);
    assert.equal(isAuthProviderUrl(url), true, url);
  }
});

test('allows same-origin popups', () => {
  assert.equal(isAuthPopupUrl('https://chat.zalo.me/help', APP_URL), true);
  assert.equal(isAuthPopupUrl('https://chat.zalo.me/help', 'https://www.messenger.com/'), false);
});

test('allows blank popups used by OAuth form flows', () => {
  assert.equal(isAuthPopupUrl('', APP_URL), true);
  assert.equal(isAuthPopupUrl('about:blank', APP_URL), true);
  assert.equal(isAuthPopupUrl('about:blank#oauth', APP_URL), true);
  assert.equal(isAuthPopupUrl(null, APP_URL), false);
});

test('rejects lookalike hosts and non-HTTPS OAuth URLs', () => {
  assert.equal(isAuthPopupUrl('https://accounts.google.com.evil.com/login', APP_URL), false);
  assert.equal(isAuthPopupUrl('https://evil-accounts.google.com/login', APP_URL), false);
  assert.equal(isAuthPopupUrl('http://accounts.google.com/login', APP_URL), false);
  assert.equal(isAuthPopupUrl('javascript:alert(1)', APP_URL), false);
  assert.equal(isAuthPopupUrl('data:text/html,hi', APP_URL), false);
  assert.equal(isAuthPopupUrl('file:///etc/passwd', APP_URL), false);
});

test('rejects non-OAuth paths on providers with path restrictions', () => {
  assert.equal(isAuthPopupUrl('https://github.com/explore', APP_URL), false);
  assert.equal(isAuthPopupUrl('https://www.facebook.com/messages', APP_URL), false);
  assert.equal(isAuthPopupUrl('https://discord.com/channels/1', APP_URL), false);
});

test('other popups still open outside the app', () => {
  assert.equal(isAuthPopupUrl('https://example.com/help', APP_URL), false);
  assert.equal(isAuthPopupUrl('http://example.com/help', APP_URL), false);
});

test('auth popups may navigate over HTTPS but not custom protocols', () => {
  assert.equal(isSafePopupNavigation('https://accounts.google.com/login'), true);
  assert.equal(isSafePopupNavigation('about:blank'), true);
  assert.equal(isSafePopupNavigation(''), true);
  assert.equal(isSafePopupNavigation('http://accounts.google.com/login'), false);
  assert.equal(isSafePopupNavigation('javascript:alert(1)'), false);
  assert.equal(isSafePopupNavigation('file:///etc/passwd'), false);
});
