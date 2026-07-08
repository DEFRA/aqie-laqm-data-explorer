'use strict'

//
// Thin client for the LAQM Portal API (UK-Air).
// Technical document v5.2 (7 April 2025).
//
// Authentication is via two request headers:
//   X-API-Key        — your secret key
//   X-API-PartnerId  — your partner id (the docs quote 1031)
//
// All credentials and the base URL come from environment variables so that
// no secrets are committed to source control. See `.env` / `.env.template`.
//

// The Prototype Kit loads `.env` for us; this is a harmless fallback.
try {
  require('dotenv').config()
} catch (e) {
  /* dotenv is optional here */
}

const DEFAULT_BASE_URL = 'https://www.laqmportal.co.uk'

// On hosting platforms such as CDP, all outbound internet traffic must go via a
// forward (egress) proxy. Node's global `fetch` (undici) does NOT read the
// HTTP(S)_PROXY environment variables, so without an explicit dispatcher the
// request tries to connect directly and is dropped — surfacing as ETIMEDOUT.
//
// We deliberately use undici's OWN `fetch` together with its `ProxyAgent`: mixing
// Node's built-in fetch (bundled undici) with a ProxyAgent from a separately
// installed undici build throws `UND_ERR_INVALID_ARG` because their internal
// dispatcher interfaces differ between versions.
let _undici
try {
  _undici = require('undici')
} catch (e) {
  /* undici is optional; only needed for egress-proxy support */
  _undici = null
}

// Strip any embedded credentials (user:pass@) from a proxy URL so we never
// write the proxy password to logs.
function redactProxyUrl(url) {
  try {
    const u = new URL(url)
    u.username = ''
    u.password = ''
    return u.toString()
  } catch (e) {
    return url.replace(/\/\/[^/@]+@/, '//')
  }
}

let _dispatcher
let _dispatcherResolved = false
function proxyDispatcher() {
  if (_dispatcherResolved) return _dispatcher
  _dispatcherResolved = true
  const proxyUrl =
    process.env.CDP_HTTPS_PROXY ||
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    ''
  if (proxyUrl && _undici) {
    // The CDP proxy is reached over TLS (an https:// proxy URL). By default
    // undici offers HTTP/2 in the TLS ALPN, and negotiating h2 on the proxy
    // connection breaks the CONNECT tunnel with `ERR_HTTP2_ERROR: Protocol
    // error`. Setting ALPNProtocols alone does not help because undici's
    // connector overrides it from `allowH2` (which defaults to true), so we
    // disable HTTP/2 explicitly on the proxy leg (proxyTls), the tunnelled
    // origin leg (requestTls) and the agent itself.
    _dispatcher = new _undici.ProxyAgent({
      uri: proxyUrl,
      allowH2: false,
      proxyTls: { allowH2: false },
      requestTls: { allowH2: false }
    })
    console.log(
      `[laqm-api] routing outbound requests via proxy ${redactProxyUrl(proxyUrl)}`
    )
  } else if (proxyUrl) {
    console.error(
      `[laqm-api] a proxy is configured (${redactProxyUrl(proxyUrl)}) but the undici package is not installed`
    )
  }
  return _dispatcher
}

// Read configuration lazily so changes to `.env` only need a server restart,
// not a specific module load order.
function cfg() {
  return {
    baseUrl: (process.env.LAQM_API_BASE_URL || DEFAULT_BASE_URL).replace(
      /\/+$/,
      ''
    ),
    apiKey: process.env.LAQM_API_KEY || '',
    partnerId: process.env.LAQM_API_PARTNER_ID || ''
  }
}

function hasRealKey(c) {
  return Boolean(c.apiKey && c.apiKey !== 'replace-with-your-real-api-key')
}

// True when the app is ready to call the live API (needs a key and a partner id).
function isConfigured() {
  const c = cfg()
  return Boolean(hasRealKey(c) && c.partnerId)
}

// Non-secret configuration that is safe to display in the UI.
function getConfig() {
  const c = cfg()
  return {
    baseUrl: c.baseUrl,
    partnerId: c.partnerId,
    keyConfigured: hasRealKey(c),
    keyHint: hasRealKey(c)
      ? `${'•'.repeat(Math.max(0, c.apiKey.length - 4))}${c.apiKey.slice(-4)}`
      : null
  }
}

// The API only accepts [0-9A-Za-z%@._-]. Every parameter we send is an
// integer, so validating that here protects against path/URL injection.
function toInteger(value, label) {
  const n = Number(String(value).trim())
  if (!Number.isInteger(n) || n < 0) {
    const err = new Error(`Invalid ${label}: "${value}"`)
    err.status = 400
    err.userMessage = `"${value}" is not a valid ${label}. Enter a whole number (0 or more).`
    throw err
  }
  return n
}

async function request(path) {
  const { baseUrl, apiKey, partnerId } = cfg()

  const url = `${baseUrl}${path}`
  const timeoutMs = parseInt(process.env.LAQM_API_TIMEOUT_MS, 10) || 15000
  const startedAt = Date.now()

  // Prefer undici's own fetch so it stays compatible with the ProxyAgent above;
  // fall back to Node's global fetch when undici is unavailable and no proxy is used.
  const doFetch = _undici?.fetch || (typeof fetch === 'function' ? fetch : null)
  if (typeof doFetch !== 'function') {
    const err = new Error(
      'fetch is not available — Node.js 18 or newer is required'
    )
    err.userMessage =
      'This tool needs Node.js 18 or newer (for built-in fetch).'
    throw err
  }

  let response
  try {
    const fetchOptions = {
      method: 'GET',
      headers: {
        'X-API-Key': apiKey,
        'X-API-PartnerId': partnerId,
        Accept: 'application/json',
        // The portal's edge/WAF rejects requests that arrive with a default
        // client user-agent (curl/node), so identify ourselves explicitly.
        'User-Agent': 'aqie-laqm-data-explorer/1.0'
      },
      signal: AbortSignal.timeout(timeoutMs)
    }
    // Route via the platform egress proxy (e.g. CDP) when one is configured.
    const dispatcher = proxyDispatcher()
    if (dispatcher) fetchOptions.dispatcher = dispatcher
    response = await doFetch(url, fetchOptions)
  } catch (cause) {
    const timedOut =
      cause && (cause.name === 'TimeoutError' || cause.name === 'AbortError')
    // Node's fetch wraps the real failure one level down in `cause.cause`
    // (e.g. a TLS or DNS error with a `.code`), so surface that explicitly.
    const root = cause?.cause || cause || {}
    const rootCode = root.code ? `${root.code}: ` : ''
    const rootMessage = root.message || cause?.message || 'unknown error'
    const err = new Error(
      `Network error calling ${url}: ${rootCode}${rootMessage}`
    )
    err.userMessage = timedOut
      ? `The LAQM API did not respond within ${Math.round(timeoutMs / 1000)} seconds. It may be slow or unreachable.`
      : `Could not connect to the LAQM API (${rootCode}${rootMessage}). Check LAQM_API_BASE_URL in your .env file and your network connection.`
    err.endpoint = path
    err.url = url
    err.code = root.code || cause?.code || null
    err.raw = [
      `name:    ${cause?.name}`,
      `message: ${cause?.message}`,
      `cause:   ${root.code || ''} ${root.message || ''}`.trim()
    ].join('\n')
    // Also log to the terminal so the failure is visible without the browser.
    console.error(`[laqm-api] ${err.message}`)
    if (root !== cause) console.error('[laqm-api] underlying cause:', root)
    throw err
  }

  const durationMs = Date.now() - startedAt
  const text = await response.text()

  let body
  try {
    body = JSON.parse(text)
  } catch (e) {
    const err = new Error(
      `Non-JSON response from ${url} (HTTP ${response.status})`
    )
    err.userMessage =
      response.status === 401 || response.status === 403
        ? 'The API rejected the request (authentication failed). Check LAQM_API_KEY and LAQM_API_PARTNER_ID in your .env file.'
        : `The API returned a non-JSON response (HTTP ${response.status}). Check the endpoint and your credentials.`
    err.endpoint = path
    err.url = url
    err.httpStatus = response.status
    err.raw = text.slice(0, 4000)
    throw err
  }

  return {
    url,
    endpoint: path,
    httpStatus: response.status,
    ok: response.ok,
    durationMs,
    body
  }
}

// --- Endpoint wrappers -------------------------------------------------------

// GET /xapi/getLocalAuthorities/json — array of all active local authorities.
function getLocalAuthorities() {
  return request('/xapi/getLocalAuthorities/json')
}

// GET /xapi/getRegions/json — array of all regions.
function getRegions() {
  return request('/xapi/getRegions/json')
}

// GET /xapi/getSingleLAData/{laId}/json — a single local authority record.
function getSingleLAData(laId) {
  const id = toInteger(laId, 'local authority ID')
  return request(`/xapi/getSingleLAData/${id}/json`)
}

// GET /xapi/getSingleDTDataByYear/{year}/{laId}/{page}/{perPage}/json
// Diffusion tube (NO2) monitoring data for one LA and year (paginated).
function getDiffusionTubeData(year, laId, page = 1, perPage = 30) {
  const y = toInteger(year, 'year')
  const id = toInteger(laId, 'local authority ID')
  const p = toInteger(page, 'page number')
  const pp = toInteger(perPage, 'items per page')
  return request(`/xapi/getSingleDTDataByYear/${y}/${id}/${p}/${pp}/json`)
}

// GET /xapi/getTop3AQAPMeasuresByYear/{laId}/{year}/json
// Top 3 Air Quality Action Plan measures (ASR Table 2.2).
function getTop3AqapMeasures(laId, year) {
  const id = toInteger(laId, 'local authority ID')
  const y = toInteger(year, 'year')
  return request(`/xapi/getTop3AQAPMeasuresByYear/${id}/${y}/json`)
}

// GET /xapi/getADESDataByYear/{year}/{laId}/{page}/{perPage}/json
// Automatic monitoring data + exceedance flags (pass laId 0 for all LAs).
function getAutomaticData(year, laId, page = 1, perPage = 30) {
  const y = toInteger(year, 'year')
  const id = toInteger(laId, 'local authority ID')
  const p = toInteger(page, 'page number')
  const pp = toInteger(perPage, 'items per page')
  return request(`/xapi/getADESDataByYear/${y}/${id}/${p}/${pp}/json`)
}

// --- Auto-pagination ---------------------------------------------------------

function pageData(result) {
  return Array.isArray(result?.body?.data) ? result.body.data : []
}

// Walk every page of a paginated endpoint and concatenate the `data` arrays
// into a single response. `fetchPage(n)` returns a request() result for page n.
async function aggregatePages(fetchPage) {
  const first = await fetchPage(1)
  const pag =
    first.body?.pagination && !Array.isArray(first.body.pagination)
      ? first.body.pagination
      : null
  const totalPages = Math.max(1, Number.parseInt(pag?.totalPages, 10) || 1)
  const totalRowsRaw = Number.parseInt(pag?.totalRows, 10)

  let data = pageData(first)
  let pagesLoaded = 1

  for (let p = 2; p <= totalPages; p++) {
    const next = await fetchPage(p)
    data = data.concat(pageData(next))
    pagesLoaded += 1
  }

  return {
    ...first,
    body: { ...first.body, data },
    aggregate: {
      totalPages,
      pagesLoaded,
      rowsLoaded: data.length,
      totalRows: Number.isFinite(totalRowsRaw) ? totalRowsRaw : data.length,
      complete: true
    }
  }
}

// Diffusion-tube data for an LA/year with every page concatenated.
function getAllDiffusionTubeData(year, laId, perPage = 30) {
  return aggregatePages((page) =>
    getDiffusionTubeData(year, laId, page, perPage)
  )
}

// Automatic-monitoring data for an LA/year with every page concatenated.
function getAllAutomaticData(year, laId, perPage = 30) {
  return aggregatePages((page) => getAutomaticData(year, laId, page, perPage))
}

module.exports = {
  isConfigured,
  getConfig,
  getLocalAuthorities,
  getRegions,
  getSingleLAData,
  getDiffusionTubeData,
  getAllDiffusionTubeData,
  getTop3AqapMeasures,
  getAutomaticData,
  getAllAutomaticData
}
