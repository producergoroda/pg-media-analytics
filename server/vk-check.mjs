// Anonymous connection test. No credentials, response bodies, metrics or artifacts in CI logs.
import {setTimeout as delay} from 'node:timers/promises';
const id=233032708;
const requests=[
  ['groups.getById',{group_id:'producer_goroda'}],
  ['wall.get',{owner_id:-id,filter:'owner',count:1}],
  ['stats.get',{group_id:id,interval:'day',intervals_count:1}],
  ['stats.getPostReach',{owner_id:-id,post_ids:'106'}]
];
let reached=0;
for(const [method,params] of requests){
  try{
    const r=await fetch('https://api.vk.ru/method/'+method,{
      method:'POST',body:new URLSearchParams({...params,v:'5.199'}),
      redirect:'error',credentials:'omit',signal:AbortSignal.timeout(15000)
    });
    const data=await r.json().catch(()=>null);
    const error=data?.error?.error_code;
    const valid=Number.isInteger(error)||data?.response!=null;
    if(valid)reached++;
    console.log('VK probe',method,'HTTP',r.status,Number.isInteger(error)?'API error '+error:valid?'response':'not an API response');
  }catch{console.log('VK probe',method,'network failure')}
  await delay(550);
}
for(const page of ['producer_goroda','wall-233032708_106']){
  try{
    const r=await fetch('https://vk.ru/'+page,{signal:AbortSignal.timeout(15000),credentials:'omit'});
    const html=await r.text();
    const marker=html.includes('wall-233032708_')||html.includes('club233032708');
    console.log('VK public',page,'HTTP',r.status,'redirect',r.redirected,'group marker',marker);
  }catch{console.log('VK public',page,'network failure')}
}
console.log('VK API transport responses',reached,'of',requests.length,'; no authenticated access tested');
if(reached!==requests.length)process.exitCode=1;
