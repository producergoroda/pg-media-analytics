import {client,collect,code} from './collect.js?v=3';
const $=id=>document.getElementById(id);
const show=s=>{$('status').textContent=s};
const bridge=window.vkBridge;
const app=54975640;
const params=new URLSearchParams(location.search);
const native=bridge?.isWebView()||!!window.ReactNativeWebView;
const allowed=o=>/^https:\/\/([a-z0-9-]+\.)*vk\.(com|ru)$/.test(o);
let parentOrigin;
if(parent!==window){
  parentOrigin=location.ancestorOrigins?.[0] || (document.referrer && new URL(document.referrer).origin);
  addEventListener('message',e=>{
    if(e.source!==parent || !allowed(e.origin) || (parentOrigin && parentOrigin!==e.origin)){
      e.stopImmediatePropagation();
    }else parentOrigin=e.origin;
  },true);
}
async function send(name,args){
  let timer;
  try{
    return await Promise.race([bridge.send(name,args),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject({error_code:-1}),name==='VKWebAppGetAuthToken'?120000:20000);
    })]);
  }finally{clearTimeout(timer)}
}
function describe(n){
  return ({5:'токен недействителен',6:'лимит запросов',7:'нет прав',15:'доступ закрыт',100:'проверьте параметры','-1':'нет ответа VK',unknown:'нет ответа или отказ'})[n] || 'ошибка VK № '+n;
}
let previousGrant=null;
async function init(){
  if(!bridge || Number(params.get('vk_app_id'))!==app || (!native && (parent===window || (parentOrigin && !allowed(parentOrigin))))){
    show('Войдите в аккаунт с доступом к статистике сообщества и откройте мини-приложение.');
    return;
  }
  try{
    await send('VKWebAppInit',{});
    if(!native && !allowed(parentOrigin))throw Error();
    $('open').hidden=true;
    $('actions').hidden=false;
    show('VK Bridge подключён. Подтвердите доступ к статистике.');
    // Check existing consent without requesting a token. Older clients may lack this method.
    try{
      const data=await send('VKWebAppCheckAllowedScopes',{scopes:'stats'});
      const permission=data.result?.find(x=>x.scope==='stats');
      if(typeof permission?.allowed==='boolean' && !$('start').disabled){
        previousGrant=permission.allowed;
        if(previousGrant){
          show('Разрешение stats уже выдано. Проверьте доступ к данным.');
          $('start').textContent='Получить данные';
        }
      }
    }catch{}
  }catch{show('VK Bridge не ответил. Откройте приложение заново внутри ВКонтакте.')}
}
$('start').onclick=async()=>{
  const post=$('post').value.trim();
  if(post && !/^[1-9]\d{0,11}$/.test(post))return show('Введите положительный номер записи.');
  const link=$('download');
  if(link.href)URL.revokeObjectURL(link.href);
  link.hidden=true;
  $('start').disabled=true;
  let stage='Авторизация';
  try{
    show('Ожидаем разрешение stats…');
    const auth=await send('VKWebAppGetAuthToken',{app_id:app,scope:'stats'});
    if(!auth.access_token || auth.status===false || (typeof auth.scope==='string' && !auth.scope.split(/[,\s]+/).includes('stats'))){
      return show('VK не выдал право stats. Проверьте разрешения приложения.');
    }
    stage='groups.getById';
    const result=await collect(client(send,auth.access_token),show,post?[Number(post)]:[]);
    const check=result.checks;
    check.stats_previously_allowed=previousGrant;
    check.expires_reported_by_vk=Number.isSafeInteger(auth.expires)?auth.expires:null;
    stage='Подготовка файла';
    const lines=['Авторизация прошла успешно.',
      'Стена · записей за период — '+result.posts.length+(check.wall?'':' (проверена не полностью)')];
    if(Number.isInteger(check.wall_owner_total))lines.push('Всего записей сообщества по данным VK — '+check.wall_owner_total);
    if(check.probe_outside_selection)lines.push('Охват проверяем на одной записи вне выборки. В отчёт она не входит.');
    if(check.wall_range){
      const fmt=t=>new Date((t+10800)*1000).toISOString().slice(0,10);
      lines.push('Проверены даты на стене · '+check.wall_range.map(fmt).join(' — '));
    }
    const seen=new Set();
    for(const a of result.attempts){
      const route=a.route==='https'?'HTTPS':'Bridge';
      const reason=({network:'сеть или CORS',invalid_response:'неожиданный ответ'})[a.error_type]
        ?? (a.error_type+' № '+a.error_code+(a.error_type==='api_error'&&a.error_code===3?' (неизвестный метод)':''));
      const label=a.method+' · '+route+' · '+(a.ok?'успешно':reason);
      if(!seen.has(label))lines.push(label);
      seen.add(label);
    }
    if(check.daily)lines.push('Дневных интервалов — '+result.days.length);
    if(check.reach==='called')lines.push('Охват получен для '+result.reach.length+' из '+result.posts.length+' записей.');
    if(check.reach==='no_id')lines.push('Для проверки охвата нужен ID записи.');

    lines.push(check.daily?'Повтор stats.get · '+(check.reuse?'успешен':'ошибка'):
      'Повтор stats.get не выполнялся.'+(check.group_reuse?' Повтор groups.getById успешен.':''));
    for(const e of result.errors)if(!e.method.startsWith('stats.'))lines.push(e.method+' · '+describe(e.code));
    if(result.reach.length)lines.push('Охват указан на момент запроса для публикаций за выбранный период.');
    show(lines.join('\n'));
    const json=JSON.stringify(result,(key,v)=>/token|secret|request_params|authorization/i.test(key)?undefined:v,2);
    if(json.includes(auth.access_token))throw Error();
    link.href=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    link.hidden=false;
  }catch(e){show(stage+' · '+describe(code(e)))}
  finally{$('start').disabled=false;$('start').textContent='Повторить проверку'}
};
init();
