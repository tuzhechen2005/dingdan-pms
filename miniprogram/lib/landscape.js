// 山居插画：用代码画的叠山、竹、湖、松与溪石，随一天的光线换色。
const uri = require('./svg')

const LIGHT = {
  dawn: { sky: ['#e9e4dc', '#f1efe8'], far: '#b9c5c0', near: '#365449', water: '#dfe3dc', stone: '#6f7f78' },
  day: { sky: ['#dde6e2', '#eef1ec'], far: '#aebfb8', near: '#2b4a40', water: '#d5dfda', stone: '#65776f' },
  dusk: { sky: ['#d9cfc8', '#ebe3da'], far: '#a9aeab', near: '#2a413b', water: '#d6d0c8', stone: '#5f6a66' },
  forest: { sky: ['#22392f', '#36564a'], far: '#4f7062', near: '#1b3027', water: '#2c483d', stone: '#1b3027' },
  night: { sky: ['#22332f', '#3c504a'], far: '#4a6059', near: '#14231f', water: '#3a4e48', stone: '#22332e' }
}

function rng(seed) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
}
function mix(a, b, t) {
  const h = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16))
  const x = h(a), y = h(b)
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')
}
const f = n => n.toFixed(1)

function ridge(r, W, H, base, amp) {
  const p = [r() * 6, r() * 6, r() * 6, r() * 6]
  const k = 1.1 + r() * .7
  let d = `M0 ${H}`
  for (let x = 0; x <= W; x += 10) {
    const t = x / W * Math.PI * 2
    const y = Math.sin(t * k + p[0]) * .55 + Math.sin(t * k * 2.1 + p[1]) * .28 + Math.sin(t * k * 5 + p[2]) * .09 + Math.sin(t * 17 + p[3]) * .025
    d += `L${x} ${f(base - y * amp)}`
  }
  return d + `L${W} ${H}Z`
}

// 岭南湿润的叠山：每层山脚化进水汽
function hills(r, W, H, c, n, top, bottom, amp) {
  let defs = '', body = ''
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 1 : i / (n - 1)
    const col = mix(c.far, c.near, Math.pow(t, 1.5))
    const base = top + (bottom - top) * t
    defs += `<linearGradient id="m${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${f(base - amp)}" x2="0" y2="${f(base + H * .26)}"><stop offset="0" stop-color="${col}" stop-opacity="${f(.55 + t * .45)}"/><stop offset="1" stop-color="${col}" stop-opacity="${i === n - 1 ? .75 : .08}"/></linearGradient>`
    body += `<path d="${ridge(r, W, H, base, amp * (1 - t * .35))}" fill="url(#m${i})"/>`
  }
  return [defs, body]
}

function bamboo(r, W, H, c) {
  let o = ''
  for (let i = 0; i < 11; i++) {
    const x = W * (.5 + Math.pow(r(), .8) * .5), w = 2.5 + r() * 5, lean = (r() - .5) * 26
    const col = mix(c.far, c.near, .35 + w / 12)
    const segs = 6 + Math.floor(r() * 3), sh = H * 1.1 / segs
    for (let s = 0; s < segs; s++) {
      const y0 = H - s * sh, y1 = y0 - sh + 2.5
      const a = x + lean * s / segs, b = x + lean * (s + 1) / segs
      o += `<path d="M${f(a)} ${f(y0)}L${f(b)} ${f(y1)}" stroke="${col}" stroke-width="${f(w)}"/>`
      if (s > 1 && r() > .35) {
        for (let l = 0; l < 3; l++) {
          const dir = r() > .5 ? 1 : -1, L = 26 + r() * 30, dx = dir * L, dy = 6 + r() * 20
          o += `<path d="M${f(b)} ${f(y1)}q${f(dx * .45)} ${f(dy * .1 - 7)} ${f(dx)} ${f(dy)}q${f(-dx * .6)} ${f(-dy * .25)} ${f(-dx)} ${f(-dy)}z" fill="${col}" opacity=".85"/>`
        }
      }
    }
  }
  return o
}

function pines(r, W, H, c) {
  let o = ''
  for (let i = 0; i < 9; i++) {
    const x = W * (.42 + i * .07) + r() * 18, h = H * (.34 + r() * .4), y = H + 4
    const col = mix(c.far, c.near, .45 + r() * .55)
    o += `<path d="M${f(x)} ${y}V${f(y - h)}" stroke="${col}" stroke-width="3"/>`
    for (let k = 0; k < 6; k++) {
      const yy = y - h * (1 - k * .12), w = h * (.06 + k * .038)
      o += `<path d="M${f(x - w)} ${f(yy + w * .35)}Q${f(x - w * .3)} ${f(yy - w * .12)} ${f(x)} ${f(yy - w * .3)}Q${f(x + w * .4)} ${f(yy - w * .05)} ${f(x + w * 1.1)} ${f(yy + w * .25)}Q${f(x)} ${f(yy + w * .12)} ${f(x - w)} ${f(yy + w * .35)}Z" fill="${col}"/>`
    }
  }
  return o
}

function water(r, W, H, c, y0) {
  let o = `<rect y="${y0}" width="${W}" height="${H - y0}" fill="${c.water}" opacity=".92"/>`
  for (let i = 0; i < 26; i++) {
    const t = r(), y = y0 + 5 + t * (H - y0 - 6), L = 24 + r() * 130 * (.4 + t), x = r() * W
    o += `<path d="M${f(x)} ${f(y)}q${f(L / 2)} ${f(-1.5 - t * 3)} ${f(L)} 0" stroke="${mix(c.water, c.near, .16 + r() * .3)}" stroke-width="${f(.8 + t)}"/>`
  }
  return o
}

function stones(r, W, H, c) {
  let o = ''
  const at = [[.06, .97, 62], [.2, 1, 40], [.8, .99, 54], [.93, .95, 74], [.62, 1.01, 26], [.34, .93, 16]]
  at.forEach(([x, y, w]) => {
    const X = x * W, Y = y * H, h = w * (.38 + r() * .12)
    const d = `M${f(X - w)} ${f(Y)}C${f(X - w * .95)} ${f(Y - h * .9)} ${f(X - w * .3)} ${f(Y - h * 1.35)} ${f(X + w * .15)} ${f(Y - h * 1.15)}C${f(X + w * .7)} ${f(Y - h)} ${f(X + w)} ${f(Y - h * .45)} ${f(X + w)} ${f(Y)}Q${f(X)} ${f(Y + h * .35)} ${f(X - w)} ${f(Y)}Z`
    o += `<path d="${d}" fill="${mix(c.stone, c.near, r() * .5)}"/><path d="M${f(X - w * .6)} ${f(Y - h * .75)}Q${f(X)} ${f(Y - h * 1.25)} ${f(X + w * .5)} ${f(Y - h * .8)}" stroke="${mix(c.stone, '#ffffff', .4)}" stroke-width="1.200" opacity=".5"/>`
  })
  return o
}

const cache = {}
// kind: stream | bamboo | lake | pine
module.exports = function (kind, light, W, H) {
  const key = [kind, light, W, H].join()
  const band = kind === 'band'
  if (cache[key]) return cache[key]
  const c = LIGHT[light] || LIGHT.day
  const r = rng({ stream: 4211, bamboo: 977, lake: 3307, pine: 611, band: 5153 }[kind] || 4211)
  const flat = kind === 'lake' || kind === 'stream'
  const [defs, mountains] = hills(r, W, H, c, flat ? 5 : 4, H * (band ? .42 : .34), H * (flat ? .64 : band ? .9 : .82), H * (band ? .24 : .17))
  let fore = ''
  if (kind === 'stream') fore = water(r, W, H, c, H * .76) + stones(r, W, H, c)
  if (kind === 'lake') fore = water(r, W, H, c, H * .66)
  if (kind === 'bamboo') fore = bamboo(r, W, H, c)
  if (kind === 'pine') fore = pines(r, W, H, c)
  const moon = light === 'night' ? `<circle cx="${W * .76}" cy="${H * .2}" r="11" fill="#e9e6d8" opacity=".9"/>` : ''
  return (cache[key] = uri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" fill="none" stroke-linecap="round"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${c.sky[0]}"/><stop offset="1" stop-color="${c.sky[1]}"/></linearGradient>${defs}</defs><rect width="${W}" height="${H}" fill="url(#s)"/>${moon}${mountains}${fore}</svg>`))
}
module.exports.lightNow = h => h < 5 || h >= 19 ? 'night' : h < 8 ? 'dawn' : h < 17 ? 'day' : 'dusk'
// 楼栋名 → 画面
module.exports.ofBuilding = b => /竹/.test(b) ? 'bamboo' : /湖|水/.test(b) ? 'lake' : /松|林/.test(b) ? 'pine' : 'stream'
