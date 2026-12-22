import { describe, it, expect } from 'vitest'
import {
  readPath,
  applyFieldMappings,
  selectSourceDocs,
  mergeFields,
  resolveImportString
} from '../src/index.js'

describe('mappingPath', () => {
  it('reads nested fields, lists and filtered entries', () => {
    const content = {
      mission: { text: 'Grow' },
      factors: { political: ['A'], economic: ['B'] },
      details: [
        { category: 'strength', text: 'S1' },
        { category: 'threat', text: 'T1' }
      ]
    }
    expect(readPath(content, 'mission.text')).toBe('Grow')
    expect(readPath(content, 'factors.*')).toEqual(['A', 'B'])
    expect(readPath(content, 'details[category=strength].text')).toEqual(['S1'])
  })

  it('applies field mappings and tags imported list entries', () => {
    const fields = applyFieldMappings(
      { factors: [{ id: 'F1', text: 'A' }] },
      [{ source: 'factors', target: 'swotFactors.strengths' }],
      'doc-1'
    )
    expect(fields.swotFactors.strengths[0]).toMatchObject({
      id: 'F1',
      text: 'A',
      _from: { docId: 'doc-1', field: 'factors', id: 'F1' }
    })
  })

  it('selects a unique case document and refuses ambiguous selections', () => {
    const docs = [
      { _id: '1', title: 'SWOT – Case A' },
      { _id: '2', title: 'SWOT – Case B' }
    ]
    expect(selectSourceDocs(docs, 'Case A')[0]._id).toBe('1')
    expect(() => selectSourceDocs(docs, 'Case C')).toThrow(/Ambiguous source document/)
    expect(() => selectSourceDocs(docs, '')).toThrow(/Ambiguous source document/)
    expect(selectSourceDocs([{ _id: 'only' }], '')[0]._id).toBe('only')
  })

  it('returns all matching documents when multiple is requested', () => {
    const docs = [
      { _id: '1', title: 'SWOT – Case A' },
      { _id: '2', title: 'SWOT – Case A (rev)' },
      { _id: '3', title: 'SWOT – Case B' }
    ]
    expect(selectSourceDocs(docs, 'Case A', true).map((d) => d._id)).toEqual(['1', '2'])
  })

  it('merges fields from several documents', () => {
    const target = mergeFields({ items: ['a'] }, { items: ['b'], nested: { x: 1 } })
    expect(target).toEqual({ items: ['a', 'b'], nested: { x: 1 } })
  })

  it('resolves import strings with bracketed field references', () => {
    expect(
      resolveImportString('[marketName] ([mission.text])', {
        marketName: 'Dental',
        mission: { text: 'Grow' }
      })
    ).toBe('Dental (Grow)')
    expect(resolveImportString('[missing]', {})).toBe('')
  })
})
