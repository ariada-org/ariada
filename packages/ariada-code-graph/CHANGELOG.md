# Changelog

## Unreleased

### Minor Changes

- Incremental `applyChange`: re-parse only changed files, rebuild their outbound edges, prune edges into deleted nodes, bump the graph version on effective change, and return the affected subgraph (changed nodes plus direct dependents). Idempotent: re-applying the same change is a no-op. Timing report for a synthetic 120-file tree lives in `examples/timing-report.json` (full build vs ten-file change: 19.4x).

## 0.1.0

### Minor Changes

- First release. TypeScript/JavaScript code graph: declarations as nodes (file, function, class, method, component, variable, type) with contains/imports/exports/calls/renders edges, stable ids under code motion, per-node content hashes, SQLite storage (in-memory fallback where node:sqlite is unavailable), and dependents/dependencies queries to a given depth.
