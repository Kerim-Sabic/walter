// Shared test harness: starts tools/serve.mjs, opens headless Chromium (software rendering, no GPU) and fails on any
// page error, console error, failed request or request that leaves the local server.
//   PLAYWRIGHT=<path to the playwright package>  (default: require('playwright'))
//   TEST_OUT=<folder for screenshots and downloads> (default: <system temp>/photonion-web-tests; never inside the repo)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), crypto = require('node:crypto')
const {spawn} = require('node:child_process'), net = require('node:net'), assert = require('node:assert/strict')
const {chromium} = require(process.env.PLAYWRIGHT || 'playwright')
const ROOT = path.resolve(__dirname, '..')
const OUT = path.resolve(process.env.TEST_OUT || path.join(os.tmpdir(), 'photonion-web-tests'))
if (OUT.startsWith(ROOT + path.sep)) throw Error('TEST_OUT must lie outside the repository: ' + OUT)
fs.mkdirSync(OUT, {recursive: true})
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'site', 'manifest.json'), 'utf8'))
const hashOf = name => {const e = manifest.assets[name]; assert(e, 'not in manifest: ' + name); return e.sha256}
const sha = b => crypto.createHash('sha256').update(b).digest('hex')

const freePort = () => new Promise(r => {const s = net.createServer(); s.listen(0, '127.0.0.1', () => {const p = s.address().port; s.close(() => r(p))})})
async function startServer(flags = []) {
  const port = await freePort()
  const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs'), '--port', String(port), ...flags], {stdio: ['ignore', 'pipe', 'inherit']})
  await new Promise((resolve, reject) => {
    child.stdout.on('data', d => {if (String(d).includes('serving')) resolve()})
    child.on('exit', c => reject(Error('server exited ' + c)))
  })
  return {url: `http://127.0.0.1:${port}/`, stop: () => child.kill()}
}

async function run(name, check, {flags = [], viewport = {width: 1440, height: 940}, colorScheme = 'light'} = {}) {
  const server = await startServer(flags)
  const browser = await chromium.launch({args: ['--disable-gpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']})
  const context = await browser.newContext({viewport, colorScheme, acceptDownloads: true})
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin: server.url.slice(0, -1)})
  const p = await context.newPage()
  const errors = [], outside = []
  let requests = 0
  p.on('pageerror', e => {errors.push('pageerror ' + e.message.slice(0, 200)); console.log('ERR', e.message.slice(0, 200))})
  p.on('console', m => {if (m.type() === 'error') {errors.push('console ' + m.text().slice(0, 200)); console.log('console', m.text().slice(0, 200))}})
  p.on('request', r => {requests++; const u = r.url(); if (/^(https?|wss?):/.test(u) && !u.startsWith(server.url)) outside.push(u.slice(0, 120))})
  p.on('requestfailed', r => {const f = r.failure()?.errorText || ''; if (!/ERR_ABORTED/.test(f)) errors.push('request failed ' + r.url().slice(0, 100) + ' ' + f)})
  p.setDefaultTimeout(20000)
  const dir = path.join(OUT, name)
  fs.mkdirSync(dir, {recursive: true})
  const f = p.frameLocator('#frame iframe')
  const shot = async n => {await p.waitForTimeout(300); await p.screenshot({path: path.join(dir, n + '.png')})}
  const ready = async (value, timeout = 90000) => {await f.locator('body[data-ready^="' + value + '"]').waitFor({timeout}); console.log('loaded', value)}
  const open = async (dest, expected) => {await p.evaluate(d => window.openViewer(d), dest); await ready(expected || dest)}
  const close = async () => {await p.evaluate(() => document.querySelector('dialog').close()); await p.locator('#frame iframe').waitFor({state: 'detached'})}
  const download = async (btn, save) => {
    const [d] = await Promise.all([p.waitForEvent('download', {timeout: 60000}), btn.click()])
    if (save) await d.saveAs(path.join(dir, save))
    return {bytes: fs.readFileSync(await d.path()), name: d.suggestedFilename()}
  }
  let ok = false
  try {
    const t = Date.now()
    await p.goto(server.url + (check.hash || ''), {waitUntil: 'load'})
    await p.waitForSelector('#scene[data-area]')
    console.log(name, 'first view in', Date.now() - t, 'ms')
    await p.evaluate(() => document.fonts.ready)
    await check({p, f, shot, ready, open, close, download, server, dir, manifest, hashOf, sha, errors, outside, context, browser})
    assert.deepEqual(errors, [], 'errors')
    assert.deepEqual(outside, [], 'requests outside the site')
    ok = true
    console.log('PASS', name, '(' + requests + ' requests, all local)')
  } catch (e) {
    console.log('FAILED', name, String(e).slice(0, 600), String(e.stack).slice(-400))
    await shot('error').catch(() => {})
    process.exitCode = 1
  } finally {
    await browser.close(); server.stop()
  }
  return ok
}
module.exports = {run, ROOT, OUT, manifest, hashOf, sha, assert, startServer}
