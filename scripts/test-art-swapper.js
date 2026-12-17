#!/usr/bin/env node
// #853/#837 regression: two quick skips must never change the picture of the element that is still showing.
// The swapper must only flip its visible side once the next image has loaded, and a repeat skip retargets the loading element.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('function makeArtSwapper(');
assert(a > 0, 'makeArtSwapper not found');
const src = html.slice(a, html.indexOf('\n}\n', a) + 3);
const mk = () => ({ cls: new Set(['x']), src: '', onload: null, style: {}, classList: { add(c){ this.s.add(c); }, remove(c){ this.s.delete(c); }, s: null } });
const el = id => { const e = { id, src: '', onload: null, style: {}, s: new Set() }; e.classList = { add: c => e.s.add(c), remove: c => e.s.delete(c) }; return e; };
const run = new Function('attachArtworkFallback', src + '; return makeArtSwapper;');
const imgA = el('a'), imgB = el('b'); imgA.s.add('is-active');
const swap = run((img, t) => { img.src = t; })(imgA, imgB);
swap('one');                       // starts loading into B
swap('two');                       // second skip before B loaded: must retarget B, never touch A
assert.strictEqual(imgA.src, '', 'visible element A must not change while the next image loads');
assert.strictEqual(imgB.src, 'two', 'loading element B retargeted to the latest song');
imgB.onload();
assert(imgB.s.has('is-active') && !imgA.s.has('is-active'), 'B fades in, A fades out once loaded');
swap('three');
assert.strictEqual(imgB.src, 'two', 'now-visible B untouched');
assert.strictEqual(imgA.src, 'three', 'A loads the next one');
console.log('ok: art swapper dissolves on single and double skips');
