// Page / Component 的薄封装：订阅数据、统一加载与错误态、统一提交动作。
const store = require('./store')

const shared = {
  update() {
    const s = store.data
    if (!s) {
      this.setData({ load: store.error ? 'error' : 'loading', loadErr: store.error })
      return
    }
    const view = this.render ? this.render(s) : null
    this.setData(Object.assign({ load: 'ok', loadErr: '' }, view))
  },
  retry() {
    this.setData({ load: 'loading' })
    store.refresh().catch(() => {})
  },
  // 提交动作。成功提示 ok；失败弹出中文原因并得到 undefined
  act(name, params, ok) {
    if (this._busy) return Promise.resolve()
    this._busy = true
    this.setData({ busy: true })
    const end = () => { this._busy = false; this.setData({ busy: false }) }
    return store.act(name, params).then(r => {
      end()
      if (ok) wx.showToast({ title: ok, icon: 'none' })
      return r || true
    }, err => {
      end()
      wx.showToast({ title: err.message, icon: 'none', duration: 3000 })
    })
  },
  sheet(opts) {
    this.selectComponent('#sheet').open(opts)
  },
  go(e) {
    const url = e.currentTarget.dataset.url
    if (url) wx.navigateTo({ url })
  },
  // data-k 指定字段；输入类取 detail.value，其余取 data-v
  set(e) {
    const { k, v } = e.currentTarget.dataset
    const d = e.detail
    this.setData({ [k]: d && d.value !== undefined ? d.value : v })
    this.update()
  },
  noop() {}
}

function start(self) {
  self._off = store.subscribe(() => self.update())
  self.update()
  if (!store.data) store.refresh().catch(() => {})
}

exports.page = function (def) {
  const { onLoad, onShow, onUnload, data } = def
  Page(Object.assign({}, shared, def, {
    data: Object.assign({ load: 'loading', loadErr: '', busy: false }, data),
    onLoad(q) {
      this.q = q || {}
      if (onLoad) onLoad.call(this, this.q)
      start(this)
    },
    onShow() {
      // 多人同时操作前台，回到页面时静默刷新
      if (store.data && Date.now() - store.at > 8000) store.refresh().catch(() => {})
      if (onShow) onShow.call(this)
    },
    onUnload() {
      if (this._off) this._off()
      if (onUnload) onUnload.call(this)
    },
    onPullDownRefresh() {
      const end = () => wx.stopPullDownRefresh()
      store.refresh().then(end, err => { end(); wx.showToast({ title: err.message, icon: 'none' }) })
    }
  }))
}

// 首页壳内的标签页
exports.tab = function (def) {
  const { data, properties, attached, ...methods } = def
  Component({
    options: { addGlobalClass: true },
    properties: properties || {},
    data: Object.assign({ load: 'loading', loadErr: '', busy: false }, data),
    lifetimes: {
      attached() {
        if (attached) attached.call(this)
        start(this)
      },
      detached() { if (this._off) this._off() }
    },
    methods: Object.assign({}, shared, methods)
  })
}
