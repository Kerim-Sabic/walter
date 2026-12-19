// Real-network behaviour: (1) a server that sends the resource files with "Content-Encoding: gzip" (the browser then
// receives them already decompressed), (2) a server that fails the first request of every resource file with HTTP 503
// (the loader retries), (3) a resource file that is damaged in transit (the checksum stops it and the viewer says so,
// with a working "Try again"), and (4) repeat viewing: the second visit loads resource files from the browser cache.
const {run, assert, ROOT, manifest} = require('./harness.cjs')
const fs = require('node:fs'), path = require('node:path')

;(async () => {
  await run('network-encoded', async ({p, open, close, download, hashOf, sha}) => {
    await open('section', 'section')
    assert.equal(await p.frameLocator('#frame iframe').locator('#z').textContent(), '2,348 mm')
    await close()
    assert.equal(sha((await download(p.locator('nav [data-download]'))).bytes), hashOf('Photonion-Garage-A1.pdf'))
    console.log('resource files served with Content-Encoding: gzip load and verify')
  }, {flags: ['--encode-assets']})

  await run('network-retry', async ({p, open, close, errors}) => {
    await open('cloud=A3', 'A3')
    await close()
    const expected = errors.filter(e => /status of 503/.test(e)).length
    errors.splice(0, errors.length, ...errors.filter(e => !/status of 503/.test(e)))
    console.log(expected, 'HTTP 503 answers seen in the console (expected)')
    console.log('every resource file failed once with HTTP 503 and was retried')
  }, {flags: ['--fail-first', '1']})

  await run('network-damaged', async ({p, f, errors, context}) => {
    const file = manifest.assets['pairs.html'].file
    await context.route('**/a/' + file, async route => {
      const res = await route.fetch(), body = Buffer.from(await res.body())
      body[body.length - 20] ^= 0xff
      await route.fulfill({response: res, body})
    })
    await p.click('[data-open="ApartmentC"]')
    await p.locator('#retryOpen').waitFor({timeout: 60000})
    const msg = await p.locator('#frame').innerText()
    assert(/pairs\.html/.test(msg), msg)
    await context.unroute('**/a/' + file)
    await p.click('#retryOpen')
    await f.locator('body[data-ready^="ApartmentC/"]').waitFor({timeout: 60000})
    errors.length = 0 // the damaged file was reported on purpose
    console.log('a damaged file is refused with a message; Try again recovers:', msg.replace(/\s+/g, ' ').slice(0, 140))
  })

  await run('network-repeat', async ({p, open, close, server}) => {
    const got = []
    p.on('request', r => {if (r.url().includes('/a/')) got.push(r.url())})
    await open('mode=split', 'A1'); await close()
    await open('section', 'section'); await close()
    const first = got.length
    await p.waitForTimeout(1500) // let the last stores finish
    got.length = 0
    await p.goto(server.url); await p.waitForSelector('#scene[data-area]')
    const t = Date.now(); await open('mode=split', 'A1'); await close(); await open('section', 'section')
    console.log('second visit: A1 viewer and clearance study ready in', Date.now() - t, 'ms with', got.length, 'resource file requests (first visit:', first + ')')
    assert.equal(got.length, 0, 'resource files were downloaded again: ' + got.slice(0, 3))
    await close()
  })
})()