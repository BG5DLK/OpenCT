import {configFrom,STIMULI,SIZE,layoutWidth,layoutFits,freshSeed} from './protocol.mjs';
import {Run} from './runner.mjs';
import {score} from './scoring.mjs';
import {exportCsv} from './export.mjs';
import {viewport,deviceInfo,eventTimes,monitorTiming} from './timing.mjs';
import {translate,setLanguage} from './language.mjs';
import {element,renderReport} from './report.mjs';

const NS='http://www.w3.org/2000/svg';
const digitPath={
  3:'M20 20C23 16 36 16 36 23C36 27 32 28 27 28C33 28 37 30 37 35C37 42 23 43 19 38',
  8:'M28 28C17 27 18 17 28 17C38 17 39 27 28 28C15 29 18 41 28 41C39 41 41 29 28 28Z'
};
function stimulus(code,itemId){
  const tile=element('div',undefined,'stimulus');
  tile.setAttribute('role','img'); tile.setAttribute('aria-label',translate(code));
  if(itemId) tile.dataset.itemId=itemId;
  const svg=document.createElementNS(NS,'svg');
  svg.setAttribute('viewBox','0 0 56 56'); svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(NS,'path');
  path.setAttribute('d',digitPath[code[0]]+(code.endsWith('above')?' M21 10H35':' M21 47H35'));
  path.setAttribute('fill','none'); path.setAttribute('stroke','currentColor');
  path.setAttribute('stroke-width','2.6'); path.setAttribute('stroke-linecap','round'); path.setAttribute('stroke-linejoin','round');
  svg.append(path); tile.append(svg);
  return tile;
}

function startApp(){
  const byId=id=>document.getElementById(id), t=translate;
  const views={idle:'view-idle',instructions:'view-instructions',practice:'view-task',running:'view-task',
    practice_review:'view-practice-review',finished:'view-report',aborted:'view-report'};
  const form=byId('setup'), plane=byId('hit-plane'), rowNode=byId('stimulus-row'), next=byId('next-row');
  const dialog=byId('end-dialog');
  let state='idle',config,sessionId,participantId,attempt=0,run,results,layout,timing,rowFrame=0,lastSecond;
  function show(nextState,title=null){
    state=nextState;
    for(const id of new Set(Object.values(views))) byId(id).hidden=id!==views[nextState];
    document.body.classList.toggle('in-task',state==='practice'||state==='running');
    (title??byId(views[state]).querySelector('h1'))?.focus();
  }
  function readConfig(){
    const data=new FormData(form);
    return configFrom(Object.fromEntries(data));
  }
  function setupSummary(){
    const {config,errors}=readConfig(),title=errors.length?t('custom_protocol'):t(config.protocolId==='CT-NCT-01'?'default_protocol':'custom_protocol');
    byId('protocol-summary').replaceChildren(element('strong',title),
      element('span',String(config.duration||'—')+' '+t('seconds')),
      element('span',t('practice')+' '+String(config.practiceRows||'—')+' '+t('rows_unit')),
      element('span',String(config.items||'—')+' '+t('items_unit')));
  }
  function examples(){
    byId('stim-examples').replaceChildren(...STIMULI.map((code,i)=>{
      const figure=element('figure',undefined,'example');
      figure.append(stimulus(code),element('figcaption',t(i===0?'target':'distractor')));
      return figure;
    }));
  }
  function renderPractice(){
    const m=new Map(results.metrics.filter(x=>x.scope==='overall').map(x=>[x.metric_id,x.estimate]));
    byId('practice-feedback').textContent=run.state==='aborted'?t('practice_interrupted'):
      t('practice_feedback',{h:m.get('correct_n'),f:m.get('false_n'),o:m.get('submitted_omission_n')??'—'});
    byId('start-formal').disabled=run.state!=='finished';
  }
  function localize(){
    const lang=byId('language').value;
    setLanguage(lang);
    document.documentElement.lang=lang==='en'?'en':'zh-CN';
    document.title='Open CT · '+t('setup_title');
    document.querySelectorAll('[data-i18n]').forEach(el=>{el.textContent=t(el.dataset.i18n);});
    setupSummary(); examples(); rowNode.setAttribute('aria-label',t('stimuli'));
    if(state==='practice_review') renderPractice();
    if(state==='finished'||state==='aborted') renderReport(byId('report'),run,results);
  }
  function formError(id,message=''){
    const el=byId(id); el.textContent=message; el.hidden=!message;
  }
  function prepLayout(errorId){
    const view=viewport(),width=layoutWidth(config.items);
    const proposal={x:Math.floor(view.offsetLeft+(view.width-width)/2),y:SIZE.y,width,height:SIZE.cell,cell:SIZE.cell,gap:SIZE.gap,
      viewportWidth:view.width,viewportHeight:view.height,dpr:view.dpr,scale:view.scale,offsetLeft:view.offsetLeft,offsetTop:view.offsetTop};
    if(!layoutFits(proposal,view.width,view.height,view.offsetLeft,view.offsetTop)){
      formError(errorId,t('narrow',{width:width+2*SIZE.margin,height:SIZE.minHeight}));
      return null;
    }
    formError(errorId); return proposal;
  }
  function displayTime(now){
    if(run.phase!=='formal'||run.deadline===null) return;
    const value=Math.max(0,Math.ceil((run.deadline-now)/1000));
    if(value===lastSecond) return;
    lastSecond=value;
    byId('remaining').textContent=Math.floor(value/60)+':'+String(value%60).padStart(2,'0');
  }
  function finish(){
    if(state!=='running'&&state!=='practice') return;
    cancelAnimationFrame(rowFrame); rowFrame=0; timing.stop();
    rowNode.replaceChildren(); next.disabled=true;
    if(dialog.open) dialog.close();
    results=score(run);
    if(run.phase==='practice'){
      renderPractice();
      show('practice_review');
    }else{
      const title=renderReport(byId('report'),run,results);
      show(run.state,title);
    }
  }
  function queueRow(restoreNextFocus=false){
    const row=run.planNext();
    if(!row) return;
    const currentRun=run;
    next.disabled=true; rowNode.replaceChildren();
    rowFrame=requestAnimationFrame(()=>{
      rowFrame=0;
      if(run!==currentRun||!run.active) return;
      if(run.deadline!==null&&performance.now()>=run.deadline){
        run.end('deadline',performance.now()); finish(); return;
      }
      for(const item of row.items) rowNode.append(stimulus(item.code,item.id));
      const onset=performance.now();
      const rect=node=>{const {x,y,width,height}=node.getBoundingClientRect();return {x,y,width,height};};
      const view=viewport();
      const actual={...layout,...rect(rowNode),viewportWidth:view.width,viewportHeight:view.height,
        offsetLeft:view.offsetLeft,offsetTop:view.offsetTop,boxes:[...rowNode.children].map(rect)};
      if(!run.present(row.id,onset,actual)){ if(!run.active) finish(); return; }
      if(row.index===1){
        run.startedUtc=new Date(performance.timeOrigin+onset).toISOString();
        timing.scheduleDeadline();
      }
      next.disabled=false;
      if(restoreNextFocus) next.focus();
      byId('progress').textContent=t('row')+' '+row.index+(run.phase==='practice'?' / '+config.practiceRows:'');
      displayTime(onset);
    });
  }
  function begin(phase){
    if(phase==='practice'&&state!=='instructions'&&state!=='practice_review') return;
    if(phase==='formal'&&(state!=='practice_review'||run.state!=='finished')) return;
    const errorId=state==='instructions'?'instructions-error':'review-error';
    const proposed=prepLayout(errorId);
    if(!proposed) return;
    layout=proposed;
    if(phase==='practice') attempt++;
    run=new Run({config,phase,attempt:phase==='practice'?attempt:0,participantId,sessionId,startedUtc:new Date().toISOString(),device:deviceInfo()});
    results=null; lastSecond=null;
    rowNode.style.left=layout.x+'px'; rowNode.style.top=layout.y+'px';
    next.style.left=(layout.x+layout.width)+'px'; next.style.top=(layout.y+layout.height+14)+'px';
    next.style.transform='translateX(-100%)';
    byId('phase-label').textContent=t(phase==='formal'?'formal':'practice');
    byId('progress').textContent=''; byId('remaining').textContent='';
    show(phase==='practice'?'practice':'running');
    timing=monitorTiming(run,{onFinish:finish,onTick:displayTime,checkLayout:v=>
      v.scale===layout.scale&&v.dpr===layout.dpr&&layoutFits(layout,v.width,v.height,v.offsetLeft,v.offsetTop)});
    queueRow(true);
  }
  function save(){
    if(!run||!results) return;
    const content=exportCsv(run,results), blob=new Blob([content],{type:'text/csv;charset=utf-8'});
    const link=element('a');
    const participant=run.participantId.replace(/[^\w.-]/g,'_').slice(0,40);
    link.href=URL.createObjectURL(blob);
    link.download=['Open_CT',participant,run.sessionId,run.trialId].join('_')+'.csv';
    document.body.append(link); link.click(); link.remove();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  byId('language').addEventListener('change',localize);
  form.addEventListener('input',()=>{setupSummary();formError('setup-error');});
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if(state!=='idle') return;
    const validated=readConfig();
    if(validated.errors.length){formError('setup-error',t('invalid_config'));return;}
    config=validated.config;
    if(!config.seed) config.seed=freshSeed();
    if(!prepLayout('setup-error')) return;
    participantId=byId('participant').value.trim()||'P01';
    sessionId=typeof crypto.randomUUID==='function'?crypto.randomUUID():freshSeed();
    attempt=0;run=null;results=null;
    formError('instructions-error');
    show('instructions');
  });
  byId('back-settings').addEventListener('click',()=>show('idle'));
  byId('start-practice').addEventListener('click',()=>begin('practice'));
  byId('repeat-practice').addEventListener('click',()=>begin('practice'));
  byId('start-formal').addEventListener('click',()=>begin('formal'));
  next.addEventListener('click',event=>{
    if(!run?.active||dialog.open) return;
    const times=eventTimes(event),row=run.current;
    const result=run.submit(row?.id,times.handledAt,times.eventAt);
    if(!run.active) finish();
    else if(result==='submitted') queueRow(true);
  });
  plane.addEventListener('pointerdown',event=>{
    if(!run?.active||dialog.open) return;
    event.preventDefault();
    const tile=event.target.closest('[data-item-id]');
    const outcome=run.select({rowId:run.current?.id,itemId:tile?.dataset.itemId??null,
      pointerType:event.pointerType,primary:event.isPrimary,button:event.button,
      clientX:event.clientX,clientY:event.clientY,...eventTimes(event)});
    if(outcome==='correct'||outcome==='incorrect') tile.classList.add('marked');
    if(!run.active) finish();
  });
  byId('request-end').addEventListener('click',()=>{if(run?.active&&!dialog.open) dialog.showModal();});
  byId('cancel-end').addEventListener('click',()=>dialog.close());
  byId('confirm-end').addEventListener('click',()=>{if(run?.end('user',performance.now())) finish();});
  byId('save-practice').addEventListener('click',save); byId('save-formal').addEventListener('click',save);
  byId('again').addEventListener('click',()=>{run=null;results=null;show('idle');});
  byId('print-report').addEventListener('click',()=>window.print());
  localize();
}
startApp();
