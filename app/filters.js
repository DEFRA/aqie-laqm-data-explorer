//
// For guidance on how to create filters see:
// https://prototype-kit.service.gov.uk/docs/filters
//

const govukPrototypeKit = require('govuk-prototype-kit')
const addFilter = govukPrototypeKit.views.addFilter

// Add your filters here

// Decode the handful of HTML entities that appear in LAQM field names and
// values (for example "&micro;g/m3"). The result is a plain string that
// Nunjucks still auto-escapes, so this introduces no HTML injection risk.
addFilter('decodeEntities', function (input) {
  if (input === null || input === undefined) return input
  return String(input)
    .replace(/&micro;/g, '\u00b5')
    .replace(/&deg;/g, '\u00b0')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
})

// Map a completeness percentage to a GOV.UK tag colour.
addFilter('percentTag', function (percent) {
  const n = Number(percent)
  if (!isFinite(n) || n <= 0) return 'govuk-tag--red'
  if (n >= 100) return 'govuk-tag--green'
  if (n >= 50) return 'govuk-tag--yellow'
  return 'govuk-tag--orange'
})

// Shorten long values for display in tables.
addFilter('truncateValue', function (input, length) {
  if (input === null || input === undefined) return input
  const max = length || 60
  const str = String(input)
  return str.length > max ? str.slice(0, max) + '\u2026' : str
})

// Pretty-print a value as indented JSON (used in the raw-response panels).
addFilter('prettyJson', function (value) {
  try { return JSON.stringify(value, null, 2) } catch (e) { return String(value) }
})

// Return an object's keys as an array (Nunjucks has no built-in for this).
addFilter('keys', function (obj) {
  return (obj && typeof obj === 'object') ? Object.keys(obj) : []
})

// True when a value should be treated as "missing" (null, undefined or an
// empty/whitespace-only string). Mirrors the logic in lib/completeness.js.
addFilter('isBlank', function (value) {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim() === ''
  return false
})

// Map an API result code to a GOV.UK tag colour. 204 ("no content") is a valid
// outcome, not an error, so it is shown neutrally rather than red.
addFilter('resultCodeTag', function (code) {
  const n = Number(code)
  if (n === 204) return 'govuk-tag--grey'
  if (n >= 200 && n < 300) return 'govuk-tag--green'
  if (n >= 300 && n < 400) return 'govuk-tag--blue'
  return 'govuk-tag--red'
})

// A short human label for the common result codes the API returns.
addFilter('resultCodeLabel', function (code) {
  const labels = {
    200: 'OK',
    201: 'Created',
    204: 'No content',
    400: 'Bad request',
    401: 'Unauthorised',
    403: 'Forbidden',
    404: 'Not found',
    500: 'Server error'
  }
  return labels[Number(code)] || ''
})

// True for a 2xx result code (a successful call, including an empty 204).
addFilter('isSuccessCode', function (code) {
  const n = Number(code)
  return n >= 200 && n < 300
})

// Colour-code the ADES compliance flags, which arrive as strings ("Compliant"
// or an exceedance description) rather than booleans. Returns '' for ordinary
// values so the table leaves them as plain text.
addFilter('complianceTag', function (value) {
  if (value === null || value === undefined) return ''
  const s = String(value).trim().toLowerCase()
  if (s === 'compliant') return 'govuk-tag--green'
  if (s.includes('exceed')) return 'govuk-tag--red'
  return ''
})
