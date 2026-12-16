const { page } = require('../../lib/page')
const store = require('../../lib/store')
const scan = require('../../lib/scan')

// 二维码落地：参数齐全时直接进菜单，否则给出扫码与手填桌号
page({
  data: { table: '' },
  onLoad(q) {
    const raw = q.q ? decodeURIComponent(q.q) : q.scene ? '?' + decodeURIComponent(q.scene) : q.source ? '?source=' + q.source + '&table=' + (q.table || '') : ''
    if (raw) this.follow(scan.parse(raw))
  },
  render(s) { return { name: s.store.name, staff: s.role === 'staff' } },
  follow(r) {
    if (!r) return wx.showToast({ title: '这不是本店的码', icon: 'none' })
    if (r.type === 'menu') return wx.redirectTo({ url: scan.menuUrl(r) })
    if (store.role !== 'staff') return wx.showToast({ title: '这是到店凭证，请交给店员核销', icon: 'none' })
    wx.redirectTo({ url: '/pages/verify/index?code=' + r.code + (r.id ? '&id=' + r.id : '') })
  },
  scan() { wx.scanCode({ success: r => this.follow(scan.parse(r.path || r.result)) }) },
  input(e) { this.setData({ table: e.detail.value }) },
  byTable() {
    const t = this.data.table.trim()
    if (!t) return wx.showToast({ title: '请填写桌号', icon: 'none' })
    this.follow({ type: 'menu', source: 'table', table: t })
  },
  reserve() { this.follow({ type: 'menu', source: 'reserve' }) },
  pickup() { this.follow({ type: 'menu', source: 'qr' }) }
})
