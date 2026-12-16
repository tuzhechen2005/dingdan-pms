module.exports = {
  // demo：本机演示身份；wechat：关闭演示身份，用 wx.login 换取服务端签发的 token（见 docs/wechat.md）
  MODE: 'demo',
  BASE: 'http://127.0.0.1:3789',
  // 仅 demo 模式使用。new 为尚未入会的住客
  TOKENS: { staff: 'demo-staff', guest: 'demo-guest', new: 'demo-new' },
  TIMEOUT: 12000
}
