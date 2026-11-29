'use strict';
// Hindi / Hinglish / English number words -> numbers, in the Indian system
// (sau, hazaar, lakh, crore; dedh, dhai, saadhe). Works on tokens {low, key}.
const { key } = require('./translit');

const ONES = [
  'shunya zero', 'ek', 'do', 'teen tin', 'char chaar chahar', 'panch paanch', 'chhe chhah che chah', 'saat sat', 'aath ath', 'nau',
  'das dus', 'gyarah gyaarah', 'barah baarah', 'terah', 'chaudah', 'pandrah pandra', 'solah', 'satrah', 'atharah athara', 'unnis unees',
];
const TENS = [
  // 20-29
  'bees', 'ikkis ikis', 'baais bais', 'teis teyis', 'chaubis', 'pachchis pachis pacchis', 'chhabbis chabbis', 'sattais satais', 'atthais athais', 'untis unatees',
  // 30-39
  'tees', 'iktis ikatis', 'battis batis', 'taintis tentis', 'chauntis', 'paintis', 'chhattis', 'saintis', 'adtis', 'untalis',
  // 40-49
  'chalis chaalis', 'iktalis', 'bayalis', 'tetalis', 'chauvalis', 'paintalis paitalis', 'chhiyalis', 'saintalis', 'adtalis', 'unchas',
  // 50-59
  'pachas', 'ikyavan', 'bavan baavan', 'tirpan', 'chauvan', 'pachpan', 'chhappan', 'sattavan', 'atthavan', 'unsath',
  // 60-69
  'saath', 'iksath', 'baasath', 'tirsath', 'chausath', 'painsath', 'chhiyasath', 'sadsath', 'adsath', 'unhattar',
  // 70-79
  'sattar', 'ikahattar', 'bahattar', 'tihattar', 'chauhattar', 'pachhattar', 'chhihattar', 'satahattar', 'athahattar', 'unyasi',
  // 80-89
  'assi', 'ikyasi', 'bayasi', 'tirasi', 'chaurasi', 'pachasi', 'chhiyasi', 'sattasi', 'atthasi', 'navasi',
  // 90-99
  'nabbe', 'ikyanave', 'baanave', 'tiranave', 'chauranave', 'pachanave', 'chhiyanave', 'sattanave', 'atthanave', 'ninyanave',
];
const ENGLISH = ('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen ' +
  'sixteen seventeen eighteen nineteen').split(' ');
const ENG_TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const NUM = {};
const ENG_WORDS = new Set();
const add = (spellings, v) => spellings.split(/\s+/).forEach((w) => { if (NUM[key(w)] === undefined) NUM[key(w)] = v; });
ONES.forEach((s, v) => add(s, v));
TENS.forEach((s, i) => add(s, 20 + i));
// Devanagari spellings for the commonest ones (the transliterator also covers the rest)
[['एक', 1], ['दो', 2], ['तीन', 3], ['चार', 4], ['पांच', 5], ['पाँच', 5], ['छह', 6], ['सात', 7], ['आठ', 8], ['नौ', 9], ['दस', 10],
  ['बीस', 20], ['तीस', 30], ['चालीस', 40], ['पचास', 50], ['साठ', 60], ['सत्तर', 70], ['अस्सी', 80], ['नब्बे', 90]].forEach(([w, v]) => add(w, v));
ENGLISH.forEach((w, v) => { NUM[key(w)] = v; ENG_WORDS.add(w); });
Object.entries(ENG_TENS).forEach(([w, v]) => { NUM[key(w)] = v; ENG_WORDS.add(w); });

const MULT = {};
const addM = (spellings, v) => spellings.split(/\s+/).forEach((w) => { MULT[key(w)] = v; });
addM('sau सौ', 100); addM('hazaar hazar hajar हज़ार हजार', 1000); addM('lakh lac laakh लाख', 100000); addM('crore karod karor करोड़ करोड', 10000000);
addM('hundred', 100); addM('thousand', 1000);
const FRAC = {};
'dedh derh डेढ़ डेढ'.split(' ').forEach((w) => { FRAC[key(w)] = 1.5; });
'dhai dhaai ढाई'.split(' ').forEach((w) => { FRAC[key(w)] = 2.5; });
const HALF = new Set(['saadhe', 'sadhe', 'sarhe', 'साढ़े', 'साढे'].map(key));

function tokNum(t) {
  if (/^\d+(\.\d+)?$/.test(t.low)) return { k: 'digit', v: parseFloat(t.low) };
  // plain English words that sound like Hindi number words must not count as numbers
  if (t.low === 'no' || t.low === 'so' || t.low === 'to' || t.low === 'do') {
    if (t.low !== 'do') return null;
  }
  if (MULT[t.key] !== undefined) return { k: 'mult', v: MULT[t.key] };
  if (FRAC[t.key] !== undefined) return { k: 'small', v: FRAC[t.key], en: false };
  if (HALF.has(t.key)) return { k: 'half' };
  if (NUM[t.key] !== undefined) return { k: 'small', v: NUM[t.key], en: ENG_WORDS.has(t.low) };
  return null;
}

// Returns [{value, start, end}] for each number found (token indexes, inclusive).
function parseNumbers(tokens) {
  const out = [];
  let run = null;
  const flush = () => {
    if (run) out.push({ value: Math.round((run.total + run.cur) * 100) / 100, start: run.start, end: run.end });
    run = null;
  };
  const fresh = (i) => ({ start: i, end: i, total: 0, cur: 0, lastSmall: false, lastVal: 0, lastEn: false, solid: false, half: false });

  tokens.forEach((t, i) => {
    const n = tokNum(t);
    if (!n) { flush(); return; }
    if (n.k === 'half') {
      flush(); run = fresh(i); run.half = true; return;
    }
    if (n.k === 'digit' && n.v >= 100) {
      flush(); run = fresh(i); run.cur = n.v; run.solid = true; run.end = i; return;
    }
    if (n.k === 'digit' || n.k === 'small') {
      if (run && run.solid) flush();
      if (run && run.lastSmall) {
        const combine = run.lastEn && n.en && run.lastVal >= 20 && run.lastVal % 10 === 0 && n.v < 10;
        if (combine) { run.cur += n.v; run.lastSmall = false; run.end = i; return; }
        flush();
      }
      if (!run) run = fresh(i);
      run.cur += run.half ? n.v + 0.5 : n.v;
      run.half = false;
      run.lastSmall = true; run.lastVal = n.v; run.lastEn = !!n.en; run.end = i;
      return;
    }
    // multiplier
    if (!run) run = fresh(i);
    if (n.v === 100) run.cur = (run.cur || 1) * 100;
    else { run.total += (run.cur || 1) * n.v; run.cur = 0; }
    run.solid = false; run.lastSmall = false; run.end = i;
  });
  flush();
  return out;
}

module.exports = { parseNumbers, tokNum, NUM, MULT };
