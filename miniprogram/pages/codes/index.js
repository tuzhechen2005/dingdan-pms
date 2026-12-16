const { page } = require('../../lib/page')
const store = require('../../lib/store')
const qr = require('../../lib/qr')

const INFO = {
  table: ['桌码', '扫码点餐'], reserve: ['预约码', '预约用餐'], qr: ['统一码', '扫码点餐'], online: ['线上码', '线上点单']
}

page({
  data: { guest: false, source: 'table', table: 'A01', tables: [], src: '', tabs: Object.keys(INFO).map(k => ({ value: k, label: INFO[k][0] })) },
  onLoad(q) { if (q.table) this.setData({ table: q.table }) },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const { source } = this.data
    const table = this.data.table.trim()
    const path = 'pages/scan/index?source=' + source + (source === 'table' ? '&table=' + encodeURIComponent(table) : '')
    const ready = source !== 'table' || !!table
    this.path = path
    return {
      guest: false, ready, src: ready ? qr(path) : '', store: s.store.name, caption: INFO[source][1],
      desc: { table: '贴在对应餐桌上，订单自动带上桌号。', reserve: '放在前台或客房，住客选好日期和时间再点餐。', qr: '放在前台，住客点餐时自行填写桌号。', online: '发给住客，随时浏览菜单下单。' }[source],
      tables: Array.from(new Set(['A01', 'A02', 'A03', 'B01'].concat(s.orders.map(o => o.table).filter(Boolean)))).slice(0, 12)
    }
  },
  input(e) { this.setData({ table: e.detail.value }); this.update() },
  pick(e) { this.setData({ table: e.currentTarget.dataset.v }); this.update() },
  enter() { wx.navigateTo({ url: '/' + this.path }) },
  // 画成可打印的图片
  save() {
    const title = this.data.source === 'table' ? this.data.table.trim() : INFO[this.data.source][0]
    const m = qr.matrix(this.path)
    wx.createSelectorQuery().select('#cv').fields({ node: true }).exec(([r]) => {
      const cv = r.node, g = cv.getContext('2d')
      const W = 900, H = 1180, n = m.length + 8, u = Math.floor(720 / n), x0 = Math.round((W - n * u) / 2), y0 = 250
      cv.width = W
      cv.height = H
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, W, H)
      g.fillStyle = '#1d2723'
      m.forEach((row, i) => row.forEach((on, j) => { if (on) g.fillRect(x0 + (j + 4) * u, y0 + (i + 4) * u, u, u) }))
      g.textAlign = 'center'
      g.font = '600 52px "Songti SC", serif'
      g.fillText(this.data.store, W / 2, 130)
      g.font = '600 80px sans-serif'
      g.fillText(title, W / 2, 1060)
      g.font = '34px sans-serif'
      g.fillStyle = '#55625c'
      g.fillText(this.data.caption, W / 2, 1120)
      wx.canvasToTempFilePath({
        canvas: cv,
        success: f => wx.saveImageToPhotosAlbum({
          filePath: f.tempFilePath,
          success: () => wx.showToast({ title: '已存到相册', icon: 'none' }),
          fail: e => { if (!/cancel/.test(e.errMsg)) wx.showToast({ title: '没有相册权限，请在设置里开启', icon: 'none' }) }
        }),
        fail: () => wx.showToast({ title: '图片生成失败，请重试', icon: 'none' })
      })
    })
  }
})
