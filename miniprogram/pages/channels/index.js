const { page } = require('../../lib/page')
const store = require('../../lib/store')
const { yuan, md, nights, statusText, PAY } = require('../../lib/fmt')

page({
  data: { guest: false, tab: 'orders', rows: [], list: [], tabs: [] },
  render(s) {
    if (s.role !== 'staff') return { guest: true }
    const by = {}
    s.orders.forEach(o => {
      if (o.kind !== 'stay' || o.status === 'cancelled') return
      const b = by[o.channel] || (by[o.channel] = { n: 0, nights: 0, amount: 0 })
      b.n++
      b.nights += o.nights * o.roomIds.length
      b.amount += o.roomTotal
    })
    const closed = {}
    s.channelBlocks.forEach(b => { if (b.date >= s.today) closed[b.channel] = (closed[b.channel] || 0) + 1 })
    const top = Math.max(1, ...Object.values(by).map(b => b.nights))
    const rows = s.channels.map(name => {
      const b = by[name] || { n: 0, nights: 0, amount: 0 }
      return { name, n: b.n, nights: b.nights, amount: yuan(b.amount), w: Math.round(b.nights / top * 100), closed: closed[name] || 0 }
    }).sort((a, b) => b.nights - a.nights)
    const list = s.channelOrders.map(l => {
      const o = s.orders.find(x => x.id === l.orderId)
      if (!o) return null
      return {
        key: l.channel + l.externalId, ext: l.externalId, channel: l.channel, id: o.id, guest: o.guest,
        rooms: o.roomNames.join('、'), span: md(o.checkIn) + '至' + md(o.checkOut) + '，' + nights(o.checkIn, o.checkOut) + ' 晚',
        total: yuan(o.total), st: o.status, text: statusText(o), pay: PAY[o.paymentStatus], can: o.status === 'reserved'
      }
    }).filter(Boolean)
    return { guest: false, rows, list, tabs: [{ value: 'orders', label: '渠道订单', n: list.length }, { value: 'all', label: '各渠道表现' }] }
  },
  add() {
    const s = store.data
    const last = this.last || {}
    this.sheet({
      title: '录入渠道订单',
      sub: '把渠道后台的订单登记到本店房态',
      fields: [
        { k: 'channel', label: '渠道', type: 'pick', options: s.channels.slice(2) },
        { k: 'externalId', label: '渠道单号', ph: '字母、数字、横线' },
        { k: 'checkIn', label: '入住', type: 'date', min: s.today },
        { k: 'checkOut', label: '离店', type: 'date', min: s.today },
        { k: 'roomIds', label: '房间', type: 'multi', options: s.rooms.map(r => ({ value: r.id, label: r.name })) },
        { k: 'guest', label: '住客' },
        { k: 'phone', label: '电话', type: 'tel' }
      ],
      values: last,
      ok: '录入并占房',
      done: '已录入，房态已占用',
      submit: v => {
        this.last = { channel: v.channel }
        return store.act('channel.import', v)
      }
    })
  },
  open(e) { wx.navigateTo({ url: '/pages/order/index?id=' + e.currentTarget.dataset.id }) },
  cancel(e) {
    const r = this.data.list.find(x => x.key === e.currentTarget.dataset.key)
    this.sheet({
      title: '撤销渠道订单',
      message: r.channel + '订单 ' + r.ext + '，' + r.guest + '，' + r.rooms + ' 房，' + r.span + '。撤销后房间立即释放。',
      ok: '确认撤销', danger: true, done: '已撤销，房间已释放',
      submit: () => store.act('channel.cancel', { externalId: r.ext, channel: r.channel })
    })
  }
})
