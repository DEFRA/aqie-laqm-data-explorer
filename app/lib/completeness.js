'use strict'

//
// Helpers to assess how "complete" an API response is — i.e. for each field,
// how many records actually carry a value. This is the core of the data
// availability / completeness assessment described in the Jira ticket.
//

// A value counts as "missing" when it is null, undefined, or an empty/
// whitespace-only string. The number 0 and boolean false are real values.
function isEmpty(value) {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  return false
}

function statusFor(percent) {
  if (percent >= 100) return 'complete'
  if (percent <= 0) return 'empty'
  return 'partial'
}

// Detect near-duplicate field names (the live ADES feed returns some columns
// twice, differing only by a trailing ".") so the UI can flag the data-quality
// issue rather than silently showing two near-identical columns.
function findDuplicateColumns(rows) {
  const byNormalisedName = new Map()
  for (const r of rows) {
    const key = String(r.name)
      .replaceAll('&micro;', '\u00b5')
      .replace(/[.\s]+$/, '')
      .trim()
      .toLowerCase()
    if (!byNormalisedName.has(key)) byNormalisedName.set(key, [])
    byNormalisedName.get(key).push(r.name)
  }
  return [...byNormalisedName.values()].filter(group => group.length > 1)
}

// Analyse an array of records (objects) and report per-field completeness.
function analyseRecords(records) {
  const list = Array.isArray(records) ? records.filter(r => r && typeof r === 'object') : []
  const total = list.length

  // Preserve field order from the first record, then add any extra keys
  // that appear in later records (the union of all keys).
  const fields = new Map()
  for (const record of list) {
    for (const key of Object.keys(record)) {
      if (!fields.has(key)) {
        fields.set(key, { name: key, present: 0, sample: null })
      }
    }
  }

  for (const record of list) {
    for (const [key, stat] of fields) {
      const value = record[key]
      if (!isEmpty(value)) {
        stat.present += 1
        if (stat.sample === null) stat.sample = value
      }
    }
  }

  const rows = [...fields.values()].map(stat => {
    const percent = total === 0 ? 0 : Math.round((stat.present / total) * 1000) / 10
    return {
      name: stat.name,
      present: stat.present,
      total,
      missing: total - stat.present,
      percent,
      status: statusFor(percent),
      sample: stat.sample
    }
  })

  const fullyComplete = rows.filter(r => r.status === 'complete').length
  const empty = rows.filter(r => r.status === 'empty').length
  const overallPercent = rows.length === 0
    ? 0
    : Math.round((rows.reduce((acc, r) => acc + r.percent, 0) / rows.length) * 10) / 10

  return {
    totalRecords: total,
    fieldCount: rows.length,
    columns: rows.map(r => r.name),
    fullyComplete,
    partial: rows.length - fullyComplete - empty,
    empty,
    overallPercent,
    duplicateColumns: findDuplicateColumns(rows),
    rows
  }
}

// Convenience wrapper: treat a single object as a one-record dataset.
function analyseObject(obj) {
  return analyseRecords(obj && typeof obj === 'object' ? [obj] : [])
}

module.exports = { analyseRecords, analyseObject, isEmpty }
