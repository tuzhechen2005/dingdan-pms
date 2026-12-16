const draw = require('../../lib/landscape')
const { hour } = require('../../lib/fmt')
Component({
  options: { virtualHost: true },
  properties: {
    kind: { type: String, value: 'stream' },
    light: { type: String, value: '' },
    w: { type: Number, value: 750 },
    h: { type: Number, value: 480 }
  },
  data: { src: '' },
  observers: {
    'kind,light,w,h'(kind, light, w, h) {
      this.setData({ src: draw(kind, light || draw.lightNow(hour()), w, h) })
    }
  }
})
