const { page } = require('../../lib/page')
const store = require('../../lib/store')
const f = require('../../lib/fmt')
const nav = require('../../lib/nav')

page({
  data: {
    tab: 'rooms', seen: { rooms: true }, nav: nav(),
    tabs: [
      { id: 'rooms', name: '房态', icon: 'bed' },
      { id: 'orders', name: '订单', icon: 'order' },
      { id: 'pos', name: '开单', icon: 'bowl' },
      { id: 'manage', name: '店务', icon: 'grid' }
    ]
  },
  onLoad(q) {
    if (store.role === 'guest') {
      this.left = true
      wx.reLaunch({ url: '/pages/guest/index' })
      return
    }
    if (q.tab) this.show(q.tab)
  },
  render(s) {
    return { name: s.store.name, day: f.md(s.today) + ' ' + f.week(s.today) }
  },
  tap(e) { this.show(e.currentTarget.dataset.id) },
  show(id) {
    this.setData({ tab: id, ['seen.' + id]: true })
    wx.pageScrollTo({ scrollTop: 0, duration: 0 })
  },
  role() {
    wx.showActionSheet({
      itemList: ['切换到住客端', '服务与连接'],
      success: r => {
        if (r.tapIndex === 1) return wx.navigateTo({ url: '/pages/settings/index' })
        store.setRole('guest')
        wx.reLaunch({ url: '/pages/guest/index' })
      }
    })
  }
})
