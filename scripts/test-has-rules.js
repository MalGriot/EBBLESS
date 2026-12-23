#!/usr/bin/env node
// #635: a CSS rule with :has() whose last part has no class, id or specific tag ("> *", "> :not(.x)", "svg", "input::placeholder")
// makes the browser restyle the whole page on every DOM change (adding a node, hidden, is-open, even the clock text).
// Phones paid 200 to 450 ms for that about once a second. Rules inside @media (min-width:...) never load on phones and are skipped.
// Usage: node scripts/test-has-rules.js
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// split on a separator that is not inside () or []
function split(s, isSep) {
  const out = []; let depth = 0, cur = '';
  for (const c of s) {
    if (c === '(' || c === '[') depth++;
    if (c === ')' || c === ']') depth--;
    if (!depth && isSep(c)) { out.push(cur); cur = ''; } else cur += c;
  }
  return out.concat(cur).map(x => x.trim()).filter(Boolean);
}
const last = (sel) => split(sel, c => /[\s>+~]/.test(c)).pop() || '';
// true when the compound gives the browser nothing specific to look for
function broad(compound) {
  if (/::placeholder/.test(compound)) return true;
  const is = /^:(?:is|where)\((.*)\)$/.exec(compound);
  if (is) return split(is[1], c => c === ',').some(b => broad(last(b)));
  let bare = compound, prev;
  do { prev = bare; bare = bare.replace(/::?[a-z-]+(\((?:[^()]|\([^()]*\))*\))?/g, ''); } while (bare !== prev && /\(/.test(bare));
  return !/[.#\[]/.test(bare) && (bare === '' || bare === '*' || bare === 'svg' || bare === 'div' || bare === 'span');
}
function scan(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [], stack = []; let cur = '';
  for (const c of css) {
    if (c === '{') {
      const sel = cur.trim(); cur = '';
      if (!sel.startsWith('@') && sel.includes(':has(') && !stack.some(x => /^@media[^{]*min-width/.test(x)))
        split(sel, x => x === ',').filter(x => x.includes(':has(') && broad(last(x))).forEach(x => bad.push(x));
      stack.push(sel);
    } else if (c === '}') { stack.pop(); cur = ''; } else if (c === ';') cur = ''; else cur += c;
  }
  return bad;
}

const must = ['.a:has(.b)>:not(.b){x:y}', '.a:has(.b) .c > *{x:y}', '.a:has(.b) input::placeholder{x:y}', '.a:has(.b) :is(svg:not(.i),.l){x:y}'];
const fine = ['.a:has(.b) .c{x:y}', 'body:has(#x) :is(#p,.q){x:y}', '.a:has(.b){x:y}', '@media (min-width:1150px){.a:has(.b) > *{x:y}}'];
if (must.some(c => !scan(c).length) || fine.some(c => scan(c).length)) { console.error('test-has-rules: self-check failed'); process.exit(1); }

const bad = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].flatMap(m => scan(m[1]));
if (bad.length) {
  console.error('These :has() rules restyle the whole page on every DOM change (#635). End them with a class or id, or pass the value down in a CSS variable:');
  bad.forEach(b => console.error('  ' + b));
  process.exit(1);
}
console.log('ok  no phone :has() rule restyles the whole page');
