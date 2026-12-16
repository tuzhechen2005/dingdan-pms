// Prefer the active Node, then any newer Node already on PATH (common with n).
const fs = require('node:fs')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const candidates = [process.execPath, ...process.env.PATH.split(path.delimiter).map(dir => path.join(dir, path.basename(process.execPath)))]
for (const bin of new Set(candidates)) {
  if (!fs.existsSync(bin)) continue
  const [major, minor] = String(spawnSync(bin,['-v']).stdout).slice(1).split('.').map(Number)
  if (major > 22 || major === 22 && minor >= 13) {
    const run = spawnSync(bin, process.argv.slice(2), {stdio:'inherit'})
    if (run.error) throw run.error
    process.exit(run.status ?? 1)
  }
}
console.error('服务端需要 Node.js 22.13 或更高版本，请按 .nvmrc 选择版本。')
process.exit(1)
