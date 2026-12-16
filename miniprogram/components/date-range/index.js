// 住宿日历：open({start,end,min,single,title,done(start,end)})
const { addDays, nights, dow, md, week } = require('../../lib/fmt')
Component({
  options: { addGlobalClass: true },
  data: { on: false, up: false, months: [], start: '', end: '', title: '', tip: '', into: '' },
  methods: {
    open(o) {
      this.o = o
      this.setData({ on: true, title: o.title || '选择日期', start: o.start || '', end: o.single ? '' : o.end || '' })
      this.paint()
      setTimeout(() => this.setData({ up: true, into: 'm' + (o.start || o.min).slice(0, 7) }), 30)
    },
    close() {
      this.setData({ up: false })
      setTimeout(() => this.setData({ on: false, into: '' }), 220)
    },
    paint() {
      const { start, end } = this.data
      const min = this.o.min
      const months = []
      let y = Number(min.slice(0, 4)), m = Number(min.slice(5, 7))
      for (let k = 0; k < (this.o.months || 6); k++) {
        const ym = y + '-' + String(m).padStart(2, '0')
        const days = []
        for (let d = ym + '-01'; d.slice(0, 7) === ym; d = addDays(d, 1)) {
          days.push({
            d, n: Number(d.slice(8)), off: d < min,
            c: d === start ? 'a' + (end ? ' l' : '') : d === end ? 'a r' : end && d > start && d < end ? 'mid' : '',
            t: d === start && !this.o.single ? '入住' : d === end ? '离店' : d === min ? '今天' : ''
          })
        }
        months.push({ id: 'm' + ym, name: y + '年' + m + '月', pad: dow(ym + '-01'), days })
        if (++m > 12) { m = 1; y++ }
      }
      this.setData({
        months,
        tip: this.o.single ? (start ? md(start) + ' ' + week(start) : '') : end ? md(start) + ' 至 ' + md(end) + '，' + nights(start, end) + ' 晚' : start ? '请选离店日期' : '请选入住日期'
      })
    },
    pick(e) {
      const d = e.currentTarget.dataset.d
      if (d < this.o.min) return
      const { start, end } = this.data
      if (this.o.single) this.setData({ start: d })
      else if (!start || end || d <= start) this.setData({ start: d, end: '' })
      else if (nights(start, d) > 90) return wx.showToast({ title: '单次最多订 90 晚', icon: 'none' })
      else this.setData({ end: d })
      this.paint()
    },
    ok() {
      const { start, end } = this.data
      if (!start || (!this.o.single && !end)) return
      this.close()
      this.o.done(start, end)
    },
    noop() {}
  }
})
