'use strict';
// ALL spoken / shown text lives here. To add Bengali or Tamil, copy this file to bn.js / ta.js,
// translate the strings, and set LANG=bn (see src/lang/index.js). Replies stay short (< ~15 words).
const n = (x) => (Math.round(x * 100) / 100).toLocaleString('en-IN');
const owe = (b) => (b < 0 ? `${n(-b)} रुपये एडवांस` : `${n(b)} रुपये बाकी`);
const oweShort = (b) => (b < 0 ? `एडवांस ₹${n(-b)}` : `बाकी ₹${n(b)}`);
const DAY = ['आज', 'कल', 'परसों'];
const PART = { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' };
const when = (offset, part) => [offset == null ? '' : (DAY[offset] || `${offset} दिन बाद`), part ? PART[part] : ''].filter(Boolean).join(' ');

module.exports = {
  code: 'hi-IN',
  appName: 'दुकान बोल',
  notUnderstood: 'मुझे समझ नहीं आया, कृपया दोबारा बोलें',
  lowConfidence: 'ठीक से सुनाई नहीं दिया, कृपया दोबारा बोलें',
  done: 'हो गया',
  discarded: 'ठीक है, दोबारा बोलें',
  nothingSaved: 'कुछ सेव नहीं किया',
  yesNoPlease: 'हाँ या नहीं बोलें',
  undone: () => 'पिछली एंट्री हटा दी',
  nothingToUndo: 'हटाने के लिए कोई एंट्री नहीं है',
  askAmountPaid: 'कितने रुपये मिले?',
  askAmount: 'कितने रुपये का सामान?',
  askQty: (product) => `${product} कितना?`,
  askProduct: 'कौन सा सामान?',
  askParty: 'किसके नाम पर लिखूँ?',
  askPartyQuery: 'किसका बाकी बताऊँ?',
  notFound: (name) => `${name} नहीं मिला।`,
  askNewParty: (name) => `${name} नया है, जोड़ना है?`,
  askMaybeParty: (name) => `${name} बोला क्या?`,
  askChoose: (names) => `${names.join(' या ')}?`,
  askBigAmount: (amt) => `${n(amt)} रुपये बहुत ज़्यादा है, पक्का लिखूँ?`,
  warnOverpaid: (paid, total) => `${n(paid)} मिले, पर कुल ${n(total)} है। फिर भी लिखूँ?`,
  warnLowStock: (have) => `स्टॉक कम है, सिर्फ ${n(have)} है। फिर भी लिखूँ?`,
  partyAdded: (name) => `${name} जोड़ दिया`,
  balance: (name, bal) => (bal > 0 ? `${name} का ${n(bal)} रुपये बाकी है।` : bal < 0 ? `${name} का ${n(-bal)} रुपये एडवांस है।` : `${name} का कुछ बाकी नहीं है।`),
  stock: (name, q) => `${name} ${n(q)} है।`,
  duesList: (rows) => (rows.length ? `बाकी: ${rows.slice(0, 3).map((r) => `${r.name} ${n(r.bal)}`).join(', ')}।${rows.length > 3 ? ` और ${rows.length - 3}।` : ''}` : 'किसी का बाकी नहीं है।'),
  confirmSale: (p, bal) => `${p}, ${owe(bal)}। सही है?`,
  confirmPayment: (p, amt, bal) => `${p}, ${n(amt)} रुपये जमा। ${owe(bal)}। सही है?`,
  confirmStockIn: (prod, q, total) => `${prod} ${n(q)} जोड़ूँ? कुल ${n(total)} होगा। सही है?`,
  confirmDelivery: (p, q, prod, off, part) => `${when(off, part) || 'जल्द'} ${p} को ${q ? n(q) + ' ' : ''}${prod}। सही है?`,
  confirmRemind: (p, bal) => `${p} को ${n(bal)} रुपये की याद दिलाऊँ?`,
  remindNothing: (p) => `${p} का कुछ बाकी नहीं है।`,
  reminderText: (p, bal, shop) => `नमस्ते ${p}, ${shop} की तरफ से याद दिलाना था कि ${n(bal)} रुपये बाकी हैं। कृपया सुविधा से भेज दें। धन्यवाद!`,
  reminderReady: 'संदेश तैयार है, व्हाट्सऐप खोलें',
  detailSale: (p, q, prod, total, paid, bal) => `${p}: ${q ? n(q) + ' ' + prod : 'सामान'} · कुल ₹${n(total)} · मिले ₹${n(paid)} · ${oweShort(bal)}`,
  detailPayment: (p, amt, bal) => `${p}: ₹${n(amt)} मिले · ${oweShort(bal)}`,
  detailStockIn: (prod, q, total) => `${prod}: +${n(q)} · कुल ${n(total)}`,
  detailDelivery: (p, q, prod, off, part) => `${p}: ${q ? n(q) + ' ' : ''}${prod} · ${when(off, part) || 'तारीख़ तय नहीं'}`,
  when,
  fmt: n,
  shopName: 'दुकान',
};
