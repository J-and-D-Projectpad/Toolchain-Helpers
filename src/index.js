// @j-and-d/toolchain-helpers — shared dit-import contract for Toolchain-Family
// tools. Single source of truth for the Data Import Template (DIT) reading and
// validation logic, used by the Toolchain Dashboard (write side, incl. path
// validation) and the tools (read side).
//
// Normative precedence (documentation "Tool Runtime Data Access"):
//   If a DIT entry carries a non-empty `fieldMappings` array, it is the
//   authoritative import definition (option B — structured carry-over) and
//   `importString` is ignored. Entries without `fieldMappings` fall back to
//   `importString` (option A — value-template grammar). An entry with neither
//   is invalid.
//
// Path syntax: dot-separated segments, each optionally followed by an
// `[id=<value>]` filter that selects one element of an array field, e.g.
// `opportunities[id=O1].name`. The contract resolver replaces every `[...]`
// pair it finds, so value templates must never place placeholders next to
// literal brackets.

const STRUCTURED_TYPES = new Set([
  'array', 'object', 'list', 'struct', 'document', 'record',
])

const SEGMENT_RE = /^[A-Za-z_][A-Za-z0-9_]*(\[id=[^\][.]+\])?$/
const ID_FILTER_RE = /\[id=([^\]]+)\]$/

function fieldType(fields, name) {
  const field = (fields || []).find(
    (f) => (f?.key ?? f?.name ?? '').toString().trim() === name,
  )
  return String(field?.type || 'string').toLowerCase()
}

const isStructuredType = (type) => STRUCTURED_TYPES.has(type)

/**
 * Parses a mapping path into segments.
 * @param {string} path e.g. `opportunities[id=O1].name`
 * @returns {Array<{name: string, idFilter?: string}>}
 * @throws {Error} when the path syntax is invalid
 */
export function parseMappingPath(path) {
  const raw = String(path ?? '').trim()
  if (!raw) throw new Error('Empty mapping path')
  return raw.split('.').map((part) => {
    const segment = part.trim()
    if (!SEGMENT_RE.test(segment)) {
      throw new Error(
        `Invalid path segment "${segment}" in "${raw}" — expected name or name[id=<value>]`,
      )
    }
    const filterMatch = ID_FILTER_RE.exec(segment)
    return {
      name: segment.replace(ID_FILTER_RE, ''),
      idFilter: filterMatch ? filterMatch[1] : undefined,
    }
  })
}

/**
 * Reads a (possibly dotted) path from a document's content.
 * `segment[id=value]` selects the array element whose `id` matches;
 * arrays without a filter continue the path over every element (map).
 * @returns {*} undefined when the path does not resolve
 */
export function readPath(content, path) {
  let segments
  try {
    segments = parseMappingPath(path)
  } catch {
    return undefined
  }
  return segments.reduce((current, { name, idFilter }) => {
    if (current === undefined || current === null) return undefined
    let value
    if (Array.isArray(current) && idFilter === undefined) {
      value = current.map((item) => (item == null ? undefined : item[name]))
    } else {
      value = current[name]
      if (idFilter !== undefined) {
        value = Array.isArray(value)
          ? value.find((item) => item?.id === idFilter)
          : undefined
      }
    }
    return value
  }, content)
}

/**
 * Returns the entry's sanitised fieldMappings — [] when absent or malformed.
 */
export function getFieldMappings(entry) {
  return Array.isArray(entry?.fieldMappings)
    ? entry.fieldMappings.filter(
        (m) => m && typeof m.source === 'string' && typeof m.target === 'string' && m.source && m.target,
      )
    : []
}

/**
 * Applies an entry's field mappings to a source document's content.
 * Structured values are carried over unmodified — that is the point of
 * fieldMappings over the legacy string templates. Unresolvable sources are
 * omitted.
 * @returns {Object} target path → value
 */
export function applyFieldMappings(content, fieldMappings) {
  const result = {}
  for (const { source, target } of fieldMappings || []) {
    const value = readPath(content, source)
    if (value === undefined || value === null) continue
    result[target] = value
  }
  return result
}

/**
 * Validates field mappings against the source and target structures.
 * @param {Array<{source: string, target: string}>} mappings
 * @param {Array<{name?: string, key?: string}|string>} sourceFields Fields of the
 *        incoming (source) structure.
 * @param {Array<{name?: string, key?: string}|string>} targetFields Fields of the
 *        importing tool's structures (union).
 * @returns {{valid: boolean, errors: string[]}}
 */
export function validateFieldMappings(mappings, sourceFields, targetFields) {
  const errors = []
  // Accepts both field objects ({name|key}) and plain strings.
  const toKeys = (fields) =>
    new Set(
      (fields || [])
        .map((f) =>
          (typeof f === 'string' ? f : (f?.key ?? f?.name ?? '')).toString().trim(),
        )
        .filter(Boolean),
    )
  const sourceKeys = toKeys(sourceFields)
  const targetKeys = toKeys(targetFields)

  if (!Array.isArray(mappings) || mappings.length === 0) {
    errors.push('fieldMappings must be a non-empty array')
    return { valid: false, errors }
  }

  mappings.forEach((mapping, index) => {
    const label = `mapping #${index + 1}`
    if (!mapping || typeof mapping !== 'object') {
      errors.push(`${label}: must be an object`)
      return
    }
    for (const side of ['source', 'target']) {
      const path = mapping[side]
      if (typeof path !== 'string' || !path.trim()) {
        errors.push(`${label}: "${side}" must be a non-empty string`)
        continue
      }
      let segments
      try {
        segments = parseMappingPath(path)
      } catch (e) {
        errors.push(`${label}: ${e.message}`)
        continue
      }
      const keys = side === 'source' ? sourceKeys : targetKeys
      if (!keys.size) {
        errors.push(
          `${label}: no ${side} structure fields available to validate against`,
        )
        continue
      }
      if (!keys.has(segments[0].name)) {
        errors.push(
          `${label}: ${side} path "${path}" starts with unknown field "${segments[0].name}"`,
        )
      }
    }
  })

  return { valid: errors.length === 0, errors }
}

/**
 * Legacy option A: resolves `[field]` / `[nested.field]` placeholders in an
 * import string against the SOURCE DOCUMENT (uses its `content` property —
 * the signature of the reference implementations in swot/sysconsensing).
 * Arrays/objects are serialised (JSON) so a JSON import template keeps its
 * shape; missing values resolve to ''.
 */
export function resolveImportString(template, sourceDoc) {
  return String(template ?? '').replace(/\[([^\]]+)\]/g, (_, path) => {
    const value = readPath(sourceDoc?.content || {}, path)
    if (value == null) return ''
    if (typeof value === 'string') return value
    return JSON.stringify(value)
  })
}

/**
 * Legacy option A: interprets a resolved import string.
 * - a JSON object becomes the imported field map directly
 * - a JSON array is assigned to the template name
 * - plain text is assigned to the template name
 */
export function parseImportPayload(resolved, templateName) {
  const text = String(resolved ?? '').trim()
  if (!text) return {}

  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text)
      if (Array.isArray(parsed)) return templateName ? { [templateName]: parsed } : {}
      if (parsed && typeof parsed === 'object') return parsed
    } catch {
      // Not JSON: fall through to the plain-text branch.
    }
  }

  return templateName ? { [templateName]: text } : {}
}

/**
 * Returns the structures array of a DIT (0/1) document, or [] — tolerant of
 * inline entries and of document shapes seen in older dashboard variants.
 */
export function getDitStructures(ditDoc) {
  const content = ditDoc?.content || {}
  return Array.isArray(content.structures) ? content.structures : []
}

/**
 * Resolves a DIT structures[] entry to its inline content — accepting BOTH
 * forms the documentation requires ("tools accept both forms"):
 *
 * - an **inline object** (the entry fields live directly on the entry), or
 * - an **ID reference**: the Dashboard materialises DIT entries as separate
 *   type 0 / subType 2 documents and stores only their `_id` — as a bare
 *   string or as an object carrying only `_id`/`id`. The referenced document
 *   is fetched via `fetchDocById(id)` and its `content` returned.
 *
 * @param {string|object} entry The raw structures[] entry.
 * @param {(id: string) => Promise<{content?: object}|null>} fetchDocById
 *        Fetches a DocPouch document by `_id` (e.g. dpClient.fetchDocuments).
 * @returns {Promise<object|null>} The resolved entry content, or null when
 *          the entry cannot be resolved (caller decides: skip + warn).
 */
export async function resolveDitEntry(entry, fetchDocById) {
  if (!entry) return null
  if (typeof entry === 'string') {
    const doc = await fetchDocById(String(entry).trim())
    return doc?.content || null
  }
  if (typeof entry === 'object') {
    if (
      entry.incomingStructureId ||
      entry.importString ||
      getFieldMappings(entry).length
    ) {
      return entry
    }
    const id = entry._id || entry.id
    if (id) {
      const doc = await fetchDocById(String(id))
      return doc?.content || null
    }
  }
  return null
}

/**
 * Resolves every structures[] entry of a DIT document (see resolveDitEntry).
 * Unresolvable entries are skipped and reported, never thrown.
 *
 * @returns {Promise<{entries: object[], warnings: string[]}>}
 */
export async function resolveDitEntries(ditDoc, fetchDocById) {
  const entries = []
  const warnings = []
  for (const raw of getDitStructures(ditDoc)) {
    const entry = await resolveDitEntry(raw, fetchDocById)
    if (entry) {
      entries.push(entry)
    } else {
      warnings.push(
        `DIT entry could not be resolved: ${JSON.stringify(raw ?? null).slice(0, 120)}`,
      )
    }
  }
  return { entries, warnings }
}
