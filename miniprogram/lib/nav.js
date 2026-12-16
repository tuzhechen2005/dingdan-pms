// 自定义顶栏与胶囊对齐所需的尺寸（px）
module.exports = function () {
  try {
    const w = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
    const m = wx.getMenuButtonBoundingClientRect()
    if (m && m.height) return { top: m.top, h: m.height, r: w.windowWidth - m.left + 8 }
    return { top: (w.statusBarHeight || 20) + 4, h: 32, r: 100 }
  } catch (e) {
    return { top: 48, h: 32, r: 100 }
  }
}
