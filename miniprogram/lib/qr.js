// 二维码编码器：字节模式、M 级纠错、版本 1–10。qr(text) → SVG data URI；qr.matrix(text) → 布尔矩阵
const uri = require('./svg')

// 版本 → [每块纠错码字数, [块数, 每块数据码字数]…]
const M = [null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]],
  [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]]
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]]

const EXP = [], LOG = []
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x; LOG[x] = i
  x <<= 1
  if (x & 256) x ^= 0x11d
}
const mul = (a, b) => a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0

function bytes(text) {
  const out = []
  encodeURIComponent(text).replace(/%([0-9A-F]{2})|([^%])/g, (_, h, c) => { out.push(h ? parseInt(h, 16) : c.charCodeAt(0)) })
  return out
}

function ecc(data, n) {
  let g = [1]
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0)
    g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]) })
    g = next
  }
  const r = data.concat(new Array(n).fill(0))
  for (let i = 0; i < data.length; i++) {
    const f = r[i]
    if (f) g.forEach((c, j) => { r[i + j] ^= mul(c, f) })
  }
  return r.slice(data.length)
}

function codewords(src) {
  let v = 0, cap = 0
  for (v = 1; v <= 10; v++) {
    cap = M[v].slice(1).reduce((n, b) => n + b[0] * b[1], 0)
    if (src.length * 8 + 4 + (v > 9 ? 16 : 8) <= cap * 8) break
  }
  if (v > 10) throw new Error('二维码内容过长')
  let bits = ''
  const put = (n, len) => { bits += n.toString(2).padStart(len, '0') }
  put(4, 4)
  put(src.length, v > 9 ? 16 : 8)
  src.forEach(b => put(b, 8))
  bits += '0'.repeat(Math.min(4, cap * 8 - bits.length))
  bits += '0'.repeat((8 - bits.length % 8) % 8)
  const data = bits.match(/.{8}/g).map(b => parseInt(b, 2))
  for (let i = 0; data.length < cap; i++) data.push(i % 2 ? 17 : 236)

  const blocks = []
  let at = 0
  M[v].slice(1).forEach(([n, len]) => {
    for (let i = 0; i < n; i++) { blocks.push(data.slice(at, at + len)); at += len }
  })
  const checks = blocks.map(b => ecc(b, M[v][0]))
  const out = []
  ;[blocks, checks].forEach(set => {
    const max = Math.max.apply(null, set.map(b => b.length))
    for (let i = 0; i < max; i++) set.forEach(b => { if (i < b.length) out.push(b[i]) })
  })
  return { v, out }
}

const MASK = [
  (r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => r * c % 2 + r * c % 3 === 0,
  (r, c) => (r * c % 2 + r * c % 3) % 2 === 0, (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0]

function bch(data, gen, len) {
  const top = gen.toString(2).length
  let d = data << (top - 1)
  while (d.toString(2).length >= top && d) d ^= gen << (d.toString(2).length - top)
  return ((data << (top - 1)) | d).toString(2).padStart(len, '0')
}

function penalty(m) {
  const n = m.length
  let p = 0, dark = 0
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 0; r < n; r++) {
      let line = ''
      for (let c = 0; c < n; c++) line += (pass ? m[c][r] : m[r][c]) ? 1 : 0
      ;(line.match(/0{5,}|1{5,}/g) || []).forEach(x => { p += x.length - 2 })
      for (let c = 0; c <= n - 11; c++) { const x = line.substr(c, 11); if (x === '10111010000' || x === '00001011101') p += 40 }
    }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (m[r][c]) dark++
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3
  }
  return p + Math.floor(Math.abs(dark / n / n * 100 - 50) / 5) * 10
}

function matrix(text) {
  const { v, out } = codewords(bytes(text))
  const n = v * 4 + 17
  const base = Array.from({ length: n }, () => new Array(n).fill(null))
  const finder = (r0, c0) => {
    for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) {
      const y = r0 + r, x = c0 + c
      if (y < 0 || x < 0 || y >= n || x >= n) continue
      const d = Math.max(Math.abs(r - 3), Math.abs(c - 3))
      base[y][x] = d < 2 || d === 3
    }
  }
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0)
  ALIGN[v].forEach(r => ALIGN[v].forEach(c => {
    if (base[r][c] !== null) return
    for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) base[r + y][c + x] = Math.max(Math.abs(y), Math.abs(x)) !== 1
  }))
  for (let i = 8; i < n - 8; i++) {
    if (base[6][i] === null) base[6][i] = i % 2 === 0
    if (base[i][6] === null) base[i][6] = i % 2 === 0
  }
  if (v > 6) {
    const b = bch(v, 0x1f25, 18)
    for (let i = 0; i < 18; i++) {
      const on = b[17 - i] === '1', a = Math.floor(i / 3), k = n - 11 + i % 3
      base[a][k] = on; base[k][a] = on
    }
  }
  const format = (m, mask) => {
    const f = (parseInt(bch(mask, 0x537, 15), 2) ^ 0x5412).toString(2).padStart(15, '0') // M 级 = 00
    for (let i = 0; i < 15; i++) {
      const on = f[i] === '1'
      if (i < 6) m[8][i] = on
      else if (i === 6) m[8][7] = on
      else if (i === 7) m[8][8] = on
      else if (i === 8) m[7][8] = on
      else m[14 - i][8] = on
      if (i < 7) m[n - 1 - i][8] = on
      else m[8][n - 15 + i] = on
    }
    m[n - 8][8] = true
  }
  format(base, 0) // 先占位
  const bits = out.map(b => b.toString(2).padStart(8, '0')).join('')
  let best = null, low = Infinity
  MASK.forEach((fn, k) => {
    const m = base.map(r => r.slice())
    let i = 0, up = true
    for (let c = n - 1; c > 0; c -= 2) {
      if (c === 6) c--
      for (let s = 0; s < n; s++) {
        const r = up ? n - 1 - s : s
        for (let x = c; x > c - 2; x--) if (base[r][x] === null) m[r][x] = (bits[i++] === '1') !== fn(r, x)
      }
      up = !up
    }
    format(m, k)
    const p = penalty(m)
    if (p < low) { low = p; best = m }
  })
  return best
}

function qr(text, color) {
  const m = matrix(text), n = m.length + 8
  let d = ''
  m.forEach((row, r) => row.forEach((on, c) => { if (on) d += `M${c + 4} ${r + 4}h1v1h-1z` }))
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" width="${n * 12}" height="${n * 12}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="${color || '#1d2723'}"/></svg>`)
}
qr.matrix = matrix
module.exports = qr
