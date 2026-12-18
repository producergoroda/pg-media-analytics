function installPG() { runPG_(true); }
function syncPG() { runPG_(false); }
function stopPG() {
  ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='syncPG').forEach(t=>ScriptApp.deleteTrigger(t));
}
function runPG_(install) {
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props=PropertiesService.getUserProperties();
    const id=props.getProperty('pgBook');
    if(!id && !install) throw Error('Запустите installPG');
    const book=id?SpreadsheetApp.openById(id):SpreadsheetApp.create('PG Media Analytics · YouTube · UC1ch4tjW3uqyrYhiXmoYVMQ');
    if(!id) props.setProperty('pgBook',book.getId());
    exportPG(book);
    SpreadsheetApp.flush();
    if(install){
      const viewer='__PG_VIEWER__';
      if(!viewer.includes('@')) throw Error('Укажите адрес подключённого Диска');
      book.addViewer(viewer);
      const triggers=ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='syncPG');
      if(!triggers.length) ScriptApp.newTrigger('syncPG').timeBased().everyDays(1).atHour(8).inTimezone('Asia/Yekaterinburg').create();
      triggers.slice(1).forEach(t=>ScriptApp.deleteTrigger(t));
    }
  } finally {lock.releaseLock();}
}
function exportPG(book) {
  if (typeof YouTubeAnalytics === 'undefined') throw new Error('Сервисы → + → YouTube Analytics API → Добавить. Затем снова нажмите «Выполнить».');
  const start = '2026-09-01', end = '2026-11-30';
  const channel = 'UC1ch4tjW3uqyrYhiXmoYVMQ';
  const fields = ['views','estimatedMinutesWatched','subscribersGained','subscribersLost','likes','comments','shares'];
  const labels = ['Просмотры','Минуты просмотра','Подписки','Отписки','Лайки','Комментарии','Поделились'];
  const query = (a,b,dimension) => {
    const params = {ids:'channel=='+channel,startDate:a,endDate:b,metrics:fields.join(',')};
    if (dimension) Object.assign(params,{dimensions:dimension,sort:dimension==='day'?'day':'-views',maxResults:200});
    const result = YouTubeAnalytics.Reports.query(params);
    const expected = dimension ? [dimension,...fields] : fields;
    if ((result.columnHeaders||[]).map(h=>h.name).join(',')!==expected.join(',')) throw new Error('Неожиданные столбцы YouTube.');
    const rows = result.rows || [];
    for (const row of rows) {
      if (row.length!==expected.length || row.slice(dimension?1:0).some(x=>!Number.isFinite(x)||x<0)) throw new Error('Не все показатели получены.');
    }
    return rows;
  };
  const total = (a,b) => {
    const r = query(a,b);
    return r.length===1 ? r[0] : fields.map(()=> '');
  };
  const season = total(start,end);
  if (season[0]==='') throw new Error('Google не вернул итог для канала ПГ.');
  const summary = [['Период',...labels],['Сентябрь',...total(start,'2026-09-30')],
    ['Октябрь',...total('2026-10-01','2026-10-31')],['Ноябрь',...total('2026-11-01',end)],['Осень',...season]];
  const dates = Array.from({length:91},(_,i)=>new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10));
  const map = new Map();
  for (const [day,...values] of query(start,end,'day')) {
    if (!dates.includes(day)||map.has(day)) throw new Error('Ошибка даты в отчёте.');
    map.set(day,values);
  }
  const days = [['Дата YouTube',...labels],...dates.map(day=>[day,...(map.get(day)||fields.map(()=>''))])];
  const check = (rows) => [0,2,3].every(i=>rows.every(r=>Number.isFinite(r[i])) && rows.reduce((a,r)=>a+r[i],0)===season[i]);
  const checkMonths = check(summary.slice(1,4).map(r=>r.slice(1)));
  const checkDays = check(Array.from(map.values()));
  let videos=[], videoStatus='';
  try {
    videos=query(start,end,'video').map(([id,...v])=>{
      if(!/^[a-zA-Z0-9_-]{11}$/.test(id)) throw new Error();
      return ['https://www.youtube.com/watch?v='+id,...v];
    });
    videoStatus = videos.length===200?'Лимит 200 видео':String(videos.length);
  } catch(e) {videoStatus='Нет детализации';}
  const control = [['Проверка','Результат'],['Канал',channel],['Начало',start],['Конец',end],['Дней с данными',map.size],
    ['Сумма месяцев',checkMonths?'Совпадает':'Проверить'],['Сумма доступных дней',checkDays?'Совпадает':'Проверить'],
    ['Видео за период',videoStatus],['Сверка','Просмотры, подписки и отписки'],['Пропуски','Пустые ячейки не означают ноль']];
  const history=[['Дата YouTube',...labels]];
  const today=Date.parse(Utilities.formatDate(new Date(),'America/Los_Angeles','yyyy-MM-dd'));
  const iso=ms=>new Date(ms).toISOString().slice(0,10);
  const dayMs=86400000;
  for(let a=Date.parse('2026-12-01');a<today;a+=180*dayMs){
    const b=Math.min(today-dayMs,a+179*dayMs);
    for(const [day,...values] of query(iso(a),iso(b),'day')){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day<iso(a)||day>iso(b)||map.has(day)) throw Error('Дата вне запроса');
      map.set(day,values);
    }
  }
  for(let x=Date.parse(start);x<today;x+=dayMs) history.push([iso(x),...(map.get(iso(x))||fields.map(()=>''))]);
  if(!map.size) throw Error('Нет данных по дням');
  control.push(['Сбор UTC',new Date().toISOString()],['Последние данные',Array.from(map.keys()).sort().pop()]);
  const tabs=[['ПГ • Итоги',summary],['ПГ • Дни',days],['ПГ • Видео',[['Видео',...labels],...videos]],['ПГ • История',history],['ПГ • Проверка',control]];
  const sig='PG YouTube Analytics • '+channel;
  for(const [name] of tabs){
    const sheet=book.getSheetByName(name);
    if(sheet && sheet.getRange('A1').getNote()!==sig) throw new Error('Уже занят лист '+name+'. Используйте пустую таблицу.');
  }
  for(const [name,data] of tabs){
    const sheet=book.getSheetByName(name)||book.insertSheet(name);
    sheet.getRange('A1').setNote(sig);
    const n=data[0].length;
    const old=sheet.getLastRow();
    if(name==='ПГ • Видео' && videoStatus==='Нет детализации' && old>1) continue;
    if(data.length>sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(),data.length-sheet.getMaxRows());
    if(name==='ПГ • История'||name==='ПГ • Дни'){
      sheet.getRange(1,1,data.length,1).setNumberFormat('@');
      if(old>1){
        const prev=sheet.getRange(1,1,old,n).getValues();
        for(let i=1;i<old && i<data.length;i++){
          if(data[i][1]==='' && prev[i][0]===data[i][0] && Number.isFinite(prev[i][1])) data[i]=prev[i];
        }
      }
    }
    sheet.getRange(1,1,data.length,n).setValues(data);
    if(old>data.length) sheet.getRange(data.length+1,1,old-data.length,n).clearContent();
    sheet.setFrozenRows(1);
    sheet.getRange(1,1,1,n).setBackground('#172a2a').setFontColor('white').setFontWeight('bold');
    sheet.setColumnWidths(1,n,164);
    sheet.setColumnWidth(1,name==='ПГ • Видео'?395:215);
    if(n===2) sheet.setColumnWidth(2,340);
  }
}
