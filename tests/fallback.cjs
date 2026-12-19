// Without WebGL: the start page offers the clearance study and the brief instead of the 3D viewer (meeting/live/fallback.cjs).
const {run, assert} = require('./harness.cjs')
run('fallback', async ({p, f, ready, download, hashOf, sha, shot}) => {
  await p.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (k, ...a) {return k.startsWith('webgl') ? null : original.call(this, k, ...a)}
  })
  await p.click('nav [data-open="quality"]')
  await p.locator('.alternative').waitFor()
  await shot('no-graphics')
  assert.equal(sha((await download(p.locator('.alternative [data-download]'))).bytes), hashOf('Photonion-Garage-A1.pdf'))
  await p.click('#goSection')
  await ready('section')
  assert.equal(await f.locator('#z').textContent(), '2,348 mm')
  await p.click('#back')
  await p.locator('.alternative').waitFor()
  await p.click('#back')
  await p.locator('#viewer').waitFor({state: 'hidden'})
  await p.click('#tour'); await ready('section')
  await p.click('#advance')
  await p.locator('dialog').waitFor({state: 'hidden'})
  console.log('Tested graphics-disabled route and PDF download')
})
