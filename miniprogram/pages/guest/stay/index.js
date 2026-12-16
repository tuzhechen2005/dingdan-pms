const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')
const stay = require('../../../lib/stay')
const land = require('../../../lib/landscape')

tab({
  properties: {
    dates: {
      type: Object, value: null,
      observer(d) { if (d) { this.setData({ checkIn: d.checkIn, checkOut: d.checkOut }); this.update() } }
    }
  },
  data: { checkIn: '', checkOut: '' },
  render(s) {
    const a = this.data.checkIn && this.data.checkIn >= s.today ? this.data.checkIn : s.today
    const b = this.data.checkOut && this.data.checkOut > a ? this.data.checkOut : f.addDays(a, 1)
    const n = f.nights(a, b), me = s.customers[0], dis = me && me.level ? me.discount : 1
    return {
      checkIn: a, checkOut: b, n, inText: f.md(a), inWeek: f.week(a), outText: f.md(b), outWeek: f.week(b),
      houses: stay.uniq(s.rooms.map(r => r.building)).map(name => {
        const rs = s.rooms.filter(r => r.building === name)
        const free = rs.filter(r => !stay.blockedWhy(s, r, a, b))
        return {
          name, scene: land.ofBuilding(name),
          whole: free.length === rs.length ? f.yuan(rs.reduce((x, r) => x + stay.priceSpan(s, r, a, b), 0) * dis) : '',
          types: stay.uniq(rs.map(r => r.type)).map(t => {
            const fr = free.filter(r => r.type === t)
            const p = stay.priceSpan(s, fr[0] || rs.find(r => r.type === t), a, b) / n
            return { name: t, left: fr.length, price: f.yuan(p * dis), origin: dis < 1 ? f.yuan(p) : '' }
          })
        }
      })
    }
  },
  pick() {
    const d = this.data
    this.selectComponent('#dates').open({
      title: '哪天来山里', start: d.checkIn, end: d.checkOut, min: store.data.today,
      done: (a, b) => { this.setData({ checkIn: a, checkOut: b }); this.update() }
    })
  },
  book(e) {
    const { t, b, from, left } = e.currentTarget.dataset
    if (left === 0) return wx.showToast({ title: '这几天已住满，换个日期试试', icon: 'none' })
    wx.navigateTo({ url: '/pages/booking/index?checkIn=' + this.data.checkIn + '&checkOut=' + this.data.checkOut + (b ? '&building=' + encodeURIComponent(b) : '&type=' + encodeURIComponent(t) + '&from=' + encodeURIComponent(from)) })
  }
})
