'use strict';

(function exposeIcons() {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const APP_ICON_FILES = Object.freeze({
    zalo: 'icons/zalo.png',
    whatsapp: 'icons/whatsapp.png',
    telegram: 'icons/telegram.png',
    messenger: 'icons/messenger.png',
    facebook: 'icons/facebook.png',
    instagram: 'icons/instagram.png',
    discord: 'icons/discord.png',
    linkedin: 'icons/linkedin.png',
  });

  // Logical UI names -> Phosphor icon names (regular weight).
  const UI_ICONS = Object.freeze({
    back: 'arrow-left',
    forward: 'arrow-right',
    reload: 'arrow-clockwise',
    external: 'arrow-square-out',
    split: 'square',
    'split-active': 'square-split-horizontal',
    dnd: 'bell',
    'dnd-active': 'bell-slash',
    moon: 'bell',
    settings: 'gear-six',
    sliders: 'gear-six',
    download: 'download-simple',
    search: 'magnifying-glass',
    up: 'caret-up',
    down: 'caret-down',
    minimize: 'minus',
    maximize: 'square',
    restore: 'copy',
    close: 'x',
    plus: 'plus',
    minus: 'minus',
    trash: 'trash',
    mute: 'speaker-slash',
  });

  function element(name, attributes = {}) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  }

  function circle(svg, cx, cy, r, attributes = {}) {
    svg.appendChild(element('circle', {
      cx,
      cy,
      r,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.8,
      ...attributes,
    }));
  }

  function createIcon(name, initial = '') {
    const file = APP_ICON_FILES[name];
    if (file) {
      const image = document.createElement('img');
      image.className = 'icon app-logo';
      image.src = file;
      image.alt = '';
      image.draggable = false;
      return image;
    }

    const fallback = document.createElement('span');
    fallback.className = 'icon app-initial';
    fallback.textContent = initial || '?';
    return fallback;
  }

  function createUiIcon(name) {
    const key = UI_ICONS[name] || name;
    const markup = window.PhosphorIcons?.[key];
    if (markup) {
      // Trusted, local SVG markup generated from @phosphor-icons/core.
      const template = document.createElement('template');
      template.innerHTML = markup;
      const svg = template.content.firstElementChild;
      if (svg) {
        svg.setAttribute('class', 'icon ui-icon');
        svg.setAttribute('width', '18');
        svg.setAttribute('height', '18');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        return svg;
      }
    }

    const svg = element('svg', {
      class: 'icon ui-icon',
      viewBox: '0 0 24 24',
      width: 18,
      height: 18,
      'aria-hidden': 'true',
      focusable: 'false',
    });
    circle(svg, 12, 12, 9);
    return svg;
  }

  window.GomIcons = { createIcon, createUiIcon };
})();
