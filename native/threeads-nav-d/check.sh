#!/bin/sh
# mgu-deploy "check": the modules load in the system's Node 8 (offline on purpose)
set -eu
d=$(cd "$(dirname "$0")" && pwd)
exec /usr/bin/node -e "require('$d/uid.js');require('$d/post.js');require('$d/sender.js')"
