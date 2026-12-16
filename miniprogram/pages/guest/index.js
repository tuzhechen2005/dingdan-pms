const { page } = require('../../lib/page')
const store = require('../../lib/store')
const nav = require('../../lib/nav')

page({
  data: {
    tab: 'home', seen: { home: true }, nav: nav(), solid: false, dates: null,
    tabs: [
      { id: 'home', name: '山居', icon: 'home' },
      { id: 'stay', name: '住处', icon: 'bed' },
      { id: 'explore', name: '吃喝玩', icon: 'bowl' },
      { id: 'me', name: '我的', icon: 'user' }
    ]
  },
  onLoad(q) {
    if (store.role === 'staff') store.setRole('guest')
    if (q.tab) this.setData({ tab: q.tab, ['seen.' + q.tab]: true })
  },
  render(s) { return { name: s.store.name } },
  tap(e) { this.show(e.currentTarget.dataset.id) },
  // 标签页之间跳转，可带上已选日期
  jump(e) {
    const d = e.detail
    if (d.checkIn) this.setData({ dates: { checkIn: d.checkIn, checkOut: d.checkOut } })
    this.show(d.tab)
  },
  show(id) {
    this.setData({ tab: id, ['seen.' + id]: true, solid: false })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },
  onPageScroll(e) {
    const solid = e.scrollTop > 160
    if (solid !== this.data.solid) this.setData({ solid })
  },
  onShareAppMessage() {
    return { title: (this.data.name || '栖湖山居') + '，来山里住两天', path: '/pages/guest/index' }
  }
})
