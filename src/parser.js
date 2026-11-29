'use strict';
// Rule-based Hindi / Hinglish / English command parser. No API, no model, no keys.
// parse(transcript, {parties, products}) -> structured command. The engine (not this file)
// does all balance and stock arithmetic.
const T = require('./translit');
const { parseNumbers } = require('./numbers');

const DEV_DIGITS = '०१२३४५६७८९';

function normalise(text) {
  let t = String(text || '').normalize('NFC');
  t = t.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  t = t.replace(/(\d),(?=\d{2,3}\b)/g, '$1');
  t = t.replace(/₹|\brs\.?\b|\binr\b/gi, ' rupaye ');
  t = t.replace(/[।|?!.:;"'()]/g, ' ').replace(/,/g, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function tokenize(text) {
  return normalise(text).split(' ').filter(Boolean).map((raw, i) => {
    const low = raw.toLowerCase();
    return { i, raw, low, key: T.plain(raw), p: T.plain(raw), s: T.skeleton(raw) };
  });
}

function kw(list) {
  const p = new Set(); const s = new Set();
  list.split(/\s+/).forEach((w) => { p.add(T.plain(w)); const sk = T.skeleton(w); if (sk.length >= 2) s.add(sk); });
  return { p, s };
}
const has = (set, tok) => set.p.has(tok.p) || (tok.s.length >= 2 && set.s.has(tok.s));
const anyTok = (set, toks) => toks.some((t) => has(set, t));

const KW = {
  remind: kw('yaad yad dilao dilana dilado remind reminder yaaddilao'),
  delivery: kw('deni dena dene denge delivery deliver pahunchani pahunchana pahunchane bhejni bhejna bhejne bhejenge bhejungi bhejunga'),
  stockIn: kw('aaye aaya aayi aayeh aae received receive restock jodo jodna jod add'),
  stock: kw('stock bacha bachi bache available availability maal mal'),
  ask: kw('kitna kitni kitne kya batao bolo dikhao bataiye bataiyega balance total hisab hisaab kaun kiska kiski how much'),
  due: kw('baaki baki bakaya udhaar udhar udhari due pending dena balance'),
  listWho: kw('kiska kiski kiske kaun sabka sabki sabke list sab'),
  sale: kw('bheje bheja bheji bheji bhej becha beche bechi sale sold liya liye li kharida kharidi kharide udhaar udhar sold'),
  paidVerb: kw('diye diya di mile mila mili jama paid pay bhare bhara de gaye gayi'),
  paidOnly: kw('mile mila mili jama paid received bhare bhara'),
  markers: kw('ko ne ka ki ke se'),
  money: kw('rupaye rupaya rupay rupee rupees rs paise'),
  mein: kw('mein me men'),
  seSet: kw('se'),
  yes: kw('haan han ha haa ji jee theek thik sahi yes yeah ok okay correct bilkul kardo karo save'),
  no: kw('nahi nahin nahee na no nope galat mat cancel ruko'),
  today: kw('aaj today'),
  tomorrow: kw('kal tomorrow'),
  dayAfter: kw('parso parson'),
  morning: kw('subah morning savere'),
  afternoon: kw('dopahar afternoon'),
  evening: kw('shaam sham evening'),
  first: kw('pehla pehle pahla first ek one'),
  second: kw('dusra doosra dusre second do two'),
  third: kw('teesra tisra third teen three'),
  filler: kw('please plz zara jara bhai ji sir bhaiya aur or and'),
  unit: kw('piece pieces pcs pc dabba dabbe box packet pack bottle bottles'),
  stopwords: kw('ko ne ka ki ke se mein me ek hai hain tha thi kya ye yeh wo woh aaj kal parso subah shaam dopahar naya nayi ke liye liya diye diya di'),
};

// ---- fuzzy matching of names against the owner's own party / product lists ----
function nameScore(windowToks, name, aliases) {
  const w = windowToks.map((t) => t.p).join(' ');
  const ws = windowToks.map((t) => t.s).join('');
  let best = 0;
  for (const cand of [name, ...(aliases || [])]) {
    const c = T.plain(cand); const cs = T.skeleton(cand);
    let sc = Math.max(T.sim(w, c), 0.92 * T.sim(ws, cs));
    // partial name ("Glow" for "Glow Salon"): every spoken word is a word of the name
    const cw = c.split(' ');
    const ww = windowToks.map((t) => t.p);
    if (ww.length < cw.length && ww.every((x) => x.length >= 3 && cw.some((y) => T.sim(x, y) >= 0.8))) {
      sc = Math.max(sc, 0.6 + 0.1 * (ww.length / cw.length));
    }
    best = Math.max(best, sc);
  }
  return best;
}

function findBest(tokens, list, used, maxWin, skipSet) {
  const cands = new Map(); // id -> {score, start, end}
  for (let len = 1; len <= maxWin; len++) {
    for (let st = 0; st + len <= tokens.length; st++) {
      const win = tokens.slice(st, st + len);
      if (win[win.length - 1].i - win[0].i !== len - 1) continue; // must be contiguous in the sentence
      if (win.some((t) => used.has(t.i) || (skipSet && anyTok(skipSet, [t])) || /^\d+$/.test(t.low))) continue;
      if (win.every((t) => has(KW.stopwords, t))) continue;
      for (const item of list) {
        const sc = nameScore(win, item.name, item.aliases) - (len > 1 ? 0 : 0);
        const cur = cands.get(item.id);
        if (!cur || sc > cur.score + 1e-9 || (Math.abs(sc - cur.score) < 1e-9 && len > cur.len)) {
          cands.set(item.id, { id: item.id, name: item.name, score: sc, start: win[0].i, end: win[len - 1].i, len });
        }
      }
    }
  }
  return [...cands.values()].sort((a, b) => b.score - a.score);
}

function resolve(cands, strong, weak) {
  if (!cands.length || cands[0].score < weak) return { status: 'none' };
  const top = cands[0]; const second = cands[1];
  if (top.score >= strong) {
    if (second && second.score >= strong - 0.08 && second.score >= weak && top.score - second.score < 0.06) {
      return { status: 'ambiguous', options: [top, second].map((c) => ({ id: c.id, name: c.name })), span: top };
    }
    return { status: 'match', id: top.id, name: top.name, score: top.score, span: top };
  }
  const near = cands.filter((c) => c.score >= weak && top.score - c.score < 0.08);
  if (near.length > 1) return { status: 'ambiguous', options: near.slice(0, 3).map((c) => ({ id: c.id, name: c.name })), span: top };
  return { status: 'maybe', id: top.id, name: top.name, score: top.score, span: top };
}

function useSpan(used, span) { for (let k = span.start; k <= span.end; k++) used.add(k); }

function guessNewName(tokens, used) {
  // words before the first ko/ne marker that are not numbers or keywords
  const out = [];
  for (const t of tokens) {
    if (has(KW.markers, t) && out.length) break;
    if (/^\d+$/.test(t.low) || has(KW.stopwords, t) || has(KW.filler, t)) { if (out.length) break; continue; }
    if (used.has(t.i)) continue;
    out.push(t.raw);
    if (out.length === 3) break;
  }
  const name = out.join(' ').trim();
  return name && /[\p{L}]/u.test(name) ? name.replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : '';
}

function dateInfo(tokens) {
  let offset = null;
  if (anyTok(KW.dayAfter, tokens)) offset = 2;
  else if (anyTok(KW.tomorrow, tokens)) offset = 1;
  else if (anyTok(KW.today, tokens)) offset = 0;
  let part = null;
  if (anyTok(KW.morning, tokens)) part = 'morning';
  else if (anyTok(KW.afternoon, tokens)) part = 'afternoon';
  else if (anyTok(KW.evening, tokens)) part = 'evening';
  return { offset, part };
}

function yesNo(text) {
  const toks = tokenize(text);
  const y = toks.some((t) => has(KW.yes, t));
  const n = toks.some((t) => has(KW.no, t));
  if (y && !n) return 'yes';
  if (n && !y) return 'no';
  if (n && y) return toks.findIndex((t) => has(KW.no, t)) < toks.findIndex((t) => has(KW.yes, t)) ? 'no' : 'yes';
  return null;
}

function ordinalChoice(text, count) {
  const toks = tokenize(text);
  if (anyTok(KW.third, toks) && count >= 3) return 2;
  if (anyTok(KW.second, toks) && !anyTok(KW.first, toks)) return 1;
  if (anyTok(KW.first, toks) && !anyTok(KW.second, toks)) return 0;
  return null;
}

// ---- main ----
function parse(text, ctx) {
  const tokens = tokenize(text);
  const out = {
    text, tokens: tokens.map((t) => t.raw), intent: 'unknown', party: { status: 'none' }, product: { status: 'none' },
    qty: null, total: null, paid: null, amount: null, date: null, part: null, numbers: [],
  };
  if (!tokens.length) return out;

  const used = new Set();
  const nums = parseNumbers(tokens);
  nums.forEach((n) => { for (let k = n.start; k <= n.end; k++) used.add(k); });
  const numUsed = new Set(used);
  const numberless = tokens.filter((t) => !numUsed.has(t.i));

  const isRemind = anyTok(KW.remind, tokens);
  const isDelivery = anyTok(KW.delivery, tokens);
  const isStockIn = anyTok(KW.stockIn, tokens);
  const hasStockWord = anyTok(KW.stock, tokens);
  const hasAsk = anyTok(KW.ask, tokens);
  const hasDue = anyTok(KW.due, tokens);
  const hasSale = anyTok(KW.sale, tokens);
  const hasPaid = anyTok(KW.paidVerb, tokens);
  const hasMoneyWord = anyTok(KW.money, tokens);

  // products first (their words must not be eaten as a party name), then party
  const prodCands = findBest(numberless, ctx.products, new Set(numUsed), 3, null);
  const prod = resolve(prodCands, 0.8, 0.72);
  const prodUsed = new Set(numUsed);
  if (prod.status !== 'none') useSpan(prodUsed, prod.span);

  const partyCands = findBest(numberless, ctx.parties, prodUsed, 4, null);
  let party = resolve(partyCands, 0.78, 0.6);
  if (party.status === 'maybe' && !isStockIn && (hasSale || hasPaid || hasDue || isDelivery || isRemind)) {
    // Looks a bit like an existing party; remember the spoken name in case the owner says "nahi" (= it is a new party).
    const alt = guessNewName(tokens, prodUsed);
    if (alt) party.altName = alt;
  }
  if (party.status === 'none' && !isStockIn && (!hasStockWord || hasSale || hasPaid) && !anyTok(KW.listWho, tokens)) {
    const nm = guessNewName(tokens, prodUsed);
    if (nm && (hasSale || hasPaid || hasDue || isDelivery || isRemind)) party = { status: 'new', newName: nm };
  }
  const partyUsed = new Set(prodUsed);
  if (party.span) useSpan(partyUsed, party.span);
  out.party = party; out.product = prod;
  const hasParty = party.status !== 'none';
  const hasProduct = prod.status !== 'none';

  // quantity = number right next to the product (before it preferred)
  let qtyNum = null;
  if (hasProduct) {
    const s = prod.span.start; const e = prod.span.end;
    const skipUnit = (idx, dir) => { while (tokens[idx] && has(KW.unit, tokens[idx])) idx += dir; return idx; };
    const before = nums.find((n) => n.end === skipUnit(s - 1, -1));
    const after = nums.find((n) => n.start === skipUnit(e + 1, 1));
    const afterIsMoney = after && tokens[after.end + 1] && (has(KW.money, tokens[after.end + 1]));
    qtyNum = before || (after && !afterIsMoney ? after : null);
    if (qtyNum && qtyNum.value >= 100000) qtyNum = null;
  }
  if (qtyNum) out.qty = qtyNum.value;
  const moneyNums = nums.filter((n) => n !== qtyNum);
  out.numbers = nums.map((n) => n.value);

  // ---- intent ----
  let intent = 'unknown';
  if (isRemind && hasParty) intent = 'remind';
  else if (isRemind) intent = 'remind';
  else if (isDelivery && (hasParty || hasProduct) && !(hasSale && !dateInfo(tokens).offset && dateInfo(tokens).offset !== 0)) intent = 'delivery';
  else if (isStockIn && hasProduct && !hasAsk) intent = 'stock_in';
  else if ((hasStockWord || (hasProduct && !hasParty && hasAsk)) && hasProduct && !hasPaid && !isStockIn) intent = 'stock_query';
  else if (hasDue && hasAsk && !hasProduct && !hasParty && anyTok(KW.listWho, tokens)) intent = 'dues_list';
  else if (hasDue && hasAsk && hasParty) intent = 'balance';
  else if (hasDue && hasParty && !moneyNums.length) intent = 'balance';
  else if (hasProduct && hasParty && (qtyNum || moneyNums.length || hasSale || hasPaid)) intent = 'sale';
  else if (hasProduct && !hasParty && isStockIn) intent = 'stock_in';
  else if (hasParty && hasSale && !hasPaid) intent = 'sale';
  else if (hasParty && hasSale) intent = 'sale';
  else if (hasParty && hasPaid && !hasProduct) intent = 'payment';
  else if (hasParty && moneyNums.length && hasMoneyWord) intent = 'payment';
  else if (hasParty && hasAsk) intent = 'balance';
  else if (hasStockWord && !hasProduct) intent = 'stock_query';
  out.intent = intent;

  // ---- amounts ----
  const vals = moneyNums.map((n) => ({ v: n.value, start: n.start, end: n.end }));
  const paidIdx = (n) => tokens.slice(n.end + 1, n.end + 4).some((t) => has(KW.paidOnly, t))
    || (tokens[n.end + 1] && has(KW.money, tokens[n.end + 1]) && tokens.slice(n.end + 2, n.end + 5).some((t) => has(KW.paidOnly, t)));
  if (intent === 'payment') {
    out.amount = vals.length ? vals[vals.length - 1].v : null;
  } else if (intent === 'sale') {
    if (vals.length >= 2) {
      const mein = tokens.some((t) => has(KW.mein, t)) && tokens.some((t) => has(KW.seSet, t));
      let paid; let total;
      const paidByVerb = vals.find((n) => paidIdx(n));
      if (mein || !paidByVerb) { total = vals[0].v; paid = vals[1].v; if (!mein && vals[1].v > vals[0].v) { total = vals[1].v; paid = vals[0].v; } }
      else { paid = paidByVerb.v; total = (vals.find((n) => n !== paidByVerb) || vals[0]).v; }
      out.total = total; out.paid = paid;
    } else if (vals.length === 1) {
      if (paidIdx(vals[0]) && hasProduct) out.paid = vals[0].v;
      else if (paidIdx(vals[0])) { out.intent = 'payment'; out.amount = vals[0].v; }
      else out.total = vals[0].v;
    }
  }
  // sale needs something sold: a product or an amount
  if (out.intent === 'sale' && !hasProduct && out.total == null && out.paid == null) out.intent = hasParty ? 'unknown' : 'unknown';

  // delivery quantity when the number sits right next to product is already in qty
  const d = dateInfo(tokens);
  out.date = d.offset; out.part = d.part;
  return out;
}

module.exports = { parse, tokenize, yesNo, ordinalChoice, normalise, nameScore, KW, has, anyTok, dateInfo };