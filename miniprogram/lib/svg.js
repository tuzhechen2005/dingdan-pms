// SVG → data URI，供 image 组件使用（仅 ASCII）
const T = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
module.exports = function (svg) {
  let out = ''
  for (let i = 0; i < svg.length; i += 3) {
    const a = svg.charCodeAt(i), b = svg.charCodeAt(i + 1), c = svg.charCodeAt(i + 2)
    const n = (a << 16) | ((b || 0) << 8) | (c || 0)
    out += T[n >> 18] + T[(n >> 12) & 63] + (i + 1 < svg.length ? T[(n >> 6) & 63] : '=') + (i + 2 < svg.length ? T[n & 63] : '=')
  }
  return 'data:image/svg+xml;base64,' + out
}
