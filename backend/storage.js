'use strict'
const {DatabaseSync} = require('node:sqlite')
const {assert} = require('./common')

// A single small property fits in one snapshot. SQLite serializes all writers,
// including other processes, before any availability or balance check.
function openStore(path, seed) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS property(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, hash TEXT NOT NULL, result TEXT NOT NULL);`)
  const get = db.prepare('SELECT data FROM property WHERE id=1')
  const read = () => JSON.parse(get.get().data)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result=fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  transaction(()=>{
    if(!get.get()) db.prepare('INSERT INTO property VALUES (1,?)').run(JSON.stringify(seed()))
  })
  function write({key,hash,revision}, apply) {
    return transaction(()=>{
      const state=read()
      const old=key && db.prepare('SELECT hash,result FROM requests WHERE key=?').get(key)
      if(old) {
        assert(old.hash===hash,'幂等键已用于其他请求',409)
        return {state,result:JSON.parse(old.result),replayed:true}
      }
      assert(revision===undefined || revision===state.revision,'数据已变化，请刷新后重试',409)
      const result=apply(state) ?? null
      state.revision++
      db.prepare('UPDATE property SET data=? WHERE id=1').run(JSON.stringify(state))
      if(key) db.prepare('INSERT INTO requests VALUES(?,?,?)').run(key,hash,JSON.stringify(result))
      return {state,result,replayed:false}
    })
  }
  return {read,write,close:()=>db.close()}
}
module.exports={openStore}
