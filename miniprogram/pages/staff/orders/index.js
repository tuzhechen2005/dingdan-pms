const { tab } = require('../../../lib/page')
const store = require('../../../lib/store')
const f = require('../../../lib/fmt')
const od = require('../../../lib/orders')

const PAGE = 30
tab({
  data: {
    kind: '', status: '', channel: '', start: '', end: '', pay: '', q: '', rows: [], more: false, limit: PAGE, fetching: true, ferr: '',
    kinds: [{ value: '', label: '全部' }].concat(Object.keys(f.KIND).map(k => ({ value: k, label: f.KIND[k] })))
  },
  // 条件由服务端筛选；数据版本变化时重新查询
  render(s) {
    const key = s.today + '/' + s.revision
    if (this._key !== key) { this._key = key; this.query() }
    return null
  },
  query() {
    const { kind, status, channel, start, end } = this.data
    const p = { kind, status, channel, start, end }
    const qs = Object.keys(p).filter(k => p[k]).map(k => k + '=' + encodeURIComponent(p[k])).join('&')
    const n = this._n = (this._n || 0) + 1
    this.setData({ fetching: true, ferr: '' })
    store.get('/api/orders' + (qs ? '?' + qs : '')).then(list => {
      if (n !== this._n) return
      this.list = list
      this.paint()
    }, e => n === this._n && this.setData({ fetching: false, ferr: e.message }))
  },
  paint() {
    const { q, pay, limit, channel, status, start, end } = this.data
    const t = q.trim()
    const all = (this.list || []).filter(o => (!pay || o.paymentStatus === pay) && (!t || [o.guest, o.phone, o.title, o.group, o.table, (o.roomNames || []).join(' ')].some(x => x && String(x).includes(t))))
    const owe = all.filter(o => o.paymentStatus === 'unpaid' && o.status !== 'cancelled').reduce((a, o) => a + od.due(o), 0)
    let last = ''
    const rows = all.slice(0, limit).map(o => {
      const d = f.localDate(o.createdAt)
      const c = od.card(o)
      c.day = d === last ? '' : (f.rel(d, store.data.today) || f.md(d))
      last = d
      return c
    })
    this.setData({
      rows, count: all.length, owe: owe ? f.yuan(owe) : '', more: all.length > limit, fetching: false,
      nf: [status, channel, start || end, pay].filter(Boolean).length
    })
  },
  pickKind(e) { this.setData({ kind: e.currentTarget.dataset.v, status: '', limit: PAGE }); this.query() },
  input(e) { this.setData({ q: e.detail.value, limit: PAGE }); this.paint() },
  loadMore() { this.setData({ limit: this.data.limit + PAGE }); this.paint() },
  open(e) { wx.navigateTo({ url: '/pages/order/index?id=' + e.currentTarget.dataset.id }) },
  reset() { this.setData({ kind: '', status: '', channel: '', start: '', end: '', pay: '', q: '' }); this.query() },
  filter() {
    const d = this.data
    const st = { stay: ['待入住', '在住', '已离店', '已取消'], other: ['已预约', '进行中', '已完成', '已取消'] }[d.kind === 'stay' ? 'stay' : 'other']
    this.sheet({
      title: '筛选订单', ok: '查看结果',
      fields: [
        { k: 'status', label: '状态', type: 'chips', opt: true, options: ['reserved', 'active', 'completed', 'cancelled'].map((v, i) => ({ value: v, label: st[i] })) },
        { k: 'pay', label: '付款', type: 'chips', opt: true, options: Object.keys(f.PAY).map(v => ({ value: v, label: f.PAY[v] })) },
        { k: 'channel', label: '渠道', type: 'pick', opt: true, options: [{ value: '', label: '全部渠道' }].concat(store.data.channels.map(c => ({ value: c, label: c }))) },
        { k: 'start', label: '下单自', type: 'date', opt: true, ph: '不限' },
        { k: 'end', label: '下单至', type: 'date', opt: true, ph: '不限' }
      ],
      values: d,
      submit: v => {
        if (v.start && v.end && v.end < v.start) throw new Error('结束日期不能早于开始日期')
        this.setData({ status: v.status || '', pay: v.pay || '', channel: v.channel || '', start: v.start || '', end: v.end || '', limit: PAGE })
        this.query()
      }
    })
  }
})
