// SPDX-License-Identifier: EUPL-1.2
import { createHash } from "node:crypto"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

/**
 * Content-addressed cache for quantum answers. The key covers the
 * quantum text (already masked), the question schema, and the model
 * version — unchanged code under the same question and model hits
 * the cache and is never sent twice.
 */
export interface QuantumCache {
  get(key: string): Promise<string | undefined>
  set(key: string, value: string): Promise<void>
}

export function quantumCacheKey(input: {
  text: string
  questionSchema: string
  modelVersion: string
}): string {
  return createHash("sha256")
    .update(JSON.stringify([input.text, input.questionSchema, input.modelVersion]))
    .digest("hex")
}

export class MemoryQuantumCache implements QuantumCache {
  private readonly values = new Map<string, string>()

  async get(key: string): Promise<string | undefined> {
    return this.values.get(key)
  }

  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value)
  }
}

/**
 * JSON-file cache. Loads lazily on first use; a missing or corrupt
 * file starts empty (cache loss is a performance event, never an
 * error). Writes go to a sibling temp file then rename, so a crash
 * mid-write cannot leave a half-written cache.
 */
export class FileQuantumCache implements QuantumCache {
  private loaded: Map<string, string> | null = null

  constructor(private readonly filePath: string) {}

  private async load(): Promise<Map<string, string>> {
    if (this.loaded !== null) return this.loaded
    try {
      const parsed = JSON.parse(await readFile(this.filePath, "utf8")) as Record<
        string,
        string
      >
      this.loaded = new Map(Object.entries(parsed))
    } catch {
      this.loaded = new Map()
    }
    return this.loaded
  }

  async get(key: string): Promise<string | undefined> {
    return (await this.load()).get(key)
  }

  async set(key: string, value: string): Promise<void> {
    const map = await this.load()
    map.set(key, value)
    await mkdir(dirname(this.filePath), { recursive: true })
    const temporaryPath = `${this.filePath}.tmp-${process.pid}`
    await writeFile(temporaryPath, JSON.stringify(Object.fromEntries(map)))
    await rename(temporaryPath, this.filePath)
  }
}
