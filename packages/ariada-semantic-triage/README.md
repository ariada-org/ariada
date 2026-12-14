# @ariada-org/semantic-triage

Provider-neutral interface for calibrated yes/no, pick-one and rating
questions — `noul`, `choice`, `score` — with **unevaluated as a
first-class result**. A request that cannot be answered (no key, 401,
422, 429, 529, timeout, local budget exhausted, malformed reply)
returns `{ status: "unevaluated", reason }`, never an empty or
default answer that could be misread as "nothing found".

Runtime zero dependencies. The host passes the API key; this package
never reads the environment itself.

## Install

```sh
npm install @ariada-org/semantic-triage
```

## Quick start (TypeSafe Jev)

```ts
import { createJevProvider, createTriage } from "@ariada-org/semantic-triage"

const triage = createTriage(createJevProvider({ apiKey: hostKey }))

const result = await triage.noul(
  "Image file name is IMG_2031-final2.jpg",
  { instructions: "Is this alt text a description of the image content?" },
)
if (result.status === "answered") {
  const probability = result.answers.q.type === "noul" ? result.answers.q.noul : null
  // probability is a calibrated probability that the answer is yes
} else {
  // result.reason: "no-key" | "unauthorized" | "invalid-request" |
  // "invalid-question" | "rate-limited" | "overloaded" | "timeout" |
  // "budget-exhausted" | "network-error" | "bad-response"
}
```

Multiple questions about one state go through `evaluate` in a single
request. `choice` answers carry per-option probabilities and a
confidence; `score` answers carry the expected level, the legend and
per-level probabilities.

## Providers

| Factory | Wire |
|---|---|
| `createJevProvider({ apiKey, baseUrl?, model?, maxRequests? })` | `POST {baseUrl}/v1/systemone`, Bearer auth. Default base `https://api.typesafe.ai`, model `jev-latest`. |
| `createGenericProvider({ baseUrl, model, apiKey?, maxRequests? })` | OpenAI-compatible `POST {baseUrl}/chat/completions` for self-hosted models. The server is prompted for the same answer shapes and replies are validated identically. `baseUrl` is the versioned API root. |
| `createFixtureProvider({ answers?, failWith? })` | In-process canned answers and simulated failures, for tests. |

All HTTP providers accept an injectable `fetchFn` and `timeoutMs`
(default 30s). `maxRequests` enforces a local request budget: past it,
evaluations return `budget-exhausted` without touching the network.

## Privacy masking

E-mail addresses and phone numbers in `state`, `instructions` and
criteria descriptions are replaced with `[email]` / `[phone]` before
any HTTP request is built. The fixture provider does not mask —
nothing leaves the process there.

## Run fully locally (self-hosted model)

For public-sector and privacy-sensitive use, point the generic
provider at a local OpenAI-compatible server so nothing leaves the
machine:

```sh
ollama pull qwen2.5:0.5b   # or any chat model you already run
```

```ts
import { createGenericProvider } from "@ariada-org/semantic-triage"

const provider = createGenericProvider({
  baseUrl: "http://127.0.0.1:11434/v1", // Ollama's OpenAI-compatible root
  model: "qwen2.5:0.5b",
})
```

No API key is needed for a local server — leave the key unset. The
CLI equivalent is `--triage generic --triage-base-url
http://127.0.0.1:11434/v1 --triage-model <model>`. Triage report
sections state the endpoint host and bytes sent, so a reader can
verify where the data went; with a loopback base URL, the only
outbound connections are to that loopback port (and to the scanned
page itself).

### Measuring calibration on your hardware

Calibrated probabilities are only trustworthy if you have measured
them, and small local models need measuring more, not less. The
shared labelled set in `examples/labelled-set.json` (18 alt/link
cases, half meaningful, half not) plus `examples/calibrate.mjs`
print accuracy at the 0.5 cut, Brier score, and mean probability
per true class for one provider over one run:

```sh
pnpm --filter @ariada-org/semantic-triage build
pnpm --filter @ariada-org/core-engine build
node packages/ariada-semantic-triage/examples/calibrate.mjs \
  --base-url http://127.0.0.1:11434/v1 --model <your-model> --timeout-ms 180000
```

No calibration numbers are published in this README: they depend
on the model and the hardware, and numbers measured on someone
else's machine would be a claim about your deployment that nobody
verified. Small local models also miss the JSON contract more
often than hosted ones; every unparseable reply returns
`unevaluated` here rather than a guess, by design. Measure, record
your table next to your deployment notes, and re-measure when the
model changes.

## License

EUPL-1.2. See `LICENSE`. Jev and TypeSafe are names of TypeSafe AI;
this package is not affiliated with or endorsed by TypeSafe AI.
