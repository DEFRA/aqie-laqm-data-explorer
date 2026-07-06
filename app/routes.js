//
// For guidance on how to create routes see:
// https://prototype-kit.service.gov.uk/docs/create-routes
//

const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()

const api = require('./lib/laqm-api')
const { analyseRecords } = require('./lib/completeness')

const DEFAULT_YEAR = parseInt(process.env.LAQM_DEFAULT_YEAR, 10) || 2025
// The endpoints are paginated; request 50 records per page by default.
const DEFAULT_PER_PAGE = 50

// Render the shared error page from a thrown API error.
function renderApiError(res, err) {
  let httpStatus = 500
  if (err.status) {
    httpStatus = err.status        // input validation problem (e.g. 400)
  } else if (err.endpoint) {
    httpStatus = 502               // upstream / network / non-JSON failure
  }
  // Log to the terminal so failures are visible without opening the browser.
  console.error(`[routes] API error (HTTP ${httpStatus}) for ${err.endpoint || err.url || 'request'}: ${err.message}`)
  // A TLS/certificate failure usually means a corporate proxy (e.g. Zscaler) is
  // intercepting HTTPS and Node does not trust its root CA.
  const certCodes = ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE']
  res.status(httpStatus).render('error', {
    message: err.userMessage || err.message,
    detail: err.message,
    endpoint: err.endpoint,
    url: err.url,
    apiHttpStatus: err.httpStatus,
    raw: err.raw,
    code: err.code,
    tlsError: certCodes.includes(err.code)
  })
}

// The API wraps its status block in an array: "info": [{ result, result_code }].
// Some responses may use a bare object. Normalise to a single object either way.
function firstInfo(body) {
  const info = body?.info
  if (Array.isArray(info)) return info[0] || null
  return info || null
}

// Pull the conventional { data, info } envelope out of a successful response.
function envelope(result) {
  const body = result.body || {}
  const data = Array.isArray(body.data) ? body.data : []
  return {
    result,
    data,
    info: firstInfo(body),
    filters: body.filters || null,
    pagination: body.pagination || null,
    completeness: analyseRecords(data)
  }
}

// --- Dashboard ---------------------------------------------------------------

router.get('/', function (req, res) {
  res.render('index', {
    apiConfigured: api.isConfigured(),
    config: api.getConfig(),
    defaultYear: DEFAULT_YEAR
  })
})

// --- Local authorities -------------------------------------------------------

router.get('/local-authorities', async function (req, res) {
  try {
    const result = await api.getLocalAuthorities()
    res.render('local-authorities', envelope(result))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- Regions -----------------------------------------------------------------

router.get('/regions', async function (req, res) {
  try {
    const result = await api.getRegions()
    res.render('regions', envelope(result))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- Single local authority --------------------------------------------------

router.get('/local-authority', async function (req, res) {
  const laId = req.query.laId
  const year = req.query.year || DEFAULT_YEAR
  if (!laId) {
    return res.render('local-authority', { year, defaultYear: DEFAULT_YEAR })
  }
  try {
    const result = await api.getSingleLAData(laId)
    const env = envelope(result)
    res.render('local-authority', Object.assign(env, {
      laId,
      year,
      defaultYear: DEFAULT_YEAR,
      record: env.data[0] || null
    }))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- Diffusion tube monitoring data -----------------------------------------

router.get('/diffusion-tubes', async function (req, res) {
  const laId = req.query.laId
  const year = req.query.year || DEFAULT_YEAR
  const perPage = req.query.perPage || DEFAULT_PER_PAGE
  if (!laId) {
    return res.render('diffusion-tubes', { year, perPage, defaultYear: DEFAULT_YEAR })
  }
  try {
    const result = await api.getAllDiffusionTubeData(year, laId, perPage)
    const env = envelope(result)
    res.render('diffusion-tubes', Object.assign(env, { laId, year, perPage, aggregate: result.aggregate, defaultYear: DEFAULT_YEAR }))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- AQAP action plan measures (top 3) --------------------------------------

router.get('/aqap-measures', async function (req, res) {
  const laId = req.query.laId
  const year = req.query.year || DEFAULT_YEAR
  if (!laId) {
    return res.render('aqap-measures', { year, defaultYear: DEFAULT_YEAR })
  }
  try {
    const result = await api.getTop3AqapMeasures(laId, year)
    const env = envelope(result)
    res.render('aqap-measures', Object.assign(env, { laId, year, defaultYear: DEFAULT_YEAR }))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- Automatic monitoring data + exceedances --------------------------------

router.get('/automatic-monitoring', async function (req, res) {
  const laId = req.query.laId
  const year = req.query.year || DEFAULT_YEAR
  const perPage = req.query.perPage || DEFAULT_PER_PAGE
  if (!laId) {
    return res.render('automatic-monitoring', { year, perPage, defaultYear: DEFAULT_YEAR })
  }
  try {
    const result = await api.getAllAutomaticData(year, laId, perPage)
    const env = envelope(result)
    res.render('automatic-monitoring', Object.assign(env, { laId, year, perPage, aggregate: result.aggregate, defaultYear: DEFAULT_YEAR }))
  } catch (err) {
    renderApiError(res, err)
  }
})

// --- Data availability assessment (probes every endpoint at once) -----------

router.get('/assessment', async function (req, res) {
  const laId = req.query.laId || 18
  const year = req.query.year || DEFAULT_YEAR

  const probes = [
    { label: 'All local authorities', endpoint: 'getLocalAuthorities', maps: 'Directory of LAs (context for every page)', call: () => api.getLocalAuthorities() },
    { label: 'Regions', endpoint: 'getRegions', maps: 'Grouping / filtering context', call: () => api.getRegions() },
    { label: 'Single LA core record', endpoint: 'getSingleLAData', maps: 'LA identity, AQAP / annual report links', call: () => api.getSingleLAData(laId) },
    { label: 'Diffusion tube monitoring', endpoint: 'getSingleDTDataByYear', maps: 'iv) Compliance dataset — NO\u2082 diffusion tubes', call: () => api.getDiffusionTubeData(year, laId, 1, DEFAULT_PER_PAGE) },
    { label: 'AQAP action plan measures (top 3)', endpoint: 'getTop3AQAPMeasuresByYear', maps: 'iii) Action plan measures (ASR Table 2.2)', call: () => api.getTop3AqapMeasures(laId, year) },
    { label: 'Automatic monitoring + exceedances', endpoint: 'getADESDataByYear', maps: 'i) Overall compliance + iv) compliance dataset', call: () => api.getAutomaticData(year, laId, 1, DEFAULT_PER_PAGE) }
  ]

  const settled = await Promise.allSettled(probes.map(p => p.call()))

  const rows = probes.map((probe, i) => {
    const outcome = settled[i]
    if (outcome.status === 'fulfilled') {
      const result = outcome.value
      const data = Array.isArray(result.body && result.body.data) ? result.body.data : []
      const completeness = analyseRecords(data)
      const info = firstInfo(result.body) || {}
      return {
        label: probe.label,
        endpoint: probe.endpoint,
        maps: probe.maps,
        ok: result.ok,
        httpStatus: result.httpStatus,
        resultCode: info.result_code,
        recordCount: data.length,
        fieldCount: completeness.fieldCount,
        completeness: completeness.overallPercent,
        durationMs: result.durationMs
      }
    }
    const err = outcome.reason || {}
    return {
      label: probe.label,
      endpoint: probe.endpoint,
      maps: probe.maps,
      ok: false,
      error: err.userMessage || err.message,
      httpStatus: err.httpStatus
    }
  })

  res.render('assessment', {
    rows,
    laId,
    year,
    defaultYear: DEFAULT_YEAR,
    apiConfigured: api.isConfigured(),
    config: api.getConfig()
  })
})
