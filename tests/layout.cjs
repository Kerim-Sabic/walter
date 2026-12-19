// No horizontal overflow, light and dark, phone to laptop sizes; screenshots for review (meeting/live/layout.cjs).
const {run, assert} = require('./harness.cjs')
run('layout', async ({p, shot, open, close, f}) => {
  const overflow = []
  for (const colorScheme of ['dark', 'light']) {
    await p.emulateMedia({colorScheme, reducedMotion: 'reduce'})
    for (const [width, height] of [[1920, 1080], [1366, 768], [1024, 768], [390, 844], [320, 690]]) {
      await p.setViewportSize({width, height}); await p.evaluate(() => scrollTo(0, 0))
      await shot(colorScheme + width)
      const extra = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (extra > 0) overflow.push(['home', colorScheme, width, extra])
    }
    await p.setViewportSize({width: 390, height: 844})
    await p.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await shot(colorScheme + '390-end')
  }
  await p.setViewportSize({width: 390, height: 844})
  await p.evaluate(() => scrollTo(0, 0))
  for (const [dest, state] of [['section', 'section'], ['quality', 'quality'], ['cloud=A3', 'A3'], ['page=openings&opening=DOR-001', 'A1'], ['ApartmentD', 'ApartmentD/'], ['mode=split', 'A1']]) {
    await open(dest, state)
    await shot('phone-' + state.replace('/', ''))
    const extra = await f.locator('body').evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (extra > 0) overflow.push([dest, 390, extra])
    const bar = await p.evaluate(() => document.querySelector('#viewer .row').scrollWidth - document.querySelector('#viewer .row').clientWidth)
    if (bar > 0) overflow.push(['viewer bar ' + dest, 390, bar])
    await close()
  }
  await p.setViewportSize({width: 320, height: 690})
  await open('mode=split', 'A1'); await shot('phone320-viewer')
  const bar = await p.evaluate(() => document.querySelector('#viewer .row').scrollWidth - document.querySelector('#viewer .row').clientWidth)
  if (bar > 0) overflow.push(['viewer bar', 320, bar])
  await close()
  await p.goto(p.url().split('#')[0] + '#/a1?part=PIP-999'); await p.locator('#linkNote').waitFor(); await shot('phone320-refused')
  await p.setViewportSize({width: 1366, height: 768})
  for (const dest of ['quality', 'section']) {await open(dest); await shot('laptop-' + dest); await close()}
  console.log('horizontal overflow', JSON.stringify(overflow))
  assert.equal(overflow.length, 0)
})
