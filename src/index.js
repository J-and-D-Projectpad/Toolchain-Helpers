// @j-and-d/toolchain-helpers v2.0.0 — the Gen-2 mappingPath core + the shared
// dit-import contract for Toolchain-Family tools.
//
// Gen-2 (the PESTEL/TOWS/TAMSAMSOM reference implementation, ported from
// mappingPath.js): paths with segment filters and wildcards, nested target
// paths, provenance tagging, multi-source merging, case-aware source selection.
//
// Dit-contract (v1.x, unchanged semantics): fieldMappings precedence
// (option B authoritative, importString as the legacy fallback), entry
// resolution in both forms (inline and ID reference), write-time validation.
//
// Normative precedence (documentation "Tool Runtime Data Access"): if a DIT
// entry carries a non-empty `fieldMappings` array, it is the authoritative
// import definition and `importString` is ignored. Entries without
// `fieldMappings` fall back to `importString`.

const STRUCTURED_TYPES = new Set([
  'array',
  'object',
  'list',
  'struct',
  'document',
  'record',
])

const SEGMENT_RE = /^[^[\]]+(?:\[[^=\]]+=[^\]]*\])?$/
const FILTER_RE = /\[([^=\]]+)=([^\]]*)\]$/

// ── Gen-2 path parsing ──

// "factorDetails[category=strength]" -> { key: 'factorDetails', filter: { field: 'category', value: 'strength' } }
// Invalid segments fall back to a plain key (readPath stays tolerant);
// validateFieldMappings surfaces them as errors instead.
function parseSegment(seg) {
  const m = /^([^[\]]+)(?:\[([^=\]]+)=([^\]]*)\])?$/.exec(seg)
  if (!m) return { key: seg, filter: null }
  return {
    key: m[1],
    filter: m[2] !== undefined ? { field: m[2].trim(), value: m[3].trim() } : null,
  }
}

export function splitPath(path) {
  return String(path || '')
    .split('.')
    .filter(Boolean)
    .map(parseSegment)
}

// Segmente eines Pfads (Gen-2-Form): [{ key, filter? }] — die von
// validateFieldMappings und den Mapping-Editoren genutzte Form.
export function parseMappingPath(path) {
  return splitPath(path)
}

function step(value, { key, filter }) {
  if (value === undefined || value === null) return undefined
  // Read across lists and flatten the result.
  if (Array.isArray(value)) {
    const out = []
    value.forEach((item) => {
      const v = step(item, { key, filter })
      if (v === undefined || v === null) return
      if (Array.isArray(v)) out.push(...v)
      else out.push(v)
    })
    return out
  }
  if (typeof value !== 'object') return undefined
  let v =
    key === '*' ? Object.values(value).flatMap((x) => (Array.isArray(x) ? x : [x])) : value[key]
  if (filter) {
    if (!Array.isArray(v)) return undefined
    v = v.filter((x) => x && typeof x === 'object' && String(x[filter.field]) === filter.value)
  }
  return v
}

// ── Path reading (Gen-2 semantics; superset of the v1 flat paths) ──

// Read a value at a path. Tolerant: unresolvable or syntactically broken
// paths return undefined instead of throwing (the runtime import flow skips
// them); use validateFieldMappings for write-time strictness.
export function readPath(obj, path) {
  if (!String(path || '').trim()) return undefined
  try {
    return splitPath(path).reduce((cur, seg) => step(cur, seg), obj)
  } catch {
    return undefined
  }
}

// Write a value at a path; lists are concatenated (several sources → one target).
export function writePath(target, path, value) {
  const segs = splitPath(path).map((s) => s.key)
  if (!segs.length) return target
  let cur = target
  segs.slice(0, -1).forEach((k) => {
    if (!cur[k] || typeof cur[k] !== 'object' || Array.isArray(cur[k])) cur[k] = {}
    cur = cur[k]
  })
  const last = segs[segs.length - 1]
  if (Array.isArray(value)) {
    cur[last] = (Array.isArray(cur[last]) ? cur[last] : []).concat(value)
  } else if (value !== undefined) {
    cur[last] = value
  }
  return target
}

// ── Field-mapping application (Gen-2) ──

// Rename fields of an entry: { label: 'factorText' } copies label to factorText.
// The original field is kept so nothing is lost.
export function renameFields(item, rename) {
  if (!rename || typeof rename !== 'object') return item
  const out = { ...item }
  Object.entries(rename).forEach(([from, to]) => {
    if (from && to && item[from] !== undefined) out[to] = item[from]
  })
  return out
}

// Apply all mappings of one data flow to a source document.
// Objects in lists are tagged with their origin (_from: doc, source path, id).
// docId is optional (omitted in the dashboard's non-provenance contexts).
export function applyFieldMappings(content, fieldMappings, docId) {
  const fields = {}
  ;(fieldMappings || []).forEach((fm) => {
    let v = readPath(content || {}, fm.source)
    if (Array.isArray(v)) {
      v = v.map((x) =>
        x && typeof x === 'object'
          ? { ...renameFields(x, fm.rename), _from: { docId, field: fm.source, id: x.id } }
          : x
      )
      if (fm.single) v = v.length ? v[0] : undefined
    } else if (v && typeof v === 'object') {
      v = renameFields(v, fm.rename)
    }
    writePath(fields, fm.target, v)
  })
  return fields
}

// "label→factorText, description→note" (or with ->) -> { label: 'factorText', description: 'note' }
export function parseRename(text) {
  const out = {}
  String(text || '')
    .split(',')
    .forEach((pair) => {
      const [from, to] = pair.split(/->|→/).map((x) => (x || '').trim())
      if (from && to) out[from] = to
    })
  return out
}

// List all paths of a sample document (used for suggestions in the mapping editor).
export function listPaths(obj, maxDepth = 3, prefix = '') {
  const out = []
  if (!obj || typeof obj !== 'object' || maxDepth < 0) return out
  const sample = Array.isArray(obj) ? obj.find((x) => x && typeof x === 'object') : obj
  if (!sample) return out
  Object.keys(sample).forEach((k) => {
    if (k === '_from') return
    const p = prefix ? `${prefix}.${k}` : k
    out.push(p)
    const v = sample[k]
    if (v && typeof v === 'object') out.push(...listPaths(v, maxDepth - 1, p))
  })
  return [...new Set(out)]
}

// Select source documents for an import.
//
// Case isolation (multi-tenant rule): a document stamped with a DIFFERENT
// case's caseId is never a candidate — with or without an active case.
// Documents stamped with the ACTIVE caseId are always candidates (exact,
// title-agnostic). Unstamped (legacy) documents go through the classic
// case-name matching, so pre-stamp data keeps working until it is re-saved
// or backfilled.
//
// With multiple: all case documents (exact plus name-matched legacy); when
// nothing matches, all non-foreign documents (the pre-stamp behaviour).
// Without multiple: exactly one document. If several documents exist and
// none/several match, fail loudly instead of silently importing an
// unrelated document.
export function selectSourceDocs(docs, caseName, multiple, activeCaseId = '') {
  const list = Array.isArray(docs) ? docs : []
  if (!list.length) return []
  const isForeign = (d) => {
    const cid = d && d.content ? d.content.caseId : undefined
    return !!cid && cid !== activeCaseId
  }
  const candidates = list.filter((d) => !isForeign(d))
  if (!candidates.length) return []
  const own = activeCaseId
    ? candidates.filter((d) => d.content && d.content.caseId === activeCaseId)
    : []
  const unstamped = candidates.filter((d) => !(d.content && d.content.caseId))
  const name = String(caseName || '').toLowerCase()
  const matches = name
    ? unstamped.filter((d) =>
        String(d.title || (d.content && d.content.name) || '')
          .toLowerCase()
          .includes(name)
      )
    : []

  if (multiple) {
    const pool = [...own, ...matches]
    return pool.length ? pool : candidates
  }
  if (own.length === 1) return [own[0]]
  if (own.length > 1) {
    throw new Error(
      `Ambiguous source document: ${own.length} documents belong to this case. Import aborted.`
    )
  }
  if (matches.length === 1) return [matches[0]]
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous source document: ${matches.length} documents match case "${caseName}". Import aborted.`
    )
  }
  if (candidates.length === 1) return [candidates[0]]
  throw new Error(
    `Ambiguous source document: ${candidates.length} documents found and none matches case "${caseName || '(no case)'}". Import aborted.`
  )
}

// The documents a given case context may see: everything except documents
// stamped with a FOREIGN caseId (case-private data of other groups). Used for
// pickers and listings; selection semantics live in selectSourceDocs.
export function visibleCaseDocs(docs, activeCaseId = '') {
  const list = Array.isArray(docs) ? docs : []
  return list.filter((d) => {
    const cid = d && d.content ? d.content.caseId : undefined
    return !cid || cid === activeCaseId
  })
}

// The active case from the tool URL (?case=<caseDocId>), '' when absent —
// SSR-safe. Used on the write side to stamp outgoing documents with their
// case (content.caseId) and on the read side for case-scoped selection.
export function getActiveCaseId() {
  if (typeof window === 'undefined') return ''
  try {
    return new URLSearchParams(window.location.search).get('case') || ''
  } catch {
    return ''
  }
}

// Merge fields from several source documents: lists are concatenated, objects
// are merged, two single values become a list.
export function mergeFields(target, add) {
  Object.entries(add || {}).forEach(([k, v]) => {
    if (v === undefined) return
    const cur = target[k]
    if (cur === undefined) target[k] = v
    else if (Array.isArray(cur)) target[k] = cur.concat(v)
    else if (cur && typeof cur === 'object' && v && typeof v === 'object' && !Array.isArray(v))
      mergeFields(cur, v)
    else target[k] = [cur].concat(v)
  })
  return target
}

// ── The dit-contract (v1.x API) ──

export function getFieldMappings(entry) {
  return Array.isArray(entry?.fieldMappings)
    ? entry.fieldMappings.filter(
        (m) =>
          m &&
          typeof m.source === 'string' &&
          typeof m.target === 'string' &&
          m.source &&
          m.target,
      )
    : []
}

// Provenance entries in the documented shape (R6).
export function validateFieldMappings(mappings, sourceFields, targetFields) {
  const errors = []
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
      const segs = splitPath(path)
      if (!segs.length || segs.some((s) => !s.key || /[^\w.*[\]=]/.test(s.key))) {
        errors.push(`${label}: invalid path segment in "${path}"`)
        continue
      }
      const keys = side === 'source' ? sourceKeys : targetKeys
      if (!keys.size) {
        errors.push(
          `${label}: no ${side} structure fields available to validate against`,
        )
        continue
      }
      if (!keys.has(segs[0].key)) {
        errors.push(
          `${label}: ${side} path "${path}" starts with unknown field "${segs[0].key}"`,
        )
      }
    }
  })

  return { valid: errors.length === 0, errors }
}

// Legacy option A: resolves `[field]` / `[a.b]` placeholders in an import
// string. Accepts BOTH argument shapes the family uses: the full document
// (reads its `content` — the swot/sysconsensing signature) or the content
// object directly (the tows-family signature). Arrays/objects are serialised
// (JSON) so a JSON import template keeps its shape; missing values resolve
// to ''.
export function resolveImportString(template, sourceDocOrContent) {
  const holder = sourceDocOrContent ?? {}
  const content =
    holder && typeof holder.content === 'object' && !Array.isArray(holder.content)
      ? holder.content
      : holder
  return String(template ?? '').replace(/\[([^\]]+)\]/g, (_, path) => {
    const value = readPath(content, path)
    if (value == null) return ''
    if (typeof value === 'string') return value
    return JSON.stringify(value)
  })
}

// Legacy option A: interprets a resolved import string.
// - a JSON object becomes the imported field map directly
// - a JSON array is assigned to the template name
// - plain text is assigned to the template name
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

// Returns the structures array of a DIT (0/1) document, or [] — tolerant of
// inline entries and of document shapes seen in older dashboard variants.
export function getDitStructures(ditDoc) {
  const content = ditDoc?.content || {}
  return Array.isArray(content.structures) ? content.structures : []
}

// ── Entry resolution in both forms ──

/**
 * Resolves a DIT structures[] entry to its inline content — accepting BOTH
 * forms the documentation requires ("tools accept both forms"):
 *
 * - an **inline object** (the entry fields live directly on the entry), or
 * - an **ID reference**: the Dashboard materialises DIT entries as separate
 *   type 0 / subType 2 documents and stores only their `_id` — as a bare
 *   string or as an object carrying only `_id`/`id`. The referenced document
 *   is fetched via `fetchDocById(id)` and its `content` returned.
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

// ── DIT discovery / loading (Gen-2 reference, src/ditLoading.js) ──

export {
  normalizeToolUrl,
  findOwnTool,
  structureIndex,
  selectDitEntries,
  ditEntriesToImports,
  loadDitImports,
  labelImports,
} from './ditLoading.js'

// ── Choosing between several source documents (src/sourceChoice.js) ──

export {
  sourceCandidates,
  describeSourceDoc,
  chooseSourceDoc,
  pickSourceDocs,
  isImportCancelled,
} from './sourceChoice.js'
