// The offline edition's full meeting flow (meeting/live/test.cjs), run against the web site over HTTP:
// cover previews of all 17 surveys, 10 downloads, the 8-stop tour with the clearance and evidence checks, both
// apartments, the opening studies and the 16 sampled-survey viewers. Every download is compared with its SHA-256.
const {run, assert} = require('./harness.cjs')
run('full', async ({p, f, shot, ready, open, close, download, hashOf, sha, server}) => {
  const wait = ms => p.waitForTimeout(ms)
  const range = async (sel, v) => f.locator(sel).evaluate((e, v) => {e.value = v; e.dispatchEvent(new Event('input', {bubbles: true}))}, v)
  const shown = async (sel, s) => assert((await f.locator(sel).innerText()).includes(s), sel + ' lacks ' + s)
  const back = async () => {await p.click('#back'); await p.locator('#viewer').waitFor({state: 'hidden'})}
  const stable = async dest => p.waitForSelector('#scene[data-area="' + dest + '"]')
  const dl = async (btn, save) => (await download(btn, save)).bytes
  await wait(2240)
  await shot('Home')
  assert.equal(await p.locator('#slider').inputValue(), '40')
  await p.locator('#slider').press('ArrowRight')
  assert.equal(await p.locator('#slider').inputValue(), '41')
  await p.click('#wipeRun'); await wait(300); await p.click('#wipeRun')
  assert((await p.locator('#wipeRun').textContent()).includes('Reveal'))
  await p.locator('#toolsLab').evaluate(e => e.scrollIntoView())
  await p.waitForFunction(() => ['clearanceCard', 'evidenceCard'].every(id => document.getElementById(id).naturalWidth > 0))
  await shot('Tools')
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await p.waitForFunction(() => [...document.querySelectorAll('img')].every(i => i.naturalWidth > 0), null, {timeout: 30000})
  await p.evaluate(() => scrollTo(0, 0))
  for (const [i, k] of ['A1', 'pipe', 'door', 'bay', 'opening', 'hall', 'plan'].entries()) {
    await p.click('[data-shot="' + i + '"]')
    await p.waitForSelector('[data-shot="' + k + '"]#scene')
    await p.evaluate(() => Promise.all(['scan', 'model'].map(id => document.getElementById(id).decode())))
  }
  console.log('7 A1 positions decoded')
  const keys = await p.locator('#area option').evaluateAll(opts => opts.map(o => o.value))
  assert.equal(keys.length, 17)
  for (const k of keys.slice(1)) {
    await p.selectOption('#area', k); await stable(k)
    await p.evaluate(() => Promise.all(['scan', 'model'].map(id => document.getElementById(id).decode())))
  }
  console.log('17 survey previews decoded')
  await p.click('#next'); await stable('A1')
  let n = 0
  for (const btn of await p.locator('#files button,footer button').all()) {
    const name = await btn.getAttribute('data-download')
    let body = await dl(btn)
    if (name.endsWith('/Ends.csv') || name.endsWith('/Service-gaps.csv')) {
      assert(body.toString().includes(server.url + '#/a1?'))
      body = Buffer.from(body.toString().replaceAll(server.url + '#/a1?', '#/a1?'))
    }
    assert.equal(sha(body), hashOf(name), name); n++
  }
  assert.equal(sha(await dl(p.locator('nav [data-download]'))), hashOf('Photonion-Garage-A1.pdf')); n++
  console.log('All previews and', n, 'download hashes verified')
  assert.equal(n, 10)
  const pack = await download(p.locator('#pack'), 'handoff.zip')
  assert.equal(pack.name, 'Photonion-A1-review.zip')
  assert((await p.locator('#packStatus').innerText()).includes('ZIP ready'))
  await shot('Handoff')
  console.log('Review pack', pack.bytes.length, 'bytes')
  await p.evaluate(() => scrollTo(0, 0))
  await p.click('#tour')
  for (const [i, v] of ['A1', 'A1', 'A1', 'section', 'quality', 'ApartmentC/', 'A1', 'A1'].entries()) {
    const started = Date.now()
    if (i > 0) await p.click('#advance')
    await ready(v)
    assert.equal(await p.locator('#steps').inputValue(), String(i))
    assert(p.url().endsWith('#/tour/' + (i + 1)), 'tour address ' + p.url())
    console.log('tour', i + 1, Date.now() - started, 'ms')
    if (i === 0) {await shot('Tour'); await f.locator('[data-mode="scan"]').first().click(); await f.locator('[data-mode="split"]').first().click()}
    if (i === 1) {await shown('#inspect', 'PIP-011'); await shot('Pipe')}
    if (i === 2) {await f.locator('#opScan').evaluate(img => img.decode()); await shot('Opening')}
    if (i === 3) {
      await shown('#summary', '5 of 7'); await shown('#z', '2,348'); await shown('#near', '6.7')
      await dl(f.locator('#bcf'), 'sample.bcfzip'); await dl(f.locator('#csv'), 'bays.csv')
      await range('#limit', 2300); await shown('#summary', '0 of 7')
      assert(await f.locator('#bcf').isDisabled())
      await range('#limit', 2340); await shown('#summary', '2 of 7')
      await range('#limit', 3000); await shown('#summary', '7 of 7')
      await dl(f.locator('#bcf'), 'all.bcfzip')
      await f.locator('#reset').click()
      for (let b = 0; b < 7; b++) {await f.locator('[data-bay="' + b + '"]').click(); await shown('#description', b === 6 ? 'W02' : '09' + (b + 4))}
      await f.locator('[data-zoom="1"]').click()
      await f.locator('#map').press('ArrowRight')
      await shown('#description', 'Grid sample')
      await f.locator('#map').click({position: {x: 97, y: 100}})
      await f.locator('[data-axis="0"]').click()
      await f.locator('#cut').click()
      await f.locator('#points').click(); await shown('#cloudN', 'Scan hidden')
      await f.locator('#reset').click(); await f.locator('[data-bay="0"]').click()
      await range('#limit', 2500)
      await f.locator('#look').click(); await ready('A1')
      await shown('#inspect', 'SUP-296')
      await p.click('#back'); await ready('section')
      await shown('#target', '2,500'); await shown('#description', '094')
      console.log('Bay tests and 3D return passed')
    }
    if (i === 4) {
      await shown('#qaFacts', '81.33%'); await shown('#qaFacts', '45.02%'); await shown('#qaFacts', '242.89')
      await dl(f.locator('#exportSelection'), 'elements.csv')
      await range('#threshold', 5); await shown('#mm', '5 mm')
      await f.locator('#discipline').selectOption('Pipes'); await shown('#resultLabel', '102 objects')
      await f.locator('#flag').selectOption('od')
      await dl(f.locator('#exportSelection'), 'od.csv')
      await f.locator('#flag').selectOption('all')
      await f.locator('#term').fill('PIP-011'); await shown('#resultLabel', '1 objects')
      await f.locator('#isolateNow').click(); await f.locator('#to3d').click()
      await ready('A1'); await shown('#inspect', 'PIP-011')
      await p.click('#back'); await ready('quality'); await shown('#mm', '5 mm')
      await f.locator('#term').fill('not-a-component'); await shown('#selection', 'No objects')
      await f.locator('#systems').click(); await f.locator('#top').click()
      console.log('QA filters and 3D return passed')
    }
    if (i === 5) await f.locator('#scene3d[data-loaded="ApartmentC"]').waitFor({timeout: 60000})
    if (i === 6) await f.locator('#queue').waitFor()
    if (i === 7) {
      const paths = await f.locator('#workspace a[download]').evaluateAll(nodes => nodes.map(n => n.getAttribute('href')))
      for (const link of paths) hashOf(link)
      assert.equal(sha(await dl(f.locator('#summaryPDF'))), hashOf('Photonion-Garage-A1.pdf'))
      console.log('verified', paths.length, 'handoff links and PDF download')
    }
  }
  await p.click('#advance'); await p.locator('#viewer').waitFor({state: 'hidden'})
  await open('ApartmentD', 'ApartmentD/'); await f.locator('#scene3d[data-loaded="ApartmentD"]').waitFor({timeout: 60000}); await close()
  await open('page=openings&opening=DOR-001', 'A1')
  for (const id of ['DOR-002', 'OPN-003', 'A3-L01', 'A4-L01', 'A5-L01']) {
    await f.locator('[data-opening="' + id + '"]').first().click()
    if (id.startsWith('A')) await f.locator('#leafScene[data-ready="' + id + '"]').waitFor({timeout: 60000})
    else await f.locator('#opScan').evaluate(i => i.decode())
    console.log('opening', id)
  }
  await f.locator('[data-area-context]').click(); await ready('A5'); await shown('#viewTag', 'A5-L01')
  await f.locator('#focusDoor').click()
  await f.locator('#proof').click(); await ready('A1')
  await f.locator('#leafScene[data-ready="A5-L01"]').waitFor({timeout: 60000})
  await close()
  await p.selectOption('#area', 'A2'); await stable('A2')
  await p.click('#inspect'); await ready('A2')
  for (const key of keys.slice(2)) {
    await f.locator('#site').selectOption(key); await ready(key)
    assert(await f.locator('#viewCloud canvas').evaluate(c => c.width > 0))
    assert(p.url().endsWith('#/survey/' + key), 'survey address ' + p.url())
    if (key === '02005') {await f.locator('#style').selectOption({label: 'Elevation'}); await range('#cutHeight', 64); await f.locator('#planView').click(); await shot('Station')}
  }
  await back(); console.log('All 16 cloud viewers passed')
})
