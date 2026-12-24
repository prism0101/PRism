// Optional browser regression test. All requests are intercepted, including API calls.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const {join} = require('node:path')
const rows = ['no_blocking_concerns_in_reviewed_scope','changes_recommended','needs_investigation','running','failed','queued','unknown'].map((code,i)=>({
  id:'job'+i, created:Date.now()-86400000*i, recommendation:code,
  state:['running','failed','queued'].includes(code)?code:'done',
  title:['Refresh thumbnails','Retry payments','Cache prices','Refunds','Checkout','Order status','<b>literal</b>'][i],
  url:'https://github.com/shop/'+(i%2?'payments':'catalog')+'/pull/'+(32+i)
}))

async function check(browser,width){
  const page=await browser.newPage({viewport:{width,height:920},colorScheme:width===800?'dark':'light',reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(5000)
  let state='list'
  await page.route('**/*',route=>{
    const req=route.request()
    if(req.isNavigationRequest())return route.fulfill({path:join(__dirname,'workspace.html'),contentType:'text/html'})
    if(req.method()!=='POST')return route.abort()
    const data=req.postDataJSON()
    if(data.do==='list'){
      if(state==='error')return route.fulfill({status:500,json:{error:'mock'}})
      return route.fulfill({json:{reviews:state==='empty'?[]:rows,daily:5,left:3}})
    }
    if(data.do!=='read')return route.abort()
    const job=rows.find(r=>r.id===data.id)
    const report={title:job.title,recommendation:{status:job.recommendation,reasons:[]},head_sha:'a'.repeat(40),
      risks:[],findings:[],checklist:[],verification_gaps:[],checks:[],files:[],limitations:[],terms:[],trade_offs:[],walkthrough:[],inferred_learning:[]}
    return route.fulfill({json:{...job,report}})
  })
  const fits=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.goto('https://example.org/#home')
  await page.waitForSelector('#priority a')
  await fits()
  assert.deepEqual(await page.locator('#priority b').allInnerTexts(),['2','2','1','1'])
  await page.click('[data-scope=action]')
  await page.waitForSelector('#queue')
  assert.equal(await page.locator('#allmine .item').count(),2)
  await page.fill('#query','PAYMENTS #33')
  assert.equal(await page.locator('#allmine .item').count(),1)
  await page.fill('#query','none')
  await page.click('[data-clear]')
  assert.equal(await page.locator('#allmine .item').count(),7)
  await page.selectOption('#order','priority')
  assert.equal(await page.locator('#allmine .name').first().innerText(),rows[1].title)
  await fits()
  await page.click('#allmine .brief-link')
  await page.waitForSelector('#pm-owner')
  assert.equal(await page.locator('#pm-detail h2').innerText(),rows[1].title)
  await page.keyboard.press('Control+k')
  await page.fill('#find','<b>literal')
  assert.equal(await page.locator('#found b').count(),0)
  await page.fill('#find','catalog #32')
  await page.keyboard.press('Enter')
  await page.getByRole('heading',{name:rows[0].title,exact:true}).first().waitFor()
  await page.click('#find-open')
  await page.fill('#find','decision briefs')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#briefs')
  state='error'
  await page.goto('https://example.org/#queue')
  await page.waitForSelector('#allmine [data-retry]')
  state='empty'
  await page.click('#allmine [data-retry]')
  await page.getByText('Your first review',{exact:false}).waitFor()
  state='list'
  await page.click('#refresh')
  await page.waitForSelector('#allmine .item')
  assert.deepEqual(errors,[])
  await page.close()
}

async function main(){
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  try{
    for(const width of [1360,390,800,320,1024])await check(browser,width)
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
