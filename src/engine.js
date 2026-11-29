'use strict';
// Conversation engine. The parser only understands words; THIS file decides what to say,
// does every balance / stock calculation, and writes to the store, and only after "haan".
const store = require('./store');
const P = require('./parser');
const { parseNumbers } = require('./numbers');
const L = require('./lang');

const TZ_OFFSET_MIN = Number(process.env.TZ_OFFSET_MIN || 330);
const BIG_AMOUNT = Number(process.env.BIG_AMOUNT || 100000);
const sessions = new Map();

const sess = (id) => { const k = id || 'default'; if (!sessions.has(k)) sessions.set(k, { await: null }); return sessions.get(k); };
const ctx = () => { const db = store.load(); return { parties: db.parties, products: db.products }; };
const partyName = (d) => (d.party.name || d.party.newName || '');
const reply = (o) => ({ status: 'answer', buttons: null, options: null, link: null, ...o, display: o.display || o.say });

const isoDay = (offset) => new Date(Date.now() + TZ_OFFSET_MIN * 60000 + (offset || 0) * 86400000).toISOString().slice(0, 10);

function looksLikeUndo(text) {
  const t = P.tokenize(text).map((x) => x.p);
  return t.some((w) => ['undo', 'hatao', 'hata', 'wapas', 'vapas', 'delete'].includes(w));
}

// ---------------------------------------------------------------- reading helpers
function partyBal(d) { return d.party.id ? store.balance(d.party.id) : 0; }
function stockNow(d) { return d.product.id ? store.stockOf(d.product.id) : 0; }
function productPrice(d) { const p = store.load().products.find((x) => x.id === d.product.id); return p ? p.price : null; }

function fromParse(p) {
  return {
    intent: p.intent, party: p.party, product: p.product,
    qty: p.qty, total: p.total, paid: p.paid, amount: p.amount, offset: p.date, part: p.part,
  };
}

// ---------------------------------------------------------------- questions (set await state)
function ask(s, aw, say, extra) {
  s.await = aw;
  return reply({ status: 'ask', say, ...extra });
}

// Walks the draft; returns a question reply if something is missing / unclear, else null.
function missing(s, d) {
  const needsParty = ['sale', 'payment', 'balance', 'delivery', 'remind'].includes(d.intent);
  const needsProduct = ['stock_in', 'stock_query', 'delivery'].includes(d.intent);
  const writeIntent = ['sale', 'payment', 'delivery'].includes(d.intent);

  for (const field of ['party', 'product']) {
    if (field === 'party' && !needsParty) continue;
    if (field === 'product' && !needsProduct) continue;
    const x = d[field];
    const label = x.name || x.newName;
    if (x.status === 'none') {
      return ask(s, { type: 'slot', field, draft: d }, field === 'party' ? (d.intent === 'balance' || d.intent === 'remind' ? L.askPartyQuery : L.askParty) : L.askProduct);
    }
    if (x.status === 'new' && field === 'party') {
      if (!writeIntent) {
        d.party = { status: 'none' };
        return ask(s, { type: 'slot', field, draft: d }, `${L.notFound(label)} ${L.askPartyQuery}`);
      }
      return ask(s, { type: 'newparty', draft: d }, L.askNewParty(label), { buttons: 'yesno' });
    }
    if (x.status === 'maybe') return ask(s, { type: 'maybe', field, draft: d }, L.askMaybeParty(label), { buttons: 'yesno' });
    if (x.status === 'ambiguous') {
      return ask(s, { type: 'choose', field, draft: d }, L.askChoose(x.options.map((o) => o.name)), { buttons: 'choose', options: x.options.map((o) => o.name) });
    }
  }
  if (d.intent === 'payment' && d.amount == null) return ask(s, { type: 'slot', field: 'amount', draft: d }, L.askAmountPaid);
  if (d.intent === 'stock_in' && d.qty == null) return ask(s, { type: 'slot', field: 'qty', draft: d }, L.askQty(d.product.name));
  if (d.intent === 'sale') {
    if (d.product.status === 'match' && d.qty == null) return ask(s, { type: 'slot', field: 'qty', draft: d }, L.askQty(d.product.name));
    if (d.product.status !== 'match' && d.total == null) return ask(s, { type: 'slot', field: 'total', draft: d }, L.askAmount);
    if (d.product.status === 'match' && d.total == null && productPrice(d) == null) return ask(s, { type: 'slot', field: 'total', draft: d }, L.askAmount);
  }
  return null;
}

// ---------------------------------------------------------------- finish: answer / confirm
function finish(s, d) {
  s.await = null;
  const q = missing(s, d);
  if (q) return q;

  switch (d.intent) {
    case 'balance': return reply({ say: L.balance(partyName(d), partyBal(d)), tick: true });
    case 'stock_query': return reply({ say: L.stock(d.product.name, stockNow(d)), tick: true });
    case 'dues_list': {
      const db = store.load();
      const rows = db.parties.map((p) => ({ name: p.name, bal: store.balance(p.id) })).filter((r) => r.bal > 0).sort((a, b) => b.bal - a.bal);
      return reply({ say: L.duesList(rows), display: rows.length ? rows.map((r) => `${r.name}: ₹${L.fmt(r.bal)}`).join('\n') : L.duesList(rows), tick: true });
    }
    default: break;
  }

  // ----- write intents: compute, validate, then ask "sahi hai?"
  const bal = partyBal(d);
  let prompt; let detail; let warn = null;
  if (d.intent === 'sale') {
    const price = d.product.status === 'match' ? productPrice(d) : null;
    if (d.total == null) { d.total = d.qty * price; d.priceUsed = price; }
    if (d.paid == null) d.paid = 0;
    const after = bal + d.total - d.paid;
    prompt = L.confirmSale(partyName(d), after);
    detail = L.detailSale(partyName(d), d.product.status === 'match' ? d.qty : null, d.product.name, d.total, d.paid, after) + (d.priceUsed ? ` (रेट ₹${L.fmt(d.priceUsed)})` : '');
    if (d.paid > d.total) warn = L.warnOverpaid(d.paid, d.total);
    else if (d.product.status === 'match' && stockNow(d) < d.qty) warn = L.warnLowStock(stockNow(d));
    else if (d.total >= BIG_AMOUNT) warn = L.askBigAmount(d.total);
  } else if (d.intent === 'payment') {
    const after = bal - d.amount;
    prompt = L.confirmPayment(partyName(d), d.amount, after);
    detail = L.detailPayment(partyName(d), d.amount, after);
    if (d.amount > Math.max(bal, 0)) warn = L.warnOverpaid(d.amount, Math.max(bal, 0));
    else if (d.amount >= BIG_AMOUNT) warn = L.askBigAmount(d.amount);
  } else if (d.intent === 'stock_in') {
    const total = stockNow(d) + d.qty;
    prompt = L.confirmStockIn(d.product.name, d.qty, total);
    detail = L.detailStockIn(d.product.name, d.qty, total);
  } else if (d.intent === 'delivery') {
    prompt = L.confirmDelivery(partyName(d), d.qty, d.product.name, d.offset, d.part);
    detail = L.detailDelivery(partyName(d), d.qty, d.product.name, d.offset, d.part);
  } else if (d.intent === 'remind') {
    if (bal <= 0) return reply({ say: L.remindNothing(partyName(d)), tick: true });
    prompt = L.confirmRemind(partyName(d), bal);
    detail = prompt;
  } else {
    return reply({ status: 'error', say: L.notUnderstood });
  }
  const say = warn || prompt;
  s.await = { type: 'confirm', draft: d, warned: !!warn, detail, prompt, say };
  return reply({ status: 'confirm', say, display: warn ? `${warn}\n${detail}` : `${prompt}\n${detail}`, buttons: 'yesno', warn: !!warn });
}

// ---------------------------------------------------------------- commit (the only place that writes)
function commit(d) {
  const db = store.load();
  const txn = { id: store.nextId(), ts: Date.now(), label: '', ledger: [], stock: [], deliveries: [], parties: [] };
  const now = Date.now();
  if (d.party.status === 'new' || (d.party.status === 'match' && !d.party.id)) {
    const p = { id: store.nextId(), name: d.party.newName, type: 'CUSTOMER', phone: '' };
    db.parties.push(p); txn.parties.push(p.id); d.party = { status: 'match', id: p.id, name: p.name };
  }
  const addLedger = (type, amount, note) => { const r = { id: store.nextId(), party_id: d.party.id, type, amount, note, ts: now, txn: txn.id }; db.ledger.push(r); txn.ledger.push(r.id); };
  const addStock = (q, reason) => { const r = { id: store.nextId(), product_id: d.product.id, quantity: q, reason, ts: now, txn: txn.id }; db.stock.push(r); txn.stock.push(r.id); };

  if (d.intent === 'sale') {
    addLedger('SALE', d.total, d.product.status === 'match' ? `${d.qty} ${d.product.name}` : 'सामान');
    if (d.paid > 0) addLedger('PAYMENT', d.paid, 'sale ke saath');
    if (d.product.status === 'match') addStock(-d.qty, `sale: ${partyName(d)}`);
    txn.label = L.detailSale(partyName(d), d.product.status === 'match' ? d.qty : null, d.product.name, d.total, d.paid, store.balance(d.party.id));
  } else if (d.intent === 'payment') {
    addLedger('PAYMENT', d.amount, 'payment');
    txn.label = L.detailPayment(partyName(d), d.amount, store.balance(d.party.id));
  } else if (d.intent === 'stock_in') {
    addStock(d.qty, 'stock aaya');
    txn.label = L.detailStockIn(d.product.name, d.qty, store.stockOf(d.product.id));
  } else if (d.intent === 'delivery') {
    const r = { id: store.nextId(), party_id: d.party.id, product_id: d.product.id, qty: d.qty, due: d.offset == null ? null : isoDay(d.offset), part: d.part, status: 'pending', ts: now, txn: txn.id };
    db.deliveries.push(r); txn.deliveries.push(r.id);
    txn.label = L.detailDelivery(partyName(d), d.qty, d.product.name, d.offset, d.part);
  }
  db.txns.push(txn);
  store.save();
  return txn;
}

function reminderLink(d) {
  const db = store.load();
  const party = db.parties.find((p) => p.id === d.party.id);
  const bal = store.balance(d.party.id);
  const text = L.reminderText(party.name, bal, L.shopName);
  db.reminders.push({ id: store.nextId(), party_id: party.id, amount: bal, text, ts: Date.now() });
  store.save();
  const phone = (party.phone || '').replace(/\D/g, '');
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

function saved(d) {
  if (d.intent === 'remind') {
    return reply({ status: 'saved', say: L.reminderReady, display: L.reminderReady, link: reminderLink(d), tick: true });
  }
  const txn = commit(d);
  return reply({ status: 'saved', say: L.done, display: `${L.done}\n${txn.label}`, tick: true, undoable: true });
}

// ---------------------------------------------------------------- answers to our own questions
function number(text) {
  const nums = parseNumbers(P.tokenize(text));
  return nums.length ? nums[0].value : null;
}

function handleAwait(s, text) {
  const aw = s.await;
  const d = aw.draft;
  const yn = P.yesNo(text);

  if (aw.type === 'confirm') {
    if (yn === 'yes') { s.await = null; return saved(d); }
    if (yn === 'no') { s.await = null; return reply({ status: 'discarded', say: L.discarded }); }
    // something else: a brand-new command replaces the pending one, otherwise re-ask
    const p = P.parse(text, ctx());
    if (p.intent !== 'unknown') { s.await = null; return null; }
    return reply({ status: 'confirm', say: L.yesNoPlease, display: `${L.yesNoPlease}\n${aw.detail}`, buttons: 'yesno', warn: aw.warned });
  }

  if (aw.type === 'newparty' || aw.type === 'maybe') {
    const field = aw.field || 'party';
    if (yn === 'yes') {
      if (aw.type === 'newparty') d.party = { status: 'match', id: null, name: d.party.newName, newName: d.party.newName };
      else d[field] = { ...d[field], status: 'match' };
      return finish(s, d);
    }
    if (yn === 'no') {
      // "Rani Beauty Parlour bola kya?" -> "nahi" means the spoken name is a NEW party, so offer to add it.
      if (field === 'party' && d.party && d.party.altName) d[field] = { status: 'new', newName: d.party.altName };
      else d[field] = { status: 'none' };
      return finish(s, d);
    }
    return reply({ status: 'ask', say: L.yesNoPlease, buttons: 'yesno' });
  }

  if (aw.type === 'choose') {
    const opts = d[aw.field].options;
    let idx = P.ordinalChoice(text, opts.length);
    if (idx == null) {
      const toks = P.tokenize(text);
      const scored = opts.map((o, i) => ({ i, sc: P.nameScore(toks, o.name, []) })).sort((a, b) => b.sc - a.sc);
      if (scored[0].sc >= 0.5 && (!scored[1] || scored[0].sc - scored[1].sc > 0.1)) idx = scored[0].i;
    }
    if (idx == null || !opts[idx]) return reply({ status: 'ask', say: L.askChoose(opts.map((o) => o.name)), buttons: 'choose', options: opts.map((o) => o.name) });
    d[aw.field] = { status: 'match', id: opts[idx].id, name: opts[idx].name };
    return finish(s, d);
  }

  if (aw.type === 'slot') {
    const f = aw.field;
    if (f === 'amount' || f === 'total' || f === 'qty') {
      const v = number(text);
      if (v == null || v <= 0) { const p = P.parse(text, ctx()); if (p.intent !== 'unknown' && p.intent !== 'payment') { s.await = null; return null; } return reply({ status: 'ask', say: `${L.notUnderstood}`, display: L.notUnderstood }); }
      d[f] = v;
      return finish(s, d);
    }
    // party / product by name
    const p = P.parse(text, ctx());
    const cand = f === 'party' ? p.party : p.product;
    if (cand.status !== 'none') { d[f] = cand; return finish(s, d); }
    if (f === 'party') {
      const nm = text.trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());
      if (/[\p{L}]/u.test(nm) && p.intent === 'unknown') { d.party = { status: 'new', newName: nm }; return finish(s, d); }
    }
    if (p.intent !== 'unknown') { s.await = null; return null; }
    return reply({ status: 'ask', say: L.notUnderstood, display: L.notUnderstood });
  }
  return null;
}

// ---------------------------------------------------------------- choosing between speech guesses
// The recogniser gives up to 5 guesses. Pick the one that best matches this shop's own
// parties / products and a known command (ties go to the recogniser's own first choice).
function pickAlternative(s, texts) {
  if (!texts || texts.length < 2) return texts && texts[0];
  const aw = s.await;
  if (aw) {
    if (['confirm', 'newparty', 'maybe'].includes(aw.type)) { const hit = texts.find((t) => P.yesNo(t)); return hit || texts[0]; }
    if (aw.type === 'slot' && ['amount', 'total', 'qty'].includes(aw.field)) { const hit = texts.find((t) => number(t) != null); return hit || texts[0]; }
    if (aw.type === 'choose') { const hit = texts.find((t) => P.ordinalChoice(t, 3) != null); return hit || texts[0]; }
  }
  let best = texts[0]; let bestScore = -1;
  texts.forEach((t, i) => {
    const p = P.parse(t, ctx());
    let sc = p.intent !== 'unknown' ? 3 : 0;
    sc += p.party.status === 'match' ? 4 : p.party.status === 'maybe' ? 1 : 0;
    sc += p.product.status === 'match' ? 1.5 : p.product.status === 'maybe' ? 0.5 : 0;
    if (p.numbers && p.numbers.length) sc += 0.5;
    sc -= i * 0.01; // stable: earlier guess wins ties
    if (sc > bestScore) { bestScore = sc; best = t; }
  });
  return best;
}

// ---------------------------------------------------------------- public API
function handle(sessionId, transcript, opts = {}) {
  const s = sess(sessionId);
  let text = String(transcript || '').trim();
  if (opts.alternatives && opts.alternatives.length > 1) text = String(pickAlternative(s, opts.alternatives.map((x) => String(x).trim()).filter(Boolean)) || text).trim();
  const out = (r) => ({ transcript: text, ...r });

  if (!text) return out(reply({ status: 'error', say: L.notUnderstood }));
  if (opts.confidence != null && opts.confidence > 0 && opts.confidence < 0.4) {
    return out(reply({ status: 'error', say: L.lowConfidence, lowConfidence: true }));
  }
  if (looksLikeUndo(text) && !(s.await && P.yesNo(text))) { s.await = null; return out(undo()); }

  if (s.await) {
    const r = handleAwait(s, text);
    if (r) return out(r);
    // fell through: treat as a fresh command
  }
  const p = P.parse(text, ctx());
  if (p.intent === 'unknown') return out(reply({ status: 'error', say: L.notUnderstood }));
  return out(finish(s, fromParse(p)));
}

function answer(sessionId, yn) { return handle(sessionId, yn === 'yes' ? 'haan' : 'nahi'); }
function choose(sessionId, name) { return handle(sessionId, name); }

function timeout(sessionId) {
  const s = sess(sessionId);
  const had = !!s.await;
  s.await = null;
  return reply({ status: 'discarded', say: had ? L.nothingSaved : L.nothingSaved });
}

function undo() {
  const db = store.load();
  const txn = db.txns.pop();
  if (!txn) return reply({ status: 'error', say: L.nothingToUndo });
  db.ledger = db.ledger.filter((r) => r.txn !== txn.id);
  db.stock = db.stock.filter((r) => r.txn !== txn.id);
  db.deliveries = db.deliveries.filter((r) => r.txn !== txn.id);
  db.parties = db.parties.filter((p) => !txn.parties.includes(p.id));
  store.save();
  return reply({ status: 'undone', say: L.undone(''), display: `${L.undone('')}\n${txn.label}`, tick: true });
}

function snapshot() {
  const db = store.load();
  const pn = (id) => (db.parties.find((p) => p.id === id) || {}).name || '';
  const prn = (id) => (db.products.find((p) => p.id === id) || {}).name || '';
  const today = isoDay(0); const tomorrow = isoDay(1);
  return {
    parties: db.parties.map((p) => ({ id: p.id, name: p.name, type: p.type, balance: store.balance(p.id) })),
    products: db.products.map((p) => ({ id: p.id, name: p.name, price: p.price, stock: store.stockOf(p.id) })),
    deliveries: db.deliveries.filter((d) => d.status === 'pending').map((d) => ({ id: d.id, party: pn(d.party_id), product: prn(d.product_id), qty: d.qty, due: d.due, part: d.part, isTomorrow: d.due === tomorrow, isToday: d.due === today })).sort((a, b) => String(a.due).localeCompare(String(b.due))),
    recent: db.txns.slice(-6).reverse().map((t) => ({ id: t.id, label: t.label })),
    canUndo: db.txns.length > 0,
    today, tomorrow,
  };
}

function markDelivered(id) {
  const db = store.load();
  const d = db.deliveries.find((x) => x.id === id);
  if (d) { d.status = 'done'; store.save(); }
  return !!d;
}

module.exports = { handle, answer, choose, timeout, undo, snapshot, markDelivered, _sessions: sessions };