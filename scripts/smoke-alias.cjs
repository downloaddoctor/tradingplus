'use strict'
// Maps the workspace package @tradingplus/lang to its tsc build in .smoke-bt, so the compiled backtester resolves it outside pnpm.
const Module = require('node:module')
const path = require('node:path')
const lang = path.join(__dirname, '..', '.smoke-bt', 'plusscript-lang', 'src', 'index.js')
const resolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  return resolve.call(this, request === '@tradingplus/lang' ? lang : request, ...rest)
}
