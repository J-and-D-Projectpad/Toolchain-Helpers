# @j-and-d/toolchain-helpers

Shared dit-import contract for **Toolchain-Family** tools — the single source of
truth for reading Data Import Templates (DITs, docPouch type 0 / subType 1) and
validating their mappings at write time.

Install as a GitHub dependency (pinned to a tag):

```bash
npm i github:J-and-D-Projectpad/Toolchain-Helpers#v1.0.0
```

## Contract (documentation "Tool Runtime Data Access")

**Normative precedence:** if a DIT entry carries a non-empty `fieldMappings`
array, it is the authoritative import definition (option B — structured values
are carried over unmodified) and `importString` is ignored. Entries without
`fieldMappings` fall back to `importString` (option A — value-template grammar
with `[field]` placeholders). An entry with neither is invalid.

## API

| Function | Side | Purpose |
|---|---|---|
| `parseMappingPath(path)` | read/write | Dot-path parser with `[id=<value>]` segment filters; throws on invalid syntax |
| `readPath(content, path)` | read | Resolves a path against document content (array mapping + `id` selection) |
| `applyFieldMappings(content, fieldMappings)` | read | Applies the mappings — structured values carried over unmodified |
| `getFieldMappings(entry)` | read | Sanitised `fieldMappings` of a DIT entry (`[]` when absent/malformed) |
| `validateFieldMappings(mappings, sourceFields, targetFields)` | **write** | Path syntax + first-segment existence check on source and target side (mandatory before materialising a DIT) |
| `resolveImportString(template, content)` | read (legacy) | Option-A placeholder resolution (`[field]` → value, JSON-serialised for arrays/objects) |
| `parseImportPayload(resolved, templateName)` | read (legacy) | Interpretation of the resolved text (JSON object = field map, JSON array/plain text = assigned to template name) |
| `getDitStructures(ditDoc)` | read | `structures[]` of a DIT document (tolerant shape) |

## Usage (tool side)

```js
import { getFieldMappings, applyFieldMappings, resolveImportString, parseImportPayload } from '@j-and-d/toolchain-helpers'

// inside the DIT import flow — normative precedence:
const mappingFields = getFieldMappings(entry)
const fields = mappingFields.length
  ? applyFieldMappings(sourceDoc.content || {}, mappingFields)      // option B
  : parseImportPayload(resolveImportString(entry.importString, sourceDoc), entry.templateName)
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
- **Ranking-Tool** — `useDocPouch.ts` consumes the package for option-B DIT entries (v1.0.2, TS types)
- **Systemic Consensing** — still has its own inline logic (additive application
  of both mechanisms); migration pending
