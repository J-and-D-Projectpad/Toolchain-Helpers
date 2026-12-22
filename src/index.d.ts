// Type declarations for @j-and-d/toolchain-helpers v2
//
// v2 = the Gen-2 mappingPath core (the PESTEL/TOWS/TAMSAMSOM reference
// implementation) plus the unchanged dit-import contract of v1.x.
// Behavioural delta vs v1: filtered path segments read as lists
// (one value per list entry), and segment objects are { key, filter }
// instead of { name, idFilter }.

/** One parsed path segment: `factorDetails[category=strength]` -> key + filter. */
export interface PathSegment {
  key: string
  filter?: { field: string; value: string } | null
}

/** A data-flow mapping: source path in the upstream document, target path here. */
export interface FieldMapping {
  source: string
  target: string
  /** Rename fields in every mapped list entry: { label: 'factorText' }. */
  rename?: Record<string, string>
  /** Take the first value instead of the whole list. */
  single?: boolean
}

export interface FieldObject {
  name?: string
  key?: string
  type?: string
  [key: string]: unknown
}

/** Origin tag written onto mapped list-entry objects. */
export interface FieldProvenance {
  docId: string | undefined
  field: string
  id?: unknown
}

// ── Path parsing ──

export declare function splitPath(path: string): PathSegment[]

/** Alias of splitPath — kept for the v1 call sites. */
export declare function parseMappingPath(path: string): PathSegment[]

// ── Path reading / writing ──

/** Tolerant read: unresolvable or broken paths yield undefined. */
export declare function readPath(content: unknown, path: string): unknown

/** Write at a target path (builds nested objects; lists are concatenated). */
export declare function writePath(
  target: Record<string, unknown>,
  path: string,
  value: unknown,
): Record<string, unknown>

// ── Field-mapping application (option B) ──

export declare function renameFields(
  item: Record<string, unknown>,
  rename: Record<string, string> | undefined | null,
): Record<string, unknown>

/**
 * Apply all mappings of one data flow to a source document's content.
 * Objects in lists are tagged with `_from: { docId, field, id }`.
 * docId is optional (omitted in non-provenance contexts).
 */
export declare function applyFieldMappings(
  content: unknown,
  fieldMappings: FieldMapping[],
  docId?: string,
): Record<string, unknown>

/** "label->factorText, description->note" -> { label: 'factorText', description: 'note' } */
export declare function parseRename(text: string): Record<string, string>

/** List all paths of a sample document (suggestions for the mapping editor). */
export declare function listPaths(obj: unknown, maxDepth?: number, prefix?: string): string[]

// ── Multi-document flows ──

/**
 * Select source documents. With `multiple`: all case documents (or all
 * documents when there is no case). Without: exactly one document; ambiguous
 * selections throw instead of importing an unrelated document.
 */
export declare function selectSourceDocs(
  docs: Array<{ _id?: string; title?: string; content?: Record<string, unknown> }>,
  caseName: string,
  multiple?: boolean,
): unknown[]

/** Merge fields from several source documents: lists concat, objects merge. */
export declare function mergeFields(
  target: Record<string, unknown>,
  add: Record<string, unknown>,
): Record<string, unknown>

// ── The dit-import contract (unchanged from v1.x) ──

/** The valid fieldMappings of a DIT entry ([] when absent/invalid). */
export declare function getFieldMappings(entry: unknown): FieldMapping[]

export interface ValidationResult {
  valid: boolean
  errors: string[]
}

export declare function validateFieldMappings(
  mappings: FieldMapping[],
  sourceFields: (FieldObject | string)[],
  targetFields: (FieldObject | string)[],
): ValidationResult

/**
 * Legacy option A: resolve `[field]` / `[a.b]` placeholders. Accepts a full
 * document (reads `.content`) or a content object directly. Non-string values
 * are JSON-serialised so JSON import templates keep their shape; structured
 * imports belong in fieldMappings (normative precedence).
 */
export declare function resolveImportString(template: string, sourceDocOrContent: unknown): string

export declare function parseImportPayload(
  resolved: string,
  templateName: string,
): Record<string, unknown>

export declare function getDitStructures(ditDoc: unknown): unknown[]

export type DitDocPreview = { content?: unknown } | null

/**
 * Select source documents for an import. Case isolation: documents stamped
 * with a foreign caseId are never candidates; the active case's stamped
 * documents match exactly (title-agnostic); unstamped legacy documents fall
 * back to case-name matching. With `multiple` all case documents (exact plus
 * name-matched legacy) or, when nothing matches, all non-foreign documents
 * are returned; otherwise exactly one — ambiguity throws.
 */
export declare function selectSourceDocs<
  T extends { _id?: string; title?: string; content?: Record<string, unknown> },
>(docs: T[], caseName: string, multiple?: boolean, activeCaseId?: string): T[]

/**
 * The documents a given case context may see: everything except documents
 * stamped with a foreign caseId (case-private data of other groups). For
 * pickers and listings; selection semantics live in selectSourceDocs.
 */
export declare function visibleCaseDocs<T>(docs: T[] | null | undefined, activeCaseId?: string): T[]

/** The active case from the tool URL (?case=<caseDocId>), '' when absent — SSR-safe. */
export declare function getActiveCaseId(): string

/**
 * Resolve a DIT structures[] entry in both documented forms: inline object or
 * ID reference (bare string / { _id } / { id }) fetched via fetchDocById.
 */
export declare function resolveDitEntry(
  entry: string | object,
  fetchDocById: (id: string) => Promise<DitDocPreview>,
): Promise<object | null>

export interface ResolvedDitEntries {
  entries: object[]
  warnings: string[]
}

export declare function resolveDitEntries(
  ditDoc: unknown,
  fetchDocById: (id: string) => Promise<DitDocPreview>,
): Promise<ResolvedDitEntries>

/** A docPouch document as offered in the source selection. */
export interface SourceDoc {
  _id?: string
  title?: string
  owner?: string
  content?: Record<string, unknown>
}

/** Documents one import may choose from; documents of other cases are excluded. */
export declare function sourceCandidates<T extends SourceDoc>(
  docs: T[] | null | undefined,
  caseName?: string,
  activeCaseId?: string,
): T[]

/** Short preview of a document's first texts. */
export declare function describeSourceDoc(doc: SourceDoc, maxTexts?: number): string

/** Selection dialog; resolves with null when cancelled. */
export declare function chooseSourceDoc<T extends SourceDoc>(
  candidates: T[],
  options?: { label?: string; userId?: string },
): Promise<T | null>

/**
 * Source document(s) of an import. Without `multiple` exactly one: the user
 * chooses when several fit. Cancelling throws (see isImportCancelled).
 */
export declare function pickSourceDocs<T extends SourceDoc>(
  docs: T[] | null | undefined,
  options?: {
    caseName?: string
    caseId?: string
    multiple?: boolean
    label?: string
    userId?: string | (() => string | Promise<string>)
    choose?: (candidates: T[], options: { label?: string; userId?: string }) => Promise<T | null>
  },
): Promise<T[]>

/** True when the user cancelled the source selection. */
export declare function isImportCancelled(error: unknown): boolean
