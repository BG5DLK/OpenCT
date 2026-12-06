import {VERSIONS,STIMULI,deriveSeed,random} from './protocol.mjs';
import {assessQuality} from './quality.mjs';

const sum=xs=>xs.reduce((a,b)=>a+b,0);
const avg=xs=>xs.length?sum(xs)/xs.length:null;
const ratio=(a,b)=>b>0?a/b:null;
const accepted=e=>e.outcome==='correct'||e.outcome==='incorrect';
const byTime=(a,b)=>a.eventAt-b.eventAt;

const byNature={
  primary:['net_per_min'],
  exploratory:['submitted_d_prime','submitted_criterion_c','distractor_false_rate','correct_interval_rmssd_ms',
    'correct_interval_lag1','post_error_interval_delta_ms','correct_rate_time_slope','net_rate_time_slope',
    'mark_distance_median_px','mark_speed_median_px_s','backward_jump_rate','immediate_revisit_rate','delayed_revisit_rate']
};

// Same inverse-normal approximation used in Open CPT. Log-linear probabilities are strictly interior.
const centralNumerator=[-39.69683028665376,220.9460984245205,-275.9285104469687,138.3577518672690,-30.66479806614716,2.506628277459239];
const centralDenominator=[-54.47609879822406,161.5858368580409,-155.6989798598866,66.80131188771972,-13.28068155288572,1];
const tailNumerator=[-.007784894002430293,-.3223964580411365,-2.400758277161838,-2.549732539343734,4.374664141464968,2.938163982698783];
const tailDenominator=[.007784695709041462,.3224671290700398,2.445134137142996,3.754408661907416,1];
const polynomial=(coefficients,x)=>coefficients.reduce((value,coefficient)=>value*x+coefficient,0);
function normalQuantile(p){
  if(p<.02425||p>1-.02425){
    const tail=p<.5?p:1-p, q=Math.sqrt(-2*Math.log(tail));
    return (p<.5?1:-1)*polynomial(tailNumerator,q)/polynomial(tailDenominator,q);
  }
  const q=p-.5, r=q*q;
  return q*polynomial(centralNumerator,r)/polynomial(centralDenominator,r);
}

function transitions(selections) {
  return selections.slice(1).map((to,i)=>{
    const from=selections[i], steps=to.position-from.position;
    return {steps,ms:to.eventAt-from.eventAt,px:Math.hypot(to.clientX-from.clientX,to.clientY-from.clientY)};
  });
}
function revisits(events){
  const marked=new Set();
  let previous=null,immediate=0,delayed=0,unresolved=0;
  const attempts=events.filter(e=>accepted(e)||e.outcome==='duplicate').sort(byTime);
  for(const event of attempts){
    if(accepted(event)) marked.add(event.itemId);
    else if(!marked.has(event.itemId)) unresolved++;
    else if(event.itemId===previous) immediate++;
    else delayed++;
    previous=event.itemId;
  }
  return {n:attempts.length,immediate,delayed,unresolved};
}

function quantile(sorted,p) {
  if(!sorted.length) return null;
  const pos=(sorted.length-1)*p, lo=Math.floor(pos);
  return sorted[lo]+(sorted[Math.ceil(pos)]-sorted[lo])*(pos-lo);
}

export function distribution(values) {
  const ordered=values.filter(Number.isFinite).sort((a,b)=>a-b);
  const n=ordered.length,mean=avg(ordered),median=quantile(ordered,.5);
  const sd=n>1?Math.sqrt(sum(ordered.map(v=>(v-mean)**2))/(n-1)):null;
  return {n,mean,median,sd,
    iqr:n?quantile(ordered,.75)-quantile(ordered,.25):null,
    mad:quantile(ordered.map(v=>Math.abs(v-median)).sort((a,b)=>a-b),.5),
    p10:quantile(ordered,.1),p90:quantile(ordered,.9),cv:sd!==null&&mean>0?sd/mean:null};
}

export function serialStats(intervalsByRow) {
  const a=[], b=[];
  for(const row of intervalsByRow) for(let i=1;i<row.length;i++) {
    a.push(row[i-1]); b.push(row[i]);
  }
  const n=a.length;
  if(!n) return {n,rmssd:null,lag1:null};
  const am=avg(a),bm=avg(b);
  const va=sum(a.map(x=>(x-am)**2)),vb=sum(b.map(x=>(x-bm)**2));
  const covariance=sum(a.map((x,i)=>(x-am)*(b[i]-bm)));
  return {n,rmssd:Math.sqrt(avg(a.map((x,i)=>(x-b[i])**2))),
    lag1:n>1&&va>0&&vb>0?Math.max(-1,Math.min(1,covariance/Math.sqrt(va*vb))):null};
}

function matchedPostError(rows) {
  const differences=[];
  for(const r of rows){
    if(r.state!=='submitted') continue;
    const transitions=[];
    for(let i=1;i<r.selections.length;i++){
      const from=r.selections[i-1],to=r.selections[i];
      const delta=to.position-from.position, interval=to.eventAt-from.eventAt;
      transitions.push({i,interval,afterError:from.outcome==='incorrect',
        key:[to.outcome,Math.sign(delta),Math.abs(delta)<=2?'near':'far'].join(':')});
    }
    const controls=transitions.filter(t=>!t.afterError);
    const used=new Set();
    for(const t of transitions.filter(t=>t.afterError)){
      const candidates=controls.filter(c=>c.key===t.key&&!used.has(c.i)&&Math.abs(c.i-t.i)>1);
      const nearest=candidates.reduce((best,c)=>!best||Math.abs(c.i-t.i)<Math.abs(best.i-t.i)?c:best,null);
      if(nearest){used.add(nearest.i); differences.push(t.interval-nearest.interval);}
    }
  }
  return differences;
}

function resampleRates(rows,seed) {
  if(rows.length<16) return {};
  const n=rows.length,l=Math.floor(Math.sqrt(n)),rng=random(deriveSeed(seed,'row-block-ci'));
  const omissions=[],falseRates=[];
  for(let b=0;b<999;b++){
    let targets=0,others=0,hits=0,errors=0;
    for(let start=0;start<n;start+=l){
      const first=Math.floor(rng()*(n-l+1));
      for(let i=0;i<Math.min(l,n-start);i++){
        const row=rows[first+i];
        targets+=row.targets; others+=row.others; hits+=row.correct; errors+=row.false;
      }
    }
    omissions.push((targets-hits)/targets); falseRates.push(errors/others);
  }
  const bounds=values=>{
    values.sort((a,b)=>a-b);
    return {ci_low:quantile(values,.025),ci_high:quantile(values,.975),
      ci_method:'moving_row_block_bootstrap_95_descriptive',ci_n:n,ci_block_rows:l,ci_replicates:999};
  };
  return {submitted_omission_rate:bounds(omissions),submitted_false_rate:bounds(falseRates)};
}

export function score(run) {
  const eventsByRow=new Map();
  for(const event of run.events){
    if(!eventsByRow.has(event.rowId)) eventsByRow.set(event.rowId,[]);
    eventsByRow.get(event.rowId).push(event);
  }
  const rowStats=run.rows.map(row=>{
    const events=eventsByRow.get(row.id)??[], itemMap=new Map(row.items.map(item=>[item.id,item]));
    const selections=events.filter(accepted).sort(byTime).map(e=>({...e,position:itemMap.get(e.itemId)?.index}));
    const hits=selections.filter(e=>e.outcome==='correct'),correct=hits.length,falseN=selections.length-correct;
    const intervals=hits.slice(1).map((event,i)=>event.eventAt-hits[i].eventAt);
    const targets=row.items.filter(x=>x.target).length;
    return {id:row.id,index:row.index,state:row.state,onset:row.onset,end:row.end,targets,
      others:row.items.length-targets,correct,false:falseN,selected:selections.length,selections,intervals,
      firstLatency:selections.length?selections[0].eventAt-row.onset:null,
      completion:row.state==='submitted'?row.end-row.onset:null,
      repeats:events.filter(x=>x.outcome==='duplicate').length,revisits:revisits(events),
      moves:transitions(selections),correctMoves:transitions(hits),
      backwards:selections.slice(1).filter((x,i)=>x.position<selections[i].position).length};
  });
  const submitted=rowStats.filter(r=>r.state==='submitted');
  const terminal=rowStats.find(r=>r.state==='timed_out'||r.state==='interrupted');
  const elapsed=run.startedAt!==null&&run.endedAt!==null?run.endedAt-run.startedAt:null;
  const allEvents=rowStats.flatMap(r=>r.selections);
  const quality=assessQuality(run,submitted.length);
  const metrics=[];
  function add(id,estimate,unit,n,options={}){
    const value=Number.isFinite(estimate)?estimate:null;
    const {denominator=null,scope='overall',scope_id='',reason=null,status,...extra}=options;
    const nature=scope==='overall'&&byNature.primary.includes(id)?'primary':
      scope==='distance_band'||byNature.exploratory.includes(id)?'exploratory':'secondary';
    metrics.push({metric_id:id,estimate:value,unit,n,denominator,scope,scope_id,nature,
      status:status??(value===null?'not_applicable':extra.ci_method?'caution':'valid'),
      reason:reason??(value===null?'insufficient_observations':extra.ci_method?'descriptive_row_block_ci':null),
      algorithm_version:VERSIONS.score,...extra});
  }
  const correct=sum(rowStats.map(r=>r.correct)),falseN=sum(rowStats.map(r=>r.false));
  const selected=correct+falseN, repeats=sum(rowStats.map(r=>r.repeats));
  const presented=rowStats.filter(r=>r.onset!==null);
  const hc=sum(submitted.map(r=>r.correct)),fc=sum(submitted.map(r=>r.false));
  const tc=sum(submitted.map(r=>r.targets)),dc=sum(submitted.map(r=>r.others)),oc=tc-hc;
  const intervals=resampleRates(submitted,run.phaseSeed);
  add('elapsed_ms',elapsed,'ms',presented.length);
  add('presented_rows_n',presented.length,'count',presented.length);
  add('correct_n',correct,'count',selected);
  add('false_n',falseN,'count',selected);
  add('duplicate_n',repeats,'count',run.events.length);
  add('net_score',correct-falseN,'count',selected);
  const partial=quality.partial&&elapsed>0?{status:'caution',reason:'partial_session'}:{};
  add('correct_per_min',ratio(correct*60000,elapsed),'count/min',correct,{denominator:elapsed,...partial});
  add('net_per_min',ratio((correct-falseN)*60000,elapsed),'count/min',selected,{denominator:elapsed,...partial});
  for(const [id,value,n] of [['submitted_rows_n',submitted.length,submitted.length],
    ['submitted_correct_n',hc,tc],['submitted_false_n',fc,dc],['submitted_targets_n',tc,tc],
    ['submitted_distractors_n',dc,dc],['submitted_omission_n',tc?oc:null,tc],['submitted_net_score',tc?hc-fc:null,hc+fc]]) add(id,value,'count',n);
  for(const [id,num,den] of [['submitted_omission_rate',oc,tc],['submitted_false_rate',fc,dc],
    ['submitted_hit_rate',hc,tc],['submitted_precision',hc,hc+fc]]) add(id,ratio(num,den),'proportion',den,{denominator:den,...intervals[id]});
  const constant=hc+fc===0||hc+fc===tc+dc;
  const zHit=tc?normalQuantile((hc+.5)/(tc+1)):null;
  const zFalse=dc?normalQuantile((fc+.5)/(dc+1)):null;
  for(const [id,value] of [['submitted_d_prime',zHit-zFalse],['submitted_criterion_c',-(zHit+zFalse)/2]])
    add(id,tc&&dc?value:null,'ratio',tc+dc,{denominator:tc+dc,
      ...(tc&&dc?(constant?{status:'invalid',reason:'constant_mark_pattern'}:
        {status:'caution',reason:'exploratory_submitted_rows'}):{})});
  const submittedIds=new Set(submitted.map(r=>r.id));
  const submittedItems=run.rows.filter(r=>submittedIds.has(r.id)).flatMap(r=>r.items);
  for(const code of STIMULI.slice(1)){
    const items=submittedItems.filter(x=>x.code===code), errors=items.filter(x=>x.selected).length;
    const opts={scope:'distractor',scope_id:code,denominator:items.length};
    add('distractor_presented_n',items.length,'count',items.length,opts);
    add('distractor_false_n',errors,'count',items.length,opts);
    add('distractor_false_rate',ratio(errors,items.length),'proportion',items.length,opts);
  }
  add('submitted_items_per_min',ratio((tc+dc)*60000,elapsed),'items/min',tc+dc,{denominator:elapsed});
  add('terminal_correct_n',terminal?.correct,'count',terminal?.selected??0);
  add('terminal_false_n',terminal?.false,'count',terminal?.selected??0);
  add('terminal_unselected_targets_n',terminal?terminal.targets-terminal.correct:null,'count',terminal?.targets??0);
  const datasets=[
    ['first_latency',presented.map(r=>r.firstLatency).filter(Number.isFinite)],
    ['row_completion',submitted.map(r=>r.completion)],
    ['correct_interval',presented.flatMap(r=>r.intervals)]
  ];
  for(const [prefix,values] of datasets){
    const {n,...summary}=distribution(values);
    for(const [key,value] of Object.entries(summary)) add(prefix+'_'+key+(key==='cv'?'':'_ms'),value,key==='cv'?'ratio':'ms',n);
  }
  const serial=serialStats(presented.map(r=>r.intervals));
  add('correct_interval_rmssd_ms',serial.rmssd,'ms',serial.n);
  add('correct_interval_lag1',serial.lag1,'ratio',serial.n);
  const matched=matchedPostError(submitted);
  add('post_error_interval_delta_ms',matched.length>=5?distribution(matched).median:null,'ms',matched.length,
    {reason:matched.length>=5?'exploratory_within_row_matching':'insufficient_matched_pairs',...(matched.length>=5?{status:'caution'}:{})});
  const sensibleInputs=run.events.filter(x=>['correct','incorrect','duplicate','blank','submitted'].includes(x.outcome))
    .map(x=>x.outcome==='submitted'?x.handledAt:x.eventAt).sort((a,b)=>a-b);
  const boundaries=elapsed===null?[]:[run.startedAt,...sensibleInputs,run.endedAt];
  const gaps=boundaries.slice(1).map((t,i)=>t-boundaries[i]);
  add('longest_no_input_ms',gaps.length?Math.max(...gaps):null,'ms',gaps.length);
  const moves=presented.flatMap(r=>r.moves);
  const backwardN=sum(presented.map(r=>r.backwards));
  add('backward_jump_n',backwardN,'count',moves.length);
  add('backward_jump_rate',ratio(backwardN,moves.length),'proportion',moves.length,{denominator:moves.length});
  const distances=distribution(moves.map(m=>m.px));
  const speeds=distribution(moves.filter(m=>m.ms>0).map(m=>m.px*1000/m.ms));
  add('mark_distance_median_px',distances.median,'css_px',distances.n);
  add('mark_speed_median_px_s',speeds.median,'css_px/s',speeds.n);
  const revisitN=sum(presented.map(r=>r.revisits.n));
  for(const kind of ['immediate','delayed','unresolved']){
    const count=sum(presented.map(r=>r.revisits[kind]));
    add(kind+'_revisit_n',count,'count',revisitN);
    if(kind!=='unresolved') add(kind+'_revisit_rate',ratio(count,revisitN),'proportion',revisitN,{denominator:revisitN});
  }
  const correctMoves=presented.flatMap(r=>r.correctMoves);
  for(const band of ['1','2','3+']){
    const values=correctMoves.filter(m=>band==='3+'?Math.abs(m.steps)>=3:Math.abs(m.steps)===Number(band));
    const summary=distribution(values.map(m=>m.ms)), opts={scope:'distance_band',scope_id:band};
    add('correct_interval_median_ms',summary.median,'ms',summary.n,opts);
    add('correct_interval_cv',summary.cv,'ratio',summary.n,opts);
  }
  for(let p=1;p<=run.config.items;p++){
    const positionItems=run.rows.filter(r=>r.state==='submitted').map(r=>r.items[p-1]);
    const eligible=positionItems.filter(i=>i.target), opts={scope:'position',scope_id:String(p)};
    add('target_position_n',eligible.length,'count',positionItems.length,opts);
    add('target_position_hit_rate',ratio(eligible.filter(i=>i.selected).length,eligible.length),'proportion',eligible.length,
      {...opts,denominator:eligible.length});
    add('position_duplicate_n',run.events.filter(e=>e.outcome==='duplicate'&&e.itemId?.endsWith('-i'+p)).length,
      'count',presented.length,opts);
  }
  function summarizeSpan(start,end,scope,key,windows){
    const from=run.startedAt+start,to=run.startedAt+end;
    const inSpan=t=>t>=from&&(t<to||(end===elapsed&&t===to));
    const selected=allEvents.filter(e=>inSpan(e.eventAt));
    const inside=submitted.filter(r=>inSpan(r.end));
    const exposureMs=sum(presented.map(r=>Math.max(0,Math.min(to,r.end??to)-Math.max(from,r.onset))));
    const correct=selected.filter(e=>e.outcome==='correct').length,falseN=selected.length-correct;
    const targets=sum(inside.map(r=>r.targets)), nonTargets=sum(inside.map(r=>r.others));
    const withinHits=sum(inside.map(r=>r.correct)), withinFalse=sum(inside.map(r=>r.false));
    const crossingRows=inside.filter(r=>r.onset<from).length;
    const opts={scope,scope_id:key,window_start_ms:start,window_end_ms:end};
    add('correct_n',correct,'count',selected.length,opts);
    add('false_n',falseN,'count',selected.length,opts);
    add('exposure_ms',exposureMs,'ms',presented.filter(r=>r.onset<to&&(r.end??to)>from).length,opts);
    add('submitted_rows_n',inside.length,'count',inside.length,opts);
    add('crossing_submitted_rows_n',crossingRows,'count',inside.length,opts);
    add('submitted_items_per_min',ratio((targets+nonTargets)*60000,end-start),'items/min',targets+nonTargets,{...opts,denominator:end-start});
    add('submitted_omission_rate',ratio(targets-withinHits,targets),'proportion',targets,{...opts,denominator:targets});
    add('submitted_false_rate',ratio(withinFalse,nonTargets),'proportion',nonTargets,{...opts,denominator:nonTargets});
    const perMinute=ratio(correct*60000,end-start);
    const netPerMinute=ratio((correct-falseN)*60000,end-start);
    add('correct_per_min',perMinute,'count/min',correct,{...opts,denominator:end-start,...partial});
    add('net_per_min',netPerMinute,'count/min',selected.length,{...opts,denominator:end-start,...partial});
    windows.push({start,end,correct,false:falseN,exposureMs,submittedRows:inside.length,
      submittedTargets:targets,throughput:ratio((targets+nonTargets)*60000,end-start),
      omissionRate:ratio(targets-withinHits,targets),falseRate:ratio(withinFalse,nonTargets),crossingRows,perMinute,netPerMinute});
  }
  const windows=[],halves=[];
  if(elapsed>0){
    for(let offset=0;offset<elapsed;offset+=30000) summarizeSpan(offset,Math.min(elapsed,offset+30000),'window_30s',String(offset/30000+1),windows);
    summarizeSpan(0,elapsed/2,'half','1',halves); summarizeSpan(elapsed/2,elapsed,'half','2',halves);
  }
  const complete=windows.filter(w=>w.end-w.start===30000);
  const centered=(complete.length-1)/2;
  for(const [id,key] of [['correct_rate_time_slope','perMinute'],['net_rate_time_slope','netPerMinute']]){
    const trend=complete.length>1?sum(complete.map((w,i)=>(i-centered)*w[key]))/sum(complete.map((_,i)=>(i-centered)**2))*2:null;
    add(id,trend,'count/min²',complete.length,trend===null?{}:{status:'caution',reason:'descriptive_time_trend'});
  }
  let cumulativeH=0,cumulativeF=0;
  const cumulative=allEvents.sort(byTime).map(e=>{
    if(e.outcome==='correct') cumulativeH++; else cumulativeF++;
    return {at:e.eventAt-run.startedAt,correct:cumulativeH,false:cumulativeF};
  });
  return {metrics,rowStats,windows,halves,cumulative,quality,intervals:datasets[2][1],terminal};
}
