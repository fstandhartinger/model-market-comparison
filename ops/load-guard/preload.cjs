'use strict';
// CR-964: `node -r ./ops/load-guard/preload.cjs -r ./logkit/logkit-preload.cjs ...` (Dockerfile CMD). BH_LOAD_GUARD=0 turns it off.
if (process.env.BH_LOAD_GUARD !== '0') require('./load-guard.cjs').install();
