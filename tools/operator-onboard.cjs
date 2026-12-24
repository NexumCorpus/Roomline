'use strict';
// Portable operator onboarding. Default operation is a read-only plan.
// Install is explicit, cache-only, stages trusted source and never acquires creds or routes audio.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process');
const ROOT=path.resolve(__dirname,'..'), SCHEMA='roomline.onboarding-plan.v1', RECEIPT='onboarding-receipt.json';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const own=(o,k)=>Object.hasOwn(o,k);
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const code=(x)=>({ok:false,code:x});
const same=(a,b)=>process.platform==='win32'?path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase():path.resolve(a)===path.resolve(b);
function within(child,parent){const rel=path.relative(parent,child);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);}
function regularRoot(p){const q=path.resolve(p),s=fs.lstatSync(q);if(!s.isDirectory()||s.isSymbolicLink()||!same(fs.realpathSync(q),q))throw Error('root-not-ordinary');return q;}
function sourcePath(root,rel){
 if(typeof rel!=='string'||rel.length>240||!/^([A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/.test(rel)||rel.split('/').some(s=>['.','..','.git','node_modules','bin','obj'].includes(s.toLowerCase())||s.startsWith('.')&&s!=='.gitignore'))throw Error('invalid-path');
 const leaf=rel.split('/').at(-1);
 if(['config.json','arm-pcm.json','onboarding-receipt.json'].includes(leaf.toLowerCase())||!(/\.(?:cjs|js|py|md|json|ps1|cs|csproj|txt|yaml|yml|toml)$/i.test(leaf)||['LICENSE','.gitignore','SHA256SUMS'].includes(leaf)))throw Error('non-source-path');
 let q=root;
 for(const part of rel.split('/')){q=path.join(q,part);const st=fs.lstatSync(q);if(st.isSymbolicLink()||!same(fs.realpathSync(q),q))throw Error('linked-path');}
 const st=fs.statSync(q);if(!st.isFile()||st.size>2*1024*1024)throw Error('source-size');
 return q;
}
function inspectManifest(source,expected){
 try{
  const root=regularRoot(source),manifestBytes=fs.readFileSync(sourcePath(root,'SHA256SUMS')),manifestSha256=sha(manifestBytes);
  if(expected!==undefined&&(!hex(expected)||expected!==manifestSha256))return code('trusted-digest-mismatch');
  const entries=[],seen=new Set();let total=0;
  for(const line of manifestBytes.toString('utf8').trimEnd().split(/\r?\n/)){
   const m=/^([a-f0-9]{64})  (.+)$/.exec(line);if(!m||m[2]==='SHA256SUMS'||seen.has(m[2].toLowerCase()))return code('manifest-schema');
   const p=sourcePath(root,m[2]);const bytes=fs.readFileSync(p);total+=bytes.length;if(total>32*1024*1024)return code('source-size');if(sha(bytes)!==m[1])return code('source-digest-mismatch');
   seen.add(m[2].toLowerCase());entries.push({rel:m[2],hash:m[1]});
  }
  if(!entries.length||entries.length>4096)return code('manifest-count');
  for(const need of ['LICENSE','package.json','transport-windows/build.ps1','transport-windows/package-lock.json','transport-windows/adapter/packages.lock.json'])if(!entries.some(e=>e.rel===need))return code('required-source-missing');
  return {ok:true,root,manifestSha256,manifestTrusted:expected===manifestSha256,entries,manifestBytes};
 }catch{return code('source-unavailable-or-unsafe');}
}
function targetState(target,source,manifestSha256){
 if(!target)return {state:'unspecified'};
 try{
  if(!path.isAbsolute(target))return {state:'unsafe'};
  const q=path.resolve(target),parent=regularRoot(path.dirname(q));if(same(q,source)||within(q,source)||within(source,q)||!same(path.dirname(q),parent))return {state:'unsafe'};
  if(!fs.existsSync(q)){try{fs.lstatSync(q);return {state:'unsafe'};}catch(e){if(e.code!=='ENOENT')return {state:'unsafe'};}return {state:'new'};}
  if(!regularRoot(q))return {state:'occupied'};
  const receipt=readReceipt(q);if(!receipt||receipt.manifestSha256!==manifestSha256)return {state:'occupied'};
  const check=inspectManifest(q,manifestSha256);if(!check.ok)return {state:'occupied'};
  if(!equalArtifacts(receipt.artifacts,artifactDigests(q)))return {state:'occupied'};
  return {state:'reusable',receiptRecordedOfflineBuild:true,currentBytesMatchReceipt:true};
 }catch{return {state:'unsafe'};}
}
function planOnboarding({integrity=false,manifestTrusted=false,runtime={},cache={},target={},transportProfile='private-owner-only'}={}){
 runtime=runtime&&typeof runtime==='object'?runtime:{};cache=cache&&typeof cache==='object'?cache:{};target=target&&typeof target==='object'?target:{};
 const steps=[];const add=(id,status,action)=>steps.push({id,status,action});
 add('source-integrity',integrity===true?'ready':'blocked',integrity===true?'Manifest-listed bytes match. Unlisted files are never copied.':'Obtain clean release source and recheck SHA256SUMS.');
 add('source-trust',manifestTrusted===true?'ready':'blocked',manifestTrusted===true?'Manifest digest matches operator-supplied trusted value; provenance remains operator-attested.':'Obtain SHA-256 of SHA256SUMS from an independently trusted release channel; supply it explicitly. A matching internal manifest alone is not provenance.');
 add('windows-runtime',runtime.windows===true?'ready':'blocked',runtime.windows===true?'Windows detected.':'Use Windows for this optional transport.');
 add('node-24',runtime.node24===true?'ready':'blocked',runtime.node24===true?'Node.js 24 detected.':'Install Node.js 24 from your trusted official distribution; rerun plan.');
 add('npm',runtime.npm===true?'ready':'blocked',runtime.npm===true?'npm command found.':'Install npm shipped with Node.js 24; no automatic install.');
 add('dotnet-10-sdk',runtime.dotnet10===true?'ready':'blocked',runtime.dotnet10===true?'.NET 10 SDK detected.':'Install .NET 10 SDK from Microsoft; rerun plan.');
 add('cached-npm',cache.npm===true?'ready':'blocked',cache.npm===true?'Required locked npm content blobs match cached integrity; optional platform packages may be absent. Offline build is still required.':'Locked npm cache unavailable/incomplete; populate separately from a trusted network and rerun. No network is attempted.');
 add('cached-nuget',cache.nuget===true?'ready':'blocked',cache.nuget===true?'NuGet cache metadata matches the lock and package archives match cache SHA-512 sidecars; offline build is still required.':'Locked NuGet cache unavailable/incomplete; populate separately from a trusted source and rerun.');
 const t=target.state??'unspecified';add('install-target',t==='new'||t==='reusable'?'ready':'blocked',t==='new'?'New isolated destination. Existing source and sessions are untouched.':t==='reusable'?'Installed source and build artifacts match recorded receipt; no reinstallation or overwrite needed.':'Choose a fresh absolute target under an existing normal parent directory; never overwrite or nest within source.');
 add('transport-profile',transportProfile==='private-owner-only'?'ready':'blocked','Only the private owner-only Windows transport is covered; no group/public mode.');
 const prereqs=steps.every(x=>x.status==='ready');
 const reuseReady=integrity===true&&manifestTrusted===true&&t==='reusable'&&transportProfile==='private-owner-only';
 add('virtual-audio-driver','operator-required','Independently obtain/configure dedicated virtual routes; Roomline does not redistribute drivers or set Windows routes.');
 add('endpoint-setup','operator-required','Run setup.ps1 and doctor after installation; metadata compatibility is not physical/app routing proof.');
 add('discord-bot-room','operator-required','Create your own official bot and exact private owner-only room; no credential acquisition or permission modifications by onboarding.');
 add('native-call','operator-required','Open the native assistant call yourself, independently verify the actual call, both dedicated routes, consent and room; launch.ps1 is a separate explicit action.');
 return {schema:SCHEMA,state:reuseReady?'installed-bytes-match':prereqs?'ready-for-offline-install':'prerequisites-required',steps,canInstallOffline:prereqs&&t==='new',canReuseWithoutBuild:reuseReady,inputBasis:'supplied-prerequisite-state',prerequisitesIndependentlyVerified:false,nativeRegistration:false,nativeCallVerified:false,routesVerified:false,mediaEffects:false,permissionEffects:false,networkRequested:false,credentialAcquisition:false,claimCeiling:'Install readiness only. No native app registration, actual route/consent/call proof, live voice qualification, or unattended connection.'};
}
function runtimeStatus(exec=cp.spawnSync){
 let npm=false,dotnet10=false;
 if(process.platform==='win32'){
  try{const r=exec('where.exe',['npm.cmd'],{encoding:'utf8',windowsHide:true,timeout:4000,maxBuffer:32768});npm=r.status===0&&r.stdout.trim().length>0;}catch{}
  try{const r=exec('dotnet.exe',['--list-sdks'],{encoding:'utf8',windowsHide:true,timeout:4000,maxBuffer:32768,env:{...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true'}});dotnet10=r.status===0&&/^10\.\d+\.\d+/m.test(r.stdout);}catch{}
 }
 return {windows:process.platform==='win32',node24:process.versions.node.startsWith('24.'),npm,dotnet10};
}
function digestFile(p,algorithm='sha256',encoding='hex'){const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size>100*1024*1024)throw Error('artifact-unsafe');return crypto.createHash(algorithm).update(fs.readFileSync(p)).digest(encoding);}
function cacheStatus(source){
 const missNpm=[],optionalNpm=[],missNuget=[];let npm=false,nuget=false;
 try{
  const l=JSON.parse(fs.readFileSync(sourcePath(source,'transport-windows/package-lock.json'),'utf8'));
  const cacheRoot=process.env.npm_config_cache||process.env.NPM_CONFIG_CACHE||path.join(process.env.LOCALAPPDATA||'','npm-cache');
  for(const [name,v] of Object.entries(l.packages)){
   if(!name)continue;
   try{const m=/^(sha512)-([A-Za-z0-9+/=]+)$/.exec(v.integrity);if(!m)throw Error();const digest=Buffer.from(m[2],'base64').toString('hex');if(digest.length!==128)throw Error();
    const f=path.join(cacheRoot,'_cacache','content-v2','sha512',digest.slice(0,2),digest.slice(2,4),digest.slice(4));if(digestFile(f,'sha512')!==digest)throw Error();
   }catch{if(v.optional===true)optionalNpm.push(name);else missNpm.push(name);}
  }npm=missNpm.length===0&&Object.keys(l.packages).length>1;
 }catch{}
 try{
  const l=JSON.parse(fs.readFileSync(sourcePath(source,'transport-windows/adapter/packages.lock.json'),'utf8')),cacheRoot=process.env.NUGET_PACKAGES||path.join(process.env.USERPROFILE||os.homedir(),'.nuget','packages');
  // build.ps1 -Offline intentionally uses the standard user NuGet cache. Reject unsupported override mismatch.
  const fixedNuget=path.join(process.env.USERPROFILE||os.homedir(),'.nuget','packages');if(!same(cacheRoot,fixedNuget))throw Error();
  const entries=Object.entries(l.dependencies['net10.0']);
  for(const [name,v] of entries){try{if(!/^[A-Za-z0-9.-]+$/.test(name)||!/^[0-9.]+$/.test(v.resolved)||typeof v.contentHash!=='string')throw Error();const n=name.toLowerCase(),f=path.join(cacheRoot,n,v.resolved,n+'.'+v.resolved+'.nupkg');const meta=JSON.parse(fs.readFileSync(path.join(cacheRoot,n,v.resolved,'.nupkg.metadata'),'utf8'));const rawHash=fs.readFileSync(f+'.sha512','utf8').trim();if(meta.contentHash!==v.contentHash||digestFile(f,'sha512','base64')!==rawHash)throw Error();}catch{missNuget.push(name);}}
  nuget=missNuget.length===0&&entries.length>0;
 }catch{}
 return {npm,nuget,missingNpm:missNpm,optionalNpmNotCached:optionalNpm,missingNuget:missNuget};
}
function artifactDigests(root){
 const roots=['transport-windows/node_modules','transport-windows/adapter/bin/Release/net10.0'];const out={};let count=0,total=0;
 function walk(d,rel){for(const v of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,v.name),r=rel+'/'+v.name;const s=fs.lstatSync(p);if(s.isSymbolicLink()||!same(fs.realpathSync(p),p))throw Error('linked-artifact');if(s.isDirectory())walk(p,r);else{if(++count>20000||(total+=s.size)>512*1024*1024)throw Error('artifact-limit');out[r]=digestFile(p);}}}
 for(const rel of roots){const p=path.join(root,...rel.split('/'));regularRoot(p);walk(p,rel);}
 if(!own(out,'transport-windows/adapter/bin/Release/net10.0/Roomline.Pcm.exe'))throw Error('adapter missing');
 return Object.fromEntries(Object.entries(out).sort(([a],[b])=>a.localeCompare(b)));
}
function equalArtifacts(a,b){return a&&b&&Object.keys(a).length===Object.keys(b).length&&Object.keys(b).every(k=>a[k]===b[k]);}
function readReceipt(root){try{const p=path.join(root,RECEIPT),s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size>8*1024*1024)return null;const x=JSON.parse(fs.readFileSync(p,'utf8'));return x.schema==='roomline.onboarding-receipt.v1'&&hex(x.manifestSha256)&&x.offlineBuildPassed===true&&x.nativeCallVerified===false&&x.routesVerified===false?x:null;}catch{return null;}}
function collectPlan(source,target,trust,opts={}){
 const checked=inspectManifest(source,trust),runtime=opts.runtime??runtimeStatus(),cache=checked.ok?(opts.cache??cacheStatus(checked.root)):{npm:false,nuget:false};
 const t=checked.ok?targetState(target,checked.root,checked.manifestSha256):{state:'unsafe'};
 const plan={...planOnboarding({integrity:checked.ok,manifestTrusted:checked.manifestTrusted===true,runtime,cache,target:t}),inputBasis:opts.runtime||opts.cache?'injected-fixture-or-local-metadata':'local-metadata-observations',prerequisitesIndependentlyVerified:false};
 return {plan,checked,runtime,cache,target:t};
}
function copyTrusted(checked,stage){
 for(const e of checked.entries){const src=sourcePath(checked.root,e.rel),bytes=fs.readFileSync(src);if(sha(bytes)!==e.hash)throw Error('source changed');const dest=path.join(stage,...e.rel.split('/'));fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});}
 fs.writeFileSync(path.join(stage,'SHA256SUMS'),checked.manifestBytes,{flag:'wx'});
 if(!inspectManifest(stage,checked.manifestSha256).ok)throw Error('staged source mismatch');
}
function runOfflineBuild(stage){
 const env={...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:'true',DOTNET_NOLOGO:'1',NUGET_CERT_REVOCATION_MODE:'offline',NPM_CONFIG_OFFLINE:'true',NPM_CONFIG_AUDIT:'false',NPM_CONFIG_FUND:'false',NPM_CONFIG_UPDATE_NOTIFIER:'false',NPM_CONFIG_IGNORE_SCRIPTS:'true'};
 const r=cp.spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File','build.ps1','-Offline'],{cwd:path.join(stage,'transport-windows'),env,windowsHide:true,encoding:'utf8',timeout:240000,maxBuffer:2*1024*1024});
 return {ok:r.status===0&&r.error===undefined,code:r.error?.code==='ETIMEDOUT'?'offline-build-timeout':'offline-build-refused'};
}
function isolatedInstall({source,target,trust},{runtime,cache,build=runOfflineBuild,artifacts=artifactDigests}={}){
 const x=collectPlan(source,target,trust,{runtime,cache});if(x.plan.canReuseWithoutBuild)return {ok:true,state:'reused-existing-bytes',changed:false,plan:x.plan};
 if(!x.plan.canInstallOffline)return {ok:false,state:'refused-no-write',changed:false,plan:x.plan};
 const parent=path.dirname(path.resolve(target));let stage,result,retainStage=false;
 try{
  stage=fs.mkdtempSync(path.join(parent,'.roomline-stage-'));
  copyTrusted(x.checked,stage);
  const built=build(stage);if(!built.ok){retainStage=built.code==='offline-build-timeout';return result={ok:false,state:built.code||'offline-build-refused',changed:false};}
  // Fail closed if a build touched any manifest source; never promote altered release bytes.
  if(!inspectManifest(stage,x.checked.manifestSha256).ok)return result={ok:false,state:'staged-source-changed',changed:false};
  const receipt={schema:'roomline.onboarding-receipt.v1',manifestSha256:x.checked.manifestSha256,offlineBuildPassed:true,artifacts:artifacts(stage),nativeCallVerified:false,routesVerified:false,liveQualification:false,createdAt:new Date().toISOString()};
  fs.writeFileSync(path.join(stage,RECEIPT),JSON.stringify(receipt,null,2),{flag:'wx'});
  if(targetState(target,x.checked.root,x.checked.manifestSha256).state!=='new')return result={ok:false,state:'target-occupied-before-promotion',changed:false};
  // Windows directory rename rejects an existing destination; rechecked above. Trusted-local-host boundary.
  fs.renameSync(stage,path.resolve(target));stage=null;
  return {ok:true,state:'offline-build-installed',changed:true,manifestSha256:receipt.manifestSha256,artifactCount:Object.keys(receipt.artifacts).length,nativeRegistration:false,routesVerified:false,liveQualification:false};
 }catch{return result={ok:false,state:'isolated-install-refused',changed:false};}
 finally{if(stage){if(!retainStage){try{const q=regularRoot(stage);if(same(path.dirname(q),parent)&&path.basename(q).startsWith('.roomline-stage-')&&within(q,parent))fs.rmSync(q,{recursive:true,force:true});}catch{}}if(result){result.rolledBack=!fs.existsSync(stage);result.stageRetained=!result.rolledBack;if(result.stageRetained)result.stageName=path.basename(stage);}}}
}
function main(args){
 const [cmd='plan',...rest]=args,parsed={};if(!['plan','install-offline'].includes(cmd)||rest.length%2!==0)return 2;
 for(let i=0;i<rest.length;i+=2){const k=rest[i];if(!['--source','--target','--trusted-manifest-sha256'].includes(k)||own(parsed,k)||!rest[i+1])return 2;parsed[k]=rest[i+1];}
 const source=parsed['--source']||ROOT,target=parsed['--target'],trust=parsed['--trusted-manifest-sha256'];
 const result=cmd==='plan'?(()=>{const x=collectPlan(source,target,trust);return {...x.plan,manifestSha256:x.checked.manifestSha256??null,sourceStatus:x.checked.code??'matched',cacheMissing:{npm:x.cache.missingNpm??[],optionalNpm:x.cache.optionalNpmNotCached??[],nuget:x.cache.missingNuget??[]}};})():isolatedInstall({source,target,trust});
 process.stdout.write(JSON.stringify(result,null,2)+'\n');return cmd==='plan'?0:result.ok?0:3;
}
module.exports={planOnboarding,inspectManifest,targetState,cacheStatus,collectPlan,isolatedInstall,main};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
