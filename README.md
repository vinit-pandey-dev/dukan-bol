# दुकान बोल · Dukaan Bol

A **voice-first** assistant for small Indian wholesale and retail shops. The owner speaks (Hindi / Hinglish) instead of writing in a paper notebook:

- record a sale and payment: *"Glow Salon ko 10 face wash bheje, 2000 mein se 1200 mile"*
- ask a balance: *"Glow Salon ka kitna baaki hai?"*
- stock in / stock query: *"20 face wash aaye"*, *"Face wash ka stock kitna hai?"*
- schedule a delivery: *"Kal subah Rani Beauty Parlour ko 5 cream deni hai"*
- send a payment reminder (WhatsApp link): *"Glow Salon ko yaad dilao"*
- who owes me: *"Is hafte kiska paisa baaki hai?"*

Built from a real problem: my father runs a cosmetic supply shop and keeps salon dues, stock and deliveries in a long notebook, and has to stop serving customers to look things up.

## Run it (one command)

```bash
docker compose up --build
```

Open **http://localhost:3000** in **Chrome or Edge**. That's it.

- **No API keys, no `.env` file needed.** `.env.example` lists the few optional settings.
- Demo data is pre-loaded: 3 salons, 1 customer, 5 products.
- No Docker? `node server.js` also works (Node 18+, zero npm dependencies).
- Run the tests: `node test/run.js` .

> **Microphone:** the browser's built-in speech recognition works on `localhost` or HTTPS, in Chrome/Edge, and needs an internet connection (the browser sends audio to its own speech service). If the mic is blocked or unsupported, the app shows a clear message and everything still works by typing, or by tapping the example sentences.

## Environment variables and API keys

**No API keys are needed, and no `.env` file is needed.** The app starts with `docker compose up` and shows its main screen without any secrets. Nothing in this project calls a paid or keyed service, so there is no "key not set" state to worry about.

Every environment variable is optional and is listed with placeholder values in [`.env.example`](.env.example):

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port the app listens on (docker-compose maps `3000:3000`) |
| `TZ_OFFSET_MIN` | `330` | Minutes ahead of UTC, used to decide what "kal" (tomorrow) means. 330 = India |
| `BIG_AMOUNT` | `100000` | Amounts at or above this ask an extra "pakka likhun?" confirmation |
| `LANG_CODE` | `hi` | Language file in `src/lang/` (only Hindi ships today) |
| `DATA_DIR` | `/app/data` in Docker | Folder for the JSON data file (kept in a Docker volume) |

To change a value, copy `.env.example` to `.env` and edit it (optional), or set it in `docker-compose.yml`. Do not commit real secrets.

Speech recognition and speech output use the browser's built-in Web Speech API by default, which needs no key.

## How a conversation works

```
tap mic -> speak -> transcript shown (editable)
        -> app works out what was meant
        -> for any CHANGE: reads back the result in Hindi ("Glow Salon, 1,600 रुपये बाकी। सही है?")
        -> owner says "haan" (or taps हाँ)  -> saved, "हो गया"
           owner says "nahi"                -> discarded, "ठीक है, दोबारा बोलें"
        -> questions (balance, stock) are answered straight away
```

Nothing is saved, deleted or sent without an explicit "haan". There is an **Undo last entry** button (or say *"entry hatao"*).

## When things go wrong

| Situation | What the app does |
|---|---|
| Empty / unclear speech, or low recogniser confidence | Says "मुझे समझ नहीं आया, कृपया दोबारा बोलें", keeps the mic ready, never guesses |
| Missing detail (no amount, no quantity, no product) | Asks one short question ("कितने रुपये मिले?") and uses the answer |
| Name misheard ("Glo saloon", "ग्लो सैलून") | Fuzzy match (spelling + sound, Hindi and English script) |
| Two parties sound alike | Asks "Glow Salon या Glow Beauty?" with big buttons |
| Unsure of the name | Asks "Glow Salon बोला क्या?" |
| New name | Asks "Ramesh नया है, जोड़ना है?" |
| Paid more than owed / huge amount / stock would go below zero | Warns first: "स्टॉक कम है… फिर भी लिखूँ?" |
| No answer to a confirmation for 10 s | Saves nothing, says "कुछ सेव नहीं किया" |
| Hindi and English mixed | Both work in any order: "face wash", "cream", "das", "bees", "do hazaar", "dedh sau", "saadhe teen sau", Devanagari digits |
| Mic denied / no speech support / offline | Clear message + typed input fallback |

## How it is built

No LLM and no external service, so there is nothing to run out, break or pay for.

| Part | File | What it does |
|---|---|---|
| Speech in/out | `public/app.js` | Browser `SpeechRecognition` (hi-IN) and `speechSynthesis` |
| Understanding | `src/parser.js`, `src/numbers.js`, `src/translit.js` | Rule-based Hinglish/Devanagari parser, Hindi number words, phonetic fuzzy matching |
| Conversation | `src/engine.js` | Confirm-before-save, questions, warnings, undo. **All balance and stock maths is done here in code** |
| Words | `src/lang/hi.js` | Every spoken and shown sentence. Copy to `bn.js` / `ta.js` to add Bengali or Tamil (`LANG_CODE=bn`) |
| Data | `src/store.js` | JSON file (`/app/data`, kept in a Docker volume). Balance = sales − payments; stock = sum of movements |
| API | `server.js` | Zero-dependency HTTP server: static files + `/api/*` |

Balances and stock are never stored, only computed from ledger and stock-movement rows, so an entry can be undone exactly.

## Known limits (honest list)

- The parser understands the commands above and their natural variations, not free conversation. Unknown phrasing gets a polite "please say it again".
- It was tested on typed and scripted sentences. Real accents and shop noise need testing on the actual shop floor; the read-back step exists to catch what the recogniser gets wrong.
- Single shop, no login (prototype). Data is one JSON file.
- Reminders open a prefilled WhatsApp message for the owner to send; nothing is sent automatically.
- Stock is only right if stock arrivals are also spoken ("20 face wash aaye").
- Hindi only for now; the language file is the only thing to translate for other languages.

## Project layout

```
server.js            HTTP server
src/                 parser, numbers, transliteration, engine, store, lang/
public/              index.html, style.css, app.js
test/run.js          sentence and conversation tests
Dockerfile, docker-compose.yml, .env.example
```
