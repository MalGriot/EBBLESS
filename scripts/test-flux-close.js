#!/usr/bin/env node
// #902/#879 regression: closing fLUX must take its layer back out of the art box. While #milkLayer.milk-inline
// is a child of .artwork-wrap, the :has() rule keeps the default cover at .4 opacity, so a closed fLUX left it dark for good.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const a = html.indexOf('function closeMilkNow(');
assert(a > 0, 'closeMilkNow not found');
const body = html.slice(a, html.indexOf('\n}\n', a));
assert((body.match(/milkSetInline\(false\)/g) || []).length >= 2, 'closeMilkNow must call milkSetInline(false) on both the normal and the reduced-motion path');
assert(/:has\(> #milkLayer\.milk-inline\)/.test(html), 'dimming rule moved: re-check this test');
// Rotate and Rainbow share cymatics' state and settings (#861)
assert(html.includes("$('milkRotateBtn').addEventListener('click'") && html.includes("$('milkRainbowBtn').addEventListener('click'"), 'fLUX Rotate/Rainbow handlers missing');
console.log('ok: closing fLUX returns the layer to the page; Rotate/Rainbow wired');
