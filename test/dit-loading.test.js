import { describe, it, expect, vi } from 'vitest'
import {
  findOwnTool,
  structureIndex,
  selectDitEntries,
  ditEntriesToImports,
  loadDitImports,
  labelImports
} from '../src/index.js'

const tdd = {
  _id: 'tdd-tows',
  title: 'TOWS Strategy Mapping',
  content: {
    tool: 'TOWS Strategy Mapping',
    toolUrl: 'https://example.test/tc/TOWS/',
    assignments: {
      tows: { type: 2, subType: 0, structureId: 'struct-tows' }
    }
  }
}

const swotTdd = {
  _id: 'tdd-swot',
  title: 'SWOT Analysis',
  content: {
    tool: 'SWOT Analysis',
    assignments: {
      swot: { type: 2, subType: 1, structureId: 'struct-swot' }
    }
  }
}

const dit = (id, caseId, structures) => ({
  _id: id,
  title: id,
  content: { toolID: 'tdd-tows', caseId, name: id, structures }
})

describe('ditLoading', () => {
  it('finds the own TDD by id or URL', () => {
    expect(findOwnTool([swotTdd, tdd], { toolDocId: 'tdd-tows' })).toBe(tdd)
    expect(findOwnTool([swotTdd, tdd], { toolUrl: 'https://example.test/tc/tows' })).toBe(tdd)
    expect(findOwnTool([swotTdd], { toolUrl: 'https://example.test/tc/TOWS/' })).toBeNull()
  })

  it('resolves source structures through TDD assignments', () => {
    const index = structureIndex([tdd, swotTdd])
    expect(index.get('struct-swot')).toMatchObject({
      type: 2,
      subType: 1,
      toolName: 'SWOT Analysis'
    })
  })

  it('prefers case DITs over templates and skips duplicates', async () => {
    const template = dit('template', undefined, [
      { incomingStructureId: 'struct-swot', fieldMappings: [{ source: 'a', target: 'b' }] }
    ])
    const caseDit = dit('case', 'case-1', [
      { incomingStructureId: 'struct-swot', fieldMappings: [{ source: 'c', target: 'd' }] }
    ])
    const entries = await selectDitEntries([template, caseDit], 'tdd-tows', 'case-1', async () => null)
    expect(entries).toHaveLength(1)
    expect(entries[0].ditId).toBe('case')
  })

  it('lets the most recently saved DIT win per source structure', async () => {
    const older = dit('older', undefined, [
      { incomingStructureId: 'struct-swot', fieldMappings: [{ source: 'old', target: 'b' }] }
    ])
    older.content.updatedAt = '2026-01-01T00:00:00Z'
    const newer = dit('newer', undefined, [
      { incomingStructureId: 'struct-swot', fieldMappings: [{ source: 'new', target: 'b' }] }
    ])
    newer.content.updatedAt = '2026-02-01T00:00:00Z'
    const entries = await selectDitEntries([older, newer], 'tdd-tows', undefined, async () => null)
    expect(entries).toHaveLength(1)
    expect(entries[0].ditId).toBe('newer')
  })

  it('turns DIT entries into import mappings', async () => {
    const entries = await selectDitEntries(
      [
        dit('case', 'case-1', [
          {
            incomingStructureId: 'struct-swot',
            fieldMappings: [{ source: 'factors', target: 'swotFactors' }],
            importString: '[name]'
          }
        ])
      ],
      'tdd-tows',
      'case-1'
    )
    const imports = ditEntriesToImports(entries, structureIndex([swotTdd]))
    expect(imports[0]).toMatchObject({
      origin: 'dit',
      __fromDit: true,
      sourceType: 2,
      sourceSubType: 1,
      sourceToolName: 'SWOT Analysis',
      importString: '[name]'
    })
  })

  it('loads TDDs and DITs through the client', async () => {
    const client = {
      fetchDocuments: vi.fn(async (query) => {
        if (query.subType === 0) return [tdd, swotTdd]
        return [
          dit('case', 'case-1', [
            {
              incomingStructureId: 'struct-swot',
              fieldMappings: [{ source: 'factors', target: 'swotFactors' }]
            }
          ])
        ]
      })
    }
    const imports = await loadDitImports(client, {
      toolDocId: 'tdd-tows',
      caseId: 'case-1'
    })
    expect(imports).toHaveLength(1)
    expect(imports[0].sourceType).toBe(2)
  })

  it('fetches the own TDD directly when the list query does not return it', async () => {
    const client = {
      fetchDocuments: vi.fn(async (query) => {
        if (query._id === 'tdd-tows') return [tdd]
        if (query.subType === 0) return [swotTdd] // list result misses the own TDD
        return []
      })
    }
    const imports = await loadDitImports(client, {
      toolDocId: 'tdd-tows',
      caseId: 'case-1'
    })
    expect(client.fetchDocuments).toHaveBeenCalledWith({ _id: 'tdd-tows' })
    expect(imports).toHaveLength(0) // no DITs for the tool, but the TDD was found
  })

  it('labels imports from the same tool distinctly', () => {
    const list = labelImports([
      { sourceToolName: 'SWOT', templateName: 'Factors' },
      { sourceToolName: 'SWOT', templateName: 'Strategies' }
    ])
    expect(list[0].label).toBe('SWOT (Factors)')
    expect(list[1].label).toBe('SWOT (Strategies)')
  })
})
