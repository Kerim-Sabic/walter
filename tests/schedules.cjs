// Exercise the actual file handoff and follow exported links back into the A1 inspector.
const {run, assert} = require('./harness.cjs')
run('schedules', async ({p, f, ready, download, server, hashOf, sha, shot}) => {
  await p.goto(server.url + '#/a1?page=handover')
  await ready('A1')
  const links = []
  for (const [name, count] of [['Ends.csv', 14], ['Service-gaps.csv', 35]]) {
    const path = 'data/garage/' + name
    const file = await download(f.locator('a[download][href="' + path + '"]').first(), name)
    assert.equal(file.name, name)
    const csv = file.bytes.toString('utf8')
    const rows = csv.trimEnd().split(/\r?\n/).slice(1)
    assert.equal(rows.length, count)
    const urls = rows.map(row => row.slice(row.lastIndexOf(',') + 1))
    assert(urls.every(url => url.startsWith(server.url + '#/a1?')), 'export did not use this deployment')
    assert.equal(sha(Buffer.from(csv.replaceAll(server.url + '#/a1?', '#/a1?'))), hashOf(path),
      'the export changed a field other than the link prefix')
    links.push(name === 'Ends.csv' ? urls[0] : urls.at(-1))
  }
  for (const url of links) {
    await p.goto(url)
    await ready('A1')
    const state = await f.locator('body').evaluate(() => window.photonReport())
    const got = new URLSearchParams(state)
    for (const [key, value] of new URLSearchParams(url.split('?')[1])) assert.equal(got.get(key), value, key)
    assert(await p.locator('#viewNote').isHidden())
    await shot(got.has('end') ? 'end' : 'gap')
    console.log('Reopened', url.split('#')[1])
  }
  console.log('49 links use the live origin. Both downloads preserve every measurement.')
})
