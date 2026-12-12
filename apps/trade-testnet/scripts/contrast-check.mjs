// WCAG 2.2 contrast check for Brant design tokens (reads app/design/tokens.css).
// Usage: node scripts/contrast-check.mjs   (exit 1 on any failing pair)
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../app/design/tokens.css', import.meta.url), 'utf8');

function readBlock(selector) {
  const start = css.indexOf(selector);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const tokens = {};
  for (const match of css.slice(open, close).matchAll(/--([a-z0-9-]+): *(#[0-9a-f]{6})/gi)) tokens[match[1]] = match[2];
  return tokens;
}

const themes = {
  dark: readBlock(':root,:root[data-theme="dark"]'),
  light: readBlock(':root[data-theme="light"]'),
};

function luminance(hex) {
  const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}
function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// [foreground, background, minimum ratio]. 4.5 for text, 3 for UI boundaries and focus.
const pairs = [
  ['ink', 'bg', 4.5], ['ink-2', 'bg', 4.5], ['muted', 'bg', 4.5], ['muted', 'surface', 4.5],
  ['muted', 'raised', 4.5], ['muted', 'hover', 4.5], ['faint', 'sunken', 3],
  ['brand', 'bg', 4.5], ['brand-strong', 'brand-soft', 4.5], ['on-brand', 'brand', 4.5],
  ['on-buy', 'buy', 4.5], ['on-sell', 'sell', 4.5],
  ['buy', 'bg', 4.5], ['sell', 'bg', 4.5], ['buy', 'surface', 4.5], ['sell', 'surface', 4.5],
  ['warn', 'bg', 4.5], ['ink', 'warn-soft', 4.5], ['ink', 'sell-soft', 4.5], ['ink', 'buy-soft', 4.5], ['ink', 'brand-soft', 4.5],
  ['line-strong', 'bg', 3], ['focus', 'bg', 3],
];

let failures = 0;
for (const [theme, tokens] of Object.entries(themes)) {
  for (const [fg, bg, minimum] of pairs) {
    if (!tokens[fg] || !tokens[bg]) continue;
    const value = ratio(tokens[fg], tokens[bg]);
    const ok = value >= minimum;
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${theme.padEnd(5)} ${fg} on ${bg}: ${value.toFixed(2)} (min ${minimum})`);
  }
}
console.log(failures ? `${failures} failing` : 'all pass');
process.exit(failures ? 1 : 0);
