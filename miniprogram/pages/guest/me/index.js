const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')
const od = require('../../../lib/orders')
const stay = require('../../../lib/stay')
const land = require('../../../lib/landscape')
const g = require('../../../lib/guest')

tab({
  data: { filter: 'all' },
  render(s) {
    const L = g.level(s), v = g.visited(s), me = L && L.me
    const own = s.orders.filter(o => !o.roomOrderId)
    const is = { all: () => true, pay: o => o.paymentStatus === 'unpaid' && o.status !== 'cancelled', use: o => o.status === 'reserved' || o.status === 'active' }
    const live = x => !x.usedOrderId && x.end >= s.today
    return {
      demo: store.demo,
      me: me ? { name: me.name || '山居来客', level: me.level, levelName: L.cur.name, balance: f.yuan(me.balance), points: me.points } : null,
      next: L ? L.next : null, tickets: s.coupons.filter(live).length + s.vouchers.filter(live).length,
      stamps: stay.uniq(s.rooms.map(r => r.building)).map(b => ({ name: b, scene: land.ofBuilding(b), on: v.buildings.includes(b) })),
      stampText: v.times ? '来过 ' + v.times + ' 次，共 ' + v.nights + ' 晚' : '住过的楼会在这里留下印记',
      filters: [['all', '全部'], ['pay', '待付款'], ['use', '待使用']].map(([value, label]) => ({ value, label, n: value === 'all' ? 0 : own.filter(is[value]).length })),
      rows: own.filter(is[this.data.filter]).map(od.card)
    }
  },
  pick(e) { this.setData({ filter: e.detail.value }); this.update() },
  book() { this.triggerEvent('jump', { tab: 'stay' }) },
  identity() {
    const items = store.demo
      ? [['guest', '住客 李沐', '银卡会员'], ['new', '新客 林溪', '还没有入会'], ['staff', '门店员工', '房态、收银与店务']]
      : [['guest', '住客端', ''], ['staff', '员工端', '需在门店员工名单内']]
    this.sheet({
      title: '切换身份',
      items: items.map(([id, label, desc]) => ({
        label, desc, on: store.who === id,
        run: () => { store.setRole(id); wx.reLaunch({ url: id === 'staff' ? '/pages/staff/index' : '/pages/guest/index?tab=me' }) }
      }))
    })
  }
})
