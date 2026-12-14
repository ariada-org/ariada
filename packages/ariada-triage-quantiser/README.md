# @ariada-org/triage-quantiser

Turns code-graph nodes into classifier-ready quanta, packs them
under a token budget, and caches answers by content hash so
unchanged code is never sent twice. The quantiser between
`@ariada-org/code-graph` (what the code is) and
`@ariada-org/semantic-triage` (who answers questions about it).

## Quick start

```ts
import { buildGraphDetailed } from "@ariada-org/code-graph"
import { createJevProvider } from "@ariada-org/semantic-triage"
import {
  collectQuanta,
  evaluateQuanta,
  FileQuantumCache,
} from "@ariada-org/triage-quantiser"

const { snapshot, parsedFiles } = await buildGraphDetailed(["./src"])
const quanta = collectQuanta(parsedFiles, snapshot, [
  {
    id: "alt-meaning",
    question: { type: "noul", instructions: "Is this alt text meaningful?" },
    prefilter: (node) => node.kind === "component",
  },
])
const results = await evaluateQuanta({
  quanta,
  questionFor: () => ({ type: "noul", instructions: "Is this alt text meaningful?" }),
  provider: createJevProvider({ apiKey: hostKey }),
  cache: new FileQuantumCache("./.triage-cache.json"),
  modelVersion: "jev-latest",
})
```

## The three pieces

- **Quantiser** — one node becomes one quantum: its source,
  signatures (never bodies) of callees and callers, its file's
  imports, and the type names it uses. Secret-shaped strings
  (provider keys, tokens, JWTs, private-key blocks, `key=value`
  assignments) are masked before anything leaves the process.
- **Packer** — groups quanta into requests under a configurable
  token budget (chars/4 estimate), one question per quantum. A
  quantum larger than the budget travels alone and is flagged
  `oversized`, never silently dropped. Rules apply only where
  their deterministic prefilter matched.
- **Cache** — content-addressed by quantum text + question schema
  + model version. Hits are filtered out *before* packing, so a
  second run over an unchanged tree makes zero provider requests;
  changing one quantum re-sends only that quantum.

## Classifier leaf for the recursive evaluator

`createClassifierLeaf(provider)` adapts any semantic-triage provider
to the content-policy `SemanticEvaluator` seam: one noul question per
snippet and rule (the rule prompt as instructions), a hit at or above
the threshold (default 0.5) carrying the probability in its reason.
Every unanswered request (no key, rate limit, timeout, budget,
malformed reply) throws `SemanticUnevaluatedError`, which the
recursive evaluator records in the decision's `unevaluated` list —
a partial run is never reported as clean. Wrap it with
`createRecursiveEvaluator({ leaf })` from `@ariada-org/content-policy`
to get chunk/leaf-call/unevaluated metrics per run.

## Local-first cascade

`evaluateCascade` answers every quantum with a local provider
first. Only answers inside the uncertainty band (noul probability
within `[low, high]`, default `[0.4, 0.6]`; choice/score by
confidence threshold) escalate to a hosted provider — and only
when one is configured. Every run reports the share of quanta that
left the machine (`shareLeftMachine`), locally answered and
escalated counts, and how many uncertain answers stayed local
because no hosted provider was enabled or the escalation failed.
Use a local quantised model behind the generic provider
(`fitPlattScaling` in `@ariada-org/semantic-triage` re-fits its
calibration after quantisation shifts the outputs).

## Full-pass scheduler

`createScheduledProvider(inner, options)` wraps any provider for
long runs: two token buckets (requests/minute and
tokens/minute; tests inject a fake clock), Retry-After-aware
retries on rate-limited/overloaded answers with capped
exponential backoff when no hint arrives (`lastRetryAfterMs` is
surfaced by the HTTP providers in `@ariada-org/semantic-triage`),
and running counters — requests sent, retries, waited time,
estimated and provider-reported tokens, USD cost when pricing is
configured — readable at any moment via `counters()`. Pair it
with `FileQuantumCache` in `evaluateQuanta` and an interrupted
pass resumes without resending answered quanta. The first real
run over this repository's own packages (99 quanta, 4 packed
requests, second run fully from cache) is recorded under
`examples/full-pass/`; `node examples/full-pass.mjs` reruns it.

## License

EUPL-1.2. See `LICENSE`.
