const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium,firefox}=require(process.env.PLAYWRIGHT_MODULE||'playwright');

const project=path.resolve(__dirname,'..');
const html=path.join(project,'Open_CT.html');
const artifacts=process.env.CT_BROWSER_ARTIFACTS;
let checks=0;
function passed(which,label){checks++; console.log('PASS '+which+' '+label);}

async function createPage(browser,options={}){
  const context=await browser.newContext({viewport:{width:1120,height:720},offline:true,acceptDownloads:true,...options});
  const page=await context.newPage(),errors=[],unexpected=[];
  const file=pathToFileURL(html).href,fixture='https://open-ct.invalid/Open_CT.html';
  page.on('pageerror',error=>errors.push(String(error)));
  page.on('request',request=>{if(/^https?:/.test(request.url())&&request.url()!==fixture) unexpected.push(request.url());});
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now()+4000));
  let loaded='file';
  try{await page.goto(file,{timeout:7000});}
  catch(e){
    if(browser.browserType().name()!=='chromium'||!String(e).includes('ERR_BLOCKED_BY_ADMINISTRATOR')) throw e;
    loaded='intercepted-offline';
    await page.route(fixture,route=>route.fulfill({path:html,contentType:'text/html; charset=utf-8'}));
    await page.goto(fixture);
  }
  // Native input timestamps belong to the browser's live clock. Align them with the
  // paused test clock; the unit tests exercise independent event and handler times.
  await page.evaluate(pointerFixture=>{
    Object.defineProperty(Event.prototype,'timeStamp',{configurable:true,get(){return performance.now();}});
    // Headless Gecko's automation mouse can emit an empty PointerEvent.pointerType.
    if(pointerFixture){
      const original=Object.getOwnPropertyDescriptor(PointerEvent.prototype,'pointerType').get;
      Object.defineProperty(PointerEvent.prototype,'pointerType',{
        configurable:true,get(){return original.call(this)||pointerFixture;}
      });
    }
  },browser.browserType().name()==='firefox'?(options.hasTouch?'touch':'mouse'):null);
  return {page,context,loaded,done:async()=>{assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);await context.close();}};
}
const tile=(page,code)=>page.locator('#stimulus-row [aria-label="'+code+'"]').first();
async function currentRow(page){
  await page.clock.runFor(55);
  return page.locator('#stimulus-row .stimulus').first().getAttribute('data-item-id');
}
async function startPractice(page){
  await page.locator('#start-practice').click();
  return currentRow(page);
}
async function finishPractice(page,n=3){
  for(let i=0;i<n;i++){
    await page.locator('#next-row').press('Enter');
    await page.clock.runFor(55);
  }
  await page.locator('#view-practice-review').waitFor({state:'visible'});
}
async function startFormal(page){await page.locator('#start-formal').click();return currentRow(page);}
async function download(page,button,saveAs){
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:8000}),page.locator(button).click({timeout:7000})]);
  const data=await fs.readFile(await file.path(),'utf8');
  assert.ok(data.startsWith('\uFEFFrecord_type,'));
  assert.ok(data.includes('metric,'));
  if(saveAs&&artifacts) await file.saveAs(path.join(artifacts,saveAs));
  return data;
}
async function configure(page,fields={}){
  await page.locator('#setup details summary').click();
  for(const [name,value] of Object.entries(fields)) await page.locator('[name="'+name+'"]').fill(String(value));
  await page.locator('#setup button[type=submit]').click();
}

async function defaultFlow(browser,which){
  const {page,done,loaded}=await createPage(browser);
  assert.equal(await page.locator('#participant').inputValue(),'P01');
  assert.match(await page.locator('#protocol-summary').textContent(),/180 秒/);
  if(which==='Chromium'&&artifacts) await page.screenshot({path:path.join(artifacts,'setup.png')});
  await page.locator('#participant').fill('SIMULATED-CT');
  await page.locator('#language').selectOption('en');
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('#view-idle h1').textContent(),'Number cancellation');
  await page.locator('#setup button[type=submit]').press('Enter');
  assert.equal(await page.locator('#stim-examples figure').count(),4);
  await page.locator('#language').selectOption('zh');
  await startPractice(page);
  const firstLayout=await page.locator('#stimulus-row').boundingBox();
  assert.equal(firstLayout.width,760);
  await tile(page,'数字 3，上方短线').click();
  await tile(page,'数字 3，上方短线').click();
  await finishPractice(page);
  const practice=await download(page,'#save-practice');
  assert.match(await page.locator('#practice-feedback').textContent(),/正确划消 1/,
    practice.split('\r\n').filter(r=>r.startsWith('input_event,')).slice(0,5).join('\n'));
  assert.ok(practice.match(/^trial,.*?,practice,practice-1,/m));
  await page.locator('#repeat-practice').click();
  assert.match(await currentRow(page),/^practice-2-r1/);
  await finishPractice(page);
  await startFormal(page);
  assert.match(await page.locator('#remaining').textContent(),/^3:00$/);
  assert.equal(await page.locator('#stimulus-row .stimulus').count(),12);
  for(let i=0;i<12;i++){
    const target=page.locator('#stimulus-row [aria-label="数字 3，上方短线"]');
    await page.clock.runFor(220);
    await target.nth(0).click();
    await page.clock.runFor(205);
    await target.nth(1).click();
    if(i%4===0){
      await page.clock.runFor(180);
      await tile(page,'数字 8，下方短线').click();
      const marks=await page.locator('#stimulus-row .marked').evaluateAll(nodes=>
        nodes.map(node=>getComputedStyle(node,'::after').backgroundColor));
      assert.equal(new Set(marks).size,1);
    }
    await page.clock.runFor(210);
    await target.nth(2).click();
    await page.clock.runFor(100);
    await page.locator('#next-row').press('Enter');
    const id=await currentRow(page);
    assert.equal(id,'formal-r'+(i+2)+'-i1');
    await page.clock.runFor(11100);
  }
  // One final selection is counted, and its unselected targets are not submitted omissions.
  await tile(page,'数字 3，上方短线').click();
  await page.locator('#request-end').click();
  await page.locator('#end-dialog').waitFor({state:'visible'});
  await page.clock.runFor(40000);
  await page.locator('#view-report').waitFor({state:'visible'});
  assert.match(await page.locator('.report-meta').textContent(),/180\.0 秒/);
  assert.match(await page.locator('.report-status').textContent(),/已完成|需复核/);
  assert.deepEqual(await page.locator('#report .metric').evaluateAll(xs=>xs.map(x=>x.dataset.metric)),[
    'net_per_min','submitted_d_prime','submitted_omission_rate','correct_interval_median_ms','correct_interval_cv','submitted_false_rate'
  ]);
  assert.equal(await page.locator('[data-metric="net_per_min"] .value').textContent(),'11.3');
  assert.equal(await page.locator('[data-metric="submitted_omission_rate"] .value').textContent(),'25.0%');
  assert.match(await page.locator('[data-metric="correct_interval_cv"] .value').textContent(),/%$/);
  assert.equal(await page.locator('.report-sections > details').count(),6);
  assert.ok(await page.locator('#report svg[aria-label^="累计划消"]').count());
  await page.locator('#language').selectOption('en');
  assert.match(await page.locator('[data-metric="submitted_d_prime"] .name').textContent(),/exploratory/);
  await page.locator('#language').selectOption('zh');
  if(which==='Chromium'&&artifacts) await page.screenshot({path:path.join(artifacts,'report-simulated.png')});
  const csv=await download(page,'#save-formal','formal-'+which+'.csv');
  assert.equal(csv.split('\r\n').filter(x=>x.startsWith('row,')).length,13);
  assert.match(csv,/timed_out/);
  assert.ok(!csv.includes('practice-'));
  if(which==='Chromium'&&artifacts){
    await page.locator('.report-sections summary').first().click();
    const pdf=await page.pdf({preferCSSPageSize:true,path:path.join(artifacts,'report.pdf')});
    assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  }
  await page.locator('#again').click();
  await page.clock.runFor(200);
  assert.ok(await page.locator('#setup').isVisible());
  await done();
  passed(which,'offline ('+loaded+'), keyboard controls, neutral pointer marks, 3-row practice/retry, default 180 s cutoff, CSV and report');
}

async function narrowAndTouch(browser,which){
  const {page,done}=await createPage(browser,{viewport:{width:390,height:700},hasTouch:true});
  await page.locator('#setup button[type=submit]').click();
  assert.match(await page.locator('#setup-error').textContent(),/784 × 245/);
  assert.ok(!await page.locator('#view-instructions').isVisible());
  await configure(page,{items:5,targets:1,duration:2,practiceRows:1});
  await startPractice(page); await finishPractice(page,1); await startFormal(page);
  await tile(page,'数字 3，上方短线').tap();
  await page.clock.runFor(2050);
  assert.ok(await page.locator('#view-report').isVisible());
  assert.match(await page.locator('.report-meta').textContent(),/自定义研究协议/);
  assert.match(await page.locator('.report-status').textContent(),/自定义研究协议.*触屏条件/);
  const csv=await download(page,'#save-formal');
  assert.match(csv,/correct,touch/);
  await done();
  passed(which,'narrow layout rejection, independent custom touch protocol and touch export');
}

async function interruption(browser,which,kind){
  const {page,done}=await createPage(browser,{viewport:{width:900,height:620}});
  await configure(page,{duration:5,practiceRows:1});
  const practiceStart=page.locator('#start-practice');
  await practiceStart.evaluate(el=>{el.click();el.click();});
  assert.equal(await currentRow(page),'practice-1-r1-i1');
  await finishPractice(page,1);
  await page.locator('#start-formal').evaluate(el=>{el.click();el.click();});
  assert.equal(await currentRow(page),'formal-r1-i1');
  await tile(page,'数字 3，上方短线').click();
  await page.clock.runFor(55);
  let reason,zoomSession;
  if(kind==='resize'){
    const before=await page.locator('#stimulus-row').boundingBox();
    await page.setViewportSize({width:1000,height:620});
    await page.clock.runFor(50);
    assert.deepEqual(await page.locator('#stimulus-row').boundingBox(),before);
    await page.setViewportSize({width:715,height:620});
    reason='viewport_invalid';
  }else if(kind==='zoom'){
    if(browser.browserType().name()==='chromium'){
      zoomSession=await page.context().newCDPSession(page);
      await zoomSession.send('Emulation.setPageScaleFactor',{pageScaleFactor:1.25});
    }else{
      await page.evaluate(()=>{
        Object.defineProperty(window,'devicePixelRatio',{value:devicePixelRatio*1.25});
        dispatchEvent(new Event('resize'));
      });
    }
    reason='viewport_invalid';
  }else if(kind==='visibility'){
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    reason='visibility';
  }else if(kind==='fullscreen'){
    await page.evaluate(()=>{
      Object.defineProperty(document,'fullscreenElement',{configurable:true,value:document.documentElement});
      document.dispatchEvent(new Event('fullscreenchange'));
      Object.defineProperty(document,'fullscreenElement',{configurable:true,value:null});
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    reason='fullscreen_exit';
  }else if(kind==='blur'){
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    reason='blur';
  }else{
    await page.locator('#request-end').click();
    await page.locator('#cancel-end').press('Enter');
    assert.ok(await page.locator('#view-task').isVisible());
    await page.locator('#request-end').click();
    await page.locator('#confirm-end').click();
    reason='user';
  }
  await page.clock.runFor(100);
  await page.locator('#view-report').waitFor({state:'visible',timeout:3000});
  if(zoomSession) await zoomSession.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
  const csv=await download(page,'#save-formal');
  assert.match(csv,new RegExp('aborted,'+reason));
  assert.match(csv,/interrupted/);
  assert.match(await page.locator('.report-status').textContent(),/部分会话/);
  await page.locator('#again').click();
  await done();
  passed(which,'interruption ('+kind+') and repeated-start guard');
}

async function securityFlow(browser,which){
  const {page,done}=await createPage(browser);
  await page.locator('#participant').fill('<img src=x onerror=alert(1)>');
  await page.locator('#setup button[type=submit]').click();
  await startPractice(page);
  await finishPractice(page);
  await startFormal(page);
  await page.locator('#request-end').click();
  await page.locator('#confirm-end').click();
  assert.match(await page.locator('.report-meta').textContent(),/<img src=x onerror=alert\(1\)>/);
  assert.equal(await page.locator('#report img').count(),0);
  await done();
  passed(which,'participant ID is rendered as plain text');
}

(async()=>{
  if(artifacts) await fs.mkdir(artifacts,{recursive:true});
  for(const which of process.argv.slice(2).length?process.argv.slice(2):['Chromium','Firefox']){
    const browser=which==='Chromium'?await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']}):
      await firefox.launch({timeout:30000});
    try{
      await defaultFlow(browser,which);
      await narrowAndTouch(browser,which);
      for(const kind of ['resize','zoom','visibility','fullscreen','blur','user']) await interruption(browser,which,kind);
      await securityFlow(browser,which);
    }finally{await browser.close();}
  }
  console.log(checks+' browser checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
