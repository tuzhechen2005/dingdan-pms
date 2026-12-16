Component({
  options: { addGlobalClass: true },
  properties: { items: Array, value: { type: null, value: '' }, inverse: Boolean },
  methods: {
    pick(e) { this.triggerEvent('change', { value: e.currentTarget.dataset.v }) }
  }
})
