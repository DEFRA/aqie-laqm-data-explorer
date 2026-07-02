# Explore Local Air Quality Management (LAQM) data

A [GOV.UK Prototype Kit](https://prototype-kit.service.gov.uk/) spike tool that
validates what local authority air quality data is available from the LAQM
Portal API (UK-Air), and assesses how complete that data is before building
local authority information pages.

It calls the **live** LAQM Portal API and, for each endpoint, shows the records
returned and a field-by-field completeness assessment.

## Requirements

- [Node.js](https://nodejs.org/) `>= v22` and npm (use [nvm](https://github.com/nvm-sh/nvm) and `nvm use` to pick the right version)

## Getting started

```sh
nvm use
npm install
cp .env.template .env   # then add your LAQM_API_KEY
npm run dev
```

The app runs at http://localhost:3000 (set `PORT` to change it).

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run with auto-reload for development |
| `npm run serve` | Run without management features |
| `npm run start` | Build assets then serve |
| `npm run format` | Format files with Prettier |

## Configuration

Configuration is read from `.env` (copy from `.env.template`). Secrets are never
committed.

| Variable | Description |
| --- | --- |
| `LAQM_API_BASE_URL` | API base URL (default `https://www.laqmportal.co.uk`) |
| `LAQM_API_PARTNER_ID` | Partner id sent as `X-API-PartnerId` |
| `LAQM_API_KEY` | Secret key sent as `X-API-Key` |
| `LAQM_DEFAULT_YEAR` | Default reporting year (`2025`) |
| `LAQM_API_TIMEOUT_MS` | Request timeout in milliseconds (default `15000`) |

## Pages

- **Data availability assessment** (`/assessment`) — probes every endpoint at
  once and reports result codes, record counts and completeness.
- Local authorities, regions, single LA, diffusion tube monitoring, automatic
  monitoring and AQAP action plan measures.

## Data source

The LAQM Portal API endpoints are wrapped in [app/lib/laqm-api.js](app/lib/laqm-api.js):
local authorities, regions, single LA, diffusion tubes, automatic (ADES) and top
3 AQAP measures. Diffusion-tube and automatic data are auto-paginated, and
completeness is calculated in [app/lib/completeness.js](app/lib/completeness.js).
Diffusion tubes are available from reporting year 2021; automatic and AQAP data
from 2025.

### Live mode behind a corporate proxy

A TLS-inspecting proxy (e.g. Zscaler) can cause `fetch failed` /
`UNABLE_TO_GET_ISSUER_CERT_LOCALLY`. Trust its root CA via the shell environment
(not `.env`):

```sh
export NODE_EXTRA_CA_CERTS=/absolute/path/to/zscaler-root-ca.pem
```

This trusts the corporate CA — it is **not** the same as disabling certificate
verification.

## Licence

Licensed under OGL-UK-3 and MIT. See the [LICENSES](LICENSES) folder.
