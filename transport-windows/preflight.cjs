'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const {boundedRead,validConfig}=require('./policy.cjs');
const ROOT=__dirname,ADAPTER=path.join(ROOT,'adapter','bin','Release','net10.0','Roomline.Pcm.exe');
function metadataReceipt(result,expectedHash,now=Date.now()){
 try{const x=JSON.parse(result.stdout);
 return result.status===0&&Object.keys(x).sort().join(',')==='actualRoutesVerified,configSha256,issues,observedAtUnixMs,openedStreams,passed,schema,scope'&&x.schema==='roomline.preflight.v1'&&x.scope==='endpoint-metadata-only'&&typeof expectedHash==='string'&&/^[0-9a-f]{64}$/.test(expectedHash)&&x.configSha256===expectedHash&&Number.isSafeInteger(x.observedAtUnixMs)&&x.observedAtUnixMs<=now&&now-x.observedAtUnixMs<=10000&&x.passed===true&&x.openedStreams===false&&x.actualRoutesVerified===false&&Array.isArray(x.issues)&&x.issues.length===0;
 }catch{return false;}
}
function inspectConfig(file,opts={}){
 const adapter=opts.adapter??ADAPTER,exec=opts.exec??spawnSync;
 let c;
 try{c=boundedRead(file);if(!validConfig(c.value))return {ok:false,code:'invalid-config'};}catch{return {ok:false,code:'missing-or-unreadable-config'};}
 if(!fs.existsSync(adapter))return {ok:false,code:'adapter-not-built'};
 const r=exec(adapter,['--preflight-config',file],{encoding:'utf8',windowsHide:true,timeout:8000,maxBuffer:65536});
 if(r.error?.code==='ETIMEDOUT')return {ok:false,code:'metadata-timeout'};
 const configSha256=crypto.createHash("sha256").update(c.raw).digest("hex");
 if(!metadataReceipt(r,configSha256)){
   try{const x=JSON.parse(r.stdout),allowed=new Set(['endpoint-missing-or-ambiguous','endpoint-not-active','wrong-data-flow','name-changed','friendly-name-ambiguous','windows-default-role','unsupported-bridge-mix','metadata-unavailable']);const codes=Array.isArray(x.issues)?x.issues.filter(i=>['all','dotIn','dotOut','botIn','botOut'].includes(i.route)&&allowed.has(i.code)).map(i=>({route:i.route,code:i.code})):[];return {ok:false,code:r.error?.code==='ETIMEDOUT'?'metadata-timeout':'metadata-refused',issues:codes};}catch{return {ok:false,code:'metadata-refused'};}
 }
 try{if(!boundedRead(file).raw.equals(c.raw))return {ok:false,code:'config-changed'};}catch{return {ok:false,code:'config-changed'};}
 return {ok:true,code:'metadata-compatible-only',openedStreams:false,actualRoutesVerified:false,scope:'endpoint-metadata-only',configSha256,observedAtUnixMs:JSON.parse(r.stdout).observedAtUnixMs,config:c};
}
module.exports={inspectConfig,metadataReceipt,ADAPTER};
