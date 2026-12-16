const store = require('./lib/store')

App({
  onLaunch() {
    store.init()
  }
})
