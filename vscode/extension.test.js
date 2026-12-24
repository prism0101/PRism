const test = require('node:test')
const assert = require('node:assert/strict')
const {trace, explain} = require('./extension')
function mock(picks) {
  const uri = {scheme:'file',path:'src/lib.rs'}
  const node = line => ({name:'handler',uri,selectionRange:{start:{line}}})
  const v = {
    Range:class {constructor(start){this.start=start}},
    workspace:{isTrusted:true,getWorkspaceFolder:u=>u.outside?undefined:{uri},asRelativePath:u=>u.path},
    window:{
      activeTextEditor:{document:{uri},selection:{active:{line:50}}},
      showQuickPick:async options=>{
        const choice=picks.shift()
        return typeof choice==='string'?options.find(o=>o.dir===choice):options[choice]
      },
      showTextDocument:async (_,opts)=>v.visits.push(opts.selection.start.line),
      showInformationMessage:async (_,opts)=>{if(opts?.modal)return v.confirm},
      showWarningMessage:async msg=>v.warning=msg
    },
    commands:{executeCommand:async name=>{
      if(name==='vscode.prepareCallHierarchy') return [node(50)]
      if(name==='vscode.provideIncomingCalls')return [{from:node(10),fromRanges:[{start:{line:14}}]}]
      if(name==='vscode.provideOutgoingCalls')return [{to:node(90),fromRanges:[{start:{line:55}},{start:{line:57}}]}]
      if(name==='vscode.executeDefinitionProvider')return [{targetUri:{...uri,outside:true},targetRange:{start:{line:6}}},{uri,range:{start:{line:7}}}]
      throw Error(name)
    }},
    env:{clipboard:{writeText:async text=>v.text=text}},visits:[],confirm:'Copy'
  }
  return v
}
test('trace caller, return to selection, choose second outbound call site',async()=>{
  const v=mock(['in',0,6,'out',1,'copy'])
  await trace(v)
  assert.deepEqual(v.visits,[10,50,90])
  assert.deepEqual(v.text.match(/lib.rs:\d+/g),[11,15,51,58,91].map(n=>'lib.rs:'+n))
  assert.match(v.text,/ask for a redacted diff/)
  assert.ok(!v.text.includes('\n'))
})
test('a caller list with only tests says so and can search by name',async()=>{
  const v=mock(['in',1])
  const seen=[],pick=v.window.showQuickPick,run=v.commands.executeCommand
  let query
  v.window.showQuickPick=(options,how)=>{seen.push(how.placeHolder);return pick(options)}
  v.workspace.openTextDocument=async()=>({getWordRangeAtPosition:()=>({}),getText:()=>'get_key'})
  v.commands.executeCommand=async(name,arg)=>{
    if(name==='workbench.action.findInFiles'){query=arg.query;return}
    const found=await run(name)
    if(name==='vscode.provideIncomingCalls')found[0].from.name='test_get_key'
    return found
  }
  await trace(v)
  assert.match(seen[1],/^Only tests are listed/)
  assert.equal(query,'get_key')
  const other=mock(['in',0]),notes=[],choose=other.window.showQuickPick
  other.window.showQuickPick=(options,how)=>{notes.push(how.placeHolder);return choose(options)}
  await trace(other)
  assert.match(notes[1],/^Callers can be missing/)
})
test('definition stays in folder and cancelling preview leaves clipboard alone',async()=>{
  const v=mock(['def',0,'copy'])
  v.confirm=undefined
  await trace(v)
  assert.deepEqual(v.visits,[7])
  assert.equal(v.text,undefined)
})
test('no provider and failed provider leave navigation intact',async()=>{
  const v=mock(['in','out'])
  let runs=0
  v.commands.executeCommand=async()=>{if(++runs===1)return [];throw Error('failure')}
  await trace(v)
  assert.match(v.warning,/provider failed/)
  assert.deepEqual(v.visits,[])
})
test('untrusted workspaces and unsafe filenames cannot populate the clipboard',async()=>{
  for(const trusted of [true,false]){
    const v=mock(['copy'])
    v.workspace.isTrusted=trusted
    v.window.activeTextEditor.document.uri.path='a\nb'
    await trace(v)
    assert.equal(v.text,undefined)
  }
})
function reviewer(place, typed) {
  const v = {sent:[], opened:[], asked:0,
    workspace:{isTrusted:true, workspaceFolders:[{uri:'repo'}]},
    window:{
      showInputBox:async how=>{v.asked++;v.check=how.validateInput;return typed},
      showQuickPick:async options=>{v.first=options[0].label;return options.find(o=>o.label===place)},
      createTerminal:o=>({show(){},sendText:t=>v.sent.push([o.cwd,t])}),
      showInformationMessage:async m=>{v.said=m}
    },
    commands:{executeCommand:async(name,arg)=>{if(v.broken)throw Error();v.opened.push(arg.query)}},
    env:{clipboard:{writeText:async t=>{v.text=t}}}}
  return v
}
test('explains a listed pull request without asking, in the chosen terminal tool',async()=>{
  const v=reviewer('Codex'),saved=new Map(),memory={get:k=>saved.get(k),update:async(k,x)=>saved.set(k,x)}
  await explain(v,{pullRequestModel:{number:7,html_url:'https://github.com/o/r/pull/7'}},memory,'/x/SKILL.md')
  assert.equal(v.asked,0)
  assert.deepEqual(v.sent,[['repo','codex "Use the understand-pr skill to explain https://github.com/o/r/pull/7. If it is not installed, follow /x/SKILL.md"']])
  await explain(v,{number:8},memory,'/a$b/SKILL.md')
  assert.equal(v.first,'Codex')
  assert.equal(v.sent[1][1],'codex "Use the understand-pr skill to explain PR 8."')
})
test('opens chat, and copies the prompt when chat cannot be opened',async()=>{
  const v=reviewer('Chat in VS Code',' 128 ')
  await explain(v)
  assert.deepEqual(v.opened,['/understand-pr 128'])
  v.broken=true
  await explain(v)
  assert.equal(v.text,'Use the understand-pr skill to explain PR 128.')
})
test('text that a shell could act on never reaches the terminal',async()=>{
  for(const bad of ['1"; rm x','$(x)','`x`','%PATH%','a!b','a\nb','-x',"it's",'a&b','a|b','a\\b']){
    const v=reviewer('Codex',undefined)
    await explain(v,{html_url:bad})
    assert.equal(v.asked,1);assert.ok(v.check(bad));assert.deepEqual(v.sent,[])
  }
  const v=reviewer('Codex','1');v.workspace.isTrusted=false
  await explain(v)
  assert.deepEqual([v.sent,v.asked],[[],0])
})
