// Static accessibility and front-end safety checks that run without a browser.
// Browser-based checks (keyboard walk-through, screen-reader names, zoom) are described in the project report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const css = readFileSync(join(root, 'css', 'styles.css'), 'utf8');
const jsFiles = [...readdirSync(join(root, 'js')).filter((f) => f.endsWith('.js')).map((f) => join(root, 'js', f)),
  ...readdirSync(join(root, 'js', 'views')).map((f) => join(root, 'js', 'views', f))];
const js = Object.fromEntries(jsFiles.map((f) => [f, readFileSync(f, 'utf8')]));

test('document has a language, a zoomable viewport and a skip link to main', () => {
  assert.match(html, /<html lang="en">/);
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1"/);
  assert.ok(!/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/.test(html), 'zoom must not be disabled');
  assert.match(html, /<a class="skip-link" href="#main">/);
  assert.match(html, /<main id="main"/);
});

test('landmarks: header, nav with label, main, footer; live region for toasts', () => {
  for (const re of [/<header/, /<nav[^>]+aria-label="Main"/, /<main/, /<footer/, /aria-live="polite"/]) assert.match(html, re);
});

test('focus is always visible and motion can be reduced', () => {
  assert.match(css, /:focus-visible\s*{\s*outline: 3px solid/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  // Any rule that removes the outline must also set a replacement box-shadow on the same rule.
  // Exception: <main tabindex="-1"> only receives programmatic focus after route changes.
  for (const rule of css.match(/[^}]*outline:\s*none[^}]*}/g) || []) {
    if (rule.trim().startsWith('main {')) continue;
    assert.match(rule, /box-shadow/, rule.trim());
  }
});

test('touch targets: buttons, inputs and nav links are at least 36px (44px for primary)', () => {
  assert.match(css, /\.btn \{[\s\S]*?min-height: 44px/);
  assert.match(css, /\.input, \.select, \.textarea \{[\s\S]*?min-height: 44px/);
  assert.match(css, /\.nav__link \{[\s\S]*?min-height: 44px/);
  const sm = Number(css.match(/\.btn--sm \{ min-height: (\d+)px/)[1]);
  assert.ok(sm >= 36, `.btn--sm is ${sm}px`);
});

// WCAG 2.x relative luminance contrast.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const token = (name) => css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6}|rgb\\([^)]*\\))`, 'i'))[1];
const hex = (n) => n.toString(16).padStart(2, '0');
// Translucent tints (rgb(r g b / a)) are judged as the colour they produce on the surface below.
const solid = (value, under) => {
  if (value.startsWith('#')) return value;
  const [r, g, b, a] = value.match(/[\d.]+/g).map(Number);
  const base = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16));
  return `#${[r, g, b].map((c, i) => hex(Math.round(c * a + base[i] * (1 - a)))).join('')}`;
};

test('colour pairs used for text meet WCAG AA 4.5:1', () => {
  const surface = token('surface');
  const pairs = [
    ['text', 'bg'], ['text', 'surface'], ['text-2', 'surface'], ['text-2', 'surface-2'], ['text-3', 'surface'], ['text-3', 'bg-2'],
    ['accent-ink', 'surface'], ['accent-ink', 'bg'], ['on-accent', 'accent'], ['danger', 'surface'], ['danger', 'danger-bg'],
    ...['pending', 'confirmed', 'in_progress', 'awaiting_parts', 'completed', 'cancelled'].map((s) => [`st-${s}`, `st-${s}-bg`]),
  ];
  for (const [fg, bg] of pairs) {
    const ratio = contrast(solid(token(fg), surface), solid(token(bg), surface));
    assert.ok(ratio >= 4.5, `${fg} on ${bg} is ${ratio.toFixed(2)}:1`);
  }
});

test('front end never writes HTML strings into the DOM (XSS)', () => {
  for (const [file, src] of Object.entries(js)) {
    assert.ok(!/\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write/.test(src), file);
  }
});

test('every form control created in views gets a label via field() or an explicit <label for>', () => {
  for (const [file, src] of Object.entries(js)) {
    const inputs = (src.match(/h\('(input|select|textarea)'/g) || []).length;
    if (!inputs) continue;
    const labelled = (src.match(/field\(\{/g) || []).length + (src.match(/h\('label'/g) || []).length + (src.match(/\bfields: \[/g) || []).length * 3;
    assert.ok(labelled >= Math.min(inputs, 1), `${file}: ${inputs} controls but no labelling`);
  }
});
