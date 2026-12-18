import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,client,from,until} from '../web/collect.js';
const group={groups:[{id:233032708,screen_name:'producer_goroda'}]};
const post=(id,date)=>({id,date,owner_id:-233032708});
test('MSK boundaries, pinned post, pagination, batching, repeat',async()=>{
  assert.equal(until-from,91*86400);
  const sizes=[];
  let times=0;
  const r=await collect(async(m,p)=>{
    if(m==='groups.getById')return group;
    if(m==='stats.get'){
      assert.equal(p.timestamp_to,until-1);
      assert.equal(p.group_id,233032708);
      times++;
      return [from-1,from,until-1,until].map(period_from=>({period_from}));
    }
    if(m==='wall.getById')return [];
    assert.equal(p.owner_id,-233032708);
    if(m==='wall.get')return {count:102,items:p.offset?[post(101,from),post(102,from-1)]:
      [{...post(1,from-10),is_pinned:1},post(2,until),...Array.from({length:98},(_,i)=>post(i+3,until-1))]};
    assert.equal(m,'stats.getPostReach');
    const ids=p.post_ids.split(',');
    sizes.push(ids.length);
    return ids.map(post_id=>({post_id}));
  });
  assert.equal(r.days.length,2);
  assert.equal(times,2);
  assert.equal(r.reach.length,99);
  assert.deepEqual(sizes,[30,30,30,9]);
});
test('partial errors keep data and discard raw diagnostics',async()=>{
  const r=await collect(async m=>{
    if(m==='groups.getById')return group;
    if(m==='stats.get')return [{period_from:'2026-09-01'}];
    throw {error_data:{error_reason:{error_code:15,request_params:['sensitive']}}};
  },()=>{},[22]);
  assert.equal(r.days.length,1);
  assert.equal(r.errors.at(-1).method,'stats.getPostReach');
  assert.equal(r.errors.at(-1).code,15);
  assert(!JSON.stringify(r).includes('sensitive'));
});
test('rate limit retries bounded',async()=>{
  let count=0;
  const api=client(async()=>{count++;throw {error_data:{error_code:6}}},'dummy',async()=>{});
  await assert.rejects(api('stats.get',{}),e=>e.error_code===6);
  assert.equal(count,3);
});
test('no wall records, no false reach success',async()=>{
  const r=await collect(async m=>m==='groups.getById'?group:m==='wall.get'?{items:[],count:0}:[]);
  assert.equal(r.checks.reach,'no_id');
});
test('Bridge error 3 uses token only in a POST to the fixed VK API',async()=>{
  const send=async name=>{
    if(name==='VKWebAppGetConfig')return {api_host:'https://api.vk.ru/'};
    throw {error_type:'client_error',error_data:{error_code:3,error_reason:'private'}};
  };
  const api=client(send,'private',async()=>{},async(url,opts)=>{
    assert.equal(url,'https://api.vk.ru/method/stats.get');
    assert.equal(opts.method,'POST');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.body.get('access_token'),'private');
    return {json:async()=>({response:[{period_from:from}]})};
  });
  assert.equal((await api('stats.get',{})).length,1);
  assert.equal(api.attempts[0].error_type,'client_error');
  assert.equal(api.attempts[1].route,'https');
  assert(!JSON.stringify(api.attempts).includes('private'));
});
test('untrusted host refused, wall counters retained on error 3',async()=>{
  const requests=[];
  const api=client(async(name,args)=>{
    if(name==='VKWebAppGetConfig')return {api_host:'https://api.vk.ru.example.org'};
    if(args.method==='groups.getById')return {response:group};
    if(args.method==='wall.getById')return {response:[]};
    if(args.method==='wall.get')return {response:{items:[{...post(1,from),views:{count:11},likes:{count:0},text:'private'}],count:1}};
    throw {error_type:'api_error',error_data:{error_code:3,request_params:['private']}};
  },'private',async()=>{},async url=>{
    requests.push(url);
    return {json:async()=>url.endsWith('groups.getById')?{response:group}:{error:{error_code:3,request_params:['private']}}};
  });
  const result=await collect(api);
  assert.deepEqual(requests,['stats.get','stats.getPostReach','groups.getById'].map(m=>'https://api.vk.ru/method/'+m));
  assert.equal(result.checks.https_group_match,true);
  assert.equal(result.checks.group_reuse,true);
  assert.equal(result.checks.reuse,undefined);
  assert.equal(result.posts[0].views,11);
  assert.equal(result.posts[0].likes,0);
  assert.equal(result.errors[0].source,'api_error');
  assert.equal(result.attempts[0].error_type,'api_error');
  assert(!JSON.stringify(result).includes('private'));
});
test('absent config and December-only wall do not contaminate the autumn report',async()=>{
  const api=client(async(name,args)=>{
    assert.equal(name,'VKWebAppCallAPIMethod');
    if(args.method==='groups.getById')return {response:group};
    if(args.method==='wall.getById')return {response:[]};
    if(args.method==='wall.get')return {response:{items:[post(1,until+604800)],count:1}};
    throw {error_type:'api_error',error_data:{error_code:3}};
  },'fixture',async()=>{},async url=>({json:async()=>({response:url.endsWith('PostReach')?[{post_id:1,reach_total:42}]:[{period_from:from}]})}));
  const r=await collect(api);
  assert.equal(r.checks.wall_owner_total,1);
  assert.equal(r.checks.reach,'probe_only');
  assert.equal(r.checks.reuse,true);
  assert.equal(r.days.length,1);
  assert.deepEqual(r.reach,[]);
  assert.deepEqual(r.posts,[]);
});
test('validate archived post IDs when the handle matches',async()=>{
  const {archiveId}=await import('../web/collect.js');
  const r=await collect(async(m,p)=>{
    if(m==='groups.getById'){
      assert.equal(p.group_id,'producer_goroda');
      return {groups:[{id:archiveId,screen_name:p.group_id}]};
    }
    if(m==='wall.get')return {count:1,items:[{id:1,owner_id:p.owner_id,date:until+1}]};
    if(m==='wall.getById')return {items:[{owner_id:-archiveId,id:106,date:from,views:{count:33}},{owner_id:-14,id:107,date:from},{owner_id:-archiveId,id:108,date:until}]};
    throw {error_code:3};
  },()=>{},[]);
  assert.equal(r.checks.archive_id_match,true);
  assert.equal(r.checks.archive_matches,1);
  assert.deepEqual(r.posts,[{post_id:106,date:from,views:33}]);
});
test('stop before collection if VK returns the previous handle',async()=>{
  const calls=[];
  await assert.rejects(collect(async(m,p)=>{
    calls.push([m,p.group_id]);
    return {groups:[{id:244032903,screen_name:'producergoroda'}]};
  }));
  assert.deepEqual(calls,[['groups.getById','producer_goroda']]);
});

test('stop if the correct handle is reassigned to another owner',async()=>{
  let calls=0;
  await assert.rejects(collect(async()=>{
    calls++;
    return {groups:[{id:244032903,screen_name:'producer_goroda'}]};
  }),e=>e.error_code===-2);
  assert.equal(calls,1);
});
