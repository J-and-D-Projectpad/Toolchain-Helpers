// src/sourceChoice.js — let the user choose when several source documents fit.
//
// Several members of a group may each save a document of the same type in one
// case. Picking one silently would pass the wrong version on, so the user
// decides. With a single candidate nothing is asked.
import { selectSourceDocs, visibleCaseDocs } from './index.js'

const caseOf = (doc) => (doc && doc.content && doc.content.caseId) || ''

// The documents one import may choose from, in this order of precedence:
// stamped with the active case, title matches the case name, otherwise every
// visible document. Documents of other cases are never included.
export function sourceCandidates(docs, caseName = '', activeCaseId = '') {
  const visible = visibleCaseDocs(docs, activeCaseId)
  const own = visible.filter((d) => caseOf(d))
  if (own.length) return own
  const name = String(caseName || '').toLowerCase()
  const matches = name
    ? visible.filter((d) =>
        String(d.title || (d.content && d.content.name) || '')
          .toLowerCase()
          .includes(name)
      )
    : []
  return matches.length ? matches : visible
}

const savedAt = (doc) => {
  const c = doc.content || {}
  const raw = doc.updatedAt || c.updatedAt || doc.createdAt || c.createdAt
  const time = raw ? new Date(raw).getTime() : NaN
  return Number.isNaN(time) ? 0 : time
}

const SKIP = new Set([
  'title', 'caseId', 'sourceDocs', 'inheritedData', 'id', '_id', '_from',
  'createdAt', 'updatedAt', 'importedAt', 'category', 'type', 'status'
])

// First texts of a document. Most tools save under one fixed title, so the
// title alone does not tell two versions apart.
export function describeSourceDoc(doc, maxTexts = 3) {
  const texts = []
  const walk = (value) => {
    if (texts.length >= maxTexts || value == null) return
    if (typeof value === 'string') {
      const text = value.trim()
      if (text && !texts.includes(text)) texts.push(text)
    } else if (Array.isArray(value)) {
      value.forEach(walk)
    } else if (typeof value === 'object') {
      Object.entries(value).forEach(([key, v]) => { if (!SKIP.has(key)) walk(v) })
    }
  }
  walk(doc && doc.content)
  return texts.map((t) => (t.length > 60 ? `${t.slice(0, 59)}…` : t)).join(' · ')
}

// Framework-free selection dialog. Resolves with the chosen document, or null
// when the user cancels.
export function chooseSourceDoc(candidates, { label = '', userId = '' } = {}) {
  return new Promise((resolve) => {
    const el = (tag, style, text) => {
      const node = document.createElement(tag)
      if (style) node.style.cssText = style
      if (text) node.textContent = text // never innerHTML: titles are user input
      return node
    }
    const dialog = el('dialog',
      'width:min(32rem,92vw);max-height:80vh;overflow:auto;padding:1.25rem;border:1px solid #cbd5e1;' +
      'border-radius:.75rem;background:#fff;color:#0f172a;font:inherit;margin:auto')
    const heading = el('h2', 'margin:0 0 .25rem;font-size:1.125rem;font-weight:600', 'Choose a source document')
    heading.id = 'toolchain-source-choice'
    dialog.setAttribute('aria-labelledby', heading.id)
    dialog.append(
      heading,
      el('p', 'margin:0 0 1rem;font-size:.875rem;color:#475569',
        `${candidates.length} documents are available${label ? ` from ${label}` : ''}. Which one do you want to import?`)
    )

    let done = false
    const finish = (doc) => {
      if (done) return
      done = true
      if (dialog.open && dialog.close) dialog.close()
      dialog.remove()
      resolve(doc)
    }

    for (const doc of [...candidates].sort((a, b) => savedAt(b) - savedAt(a))) {
      const button = el('button',
        'display:block;width:100%;text-align:left;margin:0 0 .5rem;padding:.75rem;border:1px solid #cbd5e1;' +
        'border-radius:.5rem;background:#f8fafc;color:inherit;font:inherit;cursor:pointer')
      button.type = 'button'
      button.dataset.docId = doc._id || ''
      const time = savedAt(doc)
      const details = [
        userId && doc.owner ? (doc.owner === userId ? 'Yours' : 'Another member') : '',
        time ? new Date(time).toLocaleString() : '',
        `ID …${String(doc._id || '').slice(-6)}`
      ].filter(Boolean).join(' · ')
      button.append(
        el('span', 'display:block;font-weight:600', doc.title || (doc.content && doc.content.name) || 'Untitled'),
        el('span', 'display:block;font-size:.8125rem;color:#475569', details)
      )
      const preview = describeSourceDoc(doc)
      if (preview) button.append(el('span', 'display:block;font-size:.8125rem;margin-top:.25rem', preview))
      button.addEventListener('click', () => finish(doc))
      dialog.append(button)
    }

    const cancel = el('button',
      'margin-top:.25rem;padding:.5rem .875rem;border:1px solid #cbd5e1;border-radius:.5rem;background:#fff;' +
      'color:inherit;font:inherit;cursor:pointer', 'Cancel')
    cancel.type = 'button'
    cancel.dataset.action = 'cancel'
    cancel.addEventListener('click', () => finish(null))
    dialog.append(cancel)
    dialog.addEventListener('cancel', () => finish(null)) // Escape
    document.body.append(dialog)
    if (dialog.showModal) dialog.showModal()
    else dialog.setAttribute('open', '')
  })
}

export const isImportCancelled = (error) => !!error && error.name === 'ImportCancelled'

// Select the source document(s) of an import. With multiple, all documents of
// the case (selectSourceDocs). Otherwise exactly one: the user chooses when
// several fit; cancelling throws an error recognised by isImportCancelled().
export async function pickSourceDocs(
  docs,
  { caseName = '', caseId = '', multiple = false, label = '', userId = '', choose = chooseSourceDoc } = {}
) {
  if (multiple) return selectSourceDocs(docs, caseName, true, caseId)
  const candidates = sourceCandidates(docs, caseName, caseId)
  if (candidates.length < 2) return candidates
  const chosen = await choose(candidates, {
    label,
    userId: typeof userId === 'function' ? await userId() : userId
  })
  if (!chosen) {
    const error = new Error('Import cancelled.')
    error.name = 'ImportCancelled'
    throw error
  }
  return [chosen]
}
