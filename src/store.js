'use strict';
// Tiny JSON-file store (no database server, no native modules, so `docker compose up` stays simple).
// Balances and stock are ALWAYS computed from ledger / movement rows, never stored.
const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

function seed() {
  const day = 86400000; const now = Date.now();
  const db = {
    seq: 100,
    parties: [
      { id: 1, name: 'Glow Salon', aliases: ['ग्लो सैलून', 'ग्लो सलून', 'ग्लो सैलॉन', 'क्लो सैलून', 'ग्लोसैलून', 'प्ले सैलून'], type: 'SALON', phone: '' },
      { id: 2, name: 'Rani Beauty Parlour', aliases: ['रानी ब्यूटी पार्लर', 'रानी पार्लर', 'रानी ब्यूटी'], type: 'SALON', phone: '' },
      { id: 3, name: 'Style Studio', aliases: ['स्टाइल स्टूडियो', 'स्टाइल स्टुडियो'], type: 'SALON', phone: '' },
      { id: 4, name: 'Sunita Ji', aliases: ['सुनीता जी'], type: 'CUSTOMER', phone: '' },
    ],
    products: [
      { id: 1, name: 'Face Wash', aliases: ['facewash', 'फेस वॉश', 'फेस वाश'], price: 200, unit: 'pcs' },
      { id: 2, name: 'Cream', aliases: ['क्रीम'], price: 350, unit: 'pcs' },
      { id: 3, name: 'Shampoo', aliases: ['शैम्पू', 'शेम्पू'], price: 180, unit: 'pcs' },
      { id: 4, name: 'Hair Serum', aliases: ['हेयर सीरम', 'serum'], price: 450, unit: 'pcs' },
      { id: 5, name: 'Lipstick', aliases: ['लिपस्टिक'], price: 250, unit: 'pcs' },
    ],
    stock: [], ledger: [], deliveries: [], reminders: [], txns: [],
  };
  const mv = (product_id, quantity, reason) => db.stock.push({ id: ++db.seq, product_id, quantity, reason, ts: now - 3 * day, txn: 0 });
  mv(1, 50, 'opening'); mv(2, 30, 'opening'); mv(3, 40, 'opening'); mv(4, 20, 'opening'); mv(5, 25, 'opening');
  const le = (party_id, type, amount, note) => db.ledger.push({ id: ++db.seq, party_id, type, amount, note, ts: now - 2 * day, txn: 0 });
  le(1, 'SALE', 1800, 'opening'); le(1, 'PAYMENT', 1000, 'opening');
  le(2, 'SALE', 700, 'opening');
  le(4, 'SALE', 450, 'opening'); le(4, 'PAYMENT', 250, 'opening');
  return db;
}

let db = null;
function load() {
  if (db) return db;
  try {
    db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const fresh = seed().parties;
    db.parties.forEach((p) => { if (!p.aliases) { const f = fresh.find((x) => x.name === p.name); if (f) p.aliases = f.aliases; } });
  } catch (e) { db = seed(); save(); }
  return db;
}
function save() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, FILE);
  } catch (e) { console.error('could not save data (running in memory only):', e.message); }
}
function reset() { db = seed(); save(); return db; }
const nextId = () => { load(); return ++db.seq; };

function balance(partyId) {
  load();
  return db.ledger.filter((l) => l.party_id === partyId).reduce((s, l) => s + (l.type === 'SALE' ? l.amount : -l.amount), 0);
}
function stockOf(productId) {
  load();
  return db.stock.filter((m) => m.product_id === productId).reduce((s, m) => s + m.quantity, 0);
}

module.exports = { load, save, reset, nextId, balance, stockOf, seed };