# Geometric Defense — server

One small Node.js process that serves the built game, lets a story character
comment on each mission (`/api/taunt`, LLM with canned fallback) and stores
save games (`/api/save/:id`).

Zero runtime dependencies: Node 22 built-ins only.

## Run

```sh
npm run build                      # produces ./dist
node server/index.mjs              # http://localhost:8080
```

`SIGTERM` / `SIGINT` shut down gracefully (open requests finish, the ledger is flushed).

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Listening port |
| `STATIC_DIR` | `./dist` | Built single-page game |
| `DATA_DIR` | `./data` | Ledger and saves; created if missing; must be writable and persistent |
| `OPENAI_API_KEY` | *(none)* | Without it, `/api/taunt` only answers canned lines |
| `OPENAI_MODEL` | `gpt-6.1-terra` | Chat-completions model |
| `OPENAI_BASE_URL` | `https://api.openai.com/v1` | `POST {base}/chat/completions` |
| `LLM_DAILY_BUDGET_USD` | `0.50` | Estimated spend per UTC day after which the API is no longer called |
| `LLM_PRICE_IN_PER_MTOK` | `0.6` | USD per million input tokens (for the estimate) |
| `LLM_PRICE_OUT_PER_MTOK` | `2.4` | USD per million output tokens (for the estimate) |

The API key is never logged (the start-up line only says whether the LLM is enabled).

## Endpoints

### Static files — `GET|HEAD /…`

- `/` → `index.html`; unknown paths, directories, dotfiles and anything outside `STATIC_DIR` → `404` (no SPA fallback).
- `ETag` + `If-None-Match` → `304`.
- `Cache-Control: public, max-age=31536000, immutable` for `/assets/<name>.js|css`, `no-cache` for everything else.
- brotli / gzip for text types when the client accepts them (compressed once, kept in memory, bounded).
- `Range` requests (`206`, `416`) for binary files such as audio.
- Every response carries `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

### `GET /healthz` → `200 ok`

### `POST /api/taunt`

`Content-Type: application/json`, body at most 4 KB:

```json
{
  "speaker": "meridian",
  "stage": 4,
  "mission": "Threshold",
  "outcome": "win",
  "stats": {
    "livesLost": 0, "waves": 10, "waveReached": 10, "seconds": 300,
    "towers": { "circle": 1, "square": 0, "triangle": 14 },
    "types": { "antimatter": 0, "plasma": 12, "ion": 3 },
    "abilities": 2, "evolutions": 1, "sold": 0, "bestCombo": 12
  }
}
```

`speaker`: `meridian | vega | kite | orin`; `stage` 1–12; `mission` 1–40 characters among letters, digits,
space, `'`, `-`; `outcome`: `win | loss`; all numbers are integers within the documented ranges
(`seconds` may be fractional). Every key is required and no other key is accepted.

Answer, always `200` for a valid request: `{ "line": "…", "source": "llm" | "canned" }`.
The line is one or two sentences, at most 200 characters.

Errors: `400` invalid JSON or shape (`{"error":"invalid field: stats.towers"}` — the field name, never the
content), `413` body too large, `415` wrong content type, `405` wrong method.

A canned line (deterministic for a given request) is returned when: no API key, daily budget spent,
client over 12 requests per 10 minutes, already 2 LLM calls in flight, or the LLM call failed
(9 s timeout, HTTP error, unusable text).

Spoilers: the prompt depends on `stage`. Before 3, Meridian is only an unnamed whisper; before 7 nothing
about Meridian's origin or Orin's past; before 9 nothing about what Vega is. Facts that are still hidden
are not written into the prompt at all, only fenced off.

### `GET /api/save/:id`, `PUT /api/save/:id`

`:id` is a client-generated secret of exactly 32 lowercase hex characters (anything else → `404`).
There is no listing endpoint: knowing the id is the only access control.

- `PUT`: body must be a JSON object, at most 64 KB. Stored byte for byte in `DATA_DIR/saves/<id>.json`
  (temp file + rename). Answer `{ "ok": true, "updated": "<ISO time>" }`.
  `400` not a JSON object, `413` too large, `429` over 60 writes per 10 minutes per client
  (with `Retry-After`), `507` when 2000 saves exist and the id is new.
- `GET`: the stored JSON, or `404`.

## How the budget works

- After each LLM call the cost is estimated from the `usage` in the answer
  (`prompt_tokens`/`completion_tokens`, or `input_tokens`/`output_tokens`):
  `in × LLM_PRICE_IN_PER_MTOK / 1e6 + out × LLM_PRICE_OUT_PER_MTOK / 1e6`.
- If the answer has no usage, or the call timed out after being sent, a worst case is charged
  (prompt length / 3 as input tokens, the full 400 output tokens). HTTP errors are not charged.
- Totals are kept per UTC day in `DATA_DIR/llm-ledger.json` (atomic writes, last 31 days kept, read
  again at start-up, so a restart does not reset the day).
- While today's total is at or above `LLM_DAILY_BUDGET_USD`, the API is not called; canned lines are
  served until 00:00 UTC. The check happens before a call, so the day can end slightly above the
  budget (by at most the calls in flight).
- Answers are cached in memory (LRU, 200 entries). The key is a hash of speaker, stage, mission,
  outcome and the *bucketed* stats, so near-identical games reuse a line for free. The model is shown
  the same bucketed summary ("about 15 triangles"), so a reused line stays true.

## Client address

Rate limits are per client address. `X-Forwarded-For` (first entry) is used only when the direct peer
is loopback or a private address, i.e. a reverse proxy on the same host or cluster; otherwise the
socket address is used. The reverse proxy must therefore set or overwrite `X-Forwarded-For`: a proxy
that appends to a client-supplied header lets a client choose its own rate-limit bucket.

## Code layout

| File | Role |
| --- | --- |
| `index.mjs` | reads the environment, listens, graceful shutdown |
| `app.mjs` | `createApp({ config, fetch, now, logger })` → request handler (routing, error handling) |
| `config.mjs` | defaults and environment parsing |
| `static.mjs` | static files |
| `taunt.mjs`, `canned.mjs` | validation, prompt, LLM call, clamping, canned lines |
| `ledger.mjs` | daily spend ledger |
| `saves.mjs` | save store |
| `limits.mjs` | rate limiter, LRU cache |
| `http.mjs` | body reading with size limit, JSON helpers, client address |
| `testkit.mjs` | test helpers (temporary app, fake OpenAI `fetch`) |

## Tests

```sh
node --test server/test/
```

No network and no API key needed: the LLM is a fake `fetch`, files live in temporary directories.
The same files also pass under the repository's `npm test` (vitest picks up `*.test.mjs`;
`testkit.mjs` binds `describe`/`it` to whichever runner is active).
