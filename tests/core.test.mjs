import test from 'node:test';
import assert from 'node:assert/strict';
import { configFrom, generateRow, deriveSeed, layoutWidth, layoutFits } from '../src/protocol.mjs';
import { Run } from '../src/runner.mjs';
import { score, distribution, serialStats } from '../src/scoring.mjs';
import { csvCell, exportCsv } from '../src/export.mjs';

const geometry={x:20,y:160,width:760,height:56,cell:56,gap:8,viewportWidth:800,viewportHeight:600,dpr:1,scale:1,offsetLeft:0,offsetTop:0};
const config=()=>configFrom({duration:65,seed:'fixture-open-ct'}).config;
const create=(cfg=config(),phase='formal',attempt=1)=>new Run({config:cfg,phase,attempt,participantId:'P01',sessionId:'test',startedUtc:'2026-12-02T00:00:00.000Z'});
const metric=(r,id,scope='overall',key='')=>r.metrics.find(m=>m.metric_id===id&&m.scope===scope&&m.scope_id===key);
function present(run,t) {
  const row=run.planNext();
  assert.equal(run.present(row.id,t,geometry),true);
  return row;
}
function click(run,row,item,at,extra={}) {
  return run.select({rowId:row.id,itemId:item?.id??null,eventAt:at,handledAt:at,pointerType:'mouse',
    primary:true,button:0,clientX:item?.box?.x+1||30,clientY:180,...extra});
}

test('fixed protocol, reproducible stimuli, exact counts and rotating distractors',()=>{
  const cfg=configFrom({seed:'golden'}).config;
  assert.deepEqual([cfg.protocolId,cfg.duration,cfg.practiceRows,cfg.items,cfg.targets],['CT-NCT-01',180,3,12,4]);
  const seed=deriveSeed(cfg.seed,'formal');
  const rows=Array.from({length:12},(_,i)=>generateRow(cfg,seed,i));
  assert.deepEqual(rows[4],generateRow(cfg,seed,4));
  assert.notDeepEqual(rows[4],generateRow(cfg,deriveSeed(cfg.seed,'practice:1'),4));
  const codes=rows.map(row=>['3-above','3-below','8-above','8-below'].map(code=>row.filter(x=>x===code).length));
  assert.deepEqual(codes.slice(0,3),[[4,3,3,2],[4,2,3,3],[4,3,2,3]]);
  assert.deepEqual(codes[0],codes[3]);
  assert.equal(generateRow(cfg,seed,20000).length,12);
});

test('protocol validation and fixed row is either fully visible or blocked',()=>{
  assert.ok(configFrom({items:4,targets:4}).errors.includes('targets'));
  assert.ok(configFrom({duration:0,items:12}).errors.includes('duration'));
  assert.ok(configFrom({items:12.2}).errors.includes('items'));
  assert.equal(configFrom({seed:'same settings'}).config.protocolId,'CT-NCT-01');
  assert.equal(configFrom({items:5,targets:2}).config.protocolId,'CT-NCT-CUSTOM');
  assert.equal(layoutWidth(12),760);
  assert.ok(layoutFits(geometry,800,600));
  assert.ok(!layoutFits(geometry,755,600));
});

test('three practice rows, zero-click submission, independent retry seeds',()=>{
  const run=create(config(),'practice',1);
  assert.notEqual(run.phaseSeed,create(config(),'practice',2).phaseSeed);
  assert.equal(create().phaseSeed,create().phaseSeed);
  for(let i=0;i<3;i++){
    const row=present(run,100*i+10);
    assert.equal(run.submit(row.id,100*i+40,100*i+40),'submitted');
  }
  assert.equal(run.state,'finished');
  assert.equal(run.planNext(),null);
  assert.equal(score(run).rowStats.length,3);
  assert.equal(metric(score(run),'submitted_omission_rate').estimate,1);
  assert.equal(metric(score(run),'submitted_precision').estimate,null);
});

test('golden counts and window allocation exclude unsubmitted targets from omissions',()=>{
  const run=create();
  const a=present(run,100);
  const target=a.items.filter(x=>x.target);
  const other=a.items.find(x=>!x.target);
  assert.equal(click(run,a,target[0],500),'correct');
  assert.equal(click(run,a,target[0],700),'duplicate');
  assert.equal(click(run,a,null,800),'blank');
  assert.equal(click(run,a,target[1],1000),'correct');
  assert.equal(click(run,a,other,1200),'incorrect');
  assert.equal(click(run,a,target[2],1800),'correct');
  assert.equal(run.submit(a.id,31000,31000),'submitted');
  const b=present(run,31100);
  assert.equal(click(run,b,b.items.find(x=>x.target),61000),'correct');
  assert.equal(run.end('deadline',65110),true);
  assert.equal(run.end('deadline',65120),false);
  assert.equal(b.state,'timed_out');
  const r=score(run);
  const estimates=Object.fromEntries(['correct_n','false_n','duplicate_n','net_score','submitted_hit_rate',
    'submitted_false_rate','submitted_precision','submitted_omission_n','submitted_omission_rate','terminal_correct_n','terminal_unselected_targets_n'].map(k=>[k,metric(r,k).estimate]));
  assert.deepEqual(estimates,{correct_n:4,false_n:1,duplicate_n:1,net_score:3,submitted_hit_rate:.75,
    submitted_false_rate:.125,submitted_precision:.75,submitted_omission_n:1,submitted_omission_rate:.25,
    terminal_correct_n:1,terminal_unselected_targets_n:3});
  assert.deepEqual(r.windows.map(w=>[w.correct,w.false,w.submittedRows,w.submittedTargets,w.exposureMs]),[
    [3,1,0,0,30000],[0,0,1,4,29900],[1,0,0,0,5000]
  ]);
  assert.equal(r.windows[1].crossingRows,1);
  assert.equal(metric(r,'correct_interval_median_ms').estimate,650);
  assert.equal(metric(r,'longest_no_input_ms').estimate,30000);
});

test('strict cutoff, pending rows, stale events and nonprimary pointer stay out of counts',()=>{
  const run=create(configFrom({duration:1}).config);
  const a=present(run,100), target=a.items.find(x=>x.target);
  assert.equal(click(run,a,target,90),'stale_time');
  assert.equal(click(run,a,target,170,{clientX:-10}),'outside_item');
  assert.equal(click(run,a,target,200,{primary:false}),'non_primary');
  assert.equal(click(run,{id:'old'},target,300),'stale_row');
  assert.equal(click(run,a,target,1090,{handledAt:1100}),'late');
  assert.equal(run.state,'finished');
  assert.equal(run.endedAt,1100);
  assert.equal(metric(score(run),'correct_n').estimate,0);
  assert.equal(metric(score(run),'submitted_omission_rate').estimate,null);
  const aborted=create();
  const planned=aborted.planNext();
  assert.equal(aborted.end('visibility',10),true);
  assert.equal(planned.state,'planned');
  assert.equal(aborted.present(planned.id,11,geometry),false);
  assert.equal(score(aborted).quality.state,'aborted');
  const deadline=create(configFrom({duration:1}).config);
  const row=present(deadline,500);
  assert.equal(deadline.submit(row.id,1500,1500),'late');
  assert.equal(row.state,'timed_out');
});

test('time statistics use type 7, n−1 SD and exclude cross-row serial changes',()=>{
  const d=distribution([1,2,4,7]);
  assert.equal(d.median,3);
  assert.ok(Math.abs(d.iqr-3)<1e-12);
  assert.equal(d.mad,1.5);
  assert.ok(Math.abs(d.sd-Math.sqrt(7))<1e-12);
  assert.equal(distribution([10]).sd,null);
  assert.equal(distribution([]).mean,null);
  assert.equal(distribution([0,0]).cv,null);
  assert.deepEqual(serialStats([[1,3],[20,24],[40]]),{n:2,rmssd:Math.sqrt(10),lag1:1});
  assert.equal(serialStats([[1],[10]]).rmssd,null);
});

test('CSV is reversible and retains one raw record per item, row or input',()=>{
  assert.equal(csvCell('  =X'),"'  =X");
  assert.equal(csvCell("'comment"),"''comment");
  assert.equal(csvCell('a,"b"\r\nc'),'"a,""b""\r\nc"');
  assert.equal(csvCell(-5),'-5');
  assert.equal(csvCell(null),'');
  const run=create(), row=present(run,100);
  click(run,row,row.items[0],101);
  run.end('user',200);
  const csv=exportCsv(run,score(run),{dataOrigin:'SIMULATED'});
  assert.ok(csv.startsWith('\uFEFFrecord_type,'));
  assert.equal(csv.split('\r\n').filter(x=>x.startsWith('item,')).length,12);
  assert.equal(csv.split('\r\n').filter(x=>x.startsWith('row,')).length,1);
  assert.equal(csv.split('\r\n').filter(x=>x.startsWith('input_event,')).length,1);
  assert.ok(csv.includes('SIMULATED'));
});

test('descriptive moving-block intervals need enough submitted rows and replay exactly',()=>{
  const check=(n)=>{
    const run=create();
    for(let i=0;i<n;i++){
      const row=present(run,100+100*i);
      const hits=row.items.filter(x=>x.target);
      for(let j=0;j<i%5;j++) click(run,row,hits[j],101+100*i+j);
      assert.equal(run.submit(row.id,150+100*i),'submitted');
    }
    run.end('user',1800);
    return metric(score(run),'submitted_omission_rate');
  };
  assert.equal(check(15).ci_method,undefined);
  const value=check(16);
  assert.deepEqual(value,check(16));
  assert.equal(value.status,'caution');
  assert.equal(value.ci_n,16);
  assert.equal(value.ci_block_rows,4);
  assert.equal(value.ci_replicates,999);
  assert.ok(value.ci_low>=0&&value.ci_low<=value.ci_high&&value.ci_high<=1);
});

test('NCE uses actual elapsed time and accepted terminal marks, SDT and distractors use submitted rows',()=>{
  const run=create(), a=present(run,100);
  a.items.filter(x=>x.target).slice(0,3).forEach((item,i)=>click(run,a,item,300+i*100));
  click(run,a,a.items.find(x=>x.code==='3-below'),600);
  run.submit(a.id,30100);
  const b=present(run,30200);
  click(run,b,b.items.find(x=>x.code==='8-above'),30300);
  run.end('user',40100);
  const result=score(run), overall=id=>metric(result,id);
  assert.equal(overall('net_per_min').estimate,1.5);
  assert.equal(overall('net_per_min').denominator,40000);
  assert.equal(overall('net_per_min').nature,'primary');
  assert.equal(overall('net_per_min').reason,'partial_session');
  assert.deepEqual(result.windows.map(w=>w.netPerMinute),[4,-6]);
  assert.equal(overall('correct_per_min').estimate,4.5);
  assert.equal(overall('correct_n').status,'valid');
  assert.equal(overall('submitted_omission_rate').estimate,.25);
  assert.equal(overall('submitted_omission_rate').status,'valid');
  assert.ok(Math.abs(overall('submitted_d_prime').estimate-1.491822078809742)<1e-8);
  assert.ok(Math.abs(overall('submitted_criterion_c').estimate-.22151052669683036)<1e-8);
  assert.equal(overall('submitted_d_prime').nature,'exploratory');
  assert.equal(metric(result,'distractor_false_rate','distractor','3-below').estimate,1/3);
  assert.equal(metric(result,'distractor_false_rate','distractor','8-above').estimate,0);
  assert.deepEqual(result.cumulative.at(-1),{at:30200,correct:3,false:2});
});

test('log-linear correction handles both tails, suppresses constant marking and keeps empty denominators',()=>{
  for(const markAll of [true,false]){
    const run=create(configFrom({duration:2,items:4,targets:3}).config), a=present(run,100);
    if(markAll) a.items.forEach((item,i)=>click(run,a,item,200+i*10));
    run.submit(a.id,500);
    run.end('deadline',2100);
    const result=score(run), d=metric(result,'submitted_d_prime');
    assert.equal(d.status,'invalid');
    assert.ok(Number.isFinite(d.estimate));
    assert.equal(metric(result,'distractor_false_rate','distractor','8-below').estimate,null);
  }
  const run=create(), a=present(run,100);
  click(run,a,a.items.find(x=>x.target),300);
  run.end('deadline',65100);
  assert.equal(metric(score(run),'submitted_d_prime').estimate,null);
  assert.equal(metric(score(run),'submitted_d_prime').status,'not_applicable');
  const extremes=create();
  for(let i=0;i<16;i++){
    const row=present(extremes,100+i*200);
    row.items.filter(x=>x.target).forEach((item,j)=>click(extremes,row,item,110+i*200+j*10));
    extremes.submit(row.id,250+i*200);
  }
  extremes.end('deadline',65100);
  const d=metric(score(extremes),'submitted_d_prime');
  assert.ok(Math.abs(d.estimate-5.085883645014233)<1e-8);
  assert.equal(d.status,'caution');
});

test('within-row movements, distance bands and repeat order keep distinct denominators',()=>{
  const cfg=configFrom({seed:'moves'}).config, run=create(cfg), a=present(run,100);
  const [one,two,three]=a.items.slice(0,3);
  click(run,a,two,140);
  click(run,a,two,120,{handledAt:150}); // A delayed duplicate was timestamped before the initial mark.
  click(run,a,two,160);
  click(run,a,one,340);
  click(run,a,two,350);
  click(run,a,three,440);
  run.submit(a.id,500);
  const b=present(run,510);
  click(run,b,b.items[0],520,{pointerType:'touch'});
  run.end('deadline',180100);
  run.frames.push({delta:60});
  const result=score(run);
  assert.equal(metric(result,'backward_jump_rate').estimate,.5);
  assert.equal(metric(result,'mark_distance_median_px').estimate,96);
  assert.equal(metric(result,'mark_speed_median_px_s').estimate,800);
  assert.equal(metric(result,'immediate_revisit_rate').estimate,1/7);
  assert.equal(metric(result,'delayed_revisit_rate').estimate,1/7);
  assert.equal(metric(result,'unresolved_revisit_n').estimate,1);
  assert.deepEqual(result.quality.technicalFlags,['timing_events']);
  assert.deepEqual(result.quality.conditions,['touch_condition','mixed_input']);
  assert.equal(metric(result,'net_per_min').status,'valid');
  assert.equal(result.quality.clinicalStatus,'unvalidated');
});
