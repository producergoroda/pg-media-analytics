const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(__dirname+'/Auto.gs','utf8');
for (const mode of ['full','gap','duplicate','other','videoFail']) {
  const tabs={};
  const book={getSheetByName:n=>tabs[n],insertSheet:n=>tabs[n]={
    getRange(){return this},getMaxRows(){return 1000},setNumberFormat(){},getValues(){return this.data},setNote(v){this.note=v},getNote(){return this.note},
    getLastRow(){return this.data?.length||0},setValues(data){this.data=data},
    setFrozenRows(){},setBackground(){return this},setFontColor(){return this},
    setFontWeight(){},setColumnWidths(){},setColumnWidth(){}},setActiveSheet(){},toast(){}};
  if(mode==='other')book.insertSheet('ПГ • Дни');
  function query(p){
    assert.equal(p.ids,'channel==UC1ch4tjW3uqyrYhiXmoYVMQ');
    const met=p.metrics.split(',');
    const n=(Date.parse(p.endDate)-Date.parse(p.startDate))/86400000+1;
    const columnHeaders=[...(p.dimensions?[p.dimensions]:[]),...met].map(name=>({name}));
    let rows=[met.map(()=>n)];
    if(p.dimensions==='day'){
      rows=Array.from({length:n},(_,i)=>[new Date(Date.parse(p.startDate)+86400000*i).toISOString().slice(0,10),...met.map(()=>1)]);
      if(mode==='gap')rows.splice(20,1);
      if(mode==='duplicate')rows.push(rows[0]);
    }
    if(p.dimensions==='video'){
      if(mode==='videoFail')throw Error();
      rows[0].unshift('iHDXZjbImR4');
    }
    return {columnHeaders,rows};
  }

  let id, count=0;
  const triggers=[];
  const script={getProjectTriggers:()=>triggers,deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),
    newTrigger:name=>({timeBased(){return this},everyDays(){return this},atHour(){return this},inTimezone(){return this},create(){triggers.push({getHandlerFunction:()=>name})}})};
  book.addViewer=v=>assert.equal(v,'reader@example.org');
  book.getId=()=>'private';
  const ctx=vm.createContext({ScriptApp:script,Utilities:{formatDate:()=> '2027-07-01'},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    PropertiesService:{getUserProperties:()=>({getProperty:()=>id,setProperty:(k,v)=>id=v})},
    SpreadsheetApp:{create:()=>{count++;return book},openById:i=>{assert.equal(i,'private');return book},flush(){}},
    YouTubeAnalytics:{Reports:{query}}});
  vm.runInContext(src.replace('__PG_VIEWER__','reader@example.org'),ctx);
  const run=()=>ctx.installPG();
  if(['duplicate','other'].includes(mode)){assert.throws(run);assert(!tabs['ПГ • Итоги']);continue}
  run();run();ctx.syncPG();
  assert.equal(count,1);assert.equal(triggers.length,1);
  assert.equal(tabs['ПГ • История'].data.at(-1)[0],'2027-06-30');
  ctx.stopPG();assert.equal(triggers.length,0);
  assert.equal(tabs['ПГ • Дни'].data.length,92);
  assert.equal(tabs['ПГ • Дни'].data[91][0],'2026-11-30');
  assert.equal(tabs['ПГ • Дни'].data[21][1],mode==='gap'?'':1);
  assert.equal(tabs['ПГ • Проверка'].data[6][1],mode==='gap'?'Проверить':'Совпадает');
  assert.equal(tabs['ПГ • Видео'].data.length,mode==='videoFail'?1:2);
}
console.log('5 scenarios passed');
