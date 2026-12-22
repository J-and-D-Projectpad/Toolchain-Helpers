# @j-and-d/toolchain-helpers

Shared **mapping-path core (Gen-2)** and **dit-import contract** for
**Toolchain-Family** tools — the single source of truth for reading Data Import
Templates (DITs, docPouch type 0 / subType 1), resolving mapping paths and
validating mappings at write time.

Install as a GitHub dependency (pinned to a tag):

```bash
npm i github:J-and-D-Projectpad/Toolchain-Helpers#v2.0.0
```

## Contract (documentation "Tool Runtime Data Access")

**Normative precedence:** if a DIT entry carries a non-empty `fieldMappings`
array, it is the authoritative import definition (option B — structured values
are carried over unmodified) and `importString` is ignored. Entries without
`fieldMappings` fall back to `importString` (option A — value-template grammar
with `[field]` placeholders). An entry with neither is invalid.

**DIT entry forms:** `structures[]` entries are accepted in both documented
forms — inline objects and ID references (bare string / `{ _id }` / `{ id }`,
fetched with the injected `fetchDocById`).

## What is Gen-2?

The PESTEL/TOWS/TAMSAMSOM reference implementation of data-flow mappings,
now the shared core. Paths carry **segment filters** and **wildcards**,
targets build **nested objects**, mapped list entries are tagged with
**provenance**, and multi-document flows merge fields and select case
documents:

| Capability | Grammar / option | Example |
|---|---|---|
| Sub-field | dot path | `mission.text` |
| List entries | dot path into a list | `strategies.title` — one value per entry |
| Filter | `[field=value]` | `factorDetails[category=strength].factorText` |
| Wildcard | `*` = all sub-fields | `factors.*[impactType=threat]` |
| Nested target | target dot path | `swotFactors.strengths` |
| Rename | `rename: { label: 'factorText' }` | renames fields in every list entry |
| First value | `single: true` | take the first value instead of the list |
| Multi-doc | `selectSourceDocs` + `mergeFields` | case-aware selection, list concat |
| Provenance | `_from: { docId, field, id }` | tagged onto mapped list-entry objects |

## v2 behavioural delta (vs v1.x)

- `readPath` filtered segments (`[id=…]`, `[category=…]`) read as **lists**
  (one value per list entry) instead of a single element — matching the trio
  reference. Plain object paths still return scalars.
- `parseMappingPath` segments are `{ key, filter }` instead of
  `{ name, idFilter }`; parsing is tolerant (odd segments fall back to plain
  keys, empties are dropped) — write-time strictness lives in
  `validateFieldMappings`.
- `resolveImportString` accepts a **document or a content object** (the two
  signatures used across the family). Non-string values remain JSON-serialised
  so JSON import templates keep their shape — structured multi-value imports
  belong in `fieldMappings`.
- `applyFieldMappings(content, fieldMappings, docId?)` — `docId` is optional
  provenance for the `_from` tags.

All v1 call sites keep working unchanged except for the filtered-read shape;
consumers pin an exact tag, so nothing changes until they opt in.

## API

| Function | Side | Purpose |
|---|---|---|
| `splitPath(path)` / `parseMappingPath(path)` | read/write | Path parser: `{ key, filter }` segments (tolerant) |
| `readPath(content, path)` | read | Gen-2 path resolution (filters, wildcards, list flattening) |
| `writePath(target, path, value)` | write | Builds nested target objects; lists concatenate |
| `applyFieldMappings(content, fieldMappings, docId?)` | read | Applies the mappings with rename/single/provenance |
| `getFieldMappings(entry)` | read | Sanitised `fieldMappings` of a DIT entry (`[]` when absent/malformed) |
| `validateFieldMappings(mappings, sourceFields, targetFields)` | **write** | Path syntax + first-segment existence check on source and target side (mandatory before materialising a DIT) |
| `selectSourceDocs(docs, caseName, multiple?)` | read | Case-aware source-document selection (throws on ambiguity) |
| `mergeFields(target, add)` | read | Merge fields of several source documents |
| `renameFields(item, rename)` / `parseRename(text)` / `listPaths(obj)` | editor | Mapping-editor helpers |
| `resolveImportString(template, sourceDocOrContent)` | read (legacy) | Option-A placeholder resolution (`[field]` → value, JSON-serialised for arrays/objects) |
| `parseImportPayload(resolved, templateName)` | read (legacy) | Interpretation of the resolved text (JSON object = field map, JSON array/plain text = assigned to template name) |
| `getDitStructures(ditDoc)` | read | `structures[]` of a DIT document (tolerant shape) |
| `resolveDitEntry(entry, fetchDocById)` / `resolveDitEntries(ditDoc, fetchDocById)` | read | DIT entry resolution in both forms (inline / ID reference) |

## Usage (tool side)

```js
import {
  getFieldMappings,
  applyFieldMappings,
  selectSourceDocs,
  mergeFields,
  resolveImportString,
  parseImportPayload,
} from '@j-and-d/toolchain-helpers'

// inside the DIT import flow — normative precedence:
const docs = selectSourceDocs(sourceDocs, caseName, mapping.multiple)
const fields = {}
for (const doc of docs) {
  const mappingFields = getFieldMappings(entry)
  const mapped = mappingFields.length
    ? applyFieldMappings(doc.content || {}, mappingFields, doc._id)   // option B (Gen-2)
    : parseImportPayload(resolveImportString(entry.importString, doc), entry.templateName)
  mergeFields(fields, mapped)
}
if (!Object.keys(fields).length) throw new Error('The data import produced no fields — check the DIT entry.')
```

## Usage (write side — dashboard / agents)

```js
import { validateFieldMappings } from '@j-and-d/toolchain-helpers'

const check = validateFieldMappings(mappings, sourceStructureFields, targetToolFields)
if (!check.valid) throw new Error('Invalid field mappings:\n' + check.errors.join('\n'))
```

## Adoption status

- **Toolchain Dashboard** — `src/utils/fieldMappings.js` re-exports this package
- **SWOT** — `src/services/ditImport.js` re-exports this package
- **DistanceCore** — `useDataFlow.js` consumes the package
- **Ranking-Tool** — `useDocPouch.ts` consumes the package (Gen-2 merge via PR #5)
- **Systemic Consensing** — `useDit.js` consumes the package (normative precedence, v2)
- **PESTEL / TOWS / TAMSAMSOM** — migrating their local `mappingPath.js` /
  `ditImport.js` copies to re-exports of this package (v2 is their reference)
