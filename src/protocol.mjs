export const DEFAULTS=Object.freeze({duration:180,practiceRows:3,items:12,targets:4});
export const VERSIONS=Object.freeze({app:'1.1.0',protocol:'1',random:'fnv1a32-xorshift32-v1',score:'ct-1.1.0',schema:'ct-1.0.0'});
export const STIMULI=['3-above','3-below','8-above','8-below'];
export const SIZE=Object.freeze({cell:56,gap:8,margin:12,y:120,minHeight:245});
export const layoutWidth=n=>n*SIZE.cell+(n-1)*SIZE.gap;
export const layoutFits=(layout,width,height,offsetLeft=0,offsetTop=0)=>
  width>=layout.width+2*SIZE.margin && height>=SIZE.minHeight &&
  layout.x>=offsetLeft+SIZE.margin && layout.y>=offsetTop &&
  layout.x+layout.width<=offsetLeft+width-SIZE.margin &&
  layout.y+SIZE.cell+60<=offsetTop+height;

export function configFrom(fields={}) {
  const config={}, errors=[];
  const limits={duration:[1,3600],practiceRows:[1,30],items:[4,24],targets:[1,23]};
  for(const [key,[min,max]] of Object.entries(limits)){
    const value=fields[key]==null?DEFAULTS[key]:Number(fields[key]);
    if(!Number.isInteger(value)||value<min||value>max) errors.push(key);
    config[key]=value;
  }
  if(config.targets>=config.items&&!errors.includes('targets')) errors.push('targets');
  config.seed=String(fields.seed??'').trim();
  if(config.seed.length>128) errors.push('seed');
  config.protocolId=Object.keys(DEFAULTS).every(k=>config[k]===DEFAULTS[k])?'CT-NCT-01':'CT-NCT-CUSTOM';
  config.protocolVersion=VERSIONS.protocol;
  return {config,errors};
}

export function freshSeed() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join('');
}
export function deriveSeed(seed,scope) {
  let state=2166136261;
  for(const byte of new TextEncoder().encode(JSON.stringify([seed,scope]))) {
    state=Math.imul(state^byte,16777619);
  }
  return (state>>>0)||1;
}
export function random(seed) {
  let state=seed||1;
  return ()=>{
    state^=state<<13; state^=state>>>17; state^=state<<5;
    return (state>>>0)/4294967296;
  };
}
export function generateRow(config,phaseSeed,index) {
  const distractors=config.items-config.targets;
  const counts=Array(3).fill(Math.floor(distractors/3));
  for(let i=0;i<distractors%3;i++) counts[(i+index)%3]++;
  const row=Array(config.targets).fill(STIMULI[0]);
  counts.forEach((n,i)=>row.push(...Array(n).fill(STIMULI[i+1])));
  const rnd=random(deriveSeed(phaseSeed,index));
  for(let i=row.length-1;i>0;i--){
    const j=Math.floor(rnd()*(i+1));
    [row[i],row[j]]=[row[j],row[i]];
  }
  return row;
}

export function protocolFingerprint(config){
  const payload=JSON.stringify([config.protocolId,config.protocolVersion,VERSIONS.random,
    config.duration,config.practiceRows,config.items,config.targets,SIZE.cell,SIZE.gap,SIZE.y]);
  let hash=0xcbf29ce484222325n;
  for(const byte of new TextEncoder().encode(payload)) hash=BigInt.asUintN(64,(hash^BigInt(byte))*0x100000001b3n);
  return hash.toString(16).padStart(16,'0');
}
