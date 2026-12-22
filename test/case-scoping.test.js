import { describe, it, expect } from 'vitest'
import { selectSourceDocs, getActiveCaseId, visibleCaseDocs } from '../src/index.js'

const doc = (id, title, caseId) => ({
  _id: id,
  title,
  content: caseId ? { name: title, caseId } : { name: title }
})

describe('selectSourceDocs — case scoping (multi-tenant isolation)', () => {
  const own = doc('own-1', 'PawCam SWOT', 'case-pawcam')
  const ownLegacy = doc('legacy-1', 'PawCam strategies') // pre-stamp document of the same case
  const foreign = doc('foreign-1', 'OtherGroup SWOT', 'case-other')
  const globalDoc = doc('global-1', 'Reference dataset')

  it('selects the case-stamped document exactly, title-agnostic', () => {
    const chosen = selectSourceDocs(
      [own, foreign, globalDoc],
      'a title that matches nothing',
      false,
      'case-pawcam'
    )
    expect(chosen.map((d) => d._id)).toEqual(['own-1'])
  })

  it('never returns documents stamped with a foreign caseId', () => {
    const chosen = selectSourceDocs([foreign], '', true, 'case-pawcam')
    expect(chosen).toEqual([])
  })

  it('without an active case, stamped (case-private) documents are invisible', () => {
    const chosen = selectSourceDocs([own, foreign, globalDoc], '', true, '')
    expect(chosen.map((d) => d._id)).toEqual(['global-1'])
  })

  it('multiple: exact matches plus name-matched legacy documents of the case', () => {
    const chosen = selectSourceDocs(
      [own, ownLegacy, foreign, globalDoc],
      'PawCam',
      true,
      'case-pawcam'
    )
    expect(chosen.map((d) => d._id).sort()).toEqual(['legacy-1', 'own-1'])
  })

  it('multiple: falls back to all non-foreign documents when nothing matches (pre-stamp behaviour)', () => {
    const chosen = selectSourceDocs([ownLegacy, globalDoc], 'Nothing matches this', true, '')
    expect(chosen.map((d) => d._id).sort()).toEqual(['global-1', 'legacy-1'])
  })

  it('single: name-matched legacy document is used when no stamped doc exists', () => {
    const chosen = selectSourceDocs([ownLegacy, globalDoc], 'PawCam', false, 'case-pawcam')
    expect(chosen.map((d) => d._id)).toEqual(['legacy-1'])
  })

  it('single: ambiguous stamped documents fail loudly', () => {
    const own2 = doc('own-2', 'PawCam SWOT (2nd run)', 'case-pawcam')
    expect(() => selectSourceDocs([own, own2], 'PawCam', false, 'case-pawcam')).toThrow(
      /Ambiguous source document/
    )
  })

  it('single: an ambiguous legacy pool still fails loudly', () => {
    const a = doc('a', 'Group X analysis')
    const b = doc('b', 'Group X analysis 2')
    expect(() => selectSourceDocs([a, b], 'Group X', false, '')).toThrow(/Ambiguous/)
  })

  it('single: a stamped document wins over a name-matched legacy copy', () => {
    const chosen = selectSourceDocs([own, ownLegacy], 'PawCam', false, 'case-pawcam')
    expect(chosen.map((d) => d._id)).toEqual(['own-1'])
  })
})

describe('visibleCaseDocs', () => {
  it('hides foreign case-private documents, keeps own and global ones', () => {
    const docs = [doc('own', 'A', 'case-1'), doc('foreign', 'B', 'case-2'), doc('global', 'C')]
    expect(visibleCaseDocs(docs, 'case-1').map((d) => d._id)).toEqual(['own', 'global'])
    expect(visibleCaseDocs(docs, '').map((d) => d._id)).toEqual(['global'])
  })
})

describe('getActiveCaseId', () => {
  it('reads ?case= from the URL', () => {
    globalThis.window = { location: { search: '?case=case-42&instance=3' } }
    try {
      expect(getActiveCaseId()).toBe('case-42')
    } finally {
      delete globalThis.window
    }
  })

  it('returns an empty string without the parameter or without a window (SSR)', () => {
    expect(getActiveCaseId()).toBe('')
    globalThis.window = { location: { search: '?instance=3' } }
    try {
      expect(getActiveCaseId()).toBe('')
    } finally {
      delete globalThis.window
    }
  })
})
