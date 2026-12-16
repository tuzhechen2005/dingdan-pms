// 房态推导：员工由订单计算，住客由 availability 计算
const { addDays, nights, md2 } = require('./fmt')

const live = o => o.kind === 'stay' && (o.status === 'reserved' || o.status === 'active')
const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2

// 房态上：在住单到离店日当天仍占着房，逾期未退也算到今天
const endOf = (o, today) => o.status === 'active' && o.checkOut <= today ? addDays(today, 1) : o.checkOut
// 售卖上：离店日当晚可以再订，实际入住要等退房清洁后
const leaving = (s, room, date) => (s.orders || []).some(o => live(o) && o.status === 'active' && o.roomIds.includes(room.id) && o.checkOut <= date && date <= s.today)

function priceOn(s, room, date) {
  const r = s.rates.find(x => x.roomId === room.id && x.date === date)
  return r ? r.price : room.price
}
function priceSpan(s, room, a, b) {
  let sum = 0
  for (let d = a; d < b; d = addDays(d, 1)) sum += priceOn(s, room, d)
  return sum
}
// 某间房在区间内是否可订；返回不可订原因或空串
function blockedWhy(s, room, a, b, channel) {
  if (room.status === 'repair') return '维修'
  if (room.status === 'hold') return '保留'
  if (s.availability) {
    return s.availability.some(x => x.roomId === room.id && overlap(a, b, x.start, x.end)) ? '已订' : ''
  }
  if (s.orders.some(o => live(o) && o.roomIds.includes(room.id) && overlap(a, b, o.checkIn, o.checkOut))) return '已订'
  if (channel && (s.channelBlocks || []).some(x => x.roomId === room.id && x.channel === channel && x.date >= a && x.date < b)) return '关房'
  return ''
}
// 单日房态：st = in 在住 | out 今日离店 | rsv 预订 | clean | dirty | repair | hold
function dayState(s, room, date) {
  const today = s.today
  const os = s.orders.filter(o => live(o) && o.roomIds.includes(room.id))
  const cur = os.find(o => o.checkIn <= date && date < endOf(o, today) && (o.status === 'active' || !os.some(x => x.status === 'active' && x.checkIn <= date && date < endOf(x, today))))
  const next = os.filter(o => o.checkIn >= date && o !== cur).sort((a, b) => a.checkIn < b.checkIn ? -1 : 1)[0]
  let st
  if (cur) st = cur.status === 'reserved' ? 'rsv' : cur.checkOut <= date ? 'out' : 'in'
  else if (date > today && room.status === 'dirty') st = 'clean'
  else st = room.status
  return { st, order: cur || null, next: next || null, dirty: room.status === 'dirty' }
}
const ST = { in: '在住', out: '今离', rsv: '预订', clean: '空净', dirty: '脏房', repair: '维修', hold: '保留' }
const stayText = o => md2(o.checkIn) + ' – ' + md2(o.checkOut) + ' · ' + nights(o.checkIn, o.checkOut) + '晚'
const uniq = a => Array.from(new Set(a))

module.exports = { live, overlap, endOf, priceOn, priceSpan, blockedWhy, leaving, dayState, ST, stayText, uniq }
