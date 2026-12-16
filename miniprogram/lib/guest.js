// 住客侧的派生信息
const f = require('./fmt')
const stay = require('./stay')

// 当前行程：在住优先，其次最近的待入住
function trip(s) {
  const os = s.orders.filter(stay.live).filter(o => o.status === 'active' || o.checkOut > s.today)
  return os.find(o => o.status === 'active') || os.sort((a, b) => a.checkIn < b.checkIn ? -1 : 1)[0] || null
}
// 住过的楼栋（在住或已离店），用于山居印记
function visited(s) {
  const done = s.orders.filter(o => o.kind === 'stay' && (o.status === 'active' || o.status === 'completed'))
  const ids = [].concat(...done.map(o => o.roomIds))
  return {
    buildings: stay.uniq(s.rooms.filter(r => ids.includes(r.id)).map(r => r.building)),
    nights: done.reduce((a, o) => a + o.nights, 0), times: done.length
  }
}
const hello = h => h < 5 ? '夜深了' : h < 9 ? '早安' : h < 12 ? '上午好' : h < 14 ? '午安' : h < 18 ? '下午好' : h < 23 ? '晚上好' : '夜深了'

// 会员等级与升级进度
function level(s) {
  const me = s.customers[0]
  if (!me) return null
  const ls = s.memberLevels.slice().sort((a, b) => a.level - b.level)
  const cur = ls.find(l => l.level === me.level) || ls[0]
  const next = me.level ? ls.find(l => l.level > me.level) : null
  return {
    me, cur,
    next: next ? { name: next.name, zhe: f.zhe(next.discount), gap: f.yuan(Math.max(0, next.threshold - me.spent)), pct: Math.min(100, Math.round(me.spent / next.threshold * 100)) } : null
  }
}
module.exports = { trip, visited, hello, level }
