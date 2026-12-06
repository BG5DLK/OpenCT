import {deriveSeed,generateRow,STIMULI} from './protocol.mjs';

export class Run {
  constructor({config,phase,attempt,participantId,sessionId,startedUtc,device={}}) {
    Object.assign(this,{config:{...config},phase,attempt,participantId,sessionId,startedUtc,device});
    this.trialId=phase==='formal'?'formal':'practice-'+attempt;
    this.phaseSeed=deriveSeed(config.seed,phase==='formal'?'formal':'practice:'+attempt);
    this.state=phase==='formal'?'running':'practice';
    this.rows=[];
    this.events=[];
    this.frames=[];
    this.longTasks=[];
    this.qualityEvents=[];
    this.startedAt=null;
    this.deadline=null;
    this.endedAt=null;
    this.finishedHandlingAt=null;
    this.reason=null;
  }
  get active() {return this.state==='running'||this.state==='practice';}
  get current() {return this.rows.at(-1)??null;}
  planNext() {
    if(!this.active||(this.current&&this.current.state!=='submitted')) return null;
    const index=this.rows.length;
    if(this.phase==='practice'&&index>=this.config.practiceRows) return null;
    const id=this.trialId+'-r'+(index+1);
    const items=generateRow(this.config,this.phaseSeed,index).map((code,i)=>
      ({id:id+'-i'+(i+1),index:i+1,code,target:code===STIMULI[0],box:null,selected:false}));
    const row={id,index:index+1,items,state:'planned',onset:null,end:null,layout:null};
    this.rows.push(row);
    return row;
  }
  present(rowId,at,geometry) {
    const row=this.current;
    if(!this.active||row?.id!==rowId||row.state!=='planned') return false;
    if(this.deadline!==null&&at>=this.deadline) {this.end('deadline',at); return false;}
    if(this.startedAt===null){
      this.startedAt=at;
      if(this.phase==='formal') this.deadline=at+1000*this.config.duration;
    }
    row.state='presented';
    row.onset=at;
    const {boxes,...layout}=geometry;
    row.layout=layout;
    row.items.forEach((item,i)=>{item.box=boxes?.[i]??{
      x:layout.x+i*(layout.cell+layout.gap),y:layout.y,width:layout.cell,height:layout.cell
    };});
    return true;
  }
  checkInput(rowId,eventAt,handledAt) {
    if(!this.active) return 'closed';
    if(this.deadline!==null&&(handledAt>=this.deadline||eventAt>=this.deadline)) return 'late';
    if(this.current?.id!==rowId||this.current.state!=='presented') return 'stale_row';
    if(!Number.isFinite(eventAt)||!Number.isFinite(handledAt)||eventAt<this.current.onset||eventAt>handledAt) return 'stale_time';
    return null;
  }
  record(event,outcome) {
    this.events.push({...event,id:this.trialId+'-e'+(this.events.length+1),outcome});
    return outcome;
  }
  select(input) {
    if(!this.active) return 'closed';
    const event={...input,kind:'pointer'};
    let result=this.checkInput(input.rowId,input.eventAt,input.handledAt);
    if(!result&&!input.primary) result='non_primary';
    if(!result&&!['mouse','touch'].includes(input.pointerType)) result='unsupported_pointer';
    if(!result&&input.button!==0) result='non_primary';
    if(!result){
      const row=this.current, item=row.items.find(x=>x.id===input.itemId);
      if(!input.itemId) result='blank';
      else if(!item) result='stale_item';
      else if(!(input.clientX>=item.box.x&&input.clientX<item.box.x+item.box.width&&
          input.clientY>=item.box.y&&input.clientY<item.box.y+item.box.height)) result='outside_item';
      else if(item.selected) result='duplicate';
      else{
        item.selected=true;
        result=item.target?'correct':'incorrect';
      }
    }
    this.record(event,result);
    if(result==='late'&&input.handledAt>=this.deadline) this.end('deadline',input.handledAt);
    return result;
  }
  submit(rowId,handledAt,eventAt=handledAt) {
    if(!this.active) return 'closed';
    const result=this.checkInput(rowId,eventAt,handledAt)||'submitted';
    this.record({kind:'submit',rowId,handledAt,eventAt},result);
    if(result==='late'&&handledAt>=this.deadline) this.end('deadline',handledAt);
    if(result==='submitted'){
      const row=this.current;
      row.state='submitted';
      row.end=handledAt;
      if(this.phase==='practice'&&row.index===this.config.practiceRows) this.end('practice_complete',handledAt);
    }
    return result;
  }
  end(reason,at) {
    if(!this.active) return false;
    if(this.deadline!==null&&at>=this.deadline) reason='deadline';
    if(reason==='deadline'&&(this.deadline===null||at<this.deadline)) return false;
    const completed=reason==='deadline'||reason==='practice_complete';
    this.endedAt=reason==='deadline'?this.deadline:at;
    this.finishedHandlingAt=at;
    this.reason=reason;
    this.state=completed?'finished':'aborted';
    if(this.current?.state==='presented'){
      this.current.state=reason==='deadline'?'timed_out':'interrupted';
      this.current.end=this.endedAt;
    }
    return true;
  }
}
