# 🛡️ Saqshy (Сақшы) — AI scam checker for KZ families

**ForgeHacks December 2026 · Track: AI + Cybersecurity**

Казахстан · RU/KZ · for parents & grandparents — the people scammers actually target.

> Paste an SMS / WhatsApp / Telegram message or a link → get a risk score, an
> explainable list of *why* (rules, not a black box), and concrete steps in plain
> Russian or Kazakh. An optional LLM layer adds a human-language explanation — but
> **the verdict never depends on the model**: it is computed offline and deterministically.

## It looks like this

| Critical scam (RU) | Benign message — no false alarm | Full KZ interface |
|---|---|---|
| ![critical](docs/screenshots/critical.png) | ![clean](docs/screenshots/clean.png) | ![kz](docs/screenshots/kz.png) |

## Why this exists

Scam templates in KZ/CIS are local: "kaspi-картаны blocked", SMS-code theft, fake
Security Service calls, "22% per month" Telegram investment bots. English phishing
checkers miss the phrasebook, the look-alike domains (`kaspi-kz.com`), and — the
real problem — **the explanation**: telling a grandparent "risk 82/100" changes
nothing; telling them "banks never ask for the SMS code — hang up and call the number
on the back of your card" does.

## Architecture (not a wrapper)

```
input text
 ├─ URL analyzer .... hosts, shorteners, risky TLDs, brand look-alikes,
 │                    http-vs-https, IP literals, cyrillic homoglyph domains
 ├─ Phrasebook engine 24 RU/KZ/EN scam patterns with weights (open, auditable)
 ├─ Trusted allowlist  official KZ domains subtract risk (anti-false-positive)
 └─ Verdict: score 0-100 + banded advice  → optional: LLM explanation (qwen-plus
    via server.py; strictly additive, never changes the score)
```

Judges can verify every number: weights live in `app.js::RULES_MSG / RULES_URL`.
The LLM explains; it does not decide. No API key required for the core product.

## Run

```bash
# offline: just open index.html  — everything works.
# with server (optional LLM tab):
set DASHSCOPE_API_KEY=sk-...      # any OpenAI-compatible key works, edit API_URL
python server.py                  # http://localhost:8000
```

## Tests

```bash
node tests/run.js
```

## Honest limits

- Heuristics, not a trained classifier: catches template scams; novel wording may pass.
- RU/KZ focus; other languages unsupported by design.
- No URL fetching / whois yet (v2) — a live domain age check would sharpen look-alikes.
- Not legal advice; a screening aid, like a smoke detector.

## Built during the hackathon

Whole project authored 2026-12-23 → 27, with AI-assisted development (OpenCode +
Qwen agent; human drives, reviews every diff). Demo video ≤3 min, submission on Devpost.
