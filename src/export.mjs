import {VERSIONS,SIZE,protocolFingerprint} from './protocol.mjs';

export const FIELDS=[
  'record_type','schema_version','app_version','participant_id','session_id','phase','trial_id',
  'protocol_id','protocol_version','parameter','value','row_id','row_index','item_id','item_index','event_id',
  'state','reason','code','is_target','outcome','pointer_type','primary','button','input_kind',
  'software_onset_perf_ms','response_close_perf_ms','deadline_perf_ms','handled_perf_ms','event_time_perf_ms','raw_event_timestamp_ms',
  'client_x_px','client_y_px','stim_x_px','stim_y_px','stim_width_px','stim_height_px','viewport_width_px','viewport_height_px','dpr',
  'visual_scale','viewport_offset_x_px','viewport_offset_y_px','cell_px','gap_px','frame_delta_ms','long_task_duration_ms',
  'metric_id','estimate','unit','n','denominator','scope','scope_id','window_start_ms','window_end_ms','status',
  'algorithm_version','ci_low','ci_high','ci_method','ci_n','ci_block_rows','ci_replicates'
];
export function csvCell(value){
  if(value==null||(typeof value==='number'&&!Number.isFinite(value))) return '';
  let text=String(value);
  // Prefix quoted spreadsheet text; double the sentinel when it was already literal.
  if(typeof value==='string'&&(/^[\s\uFEFF]*[=+\-@]/.test(text)||/^[\t\r\n']/.test(text))) text="'"+text;
  return /[",\r\n]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
}

export function exportCsv(run,results,{dataOrigin='COLLECTED'}={}){
  const base={schema_version:VERSIONS.schema,app_version:VERSIONS.app,participant_id:run.participantId,
    session_id:run.sessionId,phase:run.phase,trial_id:run.trialId,protocol_id:run.config.protocolId,
    protocol_version:run.config.protocolVersion};
  const lines=[FIELDS.join(',')];
  const add=(type,data)=>{
    const row={...base,record_type:type,...data};
    lines.push(FIELDS.map(field=>csvCell(row[field])).join(','));
  };
  const pairs=(type,obj)=>Object.entries(obj).forEach(([parameter,value])=>add(type,{parameter,value}));
  pairs('metadata',{data_origin:dataOrigin,started_utc:run.startedUtc,
    time_zone:run.device.zone,time_origin_utc_ms:run.device.timeOrigin,user_agent:run.device.userAgent,
    platform_hint:run.device.platform,screen_css_width:run.device.screenWidth,screen_css_height:run.device.screenHeight,
    long_task_observer:run.device.longTaskSupport,input_types:results.quality.inputTypes.join('|'),
    scoring_version:VERSIONS.score,protocol_fingerprint:protocolFingerprint(run.config),
    clinical_validation:results.quality.clinicalStatus,doi_status:'unconfirmed'});
  pairs('config',{duration_s:run.config.duration,practice_rows:run.config.practiceRows,items_per_row:run.config.items,
    targets_per_row:run.config.targets,seed:run.config.seed,phase_seed:run.phaseSeed,practice_attempt:run.attempt,
    random_algorithm:VERSIONS.random,
    deadline_basis:'processing_and_event_time_strictly_before_deadline',
    cell_css_px:SIZE.cell,gap_css_px:SIZE.gap,row_top_css_px:SIZE.y});
  add('trial',{state:run.state,reason:run.reason,software_onset_perf_ms:run.startedAt,response_close_perf_ms:run.endedAt,
    deadline_perf_ms:run.deadline,handled_perf_ms:run.finishedHandlingAt});
  for(const row of run.rows){
    const box=row.layout||{};
    const ids={row_id:row.id,row_index:row.index};
    add('row',{...ids,state:row.state,software_onset_perf_ms:row.onset,response_close_perf_ms:row.end,
      stim_x_px:box.x,stim_y_px:box.y,stim_width_px:box.width,stim_height_px:box.height,
      viewport_width_px:box.viewportWidth,viewport_height_px:box.viewportHeight,dpr:box.dpr,visual_scale:box.scale,
      viewport_offset_x_px:box.offsetLeft,viewport_offset_y_px:box.offsetTop,cell_px:box.cell,gap_px:box.gap});
    for(const item of row.items) add('item',{...ids,item_id:item.id,item_index:item.index,code:item.code,is_target:item.target?1:0,
      stim_x_px:item.box?.x,stim_y_px:item.box?.y,stim_width_px:item.box?.width,stim_height_px:item.box?.height});
  }
  for(const e of run.events) add('input_event',{event_id:e.id,row_id:e.rowId,item_id:e.itemId,outcome:e.outcome,
    input_kind:e.kind,pointer_type:e.pointerType,primary:e.primary==null?null:Number(e.primary),button:e.button,
    handled_perf_ms:e.handledAt,event_time_perf_ms:e.eventAt,raw_event_timestamp_ms:e.rawTime,
    client_x_px:e.clientX,client_y_px:e.clientY});
  for(const frame of run.frames) add('raf_frame',{row_id:frame.rowId,event_time_perf_ms:frame.at,frame_delta_ms:frame.delta});
  for(const task of run.longTasks) add('long_task',{row_id:task.rowId,event_time_perf_ms:task.at,long_task_duration_ms:task.duration});
  for(const q of run.qualityEvents) add('quality',{row_id:q.rowId,reason:q.reason,event_time_perf_ms:q.at,
    viewport_width_px:q.width,viewport_height_px:q.height,dpr:q.dpr,visual_scale:q.scale,
    viewport_offset_x_px:q.offsetLeft,viewport_offset_y_px:q.offsetTop});
  for(const flag of results.quality.flags) add('quality',{reason:flag});
  pairs('quality',{technical_status:results.quality.technicalStatus,comparison_context:results.quality.comparability,
    statistical_flags:results.quality.statisticalFlags.join('|'),administration_conditions:results.quality.conditions.join('|')});
  for(const metric of results.metrics) add('metric',{...metric,parameter:'metric_nature',value:metric.nature});
  return '\uFEFF'+lines.join('\r\n')+'\r\n';
}
