import {readFile, mkdir, writeFile, rename, realpath, stat} from 'node:fs/promises';
import {resolve,join,dirname,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {collect,from,until,code} from '../web/collect.js';

const allowed=new Set(['groups.getById','wall.get','wall.getById','stats.get','stats.getPostReach']);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function vkClient({service,user},http=fetch,wait=pause){
  if(!service&&!user)throw Error('credentials');
  return async(method,params)=>{
    if(!allowed.has(method))throw Error('method');
    const token=method.startsWith('stats.')?user:service||user;
    if(!token)throw {error_code:-3,error_type:'auth_error'};
    for(let i=0;i<3;i++){
      await wait(400+1000*i);
      let result;
      try{
        const response=await http('https://api.vk.ru/method/'+method,{
          method:'POST',body:new URLSearchParams({...params,v:'5.199',access_token:token}),
          redirect:'error',signal:AbortSignal.timeout(20000),credentials:'omit'
        });
        if(!response.ok)throw Error();
        result=await response.json();
      }catch{throw {error_type:'network'}}
      if(result?.error){
        const n=code(result.error);
        if(n===6&&i<2)continue;
        throw {error_type:'api_error',error_code:n};
      }
      if(result?.response==null || (method.startsWith('stats.')&&!Array.isArray(result.response)))
        throw {error_type:'invalid_response'};
      return result.response;
    }
  };
}
export async function saveSnapshot(directory,report,keys){
  if(!report.checks.wall)throw Error('incomplete');
  const root=await realpath(dirname(fileURLToPath(import.meta.url))+'/..');
  await mkdir(directory,{mode:0o700,recursive:true});
  const dir=await realpath(directory);
  const meta=await stat(dir);
  if(dir===root||dir.startsWith(root+sep)||(meta.mode&0o077)||meta.uid!==process.getuid())throw Error('directory');
  const json=JSON.stringify(report,(k,v)=>/token|secret|request_params|authorization/i.test(k)?undefined:v);
  if(Object.values(keys).some(k=>k&&json.includes(k)))throw Error('secret');
  const name='vk-'+report.collected_at.replace(/[:.]/g,'-')+'.json';
  const tmp=join(dir,'.'+name+'.tmp');
  await writeFile(tmp,json,{mode:0o600,flag:'wx'});
  await rename(tmp,join(dir,name));
}
async function credential(name){
  const dir=process.env.CREDENTIALS_DIRECTORY;
  if(dir){
    try{return (await readFile(join(dir,name),'utf8')).trim()}
    catch(e){if(e.code!=='ENOENT')throw e}
  }
  return process.env[name]?.trim();
}
export async function run(keys,directory,historical=false,http=fetch,wait=pause){
  const midnight=Math.floor((Date.now()/1000+10800)/86400)*86400-10800;
  const period=historical?{from,until}:{from:midnight-90*86400,until:midnight+86400};
  const api=vkClient(keys,http,wait);
  const report=await collect(api,()=>{},[],period);
  report.transport='server';
  report.checks.user_credential_present=!!keys.user;
  await saveSnapshot(directory,report,keys);
  return {posts:report.posts.length,days:report.days.length,reach:report.reach.length,
    issues:report.errors.map(e=>[e.method,e.code])};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const keys={service:await credential('VK_SERVICE_KEY'),user:await credential('VK_USER_TOKEN')};
    if(!keys.service&&!keys.user)throw Error('credentials');
    if(!process.env.PG_MEDIA_DIR)throw Error('directory');
    const result=await run(keys,process.env.PG_MEDIA_DIR,process.argv.includes('--autumn-2026'));
    console.log(JSON.stringify(result));
    if(result.issues.some(([,n])=>n!==-3))process.exitCode=2;
  }catch(e){
    console.error(({credentials:'VK credential missing',directory:'Private PG_MEDIA_DIR required',incomplete:'Wall unavailable, previous snapshot retained'})[e?.message]||'VK collection failed');
    process.exitCode=1;
  }
}
