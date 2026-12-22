# @ariada-org/live-room

A reusable **Svelte 5 Live Audit Room** shell — three panes (catalog left,
subject centre, streaming findings right) with a live-focus controller that
follows new findings without fighting the user — for any auditor front-end.
The shell owns layout + streaming + focus; the host supplies the subject render (e.g. a
live website), the finding card, and the actual auditor (e.g. the Ariada
scanner). **Apache-2.0** so any project — including proprietary ones — can reuse
it without copyleft obligations.

```svelte
<LiveRoom {catalog} {progress} {focus} bind:activeId onRecheck={rescan}>
  {#snippet subject()}<iframe title="site" src={url}></iframe>{/snippet}
  {#snippet findings()}{#each rows as f}<FindingCard {f} />{/each}{/snippet}
</LiveRoom>
```

## Shipped as source

This package ships raw source — `.ts` and `.svelte` files behind its
exports, with no build step — the usual arrangement for a Svelte 5
component library: your bundler compiles the components together with
your own code. That means a consumer needs a bundler with Svelte 5 and
TypeScript support (for example Vite with `@sveltejs/vite-plugin-svelte`)
and `svelte` >= 5 as a peer. Importing the package from plain Node
without such a bundler will fail on the `.ts` / `.svelte` syntax — that
is expected, not a defect in the package.
