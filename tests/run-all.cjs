// Runs every check in order and stops at the first failure.
//   PLAYWRIGHT=<path to the playwright package> node tests/run-all.cjs [--live "<offline Live HTML>"]
const {spawnSync} = require('node:child_process'), path = require('node:path'), os = require('node:os'), fs = require('node:fs')
const ROOT = path.resolve(__dirname, '..')
const OUT = path.resolve(process.env.TEST_OUT || path.join(os.tmpdir(), 'photonion-web-tests'))
const live = process.argv.includes('--live') ? process.argv[process.argv.indexOf('--live') + 1] : null
const py = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const steps = [
  [py, ['tests/verify_site.py', ...(live ? ['--live', live] : [])]],
  ['node', ['tests/smoke.cjs']],
  ['node', ['tests/full.cjs']],
  [py, ['tests/verify_site.py', '--exports', path.join(OUT, 'full')]],
  ['node', ['tests/links.cjs']],
  ['node', ['tests/schedules.cjs']],
  ['node', ['tests/fallback.cjs']],
  ['node', ['tests/network.cjs']],
  ['node', ['tests/layout.cjs']],
  ['node', ['tests/weights.cjs']],
]
const t0 = Date.now()
for (const [cmd, args] of steps) {
  const t = Date.now()
  console.log('\n== ' + [cmd === 'node' ? 'node' : 'python', ...args].join(' '))
  const r = spawnSync(cmd === 'node' ? process.execPath : cmd, args, {cwd: ROOT, stdio: 'inherit', env: {...process.env, TEST_OUT: OUT}})
  if (r.status !== 0) {console.log('\nSTOPPED: ' + args[0] + ' failed (exit ' + r.status + ')'); process.exit(1)}
  console.log('-- ' + args[0] + ' passed in ' + Math.round((Date.now() - t) / 1000) + ' s')
}
console.log('\nALL CHECKS PASSED in ' + Math.round((Date.now() - t0) / 1000) + ' s. Screenshots and downloads: ' + OUT)
fs.writeFileSync(path.join(OUT, 'last-run.txt'), new Date().toISOString() + ' all checks passed\n')
