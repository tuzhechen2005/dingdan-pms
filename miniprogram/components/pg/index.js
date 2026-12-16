// 页面外壳：数据未就绪时显示骨架或错误，就绪后显示内容
Component({
  options: { addGlobalClass: true, virtualHost: true },
  properties: { load: String, err: String },
  methods: {
    retry() { this.triggerEvent('retry') },
    server() { wx.navigateTo({ url: '/pages/settings/index' }) }
  }
})
