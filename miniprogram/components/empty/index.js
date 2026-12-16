Component({
  options: { addGlobalClass: true },
  properties: { title: String, desc: String, action: String },
  methods: { tap() { this.triggerEvent('action') } }
})
