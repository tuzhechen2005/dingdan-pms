const draw = require('../../lib/still')
Component({
  options: { virtualHost: true },
  properties: { name: String, kind: String, size: { type: Number, value: 112 }, plain: Boolean },
  data: { src: '' },
  observers: { 'name,kind'(n, k) { this.setData({ src: draw(n, k) }) } }
})
