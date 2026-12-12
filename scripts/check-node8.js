#!/usr/bin/env node
'use strict';
/**
 * check-node8.js - searches the code that runs on the unit (apps/*) for syntax and APIs that Node.js 8
 * does not have. Not a full parser: it catches the usual mistakes. Exits with code 1 if it finds anything.
 *
 *   node scripts/check-node8.js [folder ...]     (default: every folder in apps/ and native/)
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const APPS = path.join(ROOT, 'apps');
const NATIVE = path.join(ROOT, 'native');
const sub = (p) => (fs.existsSync(p) ? fs.readdirSync(p).map((d) => path.join(p, d)).filter((d) => fs.statSync(d).isDirectory()) : []);
const DIRS = process.argv.length > 2 ? process.argv.slice(2).map((d) => path.resolve(d)) : sub(APPS).concat(sub(NATIVE));
const RULES = [
    [/\?\./, 'optional chaining (?.) - ES2020'],
    [/\?\?/, 'nullish coalescing (??) - ES2020'],
    [/catch\s*\{/, 'catch without parameter - ES2019'],
    [/\.flat\(|\.flatMap\(/, 'Array.prototype.flat/flatMap - Node 11'],
    [/Object\.fromEntries/, 'Object.fromEntries - Node 12'],
    [/\.matchAll\(/, 'String.prototype.matchAll - Node 12'],
    [/\.replaceAll\(/, 'String.prototype.replaceAll - Node 15'],
    [/\.at\(-?\d/, 'Array.prototype.at - Node 16.6'],
    [/\.trimStart\(|\.trimEnd\(/, 'trimStart/trimEnd - Node 10'],
    [/\bglobalThis\b/, 'globalThis - Node 12'],
    [/\b\d+n\b/, 'BigInt - Node 10.4'],
    [/(^|[^.])\b\d{1,3}(_\d{3})+\b/, 'numeric separators (1_000) - Node 12.5'],
    [/#[a-zA-Z_]\w*\s*[=;(]/, 'private class fields (#x) - Node 12'],
    [/\{\s*\.\.\.|,\s*\.\.\.\w+\s*\}/, 'object spread/rest - avoid (Node 8.3+ partial)'],
    [/recursive:\s*true/, 'fs.mkdirSync/rmSync recursive - Node 10.12 / 14.14'],
    [/\bfs\.promises\b|require\(['"]fs\/promises['"]\)/, 'fs.promises - Node 10'],
    [/\bfor\s+await\b/, 'for await - Node 10'],
    [/\.finally\(/, 'Promise.prototype.finally - Node 10'],
    [/\bIntl\b/, 'Intl - the ICU on the unit may be reduced; do not rely on it'],
];

let bad = 0;
DIRS.forEach((DIR) => fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).forEach((f) => {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    // full syntax (a missing brace = the app crashes at startup): parsed as a module, without running it
    try { new vm.Script('(function (exports, require, module, __filename, __dirname) {' + src.replace(/^#!.*/, '') + '\n})', { filename: f }); }
    catch (e) { bad++; console.log(path.relative(ROOT, path.join(DIR, f)) + '  syntax error: ' + e.message); }
    const lines = src.split('\n');
    lines.forEach((line, i) => {
        if (/^\s*(\*|\/\*|\/\/)/.test(line)) return;     // comment (block or whole line)
        // strings first (a "//" inside a string, as in image base64, is not a comment), then the trailing comment
        const code = line.replace(/'(?:[^'\\]|\\.)*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/\/\/.*$/, '');
        RULES.forEach((r) => {
            if (r[0].test(code)) { bad++; console.log(path.relative(ROOT, path.join(DIR, f)) + ':' + (i + 1) + '  ' + r[1] + '\n    ' + line.trim()); }
        });
    });
}));
if (bad) { console.log('\n' + bad + ' problems for Node 8'); process.exit(1); }
console.log('check-node8: OK (' + DIRS.map((d) => path.relative(ROOT, d)).join(', ') + ')');
