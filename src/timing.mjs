export function viewport(){
  const vp=window.visualViewport;
  return {width:vp?.width??document.documentElement.clientWidth,height:vp?.height??document.documentElement.clientHeight,
    offsetLeft:vp?.offsetLeft??0,offsetTop:vp?.offsetTop??0,scale:vp?.scale??1,dpr:devicePixelRatio};
}
export function deviceInfo(){
  return {zone:Intl.DateTimeFormat().resolvedOptions().timeZone,timeOrigin:performance.timeOrigin,
    userAgent:navigator.userAgent,platform:navigator.userAgentData?.platform??navigator.platform,
    screenWidth:screen.width,screenHeight:screen.height,
    longTaskSupport:!!globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')};
}
export function eventTimes(event){
  const handledAt=performance.now(), rawTime=event.timeStamp;
  const candidate=rawTime>1e12?rawTime-performance.timeOrigin:rawTime;
  return {handledAt,rawTime,eventAt:Number.isFinite(candidate)&&candidate>0&&candidate<=handledAt?candidate:handledAt};
}
export function monitorTiming(run,{onFinish,onTick,checkLayout}){
  const listeners=new AbortController(), options={signal:listeners.signal};
  let frame=0,timer=0,lastFrame=null,enteredFullscreen=!!document.fullscreenElement;
  const stateEvent=(reason,at,properties={})=>run.qualityEvents.push({reason,at,rowId:run.current?.id,...properties});
  function abort(reason){
    if(!run.active) return;
    const at=performance.now();
    stateEvent(reason,at,viewport());
    if(run.end(reason,at)) onFinish();
  }
  function tick(){
    if(!run.active) return;
    const now=performance.now();
    if(run.deadline!==null&&now>=run.deadline){
      if(run.end('deadline',now)) onFinish();
    }else onTick(now);
  }
  function scheduleDeadline(){
    if(!run.active||run.deadline===null) return;
    clearTimeout(timer);
    timer=setTimeout(()=>{
      tick();
      if(run.active) scheduleDeadline();
    },Math.max(1,run.deadline-performance.now()));
  }
  function sample(ts){
    if(!run.active) return;
    if(run.startedAt!==null){
      const delta=lastFrame===null?null:ts-lastFrame;
      run.frames.push({at:ts,delta,rowId:run.current?.state==='presented'?run.current.id:null});
      lastFrame=ts;
      if(delta>50) stateEvent('frame_gap',ts);
    }
    tick();
    if(run.active) frame=requestAnimationFrame(sample);
  }
  function resize(){
    if(!run.active) return;
    const size=viewport();
    stateEvent('viewport_change',performance.now(),size);
    if(!checkLayout(size)) abort('viewport_invalid');
  }
  function fullscreen(){
    if(!run.active) return;
    if(document.fullscreenElement) enteredFullscreen=true;
    else if(enteredFullscreen) abort('fullscreen_exit');
  }
  function recordTasks(entries){
    for(const entry of entries){
      const end=entry.startTime+entry.duration;
      if(run.startedAt===null||end<run.startedAt||(run.endedAt!==null&&entry.startTime>=run.endedAt)) continue;
      const row=run.rows.find(r=>r.onset!==null&&r.onset<=entry.startTime&&(r.end===null||entry.startTime<r.end));
      run.longTasks.push({at:entry.startTime,duration:entry.duration,rowId:row?.id});
    }
  }
  let observer;
  if(run.device.longTaskSupport){
    observer=new PerformanceObserver(list=>recordTasks(list.getEntries()));
    observer.observe({entryTypes:['longtask']});
  }
  document.addEventListener('visibilitychange',()=>{if(document.hidden) abort('visibility');},options);
  window.addEventListener('blur',()=>abort('blur'),options);
  document.addEventListener('fullscreenchange',fullscreen,options);
  window.addEventListener('resize',resize,options);
  window.visualViewport?.addEventListener('resize',resize,options);
  window.visualViewport?.addEventListener('scroll',resize,options);
  frame=requestAnimationFrame(sample);
  return {scheduleDeadline,stop(){
    listeners.abort(); cancelAnimationFrame(frame); clearTimeout(timer);
    if(observer){ recordTasks(observer.takeRecords()); observer.disconnect(); }
  }};
}
