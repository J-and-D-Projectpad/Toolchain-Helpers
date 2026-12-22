// src/ditLoading.js — DIT discovery and import-candidate construction.
//
// The Gen-2 reference implementation (the TOWS variant, the most refined of
// the three trio copies), shared by the Toolchain-Family tools.
//
// A DIT is a DocPouch document (type 0 / subType 1) owned by exactly one tool
// (content.toolID = _id of the Tool Definition Document, type 0 / subType 0).
// For every source structure it declares which data the tool imports:
//
//   {
//     "toolID": "<TDD of the receiving tool>",
//     "caseId": "<case document>",        // optional, absent = template for all cases
//     "name": "TAM-SAM-SOM ← Distance from Core",
//     "structures": [{
//       "templateName": "Market from Distance from Core",
//       "incomingStructureId": "<_id of the source structure>",
//       "fieldMappings": [{ "source": "opportunities[id=O1].name",
//                           "target": "marketDefinition.marketName", "single": true }],
//       "importString": "[name]",          // optional: one text per source document …
//       "importTarget": "options",         // … written to this target field (default "items")
//       "multiple": false                  // true = all documents of the case
//     }]
//   }
//
// Nothing is hard-coded: the tool finds its TDD by its own URL (or receives
// the ID), and source structures are resolved through the assignments of all
// TDDs. A DIT for the active case takes precedence over a template; if several
// DITs cover the same source structure, the most recently saved wins.

import { resolveDitEntries } from './index.js'

const TDD = { type: 0, subType: 0 }
const DIT = { type: 0, subType: 1 }

export function normalizeToolUrl(url) {
  let u = String(url || '')
    .trim()
    .replace(/\/tools\//i, '/tc/')
    .replace(/[?#].*$/, '')
  while (u.endsWith('/')) u = u.slice(0, -1)
  return u.toLowerCase()
}

// The tool's own Tool Definition Document: by ID or by the tool URL.
export function findOwnTool(tdds, { toolDocId, toolUrl } = {}) {
  const list = Array.isArray(tdds) ? tdds : []
  if (toolDocId) {
    const byId = list.find((d) => d._id === toolDocId)
    if (byId) return byId
  }
  const here = normalizeToolUrl(toolUrl)
  if (!here) return null
  return (
    list.find(
      (d) => normalizeToolUrl((d.content || {}).toolUrl || (d.content || {}).url) === here
    ) || null
  )
}

// structureId -> { type, subType, toolName, role, toolDocId } from all TDD assignments.
export function structureIndex(tdds) {
  const index = new Map()
  ;(tdds || []).forEach((d) => {
    const c = d.content || {}
    const toolName = c.name || c.tool || d.title || ''
    Object.entries(c.assignments || {}).forEach(([role, a]) => {
      if (a && a.structureId && !index.has(a.structureId)) {
        index.set(a.structureId, {
          type: a.type,
          subType: a.subType,
          toolName,
          role,
          toolDocId: d._id
        })
      }
    })
  })
  return index
}

// Select DIT entries for one tool and case. Case-specific entries replace
// template entries for the same source structure.
export async function selectDitEntries(dits, toolDocId, caseId, fetchDocById) {
  const own = (dits || []).filter((d) => (d.content || {}).toolID === toolDocId)
  const caseDits = caseId ? own.filter((d) => (d.content || {}).caseId === caseId) : []
  const templates = own.filter((d) => !(d.content || {}).caseId)

  // Entries in BOTH forms (documentation "Tool Runtime Data Access"):
  // inline OR an ID reference to the materialised 0/2 document (dashboard).
  const flatten = async (docs, scope) => {
    const out = []
    for (const d of docs) {
      const { entries } = await resolveDitEntries(d, fetchDocById)
      let i = 0
      for (const e of entries) {
        if (!e || !e.incomingStructureId) continue
        out.push({
          ...e,
          ditId: d._id,
          ditName: (d.content || {}).name || d.title || '',
          scope,
          index: i++
        })
      }
    }
    return out
  }

  // If several DITs cover the same source structure, the most recently saved wins.
  const newestFirst = (docs) =>
    [...docs].sort((a, b) =>
      String((b.content || {}).updatedAt || '').localeCompare(
        String((a.content || {}).updatedAt || '')
      )
    )

  // A DIT may contain several entries for the same structure; older DITs are skipped.
  const onePerStructure = (entries) => {
    const owner = new Map()
    for (const e of entries)
      if (!owner.has(e.incomingStructureId)) owner.set(e.incomingStructureId, e.ditId)
    return entries.filter((e) => owner.get(e.incomingStructureId) === e.ditId)
  }

  const fromCase = onePerStructure(await flatten(newestFirst(caseDits), 'case'))
  const covered = new Set(fromCase.map((e) => e.incomingStructureId))
  const fromTemplates = onePerStructure(await flatten(newestFirst(templates), 'template'))
  return [...fromCase, ...fromTemplates.filter((e) => !covered.has(e.incomingStructureId))]
}

// Turn DIT entries into import "mappings" understood by the consuming tool's
// data-flow / import flow.
export function ditEntriesToImports(entries, index, fallbackStructures = []) {
  const byStructure = new Map((fallbackStructures || []).map((s) => [s._id, s]))
  return (entries || [])
    .map((e) => {
      const info = index.get(e.incomingStructureId) || {}
      const st = byStructure.get(e.incomingStructureId) || {}
      const type = info.type !== undefined ? info.type : st.type
      const subType = info.subType !== undefined ? info.subType : st.subType
      return {
        id: `dit-${e.ditId}-${e.index}`,
        origin: 'dit',
        __fromDit: true,
        scope: e.scope,
        ditId: e.ditId,
        ditName: e.ditName,
        templateName: e.templateName || '',
        sourceToolName: info.toolName || st.name || e.templateName || 'upstream',
        sourceStructure: info.role || st.name || e.incomingStructureId,
        sourceStructureId: e.incomingStructureId,
        sourceType: type,
        sourceSubType: subType,
        fieldMappings: Array.isArray(e.fieldMappings) ? e.fieldMappings : [],
        importString: e.importString || '',
        importTarget: e.importTarget || 'items',
        multiple: !!e.multiple
      }
    })
    .filter((m) => m.sourceType !== undefined && m.sourceSubType !== undefined)
}

// Load TDDs and DITs, find the own tool, and return its imports for the case.
// client needs fetchDocuments(query); getStructures() is used when available.
export async function loadDitImports(client, { toolDocId, toolUrl, caseId } = {}) {
  if (!client || typeof client.fetchDocuments !== 'function') return []
  const [tdds, dits] = await Promise.all([client.fetchDocuments(TDD), client.fetchDocuments(DIT)])
  let tddList = Array.isArray(tdds) ? tdds : []
  let own = findOwnTool(tddList, { toolDocId, toolUrl })
  if (!own && toolDocId) {
    // The own TDD may be missing from the list result (filtered views):
    // fetch it directly by ID.
    const direct = await client.fetchDocuments({ _id: toolDocId })
    own = findOwnTool(direct, { toolDocId })
    if (own) tddList = [...tddList, own]
  }
  if (!own) return []
  const fetchDocById = async (id) => {
    const docs = await client.fetchDocuments({ _id: id })
    return docs && docs[0] ? docs[0] : null
  }
  const entries = await selectDitEntries(dits, own._id, caseId, fetchDocById)
  if (!entries.length) return []
  const index = structureIndex(tddList)
  let structures = []
  if (
    entries.some((e) => !index.has(e.incomingStructureId)) &&
    typeof client.getStructures === 'function'
  ) {
    try {
      structures = await client.getStructures()
    } catch {
      structures = []
    }
  }
  return ditEntriesToImports(entries, index, structures)
}

// Label the import buttons: the source tool name. If several imports come from
// the same tool, add what distinguishes them (DIT entry name or structure).
export function labelImports(list) {
  const count = {}
  for (const m of list || []) {
    const n = m.sourceToolName || 'upstream'
    count[n] = (count[n] || 0) + 1
  }
  for (const m of list || []) {
    const n = m.sourceToolName || 'upstream'
    const detail = m.templateName || m.sourceStructure || ''
    m.label = count[n] > 1 && detail ? `${n} (${detail})` : n
  }
  // Still identical (same structure, different fields)? Then name the imported fields.
  const same = {}
  for (const m of list || []) same[m.label] = (same[m.label] || 0) + 1
  for (const m of list || []) {
    const fields = (m.fieldMappings || [])
      .map((f) => f.source || f.sourceField || f.from)
      .filter(Boolean)
    if (same[m.label] > 1 && fields.length)
      m.label = `${m.label.replace(/\)$/, '')}: ${fields.join(', ')})`
  }
  return list
}
