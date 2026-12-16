/* 统一底部面板：open({title, sub, message, items | fields, values, ok, danger, submit, done, after})
   field: {k,label,type,options,opt,ph,unit,min,max,hint,show(v)}
   type: text int number tel date time chips multi pick step switch area */
Component({
  options: { addGlobalClass: true },
  data: { on: false, up: false, o: {}, v: {}, fs: [], err: '', busy: false, note: '' },
  methods: {
    open(o) {
      this.o = o
      const v = {}
      ;(o.fields || []).forEach(f => {
        const d = f.type === 'multi' ? [] : f.type === 'switch' ? false : f.type === 'step' ? (f.min || 0) : ''
        v[f.k] = o.values && o.values[f.k] !== undefined && o.values[f.k] !== null ? o.values[f.k] : d
      })
      this.v = v
      this.setData({
        on: true, err: '', busy: false,
        o: {
          title: o.title, sub: o.sub || '', message: o.message || '', ok: o.ok || (o.items ? '' : '确定'), danger: !!o.danger,
          items: (o.items || []).filter(Boolean).map(i => ({ label: i.label, desc: i.desc || '', danger: !!i.danger, off: !!i.off, on: !!i.on }))
        }
      })
      this.paint()
      setTimeout(() => this.setData({ up: true }), 30)
    },
    close() {
      if (this.data.busy) return
      this.setData({ up: false })
      setTimeout(() => this.setData({ on: false }), 220)
    },
    paint() {
      const v = this.v
      const fs = (this.o.fields || []).filter(f => !f.show || f.show(v)).map(f => {
        const opts = (typeof f.options === 'function' ? f.options(v) : f.options || []).map(x => typeof x === 'object' ? x : { value: x, label: String(x) })
        const val = v[f.k]
        const i = opts.findIndex(x => x.value === val)
        return {
          k: f.k, label: f.label, type: f.type || 'text', ph: f.ph || (f.opt ? '选填' : f.type === 'pick' || f.type === 'date' || f.type === 'time' ? '请选择' : '请填写'),
          unit: f.unit || '', hint: f.hint || '', min: f.min, max: f.max, val,
          opts: opts.map(x => ({ value: x.value, label: x.label, on: f.type === 'multi' ? val.includes(x.value) : x.value === val })),
          i, text: i >= 0 ? opts[i].label : ''
        }
      })
      this.setData({ fs, v, note: this.o.summary ? this.o.summary(v) || '' : '' })
    },
    put(k, val) {
      this.v = Object.assign({}, this.v, { [k]: val })
      if (this.o.change) Object.assign(this.v, this.o.change(k, this.v) || {})
      this.setData({ err: '' })
      this.paint()
    },
    onInput(e) {
      // 输入时只记值，不回写，避免光标跳动
      const k = e.currentTarget.dataset.k
      this.v = Object.assign({}, this.v, { [k]: e.detail.value })
      const d = { err: '' }
      if (this.o.summary) d.note = this.o.summary(this.v) || ''
      this.setData(d)
    },
    onPick(e) {
      const f = this.data.fs[e.currentTarget.dataset.i]
      const x = f.opts[e.detail.value]
      if (x) this.put(f.k, x.value)
    },
    onDate(e) { this.put(e.currentTarget.dataset.k, e.detail.value) },
    onSwitch(e) { this.put(e.currentTarget.dataset.k, e.detail.value) },
    onChip(e) {
      const { i, j } = e.currentTarget.dataset
      const f = this.data.fs[i], x = f.opts[j].value
      if (f.type === 'multi') {
        const cur = this.v[f.k]
        this.put(f.k, cur.includes(x) ? cur.filter(y => y !== x) : cur.concat(x))
      } else this.put(f.k, x === this.v[f.k] ? '' : x)
    },
    onStep(e) {
      const { i, d } = e.currentTarget.dataset
      const f = this.data.fs[i]
      const n = Number(this.v[f.k] || 0) + Number(d)
      if (n < (f.min || 0) || (f.max !== undefined && n > f.max)) return
      this.put(f.k, n)
    },
    pickItem(e) {
      const it = (this.o.items || []).filter(Boolean)[e.currentTarget.dataset.i]
      if (it.off) return it.why && wx.showToast({ title: it.why, icon: 'none' })
      this.close()
      setTimeout(() => it.run && it.run(), 240)
    },
    submit() {
      if (this.data.busy) return
      const o = this.o, out = {}
      for (const f of (o.fields || [])) {
        if (f.show && !f.show(this.v)) continue
        let x = this.v[f.k]
        if (typeof x === 'string') x = x.trim()
        const blank = x === '' || (Array.isArray(x) && !x.length)
        if (blank) {
          if (!f.opt) return this.setData({ err: (f.type && !/text|number|int|tel|area/.test(f.type) ? '请选择' : '请填写') + f.label })
          if (f.keep) out[f.k] = x // 允许提交清空
          continue
        }
        if (f.type === 'number' || f.type === 'int') {
          const n = Number(x)
          if (!isFinite(n) || (f.type === 'int' && !Number.isInteger(n))) return this.setData({ err: f.label + '请填写' + (f.type === 'int' ? '整数' : '数字') })
          if (f.min !== undefined && n < f.min) return this.setData({ err: f.label + '不能小于 ' + f.min })
          if (f.max !== undefined && n > f.max) return this.setData({ err: f.label + '不能大于 ' + f.max })
          x = n
        }
        out[f.k] = x
      }
      let p
      try { p = o.submit ? o.submit(out) : null } catch (e) { return this.setData({ err: e.message }) }
      this.setData({ busy: true, err: '' })
      Promise.resolve(p).then(r => {
        this.setData({ busy: false })
        if (r === false) return
        this.close()
        if (o.done) wx.showToast({ title: o.done, icon: 'none' })
        if (o.after) setTimeout(() => o.after(r), 240)
      }, e => this.setData({ busy: false, err: e.message }))
    },
    noop() {}
  }
})
