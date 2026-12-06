export function assessQuality(run,submittedCount){
  const inputTypes=[...new Set(run.events.filter(e=>['correct','incorrect','duplicate','blank'].includes(e.outcome)).map(e=>e.pointerType))];
  const technicalFlags=[],conditions=[],statisticalFlags=[];
  if(run.state==='aborted') technicalFlags.push('aborted');
  if(run.startedAt===null) technicalFlags.push('no_exposure');
  if(run.frames.some(f=>f.delta>50)||run.longTasks.length) technicalFlags.push('timing_events');
  if(run.config.protocolId!=='CT-NCT-01') conditions.push('custom_protocol');
  if(inputTypes.includes('touch')) conditions.push('touch_condition');
  if(inputTypes.length>1) conditions.push('mixed_input');
  if(!submittedCount) statisticalFlags.push('no_submitted_rows');
  const partial=run.phase==='formal'&&run.reason!=='deadline';
  const comparability=partial?'partial_session':conditions.length?'nonstandard_conditions':
    inputTypes[0]==='mouse'?'standard_mouse_condition':'input_condition_unknown';
  return {state:run.state,reason:run.reason,inputTypes,technicalFlags,conditions,statisticalFlags,
    technicalStatus:run.startedAt===null?'no_exposure':technicalFlags.length?'needs_review':'completed',
    clinicalStatus:'unvalidated',comparability,partial,flags:[...technicalFlags,...conditions,...statisticalFlags]};
}
