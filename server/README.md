# Cluster Threeads telemetry server

A Cloudflare Worker (`worker.js`) with a D1 database (`schema.sql`) that receives the reports
`native/threeads-telemetry-d` sends. Free plan limits are far above what a few cars send.

| | |
|---|---|
| `POST /v1/report` | one report (schema 1): `204` stored, `200` already stored, `400` / `413` / `422` refused for good, `429` more than 200 today from one install |
| `GET /v1/health` | `ok` |
| `GET /v1/stats` | counts, versions, the 50 signs seen most; header `Authorization: Bearer <ADMIN_TOKEN>` |

Only the validated fields in `schema.sql` are stored: no IP address, no headers. Texts are capped, a wrong VIN is
dropped, unknown fields are ignored.

## Setting it up (once)

Needs a Cloudflare account (free) and Node 18+.

```sh
cd server
npx wrangler login
npx wrangler d1 create cluster-threeads          # copy the database_id it prints into wrangler.toml
npx wrangler d1 execute cluster-threeads --remote --file=schema.sql
npx wrangler secret put ADMIN_TOKEN              # any long random text, for /v1/stats
npx wrangler deploy                              # prints https://cluster-threeads-telemetry.<account>.workers.dev
```

Then put `https://cluster-threeads-telemetry.<account>.workers.dev/v1/report` in
`native/threeads-telemetry-d/endpoint.txt`, raise the tool's `version` in its `component.json`, and push: cars with the
tool get the update from the Store.

## Reading the data

```sh
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://cluster-threeads-telemetry.<account>.workers.dev/v1/stats
npx wrangler d1 execute cluster-threeads --remote --command "SELECT type, value, sup, COUNT(*) n FROM signs GROUP BY 1,2,3 ORDER BY n DESC LIMIT 20"
```

## Deleting an install's data

A **Delete my data** issue gives the first 8 characters of the install id. Check that they match one install, then
delete its rows from every table:

```sh
P=1a2b3c4d   # from the issue: 8 hex characters
npx wrangler d1 execute cluster-threeads --remote --command "SELECT id, last_seen FROM installs WHERE id LIKE '$P%'"
npx wrangler d1 execute cluster-threeads --remote --command "DELETE FROM signs WHERE install LIKE '$P%'; DELETE FROM incidents WHERE install LIKE '$P%'; DELETE FROM reports WHERE install LIKE '$P%'; DELETE FROM installs WHERE id LIKE '$P%'"
```

If the first command lists more than one install, ask for more characters. Then close the issue.

Test: `node server/test/test_worker.mjs` (Node 22+, D1 faked with `node:sqlite`).
