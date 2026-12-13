// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { BROWSERS, MODES, SEVERITIES, loadConfig, type BrowserName, type Severity, type WrapperConfig, type WrapperMode } from "./config.js";
export { WrapperError, toWrapperErrorPayload, type WrapperErrorCode, type WrapperErrorPayload } from "./errors.js";
export { IMPACTS, parseAriadaScanJson, type AriadaScanEnvelope, type Impact, type ImpactCounts } from "./report.js";
export { resolveAriadaCliEntrypoint, runAriadaCheck, type CheckResult, type CompletedCheckResult, type RunDependencies, type SkippedCheckResult } from "./runner.js";
export { spawnSubprocess, type RunSubprocess, type SubprocessRequest, type SubprocessResult } from "./subprocess.js";
export { resolveTarget, startStaticTarget, type ResolvedBuildTarget, type ResolvedTarget, type ResolvedUrlTarget, type RunningStaticTarget, type TargetInput } from "./target.js";
export { validateAppSpecFiles, validateAppSpecText, type AppSpecValidationResult } from "./app-spec.js";
