// SPDX-License-Identifier: EUPL-1.2

/**
 * Word-list baseline for alt-text meaningfulness: the probability
 * that non-empty alt text describes its image, estimated from the
 * same surface signals the rule library already uses (file-name
 * likeness, generic single words, word count). This is the
 * pre-classifier status quo codified as a scorer so calibrated
 * providers can be measured against it (issue #1005).
 *
 * The returned values are deliberately coarse (0.05 / 0.1 / 0.3 /
 * 0.55 / 0.9): a word list cannot honestly claim finer resolution.
 */

const GENERIC_WORDS = new Set([
  "image",
  "picture",
  "photo",
  "photograph",
  "logo",
  "banner",
  "icon",
  "img",
  "graphic",
  "pic",
])

const FILE_NAME_LIKE = /^(img|image|dsc|pxl|photo|picture|screenshot)[-_ ]?\d+(\D.*)?$/i
const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp|avif|svg|bmp|tiff?)$/i

function normalise(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase()
}

function fileStemOf(fileName: string | undefined): string | null {
  if (fileName === undefined || fileName === "") return null
  const withoutQuery = fileName.split("?")[0] ?? fileName
  const base = withoutQuery.split("/").pop() ?? ""
  return base === "" ? null : base.toLowerCase()
}

/**
 * P(alt text describes its image) from surface signals only.
 * File-name equality and camera-file patterns score 0.05; a lone
 * generic word 0.1; one other word 0.3; two words 0.55; anything
 * longer 0.9. Empty text scores 0.05 (it describes nothing).
 */
export function scoreAltTextHeuristic(text: string, fileName?: string): number {
  const normalized = normalise(text)
  if (normalized === "") return 0.05
  const stem = fileStemOf(fileName)
  if (stem !== null && (normalized === stem || IMAGE_EXTENSION.test(normalized))) {
    return 0.05
  }
  if (FILE_NAME_LIKE.test(normalized)) return 0.05
  if (GENERIC_WORDS.has(normalized)) return 0.1
  const words = normalized.split(" ").filter((word) => word.length > 0)
  if (words.length === 1) return 0.3
  if (words.length === 2) return 0.55
  return 0.9
}
