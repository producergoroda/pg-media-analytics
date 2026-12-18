export const from = Date.parse('2026-09-01T00:00:00+03:00')/1000;
export const until = Date.parse('2026-12-01T00:00:00+03:00')/1000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function code(e) {
  const d = e?.error_data ?? e;
  const n = d?.error_reason?.error_code ?? d?.error_code ?? d?.error?.error_code;
  return Number.isInteger(n) ? n : 'unknown';
}
function diagnostic(e){
  const source=['api_error','client_error','auth_error','network','invalid_response'].includes(e?.error_type)
    ?e.error_type:'unknown';
  return {error_type:source,error_code:code(e)};
}

// Same fixed HTTPS base as VKCOM/vk-dev-agent-kit, packages/dev-mcp/src/config.ts.
// Neither launch arguments nor a Bridge response can change the destination.
const base='https://api.vk.ru/method/';
export function client(send,token,wait=sleep,http=fetch){
  const attempts=[];
  async function direct(method,params){
    if(!['stats.get','stats.getPostReach','groups.getById'].includes(method))throw Error();
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),15000);
    try{
      const response=await http(base+method,{
        method:'POST',body:new URLSearchParams(params),credentials:'omit',
        redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal
      });
      return await response.json();
    }catch{throw {error_type:'network'}}
    finally{clearTimeout(timer)}
  }
  async function api(method,params,control=false){
    const args={...params,v:'5.199',access_token:token};
    const stats=['stats.get','stats.getPostReach'].includes(method);
    let route=control?'https':'bridge';
    for(let i=0;;i++){
      await wait(380 + 1000*i);
      try {
        const r=route==='bridge'?await send('VKWebAppCallAPIMethod',{method,params:args}):await direct(method,args);
        if(r?.error)throw {error_type:'api_error',error_data:r.error};
        if(r?.response==null || (stats&&!Array.isArray(r.response))) throw {error_type:'invalid_response'};
        if(stats||control)attempts.push({method,route,ok:true});
        return r.response;
      } catch(e) {
        const err=diagnostic(e);
        if(stats||control)attempts.push({method,route,ok:false,...err});
        if(stats && route==='bridge' && err.error_code===3 && err.error_type!=='auth_error'){
          route='https';
          continue;
        }
        if(err.error_code!==6 || i>=2) throw err;
      }
    }
  }
  api.checkDirect=async id=>{
    const g=await api('groups.getById',{group_id:id},true);
    return (g.groups??g)[0]?.id===id;
  };
  api.attempts=attempts;
  return api;
}
function postSummary(p){
  const row={post_id:p.id,date:p.date};
  for(const key of ['views','likes','comments','reposts']){
    const count=p[key]?.count;
    if(Number.isSafeInteger(count)&&count>=0)row[key]=count;
  }
  return row;
}
const inside = t => t>=from && t<until;
const timestamp = t => /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t+'T00:00:00+03:00')/1000 : Number(t);

export const archiveId=233032708;
export async function collect(api,progress=()=>{},manual=[],archive=false){
  const target=archive?archiveId:'producergoroda';
  const g=await api('groups.getById',{group_id:target});
  const group=(g.groups??g)[0];
  const id=group?.id;
  if(!Number.isSafeInteger(id)||id<=0||(archive?id!==archiveId:group.screen_name?.toLowerCase()!=='producergoroda')) throw Error();
  const out={version:4,group_id:id,from,until_exclusive:until,timezone:'Europe/Moscow',
    collected_at:new Date().toISOString(),days:[],posts:[],reach:[],errors:[],checks:{},attempts:api.attempts??[]};
  if(typeof group.name==='string')out.group_name=group.name;
  if([0,1].includes(group.is_admin))out.checks.is_admin=Boolean(group.is_admin);
  const fail=(method,e,ids)=>out.errors.push({method,code:code(e),source:diagnostic(e).error_type,ids});
  const daily={group_id:id,timestamp_from:from,timestamp_to:until-1,interval:'day',intervals_count:91,extended:1};
  progress('Запрашиваем статистику сообщества…');
  try{
    const rows=await api('stats.get',daily);
    out.days=rows.filter(x=>inside(timestamp(x.period_from)));
    out.checks.daily=true;
  }catch(e){fail('stats.get',e)}
  const posts=new Map();
  let probe;
  const dates=[];
  try{
    for(let offset=0;;offset+=100){
      progress('Проверяем стену · найдено записей '+posts.size);
      const page=await api('wall.get',{owner_id:-id,offset,count:100,filter:'owner'});
      if(offset===0&&Number.isSafeInteger(page.count))out.checks.wall_owner_total=page.count;
      if(!Array.isArray(page.items))throw {error_type:'invalid_response'};
      let past=false;
      for(const p of page.items){
        if(p.owner_id!==-id||!Number.isSafeInteger(p.id)||p.id<=0) continue;
        probe??=p.id;
        if(Number.isSafeInteger(p.date)&&!p.is_pinned)dates.push(p.date);
        if(!p.is_pinned && p.date<from) past=true;
        if(inside(p.date)) posts.set(p.id,postSummary(p));
      }
      if(past||!page.items.length||offset+page.items.length>=page.count)break;
      if(offset>=99900)throw Error();
    }
    out.checks.wall=true;
  }catch(e){fail('wall.get',e)}
  // Known September links from the association's register. Use only live VK
  // responses, verify owner and date, and never inject archived view counts.
  if(archive){
    const missing=[106,107,108,109].filter(n=>!posts.has(n));
    if(missing.length){
      try{
        const data=await api('wall.getById',{posts:missing.map(n=>'-'+id+'_'+n).join(',')});
        for(const p of data.items??data){
          if(p.owner_id===-id && missing.includes(p.id) && inside(p.date))posts.set(p.id,postSummary(p));
        }
      }catch(e){fail('wall.getById',e,missing)}
    }
    out.checks.archive_matches=[106,107,108,109].filter(n=>posts.has(n)).length;
  }
  for(const post_id of manual){
    if(posts.has(post_id)) continue;
    try{
      const data=await api('wall.getById',{posts:'-'+id+'_'+post_id});
      const p=(data.items??data)[0];
      if(p?.owner_id===-id && p.id===post_id && inside(p.date))posts.set(p.id,postSummary(p));
      else probe=post_id;
    }catch(e){probe=post_id;fail('wall.getById',e,[post_id])}
  }
  out.posts=[...posts.values()];
  if(dates.length)out.checks.wall_range=[dates.reduce((a,b)=>Math.min(a,b)),dates.reduce((a,b)=>Math.max(a,b))];
  const ids=[...posts.keys()];
  if(!ids.length && probe){
    out.checks.probe_outside_selection=true;
    ids.push(probe);
  }
  if(!ids.length)out.checks.reach='no_id';
  for(let i=0;i<ids.length;i+=30){
    const batch=ids.slice(i,i+30);
    progress('Запрашиваем охват · '+(i+1)+'–'+(i+batch.length)+' из '+ids.length);
    try{
      const rows=await api('stats.getPostReach',{owner_id:-id,post_ids:batch.join(',')});
      if(!Array.isArray(rows))throw Error();
      out.checks.reach=posts.size?'called':'probe_only';
      out.reach.push(...rows.filter(x=>batch.includes(Number(x.post_id))&&posts.has(Number(x.post_id))));
    }catch(e){
      fail('stats.getPostReach',e,batch);
      if([3,5,7,15,27,28].includes(code(e))||['config','network'].includes(e?.error_type))break;
    }
  }
  if(out.checks.daily){
    try{
      await api('stats.get',{...daily,timestamp_from:until-86400,intervals_count:1});
      out.checks.reuse=true;
    }catch(e){fail('stats.get.repeat',e)}
  }
  if(!out.checks.daily){
    try{
      const again=await api('groups.getById',{group_id:target});
      out.checks.group_reuse=(again.groups??again)[0]?.id===id;
    }catch(e){fail('groups.getById.repeat',e)}
  }
  if(api.checkDirect && out.attempts.some(a=>a.route==='https') && !out.attempts.some(a=>a.route==='https'&&a.ok)){
    try{out.checks.https_group_match=await api.checkDirect(id)}
    catch(e){fail('groups.getById.https',e)}
  }
  return out;
}

export async function collectBoth(makeClient,progress,manual){
  let current;
  try{current=await collect(makeClient(),progress,manual)}
  catch(e){current={version:4,checks:{},posts:[],days:[],reach:[],attempts:[],errors:[{method:'groups.getById',code:code(e)}]}}
  if(current.group_id!==archiveId){
    try{
      current.archive=await collect(makeClient(),msg=>progress('Стена '+archiveId+' · '+msg),[],true);
    }catch(e){current.archive={group_id:archiveId,unavailable:true,code:code(e)}}
  }
  return current;
}
