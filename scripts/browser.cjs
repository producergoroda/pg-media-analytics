const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('fs');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
 const p=await b.newPage({viewport:{width:375,height:720}});
 p.setDefaultTimeout(7000);
 const log=[];
 p.on('console',m=>log.push(m.text()));p.on('pageerror',e=>console.log(e.message));
 await p.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='api.vk.ru')return r.fulfill({headers:{'Access-Control-Allow-Origin':'https://test.invalid'},json:{response:u.pathname.endsWith('PostReach')?[{post_id:8,reach_total:100}]:[{period_from:1790000000}]}});
   if(u.hostname==='vk.ru')return r.fulfill({contentType:'text/html',body:`<script>
   window.calls=[];
   onmessage=e=>{
    const {handler,params}=e.data;
    const {method,request_id}=params;
    calls.push(method||handler);
    const data={request_id};
    if(handler==='VKWebAppCheckAllowedScopes')data.result=[{scope:'stats',allowed:true}];
    const archive=params.params?.group_id===233032708||params.params?.owner_id===-233032708;
    if(method)data.response=method==='groups.getById'?{groups:[{id:archive?233032708:12,screen_name:'producergoroda'}]}:method==='wall.get'?{items:[{owner_id:archive?-233032708:-12,date:1790000000,id:archive?106:8}],count:1}:method==='stats.get'?[{period_from:1790000000}]:[{post_id:8,reach_total:100}];
    if(handler==='VKWebAppGetAuthToken')Object.assign(data,window.deny?{error_type:'denied',error_data:{error_code:7}}:{access_token:'dummy-test-secret',scope:'stats'});
    if(handler==='VKWebAppGetConfig')throw Error('unexpected config request');
    if(window.fallback && method?.startsWith('stats.'))Object.assign(data,{error_type:'api_error',error_data:{error_code:3}});
    e.source.postMessage({type:handler+'Result',data},e.origin);
   }</script><iframe width="340" height="680" src="https://test.invalid/?vk_app_id=54975640&vk_log=1"></iframe>`});
   return r.fulfill({path:u.pathname==='/'?'index.html':'.'+u.pathname});
 });
 await p.goto('https://test.invalid/');
 await p.locator('#open').waitFor();
 await p.goto('https://vk.ru/');
 const frame=p.frames()[1];
 await frame.click('#start');
 await frame.waitForSelector('#download:visible');
 const [dl]=await Promise.all([p.waitForEvent('download'),frame.click('#download')]); const result=await frame.evaluate(()=>({logger:!!window.__vkBridgeLog,storage:(()=>{try{return localStorage.length+sessionStorage.length}catch{return null}})(),width:document.documentElement.scrollWidth}));
 result.report=fs.readFileSync(await dl.path(),'utf8');
 assert.equal(JSON.parse(result.report).reach[0].reach_total,100);
 assert(!result.logger&&!result.storage&&!result.report.includes('dummy-test-secret')&&!log.join('').includes('dummy-test-secret'));
 console.log(await p.evaluate(()=>calls),result.width);
 await p.evaluate(()=>window.fallback=true);
 await frame.click('#start');
 await frame.getByText(/Совпадений с архивом — 1 из 4/).waitFor({timeout:18000});
 const [again]=await Promise.all([p.waitForEvent('download'),frame.click('#download')]);
 const report=JSON.parse(fs.readFileSync(await again.path(),'utf8'));
 assert(report.archive.attempts.some(a=>a.route==='https'&&a.ok));
 assert(report.attempts.some(a=>a.error_code===3));
 assert.equal(report.archive.posts[0].post_id,106);
 await p.evaluate(()=>window.deny=true);
 await frame.click('#start');await frame.waitForSelector('#download',{state:'hidden'});
 await frame.getByText(/нет прав/).waitFor();
 console.log('Browser smoke OK');
 }finally{await b.close()}
})()
