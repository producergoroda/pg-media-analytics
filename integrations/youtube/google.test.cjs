const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync(__dirname+'/Google.gs','utf8');
for (const mode of ['full','gap','duplicate','other','videoFail']) {
  const tabs={};
  const book={getSheetByName:n=>tabs[n],insertSheet:n=>tabs[n]={
    getRange(){return this},setNote(v){this.note=v},getNote(){return this.note},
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
  const run=()=>vm.runInNewContext(src+';exportPG()', {SpreadsheetApp:{getActiveSpreadsheet:()=>book},YouTubeAnalytics:{Reports:{query}}});
  if(['duplicate','other'].includes(mode)){assert.throws(run);assert(!tabs['ПГ • Итоги']);continue}
  run();run();
  assert.equal(tabs['ПГ • Дни'].data.length,92);
  assert.equal(tabs['ПГ • Дни'].data[91][0],'2026-11-30');
  assert.equal(tabs['ПГ • Дни'].data[21][1],mode==='gap'?'':1);
  assert.equal(tabs['ПГ • Проверка'].data[6][1],mode==='gap'?'Проверить':'Совпадает');
  assert.equal(tabs['ПГ • Видео'].data.length,mode==='videoFail'?1:2);
}
console.log('5 scenarios passed');
