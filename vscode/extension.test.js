const test = require('node:test')
const assert = require('node:assert/strict')
const {links,read,steps,stepsIn,move,endWalk,trace, explain, page, linkTo} = require('./extension')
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
  const v=mock(['in','def'])
  v.commands.executeCommand=async name=>{if(name==='vscode.executeDefinitionProvider')throw Error('failure');return []}
  await trace(v)
  assert.match(v.warning,/provider failed/)
  assert.deepEqual(v.visits,[])
})
test('inside a body, the innermost function around the cursor is traced',async()=>{
  const v=mock(['in',0,'copy']),run=v.commands.executeCommand
  const span=(a,b)=>({start:{line:a,character:0},end:{line:b,character:1}})
  const symbol=(kind,a,b,children=[])=>({kind,range:span(a,b),selectionRange:{start:{line:a,character:5}},children})
  v.commands.executeCommand=async(name,uri,pos)=>{
    if(name==='vscode.executeDocumentSymbolProvider')return [symbol(4,0,99,[symbol(5,40,60,[symbol(12,50,50)]),symbol(5,61,70)])]
    if(name==='vscode.prepareCallHierarchy'&&pos.line===50)throw Error('identifier not found')
    if(name==='vscode.prepareCallHierarchy')assert.equal(pos.line,40)
    return run(name,uri,pos)
  }
  await trace(v)
  assert.deepEqual(v.text.match(/lib.rs:\d+/g),[11,15,41].map(n=>'lib.rs:'+n))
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
  const v = {sent:[], opened:[], asked:0, picks:0, ThemeIcon:class{}, ProgressLocation:{Window:10},
    workspace:{isTrusted:true, workspaceFolders:[{uri:'repo'}]},
    window:{
      createInputBox:()=>{
        const on={},box={dispose(){},hide(){on.hide()},show(){
          v.asked++;v.filled=box.value;v.check=text=>{box.value=text;on.change(text);return box.validationMessage}
          if(v.gear){v.gear=false;return on.gear()}
          if(typed===undefined)return on.hide()
          box.value=typed;on.accept()
        }}
        for(const [name,key] of [['onDidChangeValue','change'],['onDidAccept','accept'],['onDidTriggerButton','gear'],['onDidHide','hide']])box[name]=f=>{on[key]=f}
        return v.box=box
      },
      showWarningMessage:async m=>{v.warned=m}, withProgress:(_,work)=>work(),
      showQuickPick:async options=>{v.picks++;return options.find(o=>o.label===place)},
      createTerminal:o=>({show(){},sendText:t=>v.sent.push([o.cwd,t])}),
      showInformationMessage:async m=>{v.said=m}
    },
    commands:{executeCommand:async(name,arg)=>{if(v.broken)throw Error();v.opened.push(arg.query)}},
    Uri:{parse:u=>u}, extensions:{getExtension:id=>id==='vscode.git'?{exports:{getAPI:()=>({getRepository:()=>({state:v.git})})}}:v.claude&&id==='anthropic.claude-code'?{}:undefined},
    env:{uriScheme:'vscode',openExternal:async u=>{v.url=u;return !v.broken},clipboard:{writeText:async t=>{v.text=t}}}}
  return v
}
test('explains a listed pull request without asking, in the chosen terminal tool',async()=>{
  const v=reviewer('Codex'),saved=new Map(),memory={get:k=>saved.get(k),update:async(k,x)=>saved.set(k,x)}
  await explain(v,{pullRequestModel:{number:7,html_url:'https://github.com/o/r/pull/7'}},memory,'/x/SKILL.md')
  assert.equal(v.asked,0)
  assert.deepEqual(v.sent,[['repo','codex "Use the understand-pr skill to explain https://github.com/o/r/pull/7. If it is not installed, follow /x/SKILL.md"']])
  await explain(v,{number:8},memory,'/a$b/SKILL.md')
  assert.equal(v.picks,1) // the tool is asked for once
  assert.equal(v.sent[1][1],'codex "Use the understand-pr skill to explain PR 8."')
})
test('opens chat, and copies the prompt when chat cannot be opened',async()=>{
  const v=reviewer('Copilot chat',' 128 ')
  await explain(v)
  assert.deepEqual(v.opened,['/understand-pr 128. The answer is shown in a chat panel.'])
  v.broken=true
  await explain(v)
  assert.equal(v.text,'Use the understand-pr skill to explain PR 128.')
})
test('in Cursor, its own chat is offered and told where the skill is',async()=>{
  const v=reviewer('Cursor chat','128');v.env.uriScheme='cursor'
  await explain(v,undefined,undefined,'/x/SKILL.md')
  assert.deepEqual(v.opened,['Use the understand-pr skill to explain PR 128. The answer is shown in a chat panel. If it is not installed, follow /x/SKILL.md'])
  const other=reviewer('Cursor chat','128')
  await explain(other)
  assert.deepEqual(other.opened,[]) // VS Code does not list it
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
test('Claude Code loads the skill for the session, on Windows and Unix paths',async()=>{
  for(const root of ['c:\\Users\\me\\.vscode\\extensions\\prism0101.prism-pr-0.3.1','/home/me/ext']){
    const v=reviewer('Claude Code in the terminal','21'),slash=root.includes('\\')?'\\':'/'
    await explain(v,undefined,undefined,[root,'skills','understand-pr','SKILL.md'].join(slash))
    assert.equal(v.sent[0][1],'claude --plugin-dir "'+root+'" "/prism:understand-pr PR 21"')
  }
  const v=reviewer('Claude Code in the terminal','21')
  await explain(v,undefined,undefined,'/a$b/skills/understand-pr/SKILL.md')
  assert.equal(v.sent[0][1],'claude "Use the understand-pr skill to explain PR 21."')
})
test('the Claude panel is offered only when installed, and gets the request',async()=>{
  const v=reviewer('Claude Code panel','feat/a b')
  await assert.rejects(async()=>{await explain(v);assert.ok(v.url)})
  v.claude=true
  await explain(v,undefined,undefined,'c:\\x\\SKILL.md')
  const url=new URL(v.url)
  assert.equal(url.protocol+url.host+url.pathname,'vscode:anthropic.claude-code/open')
  assert.equal(url.searchParams.get('prompt'),'Use the understand-pr skill to explain feat/a b. The answer is shown in a chat panel. If it is not installed, follow c:\\x\\SKILL.md')
  assert.equal(v.text,undefined)
  v.broken=true
  await explain(v)
  assert.match(v.text,/explain feat\/a b/)
})
test('copying gives any chat the full instructions, without the metadata',async()=>{
  const v=reviewer('Copy the prompt','21')
  await explain(v,undefined,undefined,require('node:path').join(__dirname,'../plugins/prism/skills/understand-pr/SKILL.md'))
  assert.match(v.text,/^Explain PR 21 by following these instructions\.\n\n# Understand a pull request\n/)
  assert.match(v.text,/Before you approve/)
  assert.doesNotMatch(v.text,/allowed-tools/)
})
test('starts from the current branch, and the gear changes the tool',async()=>{
  const v=reviewer('Codex','9'),saved=new Map([['tool','Gemini CLI']]),memory={get:k=>saved.get(k),update:async(k,x)=>saved.set(k,x)}
  v.git={HEAD:{name:'fix/retry'}}
  await explain(v,undefined,memory)
  assert.equal(v.filled,'fix/retry')
  assert.deepEqual([v.picks,v.sent[0][1]],[0,'gemini -i "Use the understand-pr skill to explain PR 9."'])
  v.git={HEAD:{name:'main'}};v.gear=true
  await explain(v,undefined,memory)
  assert.equal(v.filled,'')
  assert.deepEqual([v.picks,saved.get('tool'),v.sent[1][1]],[1,'Codex','codex "Use the understand-pr skill to explain PR 9."'])
})
test('finds the link of a numbered change from the remotes',()=>{
  const at=(fetchUrl,name='origin')=>[{name,fetchUrl}]
  assert.equal(linkTo('7',at('git@github.com:o/r.git')),'https://github.com/o/r/pull/7')
  assert.equal(linkTo('7',at('https://gitlab.com/g/s/r.git')),'https://gitlab.com/g/s/r/-/merge_requests/7')
  assert.equal(linkTo('7',[...at('https://github.com/me/r'),...at('https://github.com/o/r','upstream')]),'https://github.com/o/r/pull/7')
  assert.equal(linkTo('https://github.com/o/r/pull/3'),'https://github.com/o/r/pull/3')
  for(const none of [linkTo('7',at('https://git.corp.example/o/r')),linkTo('POST /pay',at('https://github.com/o/r')),linkTo('7')])assert.equal(none,'')
})
// A stand-in for the page: up says whether it runs, and body what it serves.
function server(state) {
  return async (url,how)=>{
    if(!state.up)throw Error('refused')
    if(!how.method)return {text:async()=>state.body||'const LOCAL=true;'}
    const ask=JSON.parse(how.body);state.asked.push(ask)
    return {json:async()=>ask.do==='list'?{reviews:state.reviews||[]}:{id:'NEW1'}}
  }
}
const pull={number:7,html_url:'https://github.com/o/r/pull/7'}
test('starts the page once and opens the change on it',async()=>{
  const v=reviewer(),state={asked:[]}
  v.window.createTerminal=()=>({show(){},sendText:t=>{v.sent.push(t);state.up=true}})
  const how={get:server(state),has:p=>p==='docker',wait:1}
  await page(v,pull,how)
  assert.deepEqual(v.sent,['docker run --rm -p 127.0.0.1:8080:8080 prism0101/prism'])
  assert.deepEqual(state.asked.at(-1),{do:'submit',url:pull.html_url})
  assert.equal(v.url,'http://localhost:8080/#pr/NEW1')
  state.reviews=[{id:'OLD1',url:pull.html_url,state:'done',created:Date.now()}]
  await page(v,pull,how)
  assert.equal(v.sent.length,1)
  assert.equal(v.url,'http://localhost:8080/#pr/OLD1')
})
test('the page explains a missing program, a busy port and a failed start',async()=>{
  let v=reviewer()
  await page(v,pull,{get:server({}),has:()=>false})
  assert.match(v.said,/needs Docker/);assert.equal(v.url,undefined)
  v=reviewer()
  await page(v,pull,{get:server({up:true,body:'<h1>Other</h1>',asked:[]}),has:()=>true})
  assert.match(v.warned,/port 8080/);assert.deepEqual([v.sent,v.url],[[],undefined])
  v=reviewer();v.window.createTerminal=()=>({show(){},sendText(){},exitStatus:{code:1}})
  await page(v,pull,{get:server({}),has:()=>true,wait:1})
  assert.match(v.warned,/did not start/);assert.equal(v.url,undefined)
  v=reviewer();v.workspace.isTrusted=false
  await page(v,pull,{get:()=>assert.fail('contacted')})
})
test('on Windows without Docker, it can use Docker inside WSL when asked to',async()=>{
  for(const [windows,choice,sent] of [[true,'Use Docker in WSL',['wsl docker run --rm -p 127.0.0.1:8080:8080 prism0101/prism']],[true,undefined,[]],[false,undefined,[]]]){
    const v=reviewer(),state={asked:[]};let offered
    v.window.showInformationMessage=async(_,...buttons)=>{offered=buttons;return choice}
    v.window.createTerminal=()=>({show(){},sendText:t=>{v.sent.push(t);state.up=true}})
    await page(v,pull,{get:server(state),has:p=>p==='wsl',wait:1,windows})
    assert.deepEqual(offered,windows?['Use Docker in WSL','How to install']:['How to install'])
    assert.deepEqual(v.sent,sent)
    assert.equal(v.url,choice?'http://localhost:8080/#pr/NEW1':undefined)
  }
})
// A repository whose pull request head is not checked out. files: what that commit holds.
function clone(files,{checkedOut='b'.repeat(40),fetched=''}={}) {
  const fs=require('node:fs'),path=require('node:path'),root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'prism-'))
  fs.mkdirSync(root+'/.git');fs.writeFileSync(root+'/.git/FETCH_HEAD',fetched)
  const uri=p=>({path:p,fsPath:p}),v={shown:[],status:'',commits:{},Uri:{joinPath:(u,p)=>uri(u.path+'/'+p)},RelativePattern:class{constructor(r,p){this.p=p}},QuickPickItemKind:{Separator:-1},ThemeIcon:class{},StatusBarAlignment:{Left:1},context:{}}
  v.commands={executeCommand:async(_,key,value)=>{v.context[key]=value}}
  const repo={rootUri:uri(root),state:{HEAD:{commit:checkedOut}},getCommit:async id=>{const hash=v.commits[id];if(!hash)throw Error();return {hash}},
    getObjectDetails:async(ref,p)=>{if(!files.includes(p))throw Error();return {}}}
  v.extensions={getExtension:()=>({exports:{getAPI:()=>({getRepository:()=>repo,toGitUri:(u,ref)=>({...u,ref})})}})}
  v.workspace={isTrusted:true,workspaceFolders:[{uri:uri(root)}],
    findFiles:async({p})=>files.concat('other/a.js').filter(f=>('/'+f).endsWith(p.slice(2))).map(f=>uri(root+'/'+f)),
    openTextDocument:async u=>({u,lineCount:50,lineAt:n=>({range:n+1})})}
  v.window={setStatusBarMessage:m=>{v.status=m},createStatusBarItem:()=>v.bar={show(){},dispose(){this.gone=true}},showQuickPick:async options=>{v.offered=options;return options[0]},showInformationMessage:async m=>{v.said=m},
    showTextDocument:async(d,o)=>v.shown.push([d.u.path.slice(root.length+1),o.selection,d.u.ref,o.preserveFocus])}
  return v
}
const HEAD='a'.repeat(40)
async function explainIn(v,number) {
  const terminal={show(){},sendText(){}}
  v.window.createTerminal=()=>terminal
  await explain(v,{number},{get:()=>'Codex',update:async()=>{}})
  return line=>links(v).provideTerminalLinks({line,terminal})
}
test('a cited line in the terminal opens at the fetched pull request commit',async()=>{
  const v=clone(['src/a.js','lib/a.js','src/b.js'],{fetched:HEAD+"\t\t'refs/pull/7/head' of https://github.com/o/r\n"})
  const find=await explainIn(v,7)
  const [link,...rest]=await find('2 ● save   src/b.js:12  writes')
  assert.equal(rest.length,0)
  assert.deepEqual([link.startIndex,link.length],[11,11])
  await links(v).handleTerminalLink(link)
  assert.deepEqual(v.shown,[['src/b.js',12,HEAD,false]])
  await links(v).handleTerminalLink((await find('b.js:999'))[0]) // shortened path, and a line past the end
  assert.deepEqual(v.shown[1],['src/b.js',50,HEAD,false])
  await links(v).handleTerminalLink((await find('a.js:3'))[0])
  assert.deepEqual(v.offered,['src/a.js','lib/a.js'])
  await links(v).handleTerminalLink((await find('gone.js:3'))[0])
  assert.match(v.status,/gone\.js was not found in aaaaaaa/);assert.equal(v.shown.length,3)
  for(const text of ['http://localhost:8080','https://x.dev/a.js:4','../../etc/passwd.txt:1','a/../../b.js:1','at 10:30'])assert.deepEqual(await find(text),[],text)
  assert.deepEqual(links(v).provideTerminalLinks&&await links(v).provideTerminalLinks({line:'src/b.js:12',terminal:{}}),[])
})
test('without the commit it opens the checked-out file and says so, and a checked-out head stays editable',async()=>{
  let v=clone(['src/b.js'],{fetched:HEAD+"\t\t'refs/pull/70/head' of https://github.com/o/r\n"}),find=await explainIn(v,7)
  await links(v).handleTerminalLink((await find('src/b.js:2'))[0])
  assert.deepEqual(v.shown,[['src/b.js',2,undefined,false]]);assert.match(v.status,/checked-out copy/)
  v=clone(['src/b.js'],{checkedOut:HEAD,fetched:HEAD+"\t\t'refs/merge-requests/8/head' of https://gitlab.com/o/r\n"});find=await explainIn(v,8)
  await links(v).handleTerminalLink((await find('src/b.js:2'))[0])
  assert.deepEqual([v.shown,v.status],[[['src/b.js',2,undefined,false]],''])
})
const ANSWER='In one line: saves twice.\nBefore you approve\n1. Broken (src/b.js:4).\n## The flow\n1 route  src/a.js:1\n2 save   b.js:12\n3 done   (`:14`)\nCommit: aaaaaaa'
test('steps follow the request first, and resolve shortened files and lines',()=>{
  assert.deepEqual(stepsIn(ANSWER).map(([name,list])=>[name,list.map(c=>c.path+':'+c.line)]),
    [['The flow',['src/a.js:1','src/b.js:12','src/b.js:14']],['Before you approve',['src/b.js:4']]])
  assert.deepEqual(stepsIn('nothing cited: 12'),[])
})
test('a copied explanation is walked through at the commit it names',async()=>{
  const v=clone(['src/a.js','src/b.js']),on={};let box
  v.commits.aaaaaaa=HEAD
  v.env={clipboard:{readText:async()=>ANSWER}}
  v.window.createQuickPick=()=>box={show(){},hide(){on.hide()},dispose(){box.gone=true},onDidChangeActive:f=>on.move=f,onDidAccept:f=>on.accept=f,onDidHide:f=>on.hide=f,onDidTriggerButton:f=>on.button=f}
  await steps(v)
  assert.match(box.title,/aaaaaaa/);assert.equal(box.ignoreFocusOut,true)
  assert.deepEqual(v.shown,[['src/a.js',1,HEAD,true]])
  on.move([box.items[3]]);await new Promise(setImmediate);await new Promise(setImmediate)
  assert.deepEqual(v.shown.at(-1),['src/b.js',14,HEAD,true])
  box.selectedItems=[box.items[2]];await on.accept()
  assert.deepEqual(v.shown.at(-1),['src/b.js',12,HEAD,false]);assert.ok(box.gone)
  assert.equal(v.context['prism.walking'],true);assert.match(v.bar.text,/2\/4 2 save/)
  await move(v,1);assert.deepEqual(v.shown.at(-1),['src/b.js',14,HEAD,false])
  await move(v,1);await move(v,1);assert.equal(v.shown.length,5);assert.match(v.status,/last step/)
  await move(v,-1);assert.deepEqual(v.shown.at(-1).slice(0,2),['src/b.js',14])
  v.env.clipboard.readText=async()=>'hello';await steps(v) // something else was copied: the same walk opens where it was
  assert.equal(box.activeItems[0].label,'b.js:14');assert.equal(v.said,undefined)
  on.button();assert.equal(v.context['prism.walking'],false);assert.ok(v.bar.gone)
  await steps(v);assert.match(v.said,/no steps in what you copied/)
  v.said='';await move(v,1);assert.match(v.said,/no steps/)
})
test('a slow file does not come back after moving on',async()=>{
  const v=clone(['src/a.js','src/b.js']),on={},waiting=[];let box
  v.commits.aaaaaaa=HEAD;v.env={clipboard:{readText:async()=>ANSWER}}
  v.window.createQuickPick=()=>box={show(){},hide(){on.hide()},dispose(){},onDidChangeActive:f=>on.move=f,onDidAccept(){},onDidHide:f=>on.hide=f,onDidTriggerButton(){}}
  const open=v.workspace.openTextDocument;v.workspace.openTextDocument=u=>new Promise(ok=>waiting.push(()=>ok(open(u))))
  const tick=async()=>{for(let i=0;i<4;i++)await new Promise(setImmediate)}
  steps(v);await tick();on.move([box.items[2]]);await tick()
  waiting[1]();await tick();waiting[0]();await tick()
  assert.deepEqual(v.shown.map(s=>s.slice(0,2)),[['src/b.js',12]])
  box.hide()
})

test('an answer from the Claude panel keeps its full paths and opens the head, not the merge commit',async()=>{
  const v=clone(['cmd/main.go','service/src/index.js','gemini.go']),on={},BASE='c'.repeat(40);let box
  Object.assign(v.commits,{f7d3c95:'d'.repeat(40),'61101c9':BASE,dad2720:HEAD})
  v.env={clipboard:{readText:async()=>'## The flow\n1  run   main.go:39  parse\nThen ([index.js:112](service/src/index.js#L112)). Before, it failed ([gemini.go:149 at base](gemini.go#L149)).\n## Each changed function\n**`run`** ([main.go:39](cmd/main.go#L39))\nMerged as merge commit `f7d3c95`. I compared base `61101c9` with head `dad2720`.'}}
  v.window.createQuickPick=()=>box={show(){},hide(){},onDidChangeActive(){},onDidAccept:f=>on.accept=f,onDidHide(){},onDidTriggerButton(){}}
  await steps(v)
  v.shown.length=0
  const flow=box.items.filter(i=>i.i!==undefined).slice(0,3)
  for(const item of flow){box.selectedItems=[item];await on.accept()}
  assert.deepEqual(v.shown,[['cmd/main.go',39,HEAD,false],['service/src/index.js',50,HEAD,false],['gemini.go',50,BASE,false]])
  await endWalk(v)
})
test('the reading view opens listed lines beside itself, copies listed texts, and ignores anything else',async()=>{
  const v=clone(['src/a.js','src/b.js']);let page
  v.commits.aaaaaaa=HEAD;v.commits['origin/main']='e'.repeat(40);v.ViewColumn={One:1,Two:2,Beside:-2}
  v.env={clipboard:{readText:async()=>ANSWER,writeText:async t=>{v.text=t}}}
  const open=v.window.showTextDocument;v.window.showTextDocument=(d,o)=>{v.column=o.viewColumn;return open(d,o)}
  v.window.createWebviewPanel=(id,title,column,options)=>page={options,viewColumn:2,webview:{onDidReceiveMessage:f=>page.send=f}}
  await read(v)
  assert.deepEqual(page.options.localResourceRoots,[]);assert.match(page.webview.html,/^<!DOCTYPE html>/)
  await page.send({open:0});assert.deepEqual([v.shown,v.column],[[['src/b.js',4,HEAD,false]],1])
  await page.send({copy:0});assert.match(v.text,/^Broken/)
  const once=v.env.clipboard.readText;v.env.clipboard.readText=async()=>ANSWER.replace('src/b.js:4','src/b.js:4 on main');const first=page;await read(v)
  await page.send({open:0});assert.equal(v.shown.pop()[2],'e'.repeat(40));v.env.clipboard.readText=once;page=first
  for(const m of [undefined,{},{open:99},{open:'__proto__'},{open:'constructor'},{copy:'length'},{path:'/etc/passwd'}])await page.send(m)
  assert.equal(v.shown.length,1);assert.match(v.text,/^Broken/)
  v.env.clipboard.readText=async()=>'hello';page=undefined;await read(v);assert.equal(page,undefined);assert.match(v.said,/no steps/)
})
// Two clones in one common folder, and a third repository elsewhere in the window.
function common({pick,active,commits={}}={}) {
  const v=reviewer('Codex','7'),uri=p=>({path:p,fsPath:p})
  const repos=['/w/api','/w/web','/x/lib one'].map(p=>({rootUri:uri(p),state:{HEAD:{name:'main'},remotes:[{name:'origin',fetchUrl:'https://github.com/o/'+p.split('/').pop()+'.git'}]},
    getCommit:async id=>{if(commits[id]!==p)throw Error();return {hash:id.padEnd(40,'0')}},getObjectDetails:async()=>({})}))
  v.workspace.workspaceFolders=[{uri:uri('/w'),name:'w'},{uri:uri('/x'),name:'x'}]
  const api={repositories:[...repos,{rootUri:uri('/other')}],getRepository:u=>repos.find(r=>(u.path+'/').startsWith(r.rootUri.path+'/'))}
  v.extensions={getExtension:id=>id==='vscode.git'?{exports:{getAPI:()=>api}}:v.claude&&id==='anthropic.claude-code'?{}:undefined}
  if(active)v.window.activeTextEditor={document:{uri:uri(active)}}
  const tool=v.window.showQuickPick
  v.window.showQuickPick=async(options,o)=>{if(!options[0].repo)return tool(options);v.repos=options.map(x=>x.label);return pick===null?undefined:options.find(x=>x.label===(pick||v.repos[0]))}
  return v
}
const codex={get:()=>'Codex',update:async()=>{}}
test('with several repositories it asks which, the open file first, and names the others',async()=>{
  let v=common({active:'/w/web/src/a.js'})
  await explain(v,undefined,codex)
  assert.deepEqual(v.repos,['web','api','lib one'])
  assert.deepEqual([v.sent[0][0].path,v.sent[0][1]],['/w/web','codex "Use the understand-pr skill to explain PR 7. Repositories open beside it: ../api, ../../x/lib one."'])
  v=common({pick:null});await explain(v,undefined,codex);assert.deepEqual([v.sent,v.asked],[[],0])
  v=common();await explain(v,{html_url:'https://github.com/O/API/pull/9'},codex)
  assert.equal(v.repos,undefined);assert.equal(v.sent[0][0].path,'/w/api')
})
test('a chat panel is told the folder of the repository',async()=>{
  const v=common({pick:'web'});v.claude=true
  await explain(v,undefined,{get:()=>'Claude Code panel',update:async()=>{}})
  assert.match(decodeURIComponent(v.url),/explain PR 7\. The repository is in the folder web\. Repositories open beside it: api, \.\.\/x\/lib one\. The answer is shown/)
})
test('a copied explanation finds its repository by the commit it names',async()=>{
  const v=common({commits:{bbbbbbb:'/w/web'}}),on={};let box
  v.env.clipboard.readText=async()=>'## The flow\n1 a src/a.js:1\n2 b api/src/x.go:3\nCommit: bbbbbbb'
  Object.assign(v,{QuickPickItemKind:{Separator:-1},StatusBarAlignment:{Left:1},shown:[],RelativePattern:class{constructor(r,p){Object.assign(this,{r,p})}}})
  v.Uri.joinPath=(u,p)=>({path:u.path+'/'+p,fsPath:u.path+'/'+p});v.commands.executeCommand=async()=>{}
  Object.assign(v.window,{createStatusBarItem:()=>({show(){},dispose(){}}),setStatusBarMessage(){},createQuickPick:()=>box={show(){},hide(){on.hide()},dispose(){},onDidChangeActive(){},onDidAccept:f=>on.accept=f,onDidHide:f=>on.hide=f,onDidTriggerButton(){}},showTextDocument:async d=>v.shown.push(d.u.path)})
  const web=v.extensions.getExtension('vscode.git').exports.getAPI();web.toGitUri=u=>u
  web.repositories[1].getObjectDetails=async(_,p)=>{if(p!=='src/a.js')throw Error();return {}}
  v.workspace.openTextDocument=async u=>({u,lineCount:9,lineAt:n=>({range:n})})
  v.workspace.findFiles=async({r,p})=>r.path==='/w/api'&&p==='**/src/x.go'?[{path:'/w/api/src/x.go'}]:[]
  await steps(v);assert.equal(v.repos,undefined)
  box.selectedItems=[box.items[2]];await on.accept()
  assert.deepEqual(v.shown,['/w/web/src/a.js','/w/api/src/x.go']);await endWalk(v)
})
