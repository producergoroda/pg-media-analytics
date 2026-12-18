export const from = Date.parse('2026-09-01T00:00:00+03:00')/1000;
export const until = Date.parse('2026-12-01T00:00:00+03:00')/1000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export function code(e) {
  const d = e?.error_data ?? e;
  const n = d?.error_reason?.error_code ?? d?.error_code ?? d?.error?.error_code;
  return Number.isInteger(n) ? n : 'unknown';
}
export function client(send,token,wait=sleep){
  return async (method,params)=>{
    for(let i=0;;i++){
      await wait(380 + 1000*i);
      try {
        const r=await send('VKWebAppCallAPIMethod',{method,params:{...params,v:'5.199',access_token:token}});
        if(r.error) throw r.error;
        if(r.response==null) throw Error();
        return r.response;
      } catch(e) {
        const n=code(e);
        if(n!==6 || i>=2) throw {error_code:n};
      }
    }
  };
}
const inside = t => t>=from && t<until;
const timestamp = t => /^\d{4}-\d\d-\d\d$/.test(t) ? Date.parse(t+'T00:00:00+03:00')/1000 : Number(t);

export async function collect(api,progress=()=>{},manual=[]){
  const g=await api('groups.getById',{group_id:'producergoroda'});
  const group=(g.groups??g)[0];
  const id=group?.id;
  if(!Number.isSafeInteger(id)||id<=0||group.screen_name?.toLowerCase()!=='producergoroda') throw Error();
  const out={group_id:id,from,until_exclusive:until,timezone:'Europe/Moscow',
    collected_at:new Date().toISOString(),days:[],posts:[],reach:[],errors:[],checks:{}};
  const fail=(method,e,ids)=>out.errors.push({method,code:code(e),ids});
  const daily={group_id:id,timestamp_from:from,timestamp_to:until-1,interval:'day',intervals_count:91,extended:1};
  progress('Запрашиваем статистику сообщества…');
  try{
    const rows=await api('stats.get',daily);
    out.days=rows.filter(x=>inside(timestamp(x.period_from)));
    out.checks.daily=true;
  }catch(e){fail('stats.get',e)}
  const posts=new Map();
  let probe;
  try{
    for(let offset=0;;offset+=100){
      progress('Проверяем стену · найдено записей '+posts.size);
      const page=await api('wall.get',{owner_id:-id,offset,count:100,filter:'owner'});
      let past=false;
      for(const p of page.items){
        if(p.owner_id!==-id||!Number.isSafeInteger(p.id)||p.id<=0) continue;
        probe??=p.id;
        if(!p.is_pinned && p.date<from) past=true;
        if(inside(p.date)) posts.set(p.id,p.date);
      }
      if(past||!page.items.length||offset+page.items.length>=page.count)break;
      if(offset>=99900)throw Error();
    }
    out.checks.wall=true;
  }catch(e){fail('wall.get',e)}
  for(const post_id of manual){
    if(posts.has(post_id)) continue;
    try{
      const data=await api('wall.getById',{posts:'-'+id+'_'+post_id});
      const p=(data.items??data)[0];
      if(p?.owner_id===-id && p.id===post_id && inside(p.date))posts.set(p.id,p.date);
      else probe=post_id;
    }catch(e){probe=post_id;fail('wall.getById',e,[post_id])}
  }
  out.posts=Array.from(posts,([post_id,date])=>({post_id,date}));
  const ids=[...posts.keys()];
  if(!ids.length && probe) ids.push(probe);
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
      if([5,7,15,27,28].includes(code(e)))break;
    }
  }
  if(out.checks.daily){
    try{
      await api('stats.get',{...daily,timestamp_from:until-86400,intervals_count:1});
      out.checks.reuse=true;
    }catch(e){fail('stats.get.repeat',e)}
  }
  return out;
}
