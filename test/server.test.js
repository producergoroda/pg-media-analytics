import test from 'node:test';
import assert from 'node:assert/strict';
import {run,vkClient,saveSnapshot} from '../server/vk.mjs';
import {mkdtemp,readFile,readdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {from} from '../web/collect.js';
const keys={service:'test-service-value',user:'test-user-value'};
const dir=()=>mkdtemp(join(tmpdir(),'pg-test-'));
const noWait=async()=>{};
test('server uses separate credentials, POST only, no raw wall or token output',async()=>{
  const folder=await dir(),calls=[];
  const data={'groups.getById':{groups:[{id:233032708,screen_name:'producer_goroda'}]},
    'stats.get':[{period_from:from}],'wall.get':{count:1,items:[{owner_id:-233032708,id:106,date:from,views:{count:11},text:'private text'}]},
    'wall.getById':[], 'stats.getPostReach':[{post_id:106,reach_total:9}]};
  const http=async(url,options)=>{
    const method=url.split('/').pop();
    calls.push(method);
    assert.equal(url,'https://api.vk.ru/method/'+method);
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.body.get('access_token'),method.startsWith('stats.')?keys.user:keys.service);
    return {ok:true,json:async()=>({response:data[method]})};
  };
  assert.deepEqual(await run(keys,folder,true,http,noWait),{posts:1,reach:1,days:1,issues:[]});
  assert.equal(calls.filter(x=>x==='stats.get').length,2);
  const path=join(folder,(await readdir(folder))[0]);
  assert.equal((await stat(path)).mode&0o777,0o600);
  assert.doesNotMatch(await readFile(path,'utf8'),/private text|test-user|test-service/);
});
test('service key never sent for stats, redirects and API error details stay private',async()=>{
  let count=0;
  const api=vkClient({service:keys.service},async()=>{count++;return {ok:true,json:async()=>({error:{error_code:5,request_params:[keys.service]}})}},noWait);
  await assert.rejects(api('stats.get',{}),e=>e.error_code===-3);
  assert.equal(count,0);
  await assert.rejects(api('wall.get',{}),e=>e.error_code===5&&!JSON.stringify(e).includes(keys.service));
  await assert.rejects(saveSnapshot(await dir(),{checks:{wall:false}},keys));
});
