'use strict';
// Dukaan Bol front end. Voice in/out uses the browser's built-in speech APIs (no API key).
// The server only gets text; it decides what to say. We just show it and speak it.
(function () {
  const $ = (id) => document.getElementById(id);
  const LANG = 'hi-IN';
  const CONFIRM_TIMEOUT_MS = 10000;
  const IDLE_TIMEOUT_MS = 8000;

  const el = {
    mic: $('mic'), hint: $('micHint'), reply: $('reply'), icon: $('replyIcon'), say: $('replyText'), detail: $('replyDetail'),
    yesno: $('yesno'), yes: $('yesBtn'), no: $('noBtn'), choices: $('choices'), wa: $('waLink'),
    typed: $('typed'), form: $('typedForm'), undo: $('undoBtn'), reset: $('resetBtn'), banner: $('deliveryBanner'), chips: $('chips'),
  };

  let sid = 'web-' + Math.random().toString(36).slice(2, 10);
  try { sid = sessionStorage.getItem('dbSid') || sid; sessionStorage.setItem('dbSid', sid); } catch (e) { /* storage may be blocked */ }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;
  let rec = null; let starting = false; let listening = false; let timer = null; let waitingForAnswer = false; let busy = false; let hindiVoice = null;

  // ---------------------------------------------------------------- speech out
  function pickVoice() {
    if (!synth) return;
    const v = synth.getVoices();
    hindiVoice = v.find((x) => /^hi/i.test(x.lang)) || null;
  }
  if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

  let speakId = 0;
  function speak(text, done) {
    const myId = ++speakId;
    if (!synth || !text) { if (done) done(); return; }
    try {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANG; if (hindiVoice) u.voice = hindiVoice; u.rate = 0.95;
      let fired = false;
      const fin = () => { if (!fired) { fired = true; if (done && myId === speakId) done(); } };
      u.onend = fin; u.onerror = fin;
      setTimeout(fin, Math.min(12000, 1500 + text.length * 120)); // never get stuck waiting for TTS
      synth.speak(u);
    } catch (e) { if (done) done(); }
  }

  // ---------------------------------------------------------------- UI helpers
  function setReply(kind, icon, say, detail) {
    el.reply.className = 'reply ' + kind;
    el.icon.textContent = icon; el.say.textContent = say; el.detail.textContent = detail || '';
  }
  function hideAsk() { el.yesno.hidden = true; el.choices.hidden = true; el.choices.innerHTML = ''; el.wa.hidden = true; }
  function setMic(state, hint) {
    el.mic.classList.toggle('on', state === 'on'); el.mic.classList.toggle('busy', state === 'busy');
    el.hint.textContent = hint || '';
  }
  function clearTimer() { if (timer) { clearTimeout(timer); timer = null; } }

  // ---------------------------------------------------------------- speech in
  // ONE recogniser, created once and reused, no abort timers: Chrome decides when you have finished.
  // (This is the setup that listened best on the shop laptop. Laptop mics can take a few seconds
  // before sound starts flowing, so we never cut the listening short ourselves.)
  // The only timer is the 10 second countdown while we wait for a haan / nahi answer.
  const cur = { answering: false, gotFinal: false, failed: false, lastText: '', lastAlts: [], lastConf: undefined, seen: [], retries: 0 };
  const IDLE_HINT = 'बोलने के लिए दबाएँ';
  let t0 = 0;
  const mark = (n) => { cur.seen.push(n + ' ' + ((Date.now() - t0) / 1000).toFixed(1) + 's'); const d = document.getElementById('micDebug'); if (d) d.textContent = 'माइक: ' + cur.seen.join(' · '); };
  const PAUSE_MS = 2000; // how long a pause means "I have finished the sentence"
  let pauseTimer = null;
  function clearPause() { if (pauseTimer) { clearTimeout(pauseTimer); pauseTimer = null; } }

  function clearTimer() { if (timer) { clearTimeout(timer); timer = null; } }
  // cancel: throw away whatever is being heard (used when a button is tapped instead)
  function stopListening() { clearTimer(); clearPause(); cur.gotFinal = true; if (rec && listening) { try { rec.abort(); } catch (e) { /* ignore */ } } listening = false; }

  function deliver() {
    if (cur.gotFinal) return;
    cur.gotFinal = true; listening = false; clearTimer(); clearPause();
    const text = cur.lastText;
    el.typed.value = text;
    send('/api/command', { transcript: text, confidence: cur.lastConf, alternatives: cur.lastAlts.length ? cur.lastAlts : [text] });
  }

  function relistenIfStillAnswering() {
    if (cur.answering && timer && !busy && !cur.gotFinal) setTimeout(() => { if (timer && !listening && !busy) listen({ answering: true }); }, 300);
  }

  function ensureRec() {
    if (rec) return rec;
    const r = new SR();
    r.lang = LANG; r.interimResults = true; r.continuous = true; r.maxAlternatives = 5; // continuous: slow speakers are not cut off at the first pause
    r.onstart = () => {
      listening = true; mark('start');
      setMic('on', cur.answering ? 'हाँ या नहीं बोलें…' : 'सुन रहा हूँ…');
      if (!cur.answering) { setReply('listen', '👂', 'बोलिए…', ''); hideAsk(); }
    };
    r.onaudiostart = () => mark('audiostart');
    r.onsoundstart = () => mark('soundstart');
    r.onspeechstart = () => mark('speechstart');
    r.onresult = (e) => {
      // join everything heard so far (with continuous listening Chrome sends several segments)
      const all = Array.from(e.results);
      const text = all.map((x) => (x[0].transcript || '').trim()).join(' ').replace(/\s+/g, ' ').trim();
      const last = all[all.length - 1];
      cur.lastText = text; cur.lastConf = last[0].confidence;
      cur.lastAlts = all.length === 1 ? Array.from(last).map((x) => (x.transcript || '').trim()).filter(Boolean) : [text];
      el.typed.value = text; // live text, so the owner sees it is hearing them
      if (!cur.answering) setReply('listen', '👂', text || 'बोलिए…', 'बोलना पूरा होने पर 2 सेकंड रुकें');
      // finished = a short silence after the last word. Longer for sentences, shorter for haan / nahi.
      clearPause();
      pauseTimer = setTimeout(() => { pauseTimer = null; try { rec.stop(); } catch (err) { deliver(); } }, cur.answering ? 1100 : PAUSE_MS);
    };
    r.onerror = (e) => {
      cur.failed = true; listening = false; setMic('', IDLE_HINT);
      const code = e.error; mark('error:' + code);
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        clearTimer();
        setReply('err', '🔇', 'माइक की अनुमति नहीं मिली', 'एड्रेस बार के आइकन से माइक "Allow" करें, या नीचे टाइप करें।');
        speak('माइक की अनुमति नहीं मिली');
      } else if (code === 'audio-capture') {
        clearTimer(); setReply('err', '🔇', 'माइक नहीं मिला', 'माइक जोड़ें, या नीचे टाइप करें।');
      } else if (code === 'network') {
        clearTimer(); setReply('err', '📶', 'इंटरनेट नहीं है', 'आवाज़ पहचानने के लिए इंटरनेट चाहिए। नीचे टाइप कर सकते हैं।');
      } else if (code === 'no-speech') {
        if (cur.answering && timer) { cur.failed = false; relistenIfStillAnswering(); }
        else if (cur.retries < 2) {
          // Chrome heard no sound for ~8 s. Give the owner two more tries without making them tap again.
          const n = cur.retries + 1; const seenSoFar = cur.seen.slice();
          setReply('listen', '👂', 'बोलिए… (फिर से सुन रहा हूँ)', 'आवाज़ नहीं पकड़ी गई। थोड़ा तेज़ और माइक के पास बोलें।');
          setTimeout(() => { if (!listening && !busy && !starting) { listen({ retries: n }); cur.seen = seenSoFar.concat('retry' + n); } }, 250);
        } else showSilence('no-speech');
      } else if (code !== 'aborted') {
        clearTimer();
        setReply('err', '⚠️', 'मुझे समझ नहीं आया, कृपया दोबारा बोलें', 'तकनीकी कोड: ' + code);
        speak('मुझे समझ नहीं आया, कृपया दोबारा बोलें');
      }
    };
    r.onend = () => {
      listening = false; mark('end');
      if (!cur.gotFinal && !cur.failed && cur.lastText) { deliver(); return; } // Chrome ended without a final result
      if (!cur.gotFinal && !cur.failed && !busy) {
        if (cur.answering && timer) relistenIfStillAnswering(); else showSilence('end');
      }
      if (!busy) setMic('', IDLE_HINT);
    };
    rec = r;
    return r;
  }

  function listen(opts) {
    opts = opts || {};
    if (!SR) { setMic('', 'इस ब्राउज़र में आवाज़ नहीं चलती, नीचे टाइप करें'); el.typed.focus(); return; }
    if (listening || busy || starting) return;
    speakId++; if (synth) synth.cancel();
    t0 = Date.now();
    Object.assign(cur, { answering: !!opts.answering, gotFinal: false, failed: false, lastText: '', lastAlts: [], lastConf: undefined, seen: [], retries: opts.retries || 0 });
    // IMPORTANT: ask the browser for the microphone FIRST, then start recognition. On this laptop the
    // recogniser heard only silence without this step (the mic-test page that worked did exactly this).
    starting = true; setMic('on', 'माइक चालू हो रहा है…');
    warmMic().then(() => { mark('mic-ok'); starting = false; startNow(); }, (err) => {
      starting = false;
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        setMic('', IDLE_HINT);
        setReply('err', '🔇', 'माइक की अनुमति नहीं मिली', 'एड्रेस बार के आइकन से माइक "Allow" करें, या नीचे टाइप करें।');
        speak('माइक की अनुमति नहीं मिली');
      } else { mark('mic-warn:' + (err && err.name)); startNow(); } // no device info: still let the recogniser try
    });
  }

  function startNow() {
    try { ensureRec().start(); } catch (e) {
      rec = null; // a stuck recogniser: build a fresh one and try once more
      try { ensureRec().start(); } catch (e2) { listening = false; setMic('', IDLE_HINT); }
    }
  }

  function warmMic() {
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) return Promise.resolve();
    return navigator.mediaDevices.getUserMedia({ audio: true }).then((st) => { st.getTracks().forEach((t) => t.stop()); });
  }

  function showSilence(code) {
    setReply('err', '🤫', 'कुछ सुनाई नहीं दिया, दोबारा बोलें',
      'माइक से आवाज़ नहीं आई। सही माइक चुना है? ब्लूटूथ हो तो लैपटॉप का माइक आज़माएँ। (कोड: ' + code + ':' + cur.seen.join(',') + ')');
    speak('कुछ सुनाई नहीं दिया, दोबारा बोलें');
  }

  // 10 seconds with no answer to a question: save nothing
  function startConfirmCountdown() {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      if (busy) return;
      stopListening(); setMic('', IDLE_HINT);
      post('/api/timeout', {}).then((r) => { waitingForAnswer = false; hideAsk(); setReply('err', '⏱️', r.say || 'कुछ सेव नहीं किया', ''); speak(r.say); });
    }, CONFIRM_TIMEOUT_MS);
  }

  // ---------------------------------------------------------------- server calls
  function post(url, data) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionId: sid, ...data }) })
      .then((r) => r.json());
  }

  function send(url, data) {
    clearTimer(); busy = true; setMic('busy', 'समझ रहा हूँ…'); hideAsk();
    return post(url, data).then(render).catch(() => {
      busy = false; setMic('', 'बोलने के लिए दबाएँ');
      setReply('err', '⚠️', 'सर्वर से बात नहीं हो पाई', 'थोड़ी देर बाद फिर कोशिश करें।');
    });
  }

  function render(r) {
    busy = false; setMic('', 'बोलने के लिए दबाएँ'); hideAsk();
    if (r.transcript != null && r.transcript !== '') el.typed.value = r.transcript;
    if (r.state) drawState(r.state);
    const confirm = r.status === 'confirm';
    const ask = r.status === 'ask';
    waitingForAnswer = false;
    let kind = 'idle'; let icon = '💬';
    if (r.status === 'error') { kind = 'err'; icon = '⚠️'; }
    else if (r.status === 'discarded') { kind = 'ask'; icon = '✋'; }
    else if (r.warn) { kind = 'warn'; icon = '⚠️'; }
    else if (confirm || ask) { kind = 'ask'; icon = '❓'; }
    else if (r.tick || r.status === 'saved' || r.status === 'undone') { kind = 'ok'; icon = '✅'; }
    setReply(kind, icon, r.say || '', r.display && r.display !== r.say ? r.display.replace(r.say, '').trim() : '');
    if (r.link) { el.wa.href = r.link; el.wa.hidden = false; }
    if (r.buttons === 'yesno') { el.yesno.hidden = false; waitingForAnswer = true; }
    if (r.buttons === 'choose' && r.options) {
      el.choices.hidden = false; waitingForAnswer = true;
      r.options.forEach((name) => {
        const b = document.createElement('button'); b.textContent = name; b.type = 'button';
        b.onclick = () => { stopListening(); send('/api/choose', { name }); };
        el.choices.appendChild(b);
      });
    }
    // speak the reply; for questions, listen for the spoken answer right after
    const pending = waitingForAnswer || ask;
    speak(r.say, () => { if (pending) { startConfirmCountdown(); listen({ answering: true }); } });
  }

  // ---------------------------------------------------------------- lists
  const fmt = (n) => Math.round(n).toLocaleString('en-IN');
  function drawState(s) {
    $('tab-khata').innerHTML = s.parties.length ? s.parties.map((p) => {
      const cls = p.balance > 0 ? 'due' : p.balance < 0 ? 'adv' : '';
      const txt = p.balance > 0 ? '₹' + fmt(p.balance) + ' बाकी' : p.balance < 0 ? '₹' + fmt(-p.balance) + ' एडवांस' : 'कुछ बाकी नहीं';
      return `<div class="item"><div>${esc(p.name)}<small>${p.type === 'SALON' ? 'सैलून / पार्लर' : 'ग्राहक'}</small></div><div class="amt ${cls}">${txt}</div></div>`;
    }).join('') : '<div class="empty">अभी कोई पार्टी नहीं है</div>';
    $('tab-stock').innerHTML = s.products.map((p) => `<div class="item"><div>${esc(p.name)}<small>रेट ₹${fmt(p.price)}</small></div><div class="amt ${p.stock <= 5 ? 'low' : ''}">${fmt(p.stock)}</div></div>`).join('');
    $('tab-deliv').innerHTML = s.deliveries.length ? s.deliveries.map((d) => {
      const when = d.isToday ? 'आज' : d.isTomorrow ? 'कल' : (d.due || 'तारीख़ तय नहीं');
      const part = d.part ? ' ' + ({ morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' }[d.part] || '') : '';
      return `<div class="item"><div>${esc(d.party)}<small>${d.qty ? fmt(d.qty) + ' ' : ''}${esc(d.product)} · ${when}${part}</small></div><button class="mini" data-deliver="${d.id}">दे दिया</button></div>`;
    }).join('') : '<div class="empty">कोई डिलीवरी बाकी नहीं</div>';
    const soon = s.deliveries.filter((d) => d.isTomorrow || d.isToday);
    el.banner.hidden = !soon.length;
    el.banner.innerHTML = soon.length ? '🚚 <b>' + (soon.some((d) => d.isToday) ? 'आज' : 'कल') + ' की डिलीवरी:</b> ' + soon.map((d) => esc(d.party) + ' (' + (d.qty ? fmt(d.qty) + ' ' : '') + esc(d.product) + ')').join(', ') : '';
    el.undo.disabled = !s.canUndo; el.undo.style.opacity = s.canUndo ? 1 : 0.45;
  }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---------------------------------------------------------------- wiring
  el.mic.addEventListener('click', () => {
    if (listening) { try { rec.stop(); } catch (e) { stopListening(); } return; }
    listen({ answering: waitingForAnswer });
  });
  el.yes.addEventListener('click', () => { stopListening(); send('/api/answer', { answer: 'yes' }); });
  el.no.addEventListener('click', () => { stopListening(); send('/api/answer', { answer: 'no' }); });
  el.form.addEventListener('submit', (e) => {
    e.preventDefault(); const t = el.typed.value.trim(); if (!t) return;
    stopListening(); send('/api/command', { transcript: t });
  });
  el.undo.addEventListener('click', () => { stopListening(); send('/api/undo', {}); });
  el.reset.addEventListener('click', () => { if (confirm('डेमो डेटा वापस लाएँ? आपकी एंट्री मिट जाएँगी।')) send('/api/reset', {}).then(() => setReply('idle', '🎙️', 'माइक दबाएँ और बोलें', '')); });
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === b));
    ['khata', 'stock', 'deliv'].forEach((k) => { $('tab-' + k).hidden = k !== b.dataset.tab; });
  }));
  document.addEventListener('click', (e) => {
    const id = e.target && e.target.dataset && e.target.dataset.deliver;
    if (id) fetch('/api/deliver', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: Number(id) }) }).then((r) => r.json()).then((r) => r.state && drawState(r.state));
  });

  ['Glow Salon ko 10 face wash bheje, 2000 mein se 1200 mile', 'Glow Salon ka kitna baaki hai?', '20 face wash aaye', 'Face wash ka stock kitna hai?',
    'Kal subah Rani Beauty Parlour ko 5 cream deni hai', 'Glow Salon ne 500 diye', 'Glow Salon ko yaad dilao', 'Is hafte kiska paisa baaki hai?'].forEach((t) => {
    const b = document.createElement('button'); b.className = 'chip'; b.type = 'button'; b.textContent = t;
    b.onclick = () => { el.typed.value = t; stopListening(); send('/api/command', { transcript: t }); };
    el.chips.appendChild(b);
  });

  if (!SR) {
    setMic('', 'इस ब्राउज़र में आवाज़ नहीं चलती। Chrome या Edge खोलें, या टाइप करें।');
    setReply('err', 'ℹ️', 'आवाज़ वाला माइक यहाँ उपलब्ध नहीं है', 'Chrome / Edge में खोलें (localhost या https पर), या नीचे टाइप करें।');
  }
  fetch('/api/state').then((r) => r.json()).then(drawState).catch(() => {});
})();