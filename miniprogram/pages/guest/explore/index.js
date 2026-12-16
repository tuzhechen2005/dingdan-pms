const { tab } = require('../../../lib/page')
const f = require('../../../lib/fmt')

tab({
  render(s) {
    const of = k => s.products.filter(p => p.kind === k).map(p => ({
      id: p.id, kind: k, name: p.name, desc: p.description || '', price: f.yuan(p.price * p.discount), unit: p.unit, off: f.zhe(p.discount),
      out: p.soldOut || (k === 'shop' && !p.stock)
    })).sort((a, b) => a.out - b.out)
    const food = of('dining').filter(p => !p.out)
    return {
      food: food.slice(0, 3).map(p => p.name).join('、') + (food.length > 3 ? '等 ' + food.length + ' 道' : ''),
      groups: [['activity', '体验与温泉'], ['package', '套餐'], ['shop', '山居小铺'], ['venue', '聚会场地']].map(([kind, name]) => ({ kind, name, rows: of(kind) })).filter(g => g.rows.length)
    }
  },
  open(e) {
    const { kind, id, out } = e.currentTarget.dataset
    if (out) return wx.showToast({ title: '暂时订不了，看看别的', icon: 'none' })
    wx.navigateTo({ url: '/pages/pos/index?kind=' + kind + (kind === 'activity' || kind === 'venue' ? '&pid=' + id : '') })
  }
})
