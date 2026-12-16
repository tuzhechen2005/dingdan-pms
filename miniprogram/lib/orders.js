// 订单的展示口径，全端一致
const f = require('./fmt')
const { stayText } = require('./stay')

const due = o => o.paymentStatus === 'unpaid' ? o.total - (o.paid || 0) : 0

const ICON = { stay: 'bed', dining: 'bowl', shop: 'bag', activity: 'spring', venue: 'flag', package: 'gift' }

// 能挂消费的在住房：未签单、未结清、不在支付中
const canCharge = o => o.kind === 'stay' && o.status === 'active' && o.paymentStatus === 'unpaid' && !o.paid && !o.pendingPayment
// 消费单能挂到哪些房：两边都有归属客户时必须一致
const roomsFor = (s, o) => s.orders.filter(r => canCharge(r) && (!o.customerId || !r.customerId || o.customerId === r.customerId))

function brief(o) {
  if (o.kind === 'stay') return o.roomNames.join('、') + ' 房 · ' + stayText(o)
  const when = o.date ? f.md2(o.date) + (o.start ? ' ' + o.start : '') : f.stamp(o.createdAt)
  return [o.table ? o.table + ' 桌' : '', when, o.source ? f.SOURCE[o.source] : ''].filter(Boolean).join(' · ')
}
function card(o) {
  return {
    id: o.id, kind: o.kind, icon: ICON[o.kind], kindText: f.KIND[o.kind], title: o.kind === 'stay' ? (o.group || o.guest || '住客') : o.title,
    sub: brief(o), guest: o.guest, status: o.status, statusText: f.statusText(o),
    total: f.yuan(o.total), pay: o.paymentStatus, payText: o.pendingPayment ? '支付中' : f.PAY[o.paymentStatus],
    due: o.status !== 'cancelled' && o.paymentStatus === 'unpaid', channel: o.channel
  }
}
// 商品行：数量、时长、折扣、赠送
function line(i, o) {
  const tags = [i.gift ? '赠送' : '', i.discount < 1 && !i.gift ? f.zhe(i.discount) : ''].filter(Boolean)
  return Object.assign({}, i, { tags, amountText: f.yuan(i.amount), priceText: f.yuan(i.price) + '/' + i.unit, qty: o && o.minutes && i.quantity === 1 ? o.minutes + '分钟' : i.quantity + i.unit })
}
module.exports = { due, canCharge, roomsFor, brief, card, line }
