// 识别门店内的二维码：点餐码、订单凭证、纯数字核销码
const ok = { table: 1, reserve: 1, qr: 1, online: 1 }
function parse(text) {
  const t = String(text || '').trim()
  if (/^\d{6}$/.test(t)) return { type: 'code', code: t }
  const q = {}
  const i = t.indexOf('?')
  if (i >= 0) t.slice(i + 1).split('&').forEach(kv => { const [k, v] = kv.split('='); q[k] = decodeURIComponent(v || '') })
  if (t.includes('pages/verify/') && q.id) return { type: 'verify', id: q.id, code: q.code || '' }
  if (ok[q.source]) return { type: 'menu', source: q.source, table: q.table || '' }
  return null
}
const menuUrl = r => '/pages/pos/index?kind=dining&source=' + r.source + (r.table ? '&table=' + encodeURIComponent(r.table) : '')
module.exports = { parse, menuUrl }
