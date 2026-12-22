// Type declarations for @j-and-d/toolchain-helpers

export interface PathSegment {
  name: string
  idFilter?: string
}

export interface FieldMapping {
  source: string
  target: string
}

export interface FieldObject {
  name?: string
  key?: string
  type?: string
  [key: string]: unknown
}

export declare function parseMappingPath(path: string): PathSegment[]

export declare function readPath(content: unknown, path: string): unknown

export declare function getFieldMappings(entry: unknown): FieldMapping[]

export declare function applyFieldMappings(
  content: unknown,
  fieldMappings: FieldMapping[],
): Record<string, unknown>

export interface ValidationResult {
  valid: boolean
  errors: string[]
}

export declare function validateFieldMappings(
  mappings: FieldMapping[],
  sourceFields: (FieldObject | string)[],
  targetFields: (FieldObject | string)[],
): ValidationResult

export declare function resolveImportString(template: string, sourceDoc: unknown): string

export declare function parseImportPayload(
  resolved: string,
  templateName: string,
): Record<string, unknown>

export declare function getDitStructures(ditDoc: unknown): unknown[]

export type DitDocPreview = { content?: unknown } | null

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
