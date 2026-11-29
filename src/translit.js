'use strict';
// Devanagari -> rough Latin, plus phonetic keys so that "ग्लो सैलून", "Glo Saloon"
// and "Glow Salon" end up close to each other. No external dependencies.

const IND_VOWEL = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऋ': 'ri' };
const MATRA = { 'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ृ': 'ri' };
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
  'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l',
};
const NUKTA = '़';
const VIRAMA = '्';

function isDev(s) { return /[ऀ-ॿ]/.test(s); }

function devWord(w) {
  const ch = Array.from(w.normalize('NFC'));
  let out = '';
  let seen = 0; // consonants seen so far: Hindi drops the inherent 'a' after the first syllable
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i];
    if (CONS[c] !== undefined) {
      let base = CONS[c];
      if (ch[i + 1] === NUKTA) {
        base = c === 'ड' ? 'r' : c === 'ढ' ? 'rh' : c === 'ज' ? 'z' : c === 'फ' ? 'f' : base;
        i++;
      }
      out += base;
      seen++;
      const nx = ch[i + 1];
      if (nx && MATRA[nx] !== undefined) { out += MATRA[nx]; i++; }
      else if (nx === VIRAMA) { i++; }
      else if (i === ch.length - 1) { /* final inherent vowel is dropped */ }
      else if (seen === 1) out += 'a';
    } else if (IND_VOWEL[c] !== undefined) out += IND_VOWEL[c];
    else if (c === 'ं' || c === 'ँ') out += 'n';
    else if (c === 'ः') out += 'h';
    else if (c === NUKTA || c === VIRAMA) { /* ignore */ }
    else out += c;
  }
  return out;
}

// Normalised spelling: vowels merged, common sound-alikes collapsed.
function plain(s) {
  let t = String(s).split(/\s+/).map((w) => (isDev(w) ? devWord(w) : w)).join(' ').toLowerCase();
  t = t.replace(/[^a-z0-9 ]/g, '');
  t = t.replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/x/g, 'ks');
  t = t.replace(/ck/g, 'k').replace(/chh/g, 'ch').replace(/ch/g, '\u0001').replace(/c([eiy])/g, 's$1').replace(/c/g, 'k').replace(/\u0001/g, 'ch');
  t = t.replace(/y/g, 'i');
  t = t.replace(/aa/g, 'a').replace(/ee|ii/g, 'i').replace(/oo|uu/g, 'u').replace(/ea/g, 'i');
  t = t.replace(/ai|ei/g, 'e').replace(/au|ou/g, 'o');
  t = t.replace(/([a-z])\1+/g, '$1');
  return t.trim();
}

// Consonant skeleton: robust against vowel/accents differences. No spaces.
function skeleton(s) {
  let t = plain(s).replace(/ /g, '');
  t = t.replace(/ch/g, 'C').replace(/sh/g, 's').replace(/[aeiouvh]/g, '').replace(/C/g, 'c');
  return t.replace(/([a-z0-9])\1+/g, '$1');
}

function lev(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function sim(a, b) {
  const L = Math.max(a.length, b.length);
  return L === 0 ? 1 : 1 - lev(a, b) / L;
}

module.exports = { isDev, devWord, plain, skeleton, lev, sim, key: plain };
