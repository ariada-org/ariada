// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import {
  createGenericProvider,
  createJevProvider,
  type TriageProvider,
} from '@ariada-org/semantic-triage';

/**
 * Triage wiring shared by the scan subcommands. The CLI is the host:
 * it reads the API key from the environment (or an explicit option)
 * and passes it to the provider constructor — the semantic-triage
 * package itself never reads the environment.
 */
export interface TriageCommandOptions {
  triage?: 'jev' | 'generic';
  triageBaseUrl?: string;
  triageModel?: string;
  /** Host-supplied API key (parser reads it from ARIADA_TRIAGE_API_KEY). */
  triageApiKey?: string;
}

export const TRIAGE_KINDS: readonly string[] = ['jev', 'generic'];

/** Build the configured provider, or undefined when triage is off. */
export function buildTriageProvider(options: TriageCommandOptions): TriageProvider | undefined {
  if (options.triage === 'jev') {
    return createJevProvider({
      ...(options.triageApiKey === undefined ? {} : { apiKey: options.triageApiKey }),
      ...(options.triageBaseUrl === undefined ? {} : { baseUrl: options.triageBaseUrl }),
      ...(options.triageModel === undefined ? {} : { model: options.triageModel }),
    });
  }
  if (options.triage === 'generic') {
    return createGenericProvider({
      baseUrl: options.triageBaseUrl ?? 'https://api.openai.com/v1',
      model: options.triageModel ?? '',
      ...(options.triageApiKey === undefined ? {} : { apiKey: options.triageApiKey }),
    });
  }
  return undefined;
}
