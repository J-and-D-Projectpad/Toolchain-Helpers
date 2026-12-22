import { describe, it, expect } from 'vitest'
import {
  parseMappingPath,
  readPath,
  applyFieldMappings,
  validateFieldMappings,
  resolveImportString,
  parseImportPayload,
  getDitStructures,
  resolveDitEntry,
  resolveDitEntries,
} from '../src/index.js'

describe('parseMappingPath', () => {
  it('parses plain, dotted and id-filtered paths', () => {
    expect(parseMappingPath('title')).toEqual([{ key: 'title', filter: null }])
    expect(parseMappingPath('meta.owner')).toEqual([
      { key: 'meta', filter: null },
      { key: 'owner', filter: null },
    ])
    expect(parseMappingPath('opportunities[id=O1].name')).toEqual([
      { key: 'opportunities', filter: { field: 'id', value: 'O1' } },
      { key: 'name', filter: null },
    ])
  })

  it('is tolerant of odd segments (the empty ones are dropped)', () => {
    expect(parseMappingPath('')).toEqual([])
    expect(parseMappingPath('a[x]')).toEqual([{ key: 'a[x]', filter: null }])
    expect(parseMappingPath('9bad')).toEqual([{ key: '9bad', filter: null }])
    expect(parseMappingPath('a..b')).toEqual([
      { key: 'a', filter: null },
      { key: 'b', filter: null },
    ])
  })
})

describe('readPath', () => {
  const content = {
    title: 'Case A',
    meta: { owner: 'Ada' },
    opportunities: [
      { id: 'O1', name: 'Regulatory risk' },
      { id: 'O2', name: 'Willingness to pay' },
    ],
  }

  it('reads plain, dotted and array-mapped paths', () => {
    expect(readPath(content, 'title')).toBe('Case A')
    expect(readPath(content, 'meta.owner')).toBe('Ada')
    expect(readPath(content, 'opportunities.name')).toEqual([
      'Regulatory risk',
      'Willingness to pay',
    ])
  })

  it('selects a single array element via [id=…]', () => {
    expect(readPath(content, 'opportunities[id=O2].name')).toEqual(['Willingness to pay'])
    expect(readPath(content, 'opportunities[id=missing].name')).toEqual([])
  })

  it('returns undefined for unresolvable or syntactically broken paths', () => {
    expect(readPath(content, 'missing')).toBeUndefined()
    expect(readPath(content, 'title.deeper')).toBeUndefined()
    expect(readPath(content, 'a[x]')).toBeUndefined()
    expect(readPath(content, '')).toBeUndefined()
  })
})

describe('applyFieldMappings (option B)', () => {
  it('carries structured values over unmodified', () => {
    const content = { factors: ['A', 'B'], score: { value: 42, unit: 'pts' } }
    expect(
      applyFieldMappings(content, [
        { source: 'factors', target: 'strengths' },
        { source: 'score', target: 'kpi' },
      ]),
    ).toEqual({ strengths: ['A', 'B'], kpi: { value: 42, unit: 'pts' } })
  })

  it('resolves dotted paths and [id=…] filters', () => {
    const content = {
      meta: { owner: 'Ada' },
      opportunities: [{ id: 'O2', name: 'Willingness to pay' }],
    }
    expect(
      applyFieldMappings(content, [
        { source: 'meta.owner', target: 'responsible' },
        { source: 'opportunities[id=O2].name', target: 'topFactor' },
      ]),
    ).toEqual({ responsible: 'Ada', topFactor: ['Willingness to pay'] })
  })

  it('omits unresolvable sources instead of writing empty values', () => {
    expect(
      applyFieldMappings({ a: 1 }, [
        { source: 'missing', target: 'x' },
        { source: 'a', target: 'x' },
      ]),
    ).toEqual({ x: 1 })
    expect(applyFieldMappings({ a: 1 }, [])).toEqual({})
  })
})

describe('validateFieldMappings (write side)', () => {
  const sourceFields = [
    { name: 'title', type: 'string' },
    { name: 'political', type: 'string' },
  ]
  const targetFields = [
    { name: 'opportunities', type: 'array' },
    { name: 'title', type: 'string' },
  ]

  it('accepts mappings whose first segments exist on both sides', () => {
    expect(
      validateFieldMappings([{ source: 'political', target: 'opportunities' }], sourceFields, targetFields),
    ).toEqual({ valid: true, errors: [] })
  })

  it('accepts plain-string field lists', () => {
    expect(
      validateFieldMappings(
        [{ source: 'political', target: 'opportunities' }],
        ['political'],
        ['opportunities'],
      ).valid,
    ).toBe(true)
  })

  it('rejects unknown first segments on either side', () => {
    const bad = validateFieldMappings(
      [{ source: 'politics', target: 'opportunity' }],
      sourceFields,
      targetFields,
    )
    expect(bad.valid).toBe(false)
    expect(bad.errors).toHaveLength(2)
  })

  it('rejects empty lists and invalid path syntax', () => {
    expect(validateFieldMappings([], sourceFields, targetFields).valid).toBe(false)
    expect(
      validateFieldMappings([{ source: 'a[x]', target: 'opportunities' }], sourceFields, targetFields)
        .errors[0],
    ).toMatch(/unknown field/)
  })
})

describe('resolveImportString (legacy option A)', () => {
  it('replaces field and nested-field placeholders', () => {
    const doc = { content: { title: 'Case A', meta: { owner: 'Ada' } } }
    expect(resolveImportString('[title] / [meta.owner]', doc)).toBe('Case A / Ada')
  })

  it('serialises arrays and objects for JSON templates', () => {
    const doc = { content: { strengths: ['Speed', 'Cost'] } }
    expect(resolveImportString('{"strengths": [strengths]}', doc)).toBe(
      '{"strengths": ["Speed","Cost"]}',
    )
  })

  it('replaces missing values with an empty string', () => {
    expect(resolveImportString('x=[missing]', { content: {} })).toBe('x=')
  })
})

describe('parseImportPayload (legacy option A)', () => {
  it('returns a JSON object as field map', () => {
    expect(parseImportPayload('{"strengths":["A"]}', 'ignored')).toEqual({ strengths: ['A'] })
  })
  it('assigns a JSON array to the template name', () => {
    expect(parseImportPayload('["A","B"]', 'strengths')).toEqual({ strengths: ['A', 'B'] })
  })
  it('assigns plain text to the template name', () => {
    expect(parseImportPayload('A single factor', 'factorText')).toEqual({ factorText: 'A single factor' })
  })
  it('returns an empty map for empty payloads', () => {
    expect(parseImportPayload('', 'strengths')).toEqual({})
    expect(parseImportPayload('plain', '')).toEqual({})
  })
})

describe('getDitStructures', () => {
  it('returns the structures array or an empty list', () => {
    expect(getDitStructures({ content: { structures: [{ importString: '[title]' }] } })).toHaveLength(1)
    expect(getDitStructures({ content: {} })).toEqual([])
    expect(getDitStructures(null)).toEqual([])
  })
})

describe('resolveDitEntry / resolveDitEntries (beide Formen)', () => {
  const docStore = new Map([
    ['refDoc1', { _id: 'refDoc1', content: { templateName: 'Ref Import', importString: '[title]', incomingStructureId: 's1' } }],
  ])
  const fetchDocById = async (id) => docStore.get(id) || null

  it('löst eine ID-Referenz (String) über das referenzierte 0/2-Dokument auf', async () => {
    const entry = await resolveDitEntry('refDoc1', fetchDocById)
    expect(entry).toEqual({ templateName: 'Ref Import', importString: '[title]', incomingStructureId: 's1' })
  })

  it('löst ein Objekt mit nur _id auf (Dashboard-Form)', async () => {
    const entry = await resolveDitEntry({ _id: 'refDoc1' }, fetchDocById)
    expect(entry).toEqual({ templateName: 'Ref Import', importString: '[title]', incomingStructureId: 's1' })
  })

  it('gibt Inline-Objekte unverändert zurück', async () => {
    const inline = { templateName: 'Inline', importString: '[name]', incomingStructureId: 's2' }
    expect(await resolveDitEntry(inline, fetchDocById)).toEqual(inline)
  })

  it('gibt null für nicht auflösbare Entries zurück', async () => {
    expect(await resolveDitEntry('missing', fetchDocById)).toBe(null)
    expect(await resolveDitEntry({}, fetchDocById)).toBe(null)
    expect(await resolveDitEntry(null, fetchDocById)).toBe(null)
  })

  it('resolveDitEntries sammelt Entries und meldet unauflösbare als Warning', async () => {
    const ditDoc = {
      content: {
        structures: [
          'refDoc1',
          { templateName: 'Inline', importString: '[x]', incomingStructureId: 's9' },
          'missingRef',
        ],
      },
    }
    const { entries, warnings } = await resolveDitEntries(ditDoc, fetchDocById)
    expect(entries).toHaveLength(2)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('missingRef')
  })

  it('resolveDitEntries mit leerem DIT', async () => {
    const { entries, warnings } = await resolveDitEntries({ content: {} }, fetchDocById)
    expect(entries).toEqual([])
    expect(warnings).toEqual([])
  })
})
