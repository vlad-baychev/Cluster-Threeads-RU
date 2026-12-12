// SPDX-License-Identifier: MIT
'use strict';
const fs = require('fs');
const path = require('path');
const W = require('./nav_wire');
if (!process.getuid || !process.getuid()) process.exit(1);
const dir = process.argv[2];
if (!/^\/var\/opt\/public\/oap\/oap_[0-9]+\/data$/.test(dir)) process.exit(1);
const text = fs.readFileSync(0, 'utf8');
if (text.length > 256) process.exit(1);
const f = path.join(dir, W.STATUS), tmp = f + '.' + process.pid;
fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
fs.renameSync(tmp, f);
