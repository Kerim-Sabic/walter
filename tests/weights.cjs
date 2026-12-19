// How much each view downloads on a first visit (fresh browser, empty caches). Prints a table; asserts that the start
// page stays small and does not touch the large survey files.
const {run, assert} = require('./harness.cjs')
const views = [['Start page', null, null], ['Garage A1 3D viewer', 'mode=split', 'A1'], ['Clearance study', 'section', 'section'],
  ['Model evidence', 'quality', 'quality'], ['Apartment C', 'ApartmentC', 'ApartmentC/'], ['Survey A3', 'cloud=A3', 'A3']]
;(async () => {
  const rows = []
  for (const [label, dest, state] of views) {
    await run('weights', async ({p, open}) => {
      let bytes = 0, files = 0
      const sizes = new Map()
      p.on('requestfinished', async r => {try {sizes.set(r.url(), (await r.sizes()).responseBodySize)} catch {}})
      if (dest) {await p.waitForTimeout(2500); sizes.clear(); await open(dest, state)}
      else {await p.waitForTimeout(2500); for (const [u, n] of await p.evaluate(() => [[location.href, 0], ...performance.getEntriesByType('resource').map(r => [r.name, r.encodedBodySize])])) sizes.set(u, n || sizes.get(u) || 0)}
      await p.waitForTimeout(800)
      for (const [, n] of sizes) {bytes += n; files++}
      rows.push([label, files, (bytes / 1e6).toFixed(1)])
      if (!dest) {
        assert(bytes < 4e6, 'start page downloads ' + bytes + ' bytes')
        assert(![...sizes.keys()].some(u => /scan|cloud/.test(u)), 'start page fetched survey data')
      }
    })
  }
  console.log('\nview | files | MB transferred (first visit; start page excluded from the viewer rows)')
  for (const r of rows) console.log(r.join(' | '))
})()
