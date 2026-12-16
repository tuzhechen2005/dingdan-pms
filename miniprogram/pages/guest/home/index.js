const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')
const stay = require('../../../lib/stay')
const g = require('../../../lib/guest')
const land = require('../../../lib/landscape')

tab({
  properties: { top: Number },
  data: { checkIn: '', checkOut: '' },
  render(s) {
    const h = f.hour(), light = land.lightNow(h), me = s.customers[0]
    const a = this.data.checkIn && this.data.checkIn >= s.today ? this.data.checkIn : s.today
    const b = this.data.checkOut && this.data.checkOut > a ? this.data.checkOut : f.addDays(a, 1)
    const n = f.nights(a, b)
    const out = {
      name: s.store.name, address: s.store.address, phone: s.store.phone, light, dark: light === 'night',
      hello: g.hello(h) + (me && me.name ? '，' + me.name : ''), isNew: !!me && !me.level,
      checkIn: a, checkOut: b, inText: f.md(a), inWeek: f.week(a), outText: f.md(b), outWeek: f.week(b), n, trip: null
    }
    const t = g.trip(s)
    if (t) {
      const here = t.status === 'active'
      const left = f.nights(s.today, here ? t.checkOut : t.checkIn)
      out.trip = {
        id: t.id, here, rooms: t.roomNames.join('、'), where: stay.uniq(s.rooms.filter(r => t.roomIds.includes(r.id)).map(r => r.building)).join('、'),
        head: here ? (left > 0 ? '还有 ' + left + ' 晚在山里' : '今天离店，一路顺风') : left <= 0 ? '今天见' : left === 1 ? '明天就出发' : '还有 ' + left + ' 天进山',
        span: f.md(t.checkIn) + ' – ' + f.md(t.checkOut), bf: t.breakfast ? '每日早餐 ' + t.breakfast + ' 份' : '',
        owe: t.paymentStatus === 'unpaid' ? f.yuan(t.total) : '',
        pct: here ? Math.max(0, Math.min(100, Math.round(100 * f.nights(t.checkIn, s.today) / t.nights))) : 0
      }
    }
    // 各楼在所选日期的空房与起价
    out.houses = stay.uniq(s.rooms.map(r => r.building)).map(name => {
      const rs = s.rooms.filter(r => r.building === name)
      const free = rs.filter(r => !stay.blockedWhy(s, r, a, b))
      const low = Math.min(...(free.length ? free : rs).map(r => stay.priceSpan(s, r, a, b) / n))
      return { name, scene: land.ofBuilding(name), types: stay.uniq(rs.map(r => r.type)).join('、'), left: free.length, price: f.yuan(low) }
    })
    // 随时段和日期轮换的提议，全部来自在售项目
    const on = k => s.products.filter(p => p.kind === k && !p.soldOut)
    const day = Math.floor(Date.parse(s.today) / 864e5)
    const at = (l, i) => l.length ? l[(day + i) % l.length] : null
    const acts = on('activity'), food = on('dining'), packs = on('package')
    const meal = (h >= 10 && h < 14) || (h >= 17 && h < 20)
    const picks = meal ? [at(food, 0), at(acts, 0), at(packs, 0), at(acts, 1)] : [at(acts, 0), at(acts, 1), at(packs, 0), at(food, 0)]
    out.picks = picks.filter((p, i, l) => p && l.indexOf(p) === i)
      .map(p => ({ id: p.id, kind: p.kind, tag: f.KIND[p.kind], name: p.name, desc: p.description || '', price: f.yuan(p.price * p.discount), unit: p.unit }))
    const mine = s.coupons.map(c => c.templateId)
    out.gifts = s.couponTemplates.filter(c => !c.registration && c.end >= s.today && !mine.includes(c.id)).length
    return out
  },
  dates() {
    const d = this.data
    this.selectComponent('#dates').open({
      title: '哪天来山里', start: d.checkIn, end: d.checkOut, min: store.data.today,
      done: (a, b) => { this.setData({ checkIn: a, checkOut: b }); this.update() }
    })
  },
  find() { this.triggerEvent('jump', { tab: 'stay', checkIn: this.data.checkIn, checkOut: this.data.checkOut }) },
  explore() { this.triggerEvent('jump', { tab: 'explore' }) },
  openPick(e) {
    const { kind, id } = e.currentTarget.dataset
    wx.navigateTo({ url: '/pages/pos/index?kind=' + kind + (kind === 'activity' ? '&pid=' + id : '') })
  },
  call() { wx.makePhoneCall({ phoneNumber: this.data.phone, fail() {} }) }
})
