import {VERSIONS,STIMULI,protocolFingerprint} from './protocol.mjs';
import {translate} from './language.mjs';

export function element(tag,content,css){
  const e=document.createElement(tag);
  if(content!==undefined) e.textContent=content;
  if(css) e.className=css;
  return e;
}

function format(estimate,unit){
  if(estimate===null||estimate===undefined) return '—';
  if(unit==='proportion') return (estimate*100).toFixed(1)+'%';
  if(unit==='ratio') return estimate.toFixed(2);
  if(unit==='ms') return Math.round(estimate)+' ms';
  if(unit==='count/min'||unit==='items/min') return estimate.toFixed(1);
  if(unit==='css_px'||unit==='css_px/s') return estimate.toFixed(1)+' '+(unit==='css_px'?'px':'px/s');
  if(unit==='count/min²') return estimate.toFixed(1)+' / min²';
  return String(estimate);
}
function table(headers,rows){
  const frame=element('div',undefined,'table-frame'),t=element('table',undefined,'results-table');
  const h=t.createTHead().insertRow();
  for(const heading of headers){const th=element('th',heading);th.scope='col';h.append(th);}
  const body=t.createTBody();
  for(const data of rows){
    const r=body.insertRow();
    data.forEach((text,i)=>{
      const field=element(i===0?'th':'td',text);
      if(i===0) field.scope='row';
      r.append(field);
    });
  }
  frame.append(t); return frame;
}
function section(key,...children){
  const detail=element('details');
  detail.append(element('summary',translate(key)),...children);
  return detail;
}
function svgNode(name,attributes,content){
  const node=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [k,v] of Object.entries(attributes)) node.setAttribute(k,v);
  if(content!==undefined) node.textContent=content;
  return node;
}
function plot(rows,{xTitle,yTitle,two=false}){
  if(!rows.length) return element('p',translate('none'),'muted');
  const svg=svgNode('svg',{viewBox:'0 0 600 192',class:'chart',role:'img',
    'aria-label':translate(yTitle)+' · '+translate(xTitle)});
  const left=48,right=575,top=26,bottom=145,barSpace=(right-left)/rows.length;
  const topValue=Math.max(1,...rows.flatMap(r=>r.values));
  svg.append(svgNode('path',{d:'M'+left+' '+top+'V'+bottom+'H'+right,stroke:'#9ba7bb',fill:'none'}));
  const text=(x,y,value,anchor='middle')=>svgNode('text',{x,y,'text-anchor':anchor,fill:'#465065','font-size':11},value);
  svg.append(text(8,15,translate(yTitle),'start'),text((left+right)/2,184,translate(xTitle)),text(left-5,bottom+3,'0','end'),text(left-5,top+3,String(topValue),'end'));
  rows.forEach((r,i)=>{
    const x=left+barSpace*(i+.5),width=Math.min(26,barSpace/(two?3:2));
    r.values.forEach((value,j)=>{
      const height=value/topValue*(bottom-top),pos=two?x+(j-1)*width:x-width/2;
      svg.append(svgNode('rect',{x:pos,y:bottom-height,width:Math.max(1,width-1),height,fill:j===0?'#2B4FC4':'#7C879A'}));
    });
    const step=Math.max(1,Math.ceil(rows.length/10));
    if(i%step===0||i===rows.length-1) svg.append(text(x,161,r.label));
  });
  return svg;
}

function cumulativePlot(points,elapsed){
  if(!(elapsed>0)) return element('p',translate('none'),'muted');
  const svg=svgNode('svg',{viewBox:'0 0 600 192',class:'chart',role:'img','aria-label':translate('cumulative_marks')});
  const left=46,right=573,top=22,bottom=144,topValue=Math.max(1,points.at(-1)?.correct??0,points.at(-1)?.false??0);
  const x=at=>left+at/elapsed*(right-left), y=count=>bottom-count/topValue*(bottom-top);
  svg.append(svgNode('path',{d:'M'+left+' '+top+'V'+bottom+'H'+right,stroke:'#9ba7bb',fill:'none'}));
  for(const [key,color] of [['correct','#2B4FC4'],['false','#697487']]){
    let path='M'+left+' '+bottom, previous=0;
    for(const point of points){
      if(point[key]===previous) continue;
      path+='H'+x(point.at).toFixed(2)+'V'+y(point[key]).toFixed(2);
      previous=point[key];
    }
    svg.append(svgNode('path',{d:path+'H'+right,stroke:color,fill:'none','stroke-width':2,
      ...(key==='false'?{'stroke-dasharray':'5 3'}:{})}));
  }
  const label=(at,height,value,anchor='middle')=>svgNode('text',{x:at,y:height,'text-anchor':anchor,fill:'#465065','font-size':11},value);
  svg.append(label(left-4,top+4,String(topValue),'end'),label(left-4,bottom+4,'0','end'),
    label(left,163,'0'),label(right,163,(elapsed/1000).toFixed(1)),
    label((left+right)/2,184,translate('time_axis')),label(left,13,translate('cumulative_marks'),'start'));
  return svg;
}

export function renderReport(root,run,result){
  const t=translate, metrics=new Map(result.metrics.filter(m=>m.scope==='overall').map(m=>[m.metric_id,m]));
  const display=m=>format(m?.status==='invalid'?null:m?.estimate,m?.metric_id.endsWith('_cv')?'proportion':m?.unit);
  const value=id=>display(metrics.get(id));
  const title=element('h1',t('report_title'));title.tabIndex=-1;
  const elapsed=metrics.get('elapsed_ms').estimate;
  const meta=element('p',[run.participantId,run.config.protocolId,
    ...(run.config.protocolId==='CT-NCT-CUSTOM'?[t('custom_protocol')]:[]),
    t('elapsed')+' '+(elapsed===null?'—':(elapsed/1000).toFixed(1)+' '+t('seconds'))].join(' · '),'report-meta');
  const q=result.quality;
  const notes=[q.technicalStatus,...q.technicalFlags.filter(k=>k!==q.technicalStatus),...q.conditions,...q.statisticalFlags];
  if(q.partial) notes.push('partial_session');
  if(run.state==='aborted'&&run.reason) notes.push(run.reason);
  const status=element('p',[...new Set(notes.map(t))].join(' · '),'report-status');
  status.setAttribute('role','status');
  const core=element('div',undefined,'metric-grid');
  for(const key of ['net_per_min','submitted_d_prime','submitted_omission_rate','correct_interval_median_ms',
    'correct_interval_cv','submitted_false_rate']){
    const m=metrics.get(key);
    const card=element('div',undefined,'metric'+(m.nature==='primary'?' primary':''));
    card.dataset.metric=key;
    card.append(element('p',t(key),'name'),element('p',value(key),'value'));
    if(key!=='net_per_min') card.append(element('p','N = '+m.n,'n'));
    core.append(card);
  }
  const terminal=result.terminal;
  const rowPanel=section('row_report',
    table([t('metric'),t('value'),'N',t('nature')],['net_per_min','correct_per_min','correct_n','false_n',
      'submitted_rows_n','submitted_items_per_min','submitted_hit_rate','submitted_precision','net_score','duplicate_n']
      .map(k=>[t(k),value(k),metrics.get(k).n,t(metrics.get(k).nature)])),
    ...(terminal?[element('p',t('terminal')+' · '+t(terminal.state)+' · '+terminal.correct+' / '+terminal.false,'muted')]:[]),
    table([t('row'),t('state'),t('correct_n'),t('false_n'),t('duplicate_n'),t('row_completion')],
      result.rowStats.map(r=>[r.index,t(r.state),r.correct,r.false,r.repeats,format(r.completion,'ms')])));
  const featureMetrics=new Map(result.metrics.filter(m=>m.scope==='distractor').map(m=>[m.metric_id+':'+m.scope_id,m]));
  const discrimination=section('discrimination_report',
    table([t('metric'),t('value'),'N',t('state')],['submitted_d_prime','submitted_criterion_c'].map(k=>{
      const m=metrics.get(k);
      return [t(k),value(k),m.n,t(m.status==='invalid'?'constant_mark_pattern':m.status==='not_applicable'?'none':'exploratory')];
    })),
    element('p',t('sdt_note'),'muted'),
    table([t('distractor'),t('false_n'),t('distractor_presented'),t('submitted_false_rate')],STIMULI.slice(1).map(code=>[
      t(code),display(featureMetrics.get('distractor_false_n:'+code)),
      display(featureMetrics.get('distractor_presented_n:'+code)),display(featureMetrics.get('distractor_false_rate:'+code))
    ])));
  const bins=result.windows.map(w=>({label:String(w.start/1000),values:[w.correct,w.false]}));
  const spans=[...result.halves.map((w,i)=>({...w,label:t(i?'second_half':'first_half')})),
    ...result.windows.map(w=>({...w,label:(w.start/1000)+'–'+(w.end/1000).toFixed(w.end%1000?1:0)}))];
  const timePanel=section('timing_report',plot(bins,{xTitle:'time_axis',yTitle:'marks_axis',two:true}),
    cumulativePlot(result.cumulative,elapsed),
    element('p',t('timeline_note'),'muted'),
    table([t('window'),t('correct_false'),t('net_per_min'),t('exposure'),t('throughput'),t('submitted_omission_rate'),t('submitted_false_rate'),t('crossing_rows')],
      spans.map(w=>[w.label,w.correct+' / '+w.false,format(w.netPerMinute,'count/min'),(w.exposureMs/1000).toFixed(2),format(w.throughput,'items/min'),
        format(w.omissionRate,'proportion'),format(w.falseRate,'proportion'),w.crossingRows])),
    table([t('metric'),t('value'),'N'],['longest_no_input_ms','correct_rate_time_slope','net_rate_time_slope'].map(k=>[t(k),value(k),metrics.get(k).n])));
  const intervalData=result.intervals;
  const max=Math.max(1,...intervalData);
  const bucketCount=intervalData.length?Math.min(9,Math.max(1,Math.ceil(Math.sqrt(intervalData.length)))):0;
  const histogram=Array.from({length:bucketCount},(_,i)=>({label:String(Math.round(i*max/bucketCount)),values:[0]}));
  for(const interval of intervalData) histogram[Math.min(bucketCount-1,Math.floor(interval/max*bucketCount))].values[0]++;
  const intervalPanel=section('interval_report',plot(histogram,{xTitle:'row_interval',yTitle:'frequency'}),
    element('p',t('intervals_note'),'muted'),
    table([t('statistic'),...['first_latency','row_completion','correct_interval'].map(t)],
      ['median','mean','sd','iqr','mad','p10','p90','cv','count'].map(stat=>[
        t(stat),...['first_latency','row_completion','correct_interval'].map(prefix=>stat==='count'
          ?metrics.get(prefix+'_median_ms').n:value(prefix+'_'+stat+(stat==='cv'?'':'_ms')))])),
    table([t('metric'),t('value'),'N'],['correct_interval_rmssd_ms','correct_interval_lag1','post_error_interval_delta_ms']
      .map(k=>[t(k),value(k),metrics.get(k).n])));
  const positions=new Map(result.metrics.filter(m=>m.scope==='position').map(m=>[m.metric_id+':'+m.scope_id,m]));
  const distanceMetrics=new Map(result.metrics.filter(m=>m.scope==='distance_band').map(m=>[m.metric_id+':'+m.scope_id,m]));
  const spacePanel=section('space_report',
    table([t('metric'),t('value'),'N'],['backward_jump_n','backward_jump_rate','mark_distance_median_px',
      'mark_speed_median_px_s','immediate_revisit_rate','delayed_revisit_rate','unresolved_revisit_n']
      .map(k=>[t(k),value(k),metrics.get(k).n])),
    table([t('position_steps'),t('correct_interval_median_ms'),t('correct_interval_cv'),'N'],['1','2','3+'].map(band=>[
      band,display(distanceMetrics.get('correct_interval_median_ms:'+band)),
      display(distanceMetrics.get('correct_interval_cv:'+band)),distanceMetrics.get('correct_interval_median_ms:'+band).n
    ])),
    table([t('series_position'),t('target_count'),t('position_hits'),t('duplicate_n')],
      Array.from({length:run.config.items},(_,i)=>[i+1,positions.get('target_position_n:'+(i+1)).estimate,
        format(positions.get('target_position_hit_rate:'+(i+1)).estimate,'proportion'),
        positions.get('position_duplicate_n:'+(i+1)).estimate])));
  const ciRows=['submitted_omission_rate','submitted_false_rate'].map(k=>metrics.get(k)).filter(m=>m.ci_method);
  const auditPanel=section('audit_report',
    table([t('metric'),t('value')],[[t('termination'),t(run.reason??'unknown')],
      [t('pointer_condition'),q.inputTypes.map(t).join(' / ')||t('unknown')],
      [t('comparison_context'),t(q.comparability)],[t('clinical_validation'),t(q.clinicalStatus)],
      [t('app_version'),VERSIONS.app],[t('scoring_version'),VERSIONS.score],
      [t('protocol_fingerprint'),protocolFingerprint(run.config)],['DOI',t('doi_unconfirmed')],
      [t('seed_config'),run.config.seed],['Session ID',run.sessionId]]),
    element('p',t('audit_counts',{frames:run.qualityEvents.filter(q=>q.reason==='frame_gap').length,tasks:run.longTasks.length}),'muted'),
    element('p',t('software_timing'),'muted'),
    ...(ciRows.length?[table([t('metric'),t('ci_note'),'N'],ciRows.map(m=>[t(m.metric_id),
      format(m.ci_low,'proportion')+'–'+format(m.ci_high,'proportion'),m.ci_n]))]:[]));
  const details=element('div',undefined,'report-sections');
  details.append(rowPanel,discrimination,timePanel,intervalPanel,spacePanel,auditPanel);
  const block=element('div',undefined,'card');
  block.append(title,meta,status,core,details);
  root.replaceChildren(block);
  return title;
}
