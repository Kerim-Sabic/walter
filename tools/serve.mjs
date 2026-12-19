// Local static server for site/, with the headers of site/_headers. No dependencies (Node 18 or later).
//   node tools/serve.mjs [--port 8787] [--host 127.0.0.1] [--encode-assets] [--fail-first N]
// --encode-assets   serve the a/*.bin files with "Content-Encoding: gzip", as some servers do for gzip content, to test
//                   that the loader copes with bytes the browser has already decompressed.
// --fail-first N    answer the first N requests for each a/ file with HTTP 503, to test retries.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'site')
const arg = (name, fallback) => {const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback}
const port = +arg('--port', 8787), host = arg('--host', '127.0.0.1')
const encode = process.argv.includes('--encode-assets'), failFirst = +arg('--fail-first', 0)
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream'}

// _headers: "path pattern" lines followed by indented "Name: value" lines. A trailing * matches any rest of the path.
const rules = []
for (const raw of fs.readFileSync(path.join(ROOT, '_headers'), 'utf8').split(/\r?\n/)) {
  if (!raw.trim() || raw.trim().startsWith('#')) continue
  if (!/^\s/.test(raw)) rules.push({pattern: raw.trim(), headers: []})
  else {const i = raw.indexOf(':'); rules.at(-1).headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()])}
}
const matches = (p, url) => p.endsWith('*') ? url.startsWith(p.slice(0, -1)) : url === p
const failures = new Map()
let served = 0

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  let file = path.join(ROOT, url)
  if (!file.startsWith(ROOT)) {res.writeHead(400); return res.end()}
  if (url.endsWith('/')) file = path.join(file, 'index.html')
  if (path.basename(file) === '_headers' || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404, {'Content-Type': 'text/html; charset=utf-8'})
    return res.end(fs.existsSync(path.join(ROOT, '404.html')) ? fs.readFileSync(path.join(ROOT, '404.html')) : 'Not found')
  }
  const headers = {'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream'}
  for (const r of rules) if (matches(r.pattern, url)) for (const [k, v] of r.headers) headers[k] = v
  if (url.startsWith('/a/')) {
    const n = failures.get(url) || 0
    if (n < failFirst) {failures.set(url, n + 1); res.writeHead(503); return res.end('try again')}
    if (encode) headers['Content-Encoding'] = 'gzip'
  }
  const body = fs.readFileSync(file)
  headers['Content-Length'] = body.length
  served++
  res.writeHead(200, headers)
  res.end(req.method === 'HEAD' ? undefined : body)
})
server.listen(port, host, () => console.log(`serving ${ROOT} at http://${host}:${port}/` + (encode ? ' (assets with Content-Encoding: gzip)' : '')))
process.on('SIGTERM', () => server.close(() => process.exit(0)))
export {server}
