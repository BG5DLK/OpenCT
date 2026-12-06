import {readFile,writeFile} from 'node:fs/promises';
const here=new URL('./',import.meta.url);
const read=file=>readFile(new URL(file,here),'utf8');
const modules=['protocol','runner','quality','scoring','export','timing','language','report','app'];
const fragments=await Promise.all(modules.map(async name=>{
  const code=await read('src/'+name+'.mjs');
  return '// '+name+'\n'+code.replace(/^import .+;\n/gm,'').replace(/^export /gm,'');
}));
const script="'use strict';\n(()=>{\n"+fragments.join('\n')+'\n})();';
const template=await read('src/template.html'),css=await read('src/styles.css');
if(/<\/script/i.test(script)) throw new Error('Inline script contains a closing tag');
await writeFile(new URL('Open_CT.html',here),template.replace('/* @styles */',()=>css).replace('/* @scripts */',()=>script));
