'use strict';
// Run with:  npm test   (or: node test/run.js). No dependencies.
// Part 1: 45 spoken sentences -> expected parse (Hinglish, Devanagari, noisy, incomplete).
// Part 2: multi-turn conversations through the engine (confirm, undo, warnings, slot filling).
process.env.DATA_DIR = require('path').join(require('os').tmpdir(), 'dukaan-bol-test-' + process.pid);
const fs = require('fs');
const { parse } = require('../src/parser');
const { parseNumbers } = require('../src/numbers');
const { tokenize } = require('../src/parser');
const store = require('../src/store');

const db = store.load();
const ctx = { parties: db.parties, products: db.products };
let pass = 0; let fail = 0;
const ok = (cond, label, extra) => { if (cond) pass++; else { fail++; console.log('FAIL:', label, extra || ''); } };

// [sentence, expected]  expected keys: intent, party, product, qty, total, paid, amount, date
const CASES = [
  // --- clean Hinglish
  ['Glow Salon ko 10 face wash bheje, 2000 mein se 1200 mile', { intent: 'sale', party: 'Glow Salon', product: 'Face Wash', qty: 10, total: 2000, paid: 1200 }],
  ['Glow Salon ka kitna baaki hai', { intent: 'balance', party: 'Glow Salon' }],
  ['20 face wash aaye', { intent: 'stock_in', product: 'Face Wash', qty: 20 }],
  ['Face wash ka stock kitna hai', { intent: 'stock_query', product: 'Face Wash' }],
  ['Kal subah Rani Beauty Parlour ko 5 cream deni hai', { intent: 'delivery', party: 'Rani Beauty Parlour', product: 'Cream', qty: 5, date: 1 }],
  ['Glow Salon ko yaad dilao', { intent: 'remind', party: 'Glow Salon' }],
  ['Glow Salon ne 500 diye', { intent: 'payment', party: 'Glow Salon', amount: 500 }],
  ['Is hafte kiska paisa baaki hai', { intent: 'dues_list' }],
  ['Style Studio ne 1500 rupaye diye', { intent: 'payment', party: 'Style Studio', amount: 1500 }],
  ['Rani Beauty Parlour ka kitna udhaar hai', { intent: 'balance', party: 'Rani Beauty Parlour' }],
  ['Sunita ji ko 2 lipstick diye 500 mile', { intent: 'sale', party: 'Sunita Ji', product: 'Lipstick', qty: 2, paid: 500 }],
  ['5 shampoo Style Studio ko bheje', { intent: 'sale', party: 'Style Studio', product: 'Shampoo', qty: 5 }],
  ['hair serum ka stock batao', { intent: 'stock_query', product: 'Hair Serum' }],
  ['cream available hai kya', { intent: 'stock_query', product: 'Cream' }],
  ['50 cream aaye', { intent: 'stock_in', product: 'Cream', qty: 50 }],
  ['aaj Glow Salon ko 3 hair serum deni hai', { intent: 'delivery', party: 'Glow Salon', product: 'Hair Serum', qty: 3, date: 0 }],
  ['parso shaam Style Studio ko 10 shampoo bhejne hain', { intent: 'delivery', party: 'Style Studio', product: 'Shampoo', qty: 10, date: 2 }],
  // --- Hindi number words
  ['Glow Salon ne do hazaar diye', { intent: 'payment', party: 'Glow Salon', amount: 2000 }],
  ['bees face wash aaye', { intent: 'stock_in', product: 'Face Wash', qty: 20 }],
  ['Rani Beauty Parlour ne dedh hazaar diye', { intent: 'payment', party: 'Rani Beauty Parlour', amount: 1500 }],
  ['Style Studio ne dhai sau rupaye diye', { intent: 'payment', party: 'Style Studio', amount: 250 }],
  ['Glow Salon ne paanch sau diye', { intent: 'payment', party: 'Glow Salon', amount: 500 }],
  ['Glow Salon ne ek lakh diye', { intent: 'payment', party: 'Glow Salon', amount: 100000 }],
  ['pachas shampoo aaye', { intent: 'stock_in', product: 'Shampoo', qty: 50 }],
  ['Glow Salon ne saadhe teen sau diye', { intent: 'payment', party: 'Glow Salon', amount: 350 }],
  ['Glow Salon ko das cream bheje do hazaar mein se paanch sau mile', { intent: 'sale', party: 'Glow Salon', product: 'Cream', qty: 10, total: 2000, paid: 500 }],
  // --- Devanagari (what Chrome hi-IN often returns)
  ['ग्लो सैलून को 10 फेस वाश भेजे 2000 में से 1200 मिले', { intent: 'sale', party: 'Glow Salon', product: 'Face Wash', qty: 10, total: 2000, paid: 1200 }],
  ['ग्लो सैलून का कितना बाकी है', { intent: 'balance', party: 'Glow Salon' }],
  ['20 क्रीम आए', { intent: 'stock_in', product: 'Cream', qty: 20 }],
  ['फेस वाश का स्टॉक कितना है', { intent: 'stock_query', product: 'Face Wash' }],
  ['ग्लो सैलून ने ५०० दिए', { intent: 'payment', party: 'Glow Salon', amount: 500 }],
  ['कल सुबह रानी ब्यूटी पार्लर को 5 क्रीम देनी है', { intent: 'delivery', party: 'Rani Beauty Parlour', product: 'Cream', qty: 5, date: 1 }],
  ['ग्लो सैलून को याद दिलाओ', { intent: 'remind', party: 'Glow Salon' }],
  // --- misheard / noisy names
  ['Glo saloon ka kitna baaki hai', { intent: 'balance', party: 'Glow Salon' }],
  ['glow salun ne 300 diye', { intent: 'payment', party: 'Glow Salon', amount: 300 }],
  ['Rani Beauty Parlor ko 2 cream bheje', { intent: 'sale', party: 'Rani Beauty Parlour', product: 'Cream', qty: 2 }],
  ['style studeo ka baaki batao', { intent: 'balance', party: 'Style Studio' }],
  ['face vash ka stock', { intent: 'stock_query', product: 'Face Wash' }],
  // --- incomplete (must still parse the part that was said; engine asks for the rest)
  ['Glow Salon ne diye', { intent: 'payment', party: 'Glow Salon', amount: null }],
  ['Style Studio ko cream bheje', { intent: 'sale', party: 'Style Studio', product: 'Cream', qty: null }],
  ['face wash aaye', { intent: 'stock_in', product: 'Face Wash', qty: null }],
  // --- not a command at all
  ['hmm', { intent: 'unknown' }],
  ['kuch bhi', { intent: 'unknown' }],
  ['namaste', { intent: 'unknown' }],
];

console.log(`Part 1: ${CASES.length} sentences`);
for (const [text, want] of CASES) {
  const r = parse(text, ctx);
  const got = {
    intent: r.intent, party: r.party.name, product: r.product.name, qty: r.qty, total: r.total, paid: r.paid, amount: r.amount, date: r.date,
  };
  for (const k of Object.keys(want)) {
    const w = want[k]; const g = got[k] === undefined ? null : got[k];
    ok(g === w, `"${text}" -> ${k}`, `expected ${JSON.stringify(w)} got ${JSON.stringify(g)}`);
  }
}

console.log('Part 1b: number words');
const num = (s) => { const n = parseNumbers(tokenize(s)); return n.length ? n[0].value : null; };
[['do hazaar', 2000], ['paanch sau', 500], ['dedh hazaar', 1500], ['dhai sau', 250], ['ek lakh', 100000], ['bees', 20], ['pachchis', 25], ['saadhe teen sau', 350],
  ['twenty five', 25], ['1,200', 1200], ['teen hazaar paanch sau', 3500], ['sau', 100]].forEach(([s, v]) => ok(num(s) === v, `number "${s}"`, `got ${num(s)}`));

// ------------------------------------------------------------------ Part 2: conversations
console.log('Part 2: conversations');
const e = require('../src/engine');
const SID = 'test';
const say = (t, o) => e.handle(SID, t, o);
const bal = (name) => { const p = store.load().parties.find((x) => x.name === name); return store.balance(p.id); };
const stk = (name) => { const p = store.load().products.find((x) => x.name === name); return store.stockOf(p.id); };

let r = say('Glow Salon ko 10 face wash bheje, 2000 mein se 1200 mile');
ok(r.status === 'confirm' && /1,600/.test(r.say), 'sale asks confirmation with new balance', r.say);
ok(bal('Glow Salon') === 800 && stk('Face Wash') === 50, 'nothing saved before haan');
r = say('haan');
ok(r.status === 'saved', 'haan saves');
ok(bal('Glow Salon') === 1600 && stk('Face Wash') === 40, 'balance and stock updated by code', `${bal('Glow Salon')} ${stk('Face Wash')}`);
r = say('entry hatao');
ok(r.status === 'undone' && bal('Glow Salon') === 800 && stk('Face Wash') === 50, 'undo restores balance and stock');

say('Glow Salon ko 3 cream bheje'); r = say('nahi');
ok(r.status === 'discarded' && stk('Cream') === 30, 'nahi discards');

r = say('Glow Salon ne diye'); ok(r.status === 'ask', 'missing amount is asked');
r = say('paanch sau'); ok(r.status === 'confirm', 'amount slot filled'); r = say('haan');
ok(bal('Glow Salon') === 300, 'payment saved', String(bal('Glow Salon')));

r = say('Glow Salon ko 500 face wash bheje'); ok(r.status === 'confirm' && r.warn, 'low stock warning', r.say); say('nahi');
r = say('Glow Salon ne 9000 diye'); ok(r.status === 'confirm' && r.warn, 'overpayment warning', r.say); say('nahi');
r = say('Glow Salon ne 500000 diye'); ok(r.warn, 'huge amount warns'); say('nahi');

r = say('Ramesh ne 450 rupaye ka saman liya, 200 de diye');
ok(r.status === 'ask' && /नया/.test(r.say), 'new party is asked about', r.say);
r = say('haan'); ok(r.status === 'confirm', 'new party then confirm'); r = say('haan');
ok(bal('Ramesh') === 250, 'new party created with balance', String(bal('Ramesh')));
e.undo(); ok(!store.load().parties.some((p) => p.name === 'Ramesh'), 'undo removes the party it created');

r = say('Glow ka kitna baaki hai');
ok(/Glow Salon/.test(r.say) || r.status === 'ask', 'partial name resolves or asks', r.say);
if (r.status === 'ask') say('haan');

r = say('Style Studio ko cream bheje'); ok(r.status === 'ask', 'missing quantity asked'); r = say('teen'); ok(r.status === 'confirm', 'quantity filled');
r = say('haan'); ok(stk('Cream') === 27, 'stock reduced by qty'); e.undo();

r = say('Kal subah Rani Beauty Parlour ko 5 cream deni hai'); say('haan');
const snap = e.snapshot();
ok(snap.deliveries.length === 1 && snap.deliveries[0].isTomorrow && snap.deliveries[0].qty === 5, 'delivery saved for tomorrow', JSON.stringify(snap.deliveries));

r = say('Rani Beauty Parlour ko yaad dilao'); ok(r.status === 'confirm', 'reminder asks first');
ok(!r.link, 'no link before haan'); r = say('haan');
ok(r.link && r.link.startsWith('https://wa.me/') && r.link.includes('text='), 'reminder link after haan');

r = say(''); ok(r.status === 'error', 'empty transcript -> not understood');
r = say('Glow Salon ka baaki', { confidence: 0.2 }); ok(r.lowConfidence, 'low confidence rejected');
r = say('blah blah'); ok(r.status === 'error' && /समझ नहीं आया/.test(r.say), 'gibberish -> not understood');
say('Style Studio ko 2 cream bheje'); r = e.timeout(SID); ok(r.status === 'discarded', 'timeout discards pending entry');
ok(e.snapshot().recent.every((t) => !/Style Studio: 2 Cream/.test(t.label)), 'timeout saved nothing');
r = say('Glow Salon ne 100 diye'); r = say('kuch aur'); ok(r.status === 'confirm', 'unclear answer re-asks the confirmation');
say('nahi');
ok(e.undo().status !== undefined, 'undo with history works');

fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
console.log(`\n${pass} checks passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
