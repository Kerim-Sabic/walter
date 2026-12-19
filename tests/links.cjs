// Review links: the address bar names the view on screen, a reload or a shared link reopens exactly that view, a link
// to something this edition does not have is refused visibly (nothing else is opened), and the browser's Back button
// steps out of the viewers.
const {run, assert} = require('./harness.cjs')
const hashOf = p => decodeURIComponent(new URL(p.url()).hash)

run('links', async ({p, f, shot, ready, server}) => {
  const go = async hash => {await p.goto(server.url + hash); await p.waitForSelector('#scene[data-area]')}
  const shown = async (sel, s) => assert((await f.locator(sel).innerText()).includes(s), sel + ' lacks ' + s)
  const note = async s => {await p.locator('#linkNote').waitFor(); assert((await p.locator('#linkNote').innerText()).includes(s)); assert(!(await p.locator('#viewer').isVisible()), 'a viewer opened')}
  const until = async (fn, what) => {for (let i = 0; i < 60; i++) {if (await fn()) return; await p.waitForTimeout(250)} throw Error('timed out: ' + what)}

  // 1. A link to an element, a section station and a view opens that element.
  await go('#/a1?view=pipe&mode=split&part=PIP-011&station=28')
  await ready('A1'); await shown('#inspect', 'PIP-011'); await shown('#inspect', 'Section 28')
  assert(await p.locator('#viewNote').isHidden(), 'restore note shown for a good link')
  await until(async () => hashOf(p).includes('part=PIP-011') && hashOf(p).includes('station=28'), 'viewer state in the address')
  // Copy link (top bar) copies the address, now with the camera; the inspector's own Copy link does the same.
  await p.click('#share')
  const copied = await p.evaluate(() => navigator.clipboard.readText())
  assert.equal(copied, p.url()); assert(copied.includes('camera='), 'camera missing from ' + copied)
  await f.getByRole('button', {name: 'Copy link'}).click()
  await f.locator('#toast', {hasText: 'Review link copied'}).waitFor()
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), p.url())
  const shared = p.url()
  await p.reload(); await ready('A1'); await shown('#inspect', 'PIP-011'); await shown('#inspect', 'Section 28')
  assert(hashOf(p).includes('camera='))
  console.log('element link, copy link and reload restore PIP-011 at section 28:', shared.split('#')[1].slice(0, 90))
  await shot('link-element')

  // 2. Browser Back leaves the viewer and returns to the start page; Forward opens it again.
  await p.goBack(); await p.locator('#viewer').waitFor({state: 'hidden'})
  assert.equal(new URL(p.url()).hash, '')
  await p.goForward(); await ready('A1'); await shown('#inspect', 'PIP-011')
  await p.goBack(); await p.locator('#viewer').waitFor({state: 'hidden'})
  console.log('back and forward step in and out of the viewer')

  // 3. Clearance: bay and test height in the link; changes follow into the address; reload restores them.
  await go('#/clearance?bay=BAY-098&limit=2340')
  await ready('section'); await shown('#summary', '2 of 7'); await shown('#target', '2,340'); await shown('#description', '098')
  await f.locator('[data-bay="0"]').click(); await shown('#description', '094')
  await until(async () => hashOf(p) === '#/clearance?limit=2340&bay=BAY-094', 'clearance state ' + hashOf(p))
  await f.locator('#limit').evaluate(e => {e.value = 2500; e.dispatchEvent(new Event('input', {bubbles: true}))})
  await until(async () => hashOf(p) === '#/clearance?limit=2500&bay=BAY-094', 'clearance limit ' + hashOf(p))
  await p.reload(); await ready('section'); await shown('#target', '2,500'); await shown('#description', '094')
  await f.locator('#map').press('ArrowRight'); await shown('#description', 'Grid sample')
  await until(async () => /^#\/clearance\?limit=2500&at=[-\d.]+,[-\d.]+$/.test(hashOf(p)), 'grid sample ' + hashOf(p))
  const sample = hashOf(p), z = await f.locator('#z').innerText()
  await p.reload(); await ready('section'); await shown('#description', 'Grid sample')
  assert.equal(await f.locator('#z').innerText(), z); assert.equal(hashOf(p), sample)
  console.log('clearance links restore bay, test height and grid sample', sample)

  // 4. From the evidence page into the 3D viewer and back with the browser's Back button.
  await go('#/evidence'); await ready('quality')
  await f.locator('#term').fill('PIP-011'); await f.locator('#isolateNow').click(); await f.locator('#to3d').click()
  await ready('A1'); await shown('#inspect', 'PIP-011')
  await p.goBack(); await ready('quality'); assert(await p.locator('#viewer').isVisible())
  assert.equal(hashOf(p), '#/evidence')
  await p.goBack(); await p.locator('#viewer').waitFor({state: 'hidden'})
  console.log('Back returns from the 3D view to the evidence page, then to the start page')

  // 5. Tour stop, survey with a door study, apartment opening, cover area.
  await go('#/tour/4'); await ready('section'); assert.equal(await p.locator('#steps').inputValue(), '3')
  await p.click('#advance'); await ready('quality'); assert.equal(hashOf(p), '#/tour/5')
  await go('#/survey/A5?leaf=A5-L01'); await ready('A5'); await shown('#viewTag', 'A5-L01')
  await go('#/apartment/ApartmentD'); await ready('ApartmentD/')
  await f.locator('#next').click()
  await until(async () => /^#\/apartment\/ApartmentD\/[^/?]+$/.test(hashOf(p)) && hashOf(p) !== '#/apartment/ApartmentD', 'apartment opening ' + hashOf(p))
  const opening = hashOf(p).split('/').pop()
  await p.reload(); await ready('ApartmentD/' + opening)
  console.log('apartment opening restored:', opening)
  await go('#/area/A3'); await p.waitForSelector('#scene[data-area="A3"]')
  await p.click('#next'); await p.waitForSelector('#scene[data-area="A4"]'); assert.equal(hashOf(p), '#/area/A4')
  await go('#/area/A1?view=hall'); await p.waitForSelector('#scene[data-shot="hall"]')

  // 6. Links this edition cannot honour are refused: nothing opens, the start page says why.
  for (const [hash, says] of [['#/a1?part=PIP-999', 'PIP-999'], ['#/a1?opening=DOR-404', 'DOR-404'], ['#/a1?page=settings', 'settings'],
    ['#/a1?colour=red', 'colour'], ['#/clearance?bay=BAY-123', 'BAY-123'], ['#/clearance?limit=1234', '1234'], ['#/clearance?at=999,999', 'outside'],
    ['#/survey/ZZ', 'ZZ'], ['#/survey/A3?leaf=A5-L01', 'A5-L01'], ['#/tour/9', 'stops 1 to 8'], ['#/apartment/ApartmentX', 'ApartmentX'],
    ['#/area/A9', 'A9'], ['#/nowhere', 'nowhere']]) {
    await go(hash); await note(says)
  }
  await shot('link-refused')
  await p.click('#linkNote button'); assert(await p.locator('#linkNote').isHidden()); assert.equal(new URL(p.url()).hash, '')
  // The apartment page checks its own openings: an unknown one is shown as an error page, not replaced.
  await go('#/apartment/ApartmentC/NoSuchOpening'); await ready('invalid'); assert(await f.locator('#routeError').isVisible())
  console.log('13 bad links refused by the start page; unknown apartment opening refused by the comparison page')
})
