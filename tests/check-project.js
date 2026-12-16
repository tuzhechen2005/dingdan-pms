'use strict'
// Validate the public mini program routing and API contract, without generating UI files.
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const assert=require('node:assert/strict')
const {actions}=require('../backend/actions')
const project=require('../project.config.json')
assert.equal(project.compileType,'miniprogram')
assert.equal(project.miniprogramRoot,'miniprogram/')
const root=path.resolve(project.miniprogramRoot)
const app=require('../miniprogram/app.json')
const manifest=new Set(app.pages)
assert.equal(manifest.size,app.pages.length)
const errors=[], sources=[]
// WeChat drops the sibling relationship when the else branch also iterates.
function invalidBranch(wxml){
  const tags=wxml.replace(/<!--[\s\S]*?-->/g,'').match(/<[\w-]+(?:[^>"']|"[^"]*"|'[^']*')*>/g)||[]
  return tags.some(tag=>{
    const attrs=tag.replace(/"[^"]*"|'[^']*'/g,'')
    return /\swx:for\s*=/.test(attrs)&&/\swx:el(?:se|if)(?=[\s=/>])/.test(attrs)
  })
}
assert(invalidBranch('<view wx:else wx:for="{{xs}}"/>'))
assert(invalidBranch('<view wx:for="{{xs}}" wx:elif="{{size > 1}}"/>'))
assert(!invalidBranch('<block wx:else><view wx:for="{{xs}}"/></block>'))
for(const route of manifest) {
  for(const ext of ['.js','.wxml']) {
    const target=path.join(root,route+ext)
    if(!fs.existsSync(target)||!fs.statSync(target).size) errors.push(route+ext)
  }
}
for(const config of project.condition?.miniprogram?.list||[]) {
  if(!manifest.has(config.pathName)) errors.push('未注册启动路径 '+config.pathName)
}
for(const f of fs.readdirSync(root,{recursive:true})) {
  const full=path.join(root,f)
  if(!fs.statSync(full).isFile()) continue
  if(!/\.(js|json|wxml|wxss)$/.test(f)) continue
  const text=fs.readFileSync(full,'utf8')
  sources.push(text)
  if(f.endsWith('.wxml') && invalidBranch(text)) errors.push(f+' 请把 wx:for 移到 wx:else 或 wx:elif 的子节点')
  if(f.endsWith('.json')) {
    const obj=JSON.parse(text)
    for(const ref of Object.values(obj.usingComponents||{})){
      const component=ref.startsWith('/')?path.join(root,ref):path.join(path.dirname(full),ref)
      for(const ext of ['.js','.json','.wxml']) if(!fs.existsSync(component+ext)) errors.push(f+' 缺组件 '+ref+ext)
    }
  }
  if(!f.endsWith('.js'))continue
  new vm.Script(text,{filename:f})
  for(const m of text.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)){
    try {require.resolve(path.resolve(path.dirname(full),m[1]))} catch {errors.push(f+' 缺模块 '+m[1])}
  }
  for(const match of text.matchAll(/\.act\(['"]([\w.]+)['"]/g)){
    if(!Object.hasOwn(actions,match[1])) errors.push(f+' 未知接口 '+match[1])
  }
}
const missing=Object.keys(actions).filter(k=>!sources.some(src=>src.includes("'"+k+"'")||src.includes('"'+k+'"')))
if(missing.length)console.log('需人工复核的非字面量入口',missing)
assert.deepEqual(errors,[])
console.log('小程序清单与组件引用已通过，共 '+manifest.size+' 个页面，后端 '+Object.keys(actions).length+' 个业务动作')
