import test from 'node:test';
import assert from 'node:assert/strict';
import {collect,client,from,until} from '../web/collect.js';
const group={groups:[{id:14,screen_name:'producergoroda'}]};
const post=(id,date)=>({id,date,owner_id:-14});
test('MSK boundaries, pinned post, pagination, batching, repeat',async()=>{
  assert.equal(until-from,91*86400);
  const sizes=[];
  let times=0;
  const r=await collect(async(m,p)=>{
    if(m==='groups.getById')return group;
    if(m==='stats.get'){
      assert.equal(p.timestamp_to,until-1);
      assert.equal(p.group_id,14);
      times++;
      return [from-1,from,until-1,until].map(period_from=>({period_from}));
    }
    assert.equal(p.owner_id,-14);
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
