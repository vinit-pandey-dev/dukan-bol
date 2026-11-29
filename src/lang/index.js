'use strict';
// Pick the language file. Only Hindi ships today; add bn.js / ta.js next to hi.js to extend.
let L;
try { L = require(`./${process.env.LANG_CODE || 'hi'}`); } catch (e) { L = require('./hi'); }
module.exports = L;
