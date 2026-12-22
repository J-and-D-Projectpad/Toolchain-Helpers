import { describe, expect, it, vi } from 'vitest'
import {
  describeSourceDoc,
  isImportCancelled,
  pickSourceDocs,
  sourceCandidates
} from '../src/index.js'

const doc = (id, caseId, title = 'SWOT Analysis') => ({
  _id: id,
  title,
  content: caseId ? { caseId } : {}
})
const ids = (docs) => docs.map((d) => d._id)

describe('sourceCandidates', () => {
  it('offers only documents of the active case when there are any', () => {
    const docs = [doc('a', 'c1'), doc('b', 'c1'), doc('x', 'c2'), doc('g')]
    expect(ids(sourceCandidates(docs, '', 'c1'))).toEqual(['a', 'b'])
  })

  it('falls back to name matches, then to all visible documents', () => {
    const docs = [doc('p', '', 'PawCam SWOT'), doc('g'), doc('x', 'c2')]
    expect(ids(sourceCandidates(docs, 'PawCam', 'c1'))).toEqual(['p'])
    expect(ids(sourceCandidates(docs, 'Other', 'c1'))).toEqual(['p', 'g'])
  })
})

describe('pickSourceDocs', () => {
  it('does not ask when only one document fits', async () => {
    const choose = vi.fn()
    expect(ids(await pickSourceDocs([doc('a', 'c1'), doc('x', 'c2')], { caseId: 'c1', choose }))).toEqual(['a'])
    expect(await pickSourceDocs([doc('x', 'c2')], { caseId: 'c1', choose })).toEqual([])
    expect(choose).not.toHaveBeenCalled()
  })

  it('asks when several fit and returns the choice', async () => {
    const choose = vi.fn(async (candidates) => candidates[1])
    const docs = [doc('a', 'c1'), doc('b', 'c1'), doc('x', 'c2')]
    const chosen = await pickSourceDocs(docs, { caseId: 'c1', label: 'SWOT', userId: async () => 'me', choose })
    expect(ids(chosen)).toEqual(['b'])
    expect(ids(choose.mock.calls[0][0])).toEqual(['a', 'b'])
    expect(choose.mock.calls[0][1]).toEqual({ label: 'SWOT', userId: 'me' })
  })

  it('cancelling is recognisable and imports nothing', async () => {
    const docs = [doc('a', 'c1'), doc('b', 'c1')]
    const error = await pickSourceDocs(docs, { caseId: 'c1', choose: async () => null }).catch((e) => e)
    expect(isImportCancelled(error)).toBe(true)
    expect(isImportCancelled(new Error('other'))).toBe(false)
  })

  it('multiple imports all documents of the case without asking', async () => {
    const choose = vi.fn()
    const docs = [doc('a', 'c1'), doc('b', 'c1')]
    expect(ids(await pickSourceDocs(docs, { caseId: 'c1', multiple: true, choose }))).toEqual(['a', 'b'])
    expect(choose).not.toHaveBeenCalled()
  })
})

it('describeSourceDoc previews content and skips technical fields', () => {
  expect(
    describeSourceDoc({ content: { title: 'SWOT', caseId: 'c1', strengths: ['Brand', 'Team'], sourceDocs: [{ tool: 'X' }] } })
  ).toBe('Brand · Team')
})
