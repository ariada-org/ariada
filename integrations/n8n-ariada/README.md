<!-- SPDX-License-Identifier: EUPL-1.2 -->
# n8n nodes for Ariada

n8n nodes for Ariada accessibility reports: consume an accessibility
report in a workflow, run the Ariada scanner as part of a workflow, or
start a workflow when a scan completes.

## Install

Install `n8n-nodes-ariada` from npm into your n8n instance, then add
the Ariada credential (API access to the Ariada service your workflows
talk to) and place the Ariada node — or the Ariada Trigger when a
finished scan should start the workflow — on the canvas.

## Nodes and credential in this package

- **Ariada** node (`dist/nodes/Ariada/Ariada.node.js`) — the action node
  for working with accessibility reports and scans inside a workflow.
- **Ariada Trigger** (`dist/triggers/AriadaTrigger/AriadaTrigger.node.js`)
  — starts a workflow when a scan completes.
- **AriadaApi** credential (`dist/credentials/AriadaApi.credentials.js`)
  — holds the connection details the nodes authenticate with.
- `ariada-n8n` command (`dist/cli-entry.js`) — the CLI entry point
  shipped with the package.

## Licence

EUPL-1.2. See `LICENSE` in the repository for the full text.
