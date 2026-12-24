#!/usr/bin/env node
'use strict';
// Deliberately no Discord, audio, device, credential, or live state access.
// The product manifest describes modules; it never supplies executable commands.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const cp=require('node:child_process');
const ROOT=path.resolve(__dirname,'..');
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const allowedRelative=x=>typeof x==='string'&&x.length>0&&x.length<=240&&/^[A-Za-z0-9._/-]+$/.test(x)&&!x.startsWith('/')&&!x.split('/').some(s=>!s||s==='.'||s==='..')&&!/^[A-Za-z]:/.test(x);
const modulesSchema=['id','maturity','dependencies','scope','entry','verify','ceiling'];
const maturities=new Set(['offline-verified','offline-stdio-verified','offline-source-only','proposed','unqualified']);
const verifyIds=new Set(['policy-core','mcp','windows-transport','developer-workflow','collaboration','workroom-ledger','workroom-reader','operator-onboarding','owner-continuity','roaming-policy']);
const fixedMeta={schema:'roomline.product.v1',productVersion:'0.5.1-alpha.1',baseVersion:'0.5.0-alpha.1',baseCommit:'7a01e82504633237c4914d9f6245b58b60681713',affiliation:'independent'};
function fail(code,message,detail={}){return {ok:false,code,message,...detail};}
function hash(b){return crypto.createHash('sha256').update(b).digest('hex');}
function exact(obj,keys){return obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>own(obj,k));}
function regularPath(root,relative){
  if(!allowedRelative(relative))throw Error('Invalid relative source path');
  let target=root;
  for(const part of relative.split('/')){
    target=path.join(target,part);
    const stat=fs.lstatSync(target);
    if(stat.isSymbolicLink())throw Error('Linked source paths are denied');
  }
  if(!fs.statSync(target).isFile())throw Error('Source is not a regular file');
  return target;
}
function product(root=ROOT){
  return JSON.parse(fs.readFileSync(regularPath(root,'product-manifest.json'),'utf8').replace(/^\uFEFF/,''));
}
function validateProduct(meta,root,hashPaths){
  if(!exact(meta,[...Object.keys(fixedMeta),'modules'])||Object.keys(fixedMeta).some(k=>meta[k]!==fixedMeta[k])||!Array.isArray(meta.modules)||!meta.modules.length||meta.modules.length>32)return fail('product-schema','Product manifest schema, version, base or module count is invalid.');
  const modules=new Map();
  for(const m of meta.modules){
    if(!exact(m,modulesSchema)||typeof m.id!=='string'||!/^[a-z][a-z0-9-]{1,63}$/.test(m.id)||modules.has(m.id)||!maturities.has(m.maturity)||!Array.isArray(m.dependencies)||new Set(m.dependencies).size!==m.dependencies.length||!m.dependencies.every(d=>typeof d==='string')||!allowedRelative(m.entry)||!verifyIds.has(m.verify)||![m.scope,m.ceiling].every(x=>typeof x==='string'&&x.length>=15&&x.length<=600))return fail('module-schema','A declared module has invalid fields or an unsupported verification identifier.');
    try{regularPath(root,m.entry);}catch{return fail('module-entry','A module entry is missing or linked.');}
    if(hashPaths&&!hashPaths.has(m.entry))return fail('module-integrity','A module entry is not covered by the source hash manifest.');
    modules.set(m.id,m);
  }
  for(const m of modules.values())if(m.dependencies.some(d=>!modules.has(d)||d===m.id))return fail('module-dependency','A module depends on a missing or self-referential module.');
  const visiting=new Set(),visited=new Set();
  function visit(id){
    if(visiting.has(id))return false;
    if(visited.has(id))return true;
    visiting.add(id);
    for(const dep of modules.get(id).dependencies)if(!visit(dep))return false;
    visiting.delete(id);visited.add(id);return true;
  }
  if([...modules.keys()].some(id=>!visit(id)))return fail('module-cycle','Module dependency graph contains a cycle.');
  return {ok:true,moduleCount:modules.size};
}
function collect(root,strict){
  const output=[];
  const skipped=new Set(['.git','node_modules','transport-windows/node_modules','transport-windows/adapter/bin','transport-windows/adapter/obj']);
  function walk(dir,relative=''){
    for(const e of fs.readdirSync(dir,{withFileTypes:true})){
      const rel=relative?relative+'/'+e.name:e.name;
      // Standard local build metadata is ignored only for non-distribution checks.
      if(!strict&&e.isDirectory()&&skipped.has(rel))continue;
      if(!strict&&e.isFile()&&rel==='onboarding-receipt.json')continue; // ordinary validation ignores local installer receipt, never trusts it
      if(e.isSymbolicLink()||!e.isDirectory())output.push(rel);
      else walk(path.join(dir,e.name),rel);
    }
  }
  walk(root);return output;
}
function validate(root=ROOT,{strict=false}={}){
  try{
    const hashManifest=fs.readFileSync(regularPath(root,'SHA256SUMS'),'utf8');
    const map=new Map(),folded=new Set();
    for(const line of hashManifest.trimEnd().split(/\r?\n/)){
      const parts=/^([0-9a-f]{64})  (.+)$/.exec(line);
      if(!parts||!allowedRelative(parts[2])||parts[2]==='SHA256SUMS'||folded.has(parts[2].toLowerCase()))return fail('hash-schema','Malformed or duplicate source-hash entry; restore the original release manifest.');
      map.set(parts[2],parts[1]);folded.add(parts[2].toLowerCase());
    }
    if(map.size<1||map.size>4096)return fail('hash-count','Unexpected source-hash count.');
    for(const [rel,expected] of map){
      let target;try{target=regularPath(root,rel);}catch{return fail('source-missing','A manifested source file is missing or is not a regular unlinked file.',{file:rel});}
      if(hash(fs.readFileSync(target))!==expected)return fail('source-modified','A manifested source file differs from its recorded digest. Restore or deliberately restage; do not run it.',{file:rel});
    }
    const extras=collect(root,strict).filter(x=>x!=='SHA256SUMS'&&!map.has(x));
    if(extras.length)return fail('unexpected-files','Unmanifested local files found; move them outside the source tree or use a fresh distribution copy.',{extraCount:extras.length});
    const meta=product(root),m=validateProduct(meta,root,map);if(!m.ok)return m;
    const release=JSON.parse(fs.readFileSync(regularPath(root,'release-manifest.json'),'utf8'));
    const packageMeta=JSON.parse(fs.readFileSync(regularPath(root,'package.json'),'utf8'));
    if(release.version!==meta.productVersion||packageMeta.version!==meta.productVersion||packageMeta.private!==true||release.license!=='MIT'||release.inventory?.expectedFilesIncludingHashManifest!==map.size+1||release.officialAffiliation!==false||release.qualification?.localPrototype?.packageLiveIntegration!=='not exercised')return fail('release-scope','Version, inventory, affiliation or live-qualification manifest claims are inconsistent.');
    for(const module of ['mcp','collaboration','workroom']){const nested=JSON.parse(fs.readFileSync(regularPath(root,module+'/release-manifest.json'),'utf8'));
      if(!nested.sha256||!Object.keys(nested.sha256).length||Object.entries(nested.sha256).some(([relative,digest])=>!allowedRelative(relative)||map.get(module+'/'+relative)!==digest))return fail('module-integrity','Nested module integrity manifest disagrees with the release manifest.');}
    return {ok:true,command:'validate',version:meta.productVersion,files:map.size+1,modules:m.moduleCount,strict,manifestDigest:hash(Buffer.from(hashManifest)),claimCeiling:'Local source integrity only; not authenticity, supply-chain audit, installer receipt proof or live qualification.'};
  }catch{return fail('validation-error','Could not read or validate release source. Use a complete, clean release copy.');}
}
function run(command,args,cwd=ROOT,opts={}){
  const p=cp.spawnSync(command,args,{cwd,encoding:'utf8',timeout:opts.timeout||120000,maxBuffer:262144,windowsHide:true,shell:false,input:opts.input,env:{...process.env,DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',NUGET_XMLDOC_MODE:'skip'}});
  return {ok:!p.error&&p.status===0,code:p.error?.code||p.status,stdout:p.stdout||'',stderr:p.stderr||''};
}
function findPython(){
  const candidates=process.platform==='win32'?[['py',['-3']],['python',[]],['python3',[]]]:[['python3',[]],['python',[]]];
  for(const [exe,args] of candidates){
    const p=run(exe,[...args,'--version'],ROOT,{timeout:5000}),v=/Python (3\.\d+\.\d+)/.exec(p.stdout+p.stderr);
    if(p.ok&&v&&Number(v[1].split('.')[1])>=10)return {exe,args,version:v[1]};
  }
  return null;
}
function doctor(root=ROOT){
  const node=process.versions.node.split('.').map(Number),nodeOk=node[0]>22||(node[0]===22&&node[1]>=12);
  const python=findPython(),dotnet=run('dotnet',['--version'],root,{timeout:5000}),dotnetVersion=dotnet.ok?dotnet.stdout.trim():null;
  const dotnetOk=!!dotnetVersion&&/^10\./.test(dotnetVersion);
  const transportDev=process.platform==='win32'&&node[0]===24&&dotnetOk;
  const checked=validate(root);
  return {ok:nodeOk&&checked.ok,command:'doctor',source:checked.ok?'valid':checked.code,portable:{node:{ready:nodeOk,version:process.versions.node,action:nodeOk?'none':'Install Node.js >=22.12.'},mcp:{ready:!!python,pythonVersion:python?.version||null,action:python?'none':'Install Python >=3.10; make python3 or py accessible in PATH.'}},optionalWindows:{platform:process.platform,developmentPrerequisitesPresent:transportDev,node24:node[0]===24,dotnet10:dotnetOk,action:transportDev?'Offline build can be attempted separately.':'Windows + Node.js 24 + .NET SDK 10 are required for the optional build.',dependencies:'not installed or audited by doctor',localMetadataDoctor:'From transport-windows, run npm run doctor only for your explicit configured endpoints; not invoked here.',routes:'not inspected',consent:'not inspected',liveReady:false},claimCeiling:'Version probes and source validation only; doctor never enumerates or opens audio devices, reads local state, or joins Discord.'};
}
function simulate(){
  const assert=require('node:assert/strict');
  const {LinkGate,AudienceSession}=require('../src/index.cjs');
  const [owner,bot,guild,room,outsider]=Array.from({length:5},(_,i)=>String(i+1).repeat(18));
  let now=1000;
  const gate=new LinkGate({owner,bot,clock:()=>now}),routes={nativeInput:'Fixture Capture A',transportOutput:'Fixture Render B',nativeOutput:'Fixture Render C',transportInput:'Fixture Capture D',operatorVerified:true};
  const input={controller:owner,source:'owner-local-control',guild,room,mode:'private-owner-duplex',humans:[owner],roster:[owner,bot],microphoneOptIns:[owner],listenerOptIns:[owner],privateRoomVerified:true,botSelfMuted:false,botSelfDeafened:false,routes,nativeCallReady:true,transportReady:true,expiresAt:now+10000};
  const result=[];
  const check=(name,f)=>{const pass=!!f();assert(pass,name);result.push({name,pass});};
  check('untrusted voice does not arm',()=>!gate.arm({...input,source:'voice-message'}));
  check('explicit fixture owner can arm',()=>gate.arm(input));
  const packet=gate.envelope('discord-to-native',owner,routes.transportOutput);
  check('admitted owner envelope accepted',()=>gate.permit(packet));
  check('unapproved account rejected',()=>!gate.permit(gate.envelope('discord-to-native',outsider,routes.transportOutput)));
  check('unexpected roster revokes active epoch',()=>!gate.update({epoch:gate.epoch,guild,room,roster:[owner,bot,outsider],transportReady:true,nativeCallReady:true,routesVerified:true,privateRoomVerified:true,botSelfMuted:false,botSelfDeafened:false}));
  check('old envelope cannot resume',()=>!gate.permit(packet)&&!gate.summary().active);
  const a=new AudienceSession({owner,bot,clock:()=>now});
  const scope={controller:owner,source:'owner-local-control',guild,room,routesVerified:true,freshCallConfirmed:true,priorTransportFlushed:true,audiencePreambleConfirmed:true,expiresAt:now+10000,mode:'private-owner',callTag:'synthetic-quickstart',participants:[owner],explicitOptIns:[owner],roster:[owner,bot],privateRoomVerified:true};
  check('private fixture audience established',()=>a.arm(scope));
  check('private history denied without separate access',()=>!a.response({epoch:a.epoch,callTag:scope.callTag,room,roster:[owner,bot],sources:['private-history'],requestedBy:owner}).allow);
  now+=10000;
  check('expired fixture audience is unresolved',()=>a.snapshot().scope==='unresolved');
  return {ok:true,command:'quickstart',fixtureOnly:true,checks:result,total:result.length,claimCeiling:'Synthetic policy exercise only; no real accounts, calls, routes, consent or effects.'};
}
function mcpQuickstart(root=ROOT){
  const python=findPython();if(!python)return fail('python-missing','MCP quickstart requires Python >=3.10; use the Node-only quickstart or install the documented runtime.');
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-mcp-fixture-'));
  try{
    const call=(id,name,args)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}});
    const demo={mode:'private-owner-v1',room_id:'1'.repeat(18),owner_id:'2'.repeat(18),guest_ids:[],requested_ttl_seconds:115};
    const messages=[{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',clientInfo:{name:'offline-quickstart',version:'1'},capabilities:{}}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list'},call(3,'bridge_status',{}),call(4,'plan_session_change',demo),call(5,'plan_session_change',{...demo,requested_ttl_seconds:116}),call(6,'mode_readiness',{mode:'private-owner-v1'})];
    const result=run(python.exe,[...python.args,'-B',path.join(root,'mcp','server.py'),'--state-dir',tmp],root,{timeout:15000,input:messages.map(x=>JSON.stringify(x)).join('\n')+'\n'});
    if(!result.ok||result.stderr)return fail('mcp-stdio','MCP fixture subprocess did not complete cleanly; run the documented test_stdio.py checks.');
    const rows=result.stdout.trim().split(/\r?\n/).map(JSON.parse);
    const value=i=>rows[i]?.result?.structuredContent;
    const checks=[
      {name:'ten read-only tools advertised',pass:rows[1]?.result?.tools?.length===10&&rows[1].result.tools.every(t=>t.annotations?.readOnlyHint===true)},
      {name:'empty fixture status does not imply connection',pass:value(2)?.voice_permit?.state==='no_permit_file'},
      {name:'bounded 115-second plan is inert',pass:value(3)?.status==='plan_only'&&value(3)?.arm_created===false&&value(3)?.live_ready===false},
      {name:'116-second plan rejected',pass:rows[4]?.result?.isError===true},
      {name:'private source present but live not ready',pass:value(5)?.packaged_source_present===true&&value(5)?.live_ready===false},
      {name:'state directory remains unchanged',pass:fs.readdirSync(tmp).length===0}
    ];
    return {ok:rows.length===6&&checks.every(c=>c.pass),checks,total:checks.length,fixtureOnly:true,claimCeiling:'Real local stdio protocol with fictional inputs only; no call, consent or external connection.'};
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
function testAll(root=ROOT,{mcp=true,windows=false}={}){
  const verified=validate(root);if(!verified.ok)return verified;
  const python=findPython(),steps=[];
  const step=(id,exe,args,cwd=root,timeout=120000)=>{
    const r=run(exe,args,cwd,{timeout});
    steps.push({id,status:r.ok?'passed':'failed',code:r.ok?0:r.code,action:r.ok?'none':'Run the documented fixed command locally in a clean copy; no live setup is required.'});
    return r.ok;
  };
  step('policy-core',process.execPath,['--test',...fs.readdirSync(path.join(root,'test')).filter(n=>/\.test\.cjs$/.test(n)).sort().map(n=>path.join('test',n))]);
  step('room-sense',process.execPath,['--test','mcp/room_sense.test.cjs']);
  step('collaboration-policy',process.execPath,['--test','collaboration/roomline_collaboration.test.cjs']);
  step('workroom-ledger',process.execPath,['--test','workroom/workroom_ledger.test.cjs','workroom/atomic_replace.test.cjs']);
  step('workroom-reader',process.execPath,['--test','tools/workroom-read.test.cjs']);
  step('operator-onboarding',process.execPath,['--test','tools/operator-onboard.test.cjs']);
  step('owner-continuity',process.execPath,['--test','owner-continuity/owner-continuity.test.cjs']);
  step('roaming-policy',process.execPath,['--test','roaming/roaming_policy.test.cjs']);
  step('developer-workflow',process.execPath,['--test','tools/roomline.test.cjs']);
  step('private-transport-js',process.execPath,['--test','transport-windows/transport.test.cjs','transport-windows/verification_budget.test.cjs']);
  if(mcp&&python){step('mcp-fixtures',python.exe,[...python.args,'-B','mcp/test_server.py']);step('mcp-stdio',python.exe,[...python.args,'-B','mcp/test_stdio.py']);step('mcp-workroom-stdio',python.exe,[...python.args,'-B','mcp/test_workroom_stdio.py']);step('mcp-owner-continuity-stdio',python.exe,[...python.args,'-B','mcp/test_owner_continuity_stdio.py']);step('mcp-roaming-stdio',python.exe,[...python.args,'-B','mcp/test_roaming_stdio.py']);}
  else steps.push({id:'mcp-python',status:mcp?'blocked':'skipped',action:mcp?'Install Python >=3.10 and retry.':'Explicitly omitted by --node-only.'});
  if(windows){
    if(process.platform!=='win32'){steps.push({id:'optional-dotnet',status:'blocked',action:'Run optional Windows build qualification on Windows.'});}
    else {
      const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'roomline-offline-'));
      try{
        const src=path.join(root,'transport-windows'),dst=path.join(tmp,'transport-windows');
        const names=['.gitignore','build.ps1','config.example.json','doctor.cjs','gate.cjs','launch.ps1','new-arm.cjs','package.json','package-lock.json','policy.cjs','preflight.cjs','README.md','revoke.ps1','setup.ps1','transport.cjs','transport.test.cjs','verification_budget.cjs','verification_budget.test.cjs','adapter/EndpointPolicy.cs','adapter/Program.cs','adapter/Roomline.Pcm.csproj','adapter/packages.lock.json'];
        for(const name of names){const dest=path.join(dst,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(path.join(src,name),dest);}
        step('optional-windows-locked-offline-build','powershell.exe',['-NoProfile','-NonInteractive','-File','build.ps1','-Offline'],dst,240000);
      }finally{fs.rmSync(tmp,{recursive:true,force:true});}
    }
  }else steps.push({id:'optional-dotnet',status:'skipped',action:'Pass --windows-adapter to attempt a complete isolated cached npm + locked .NET build and synthetic checks.'});
  return {ok:!steps.some(x=>['failed','blocked'].includes(x.status)),command:'test',steps,claimCeiling:'Only fixed offline test commands; no live qualification. Optional Windows build uses pinned cached npm and locked local-only NuGet restore; no audio devices or bot joins.'};
}
const HELP='Roomline offline commands:\n  node tools/roomline.cjs capabilities [--json]\n  node tools/roomline.cjs validate [--strict] [--json]\n  node tools/roomline.cjs doctor [--json]\n  node tools/roomline.cjs quickstart [--mcp] [--json]\n  node tools/roomline.cjs workroom-demo [--json]\n  node tools/roomline.cjs continuity-demo [--json]\n  node tools/roomline.cjs roaming-demo [--json]\n  node tools/roomline.cjs test [--node-only] [--windows-adapter] [--json]\nNo command joins Discord, launches voice, reads credentials, or opens audio devices.\n';
function main(argv){
  const [cmd='help',...opts]=argv;
  const permitted={capabilities:['--json'],validate:['--strict','--json'],doctor:['--json'],quickstart:['--mcp','--json'],'workroom-demo':['--json'],'continuity-demo':['--json'],'roaming-demo':['--json'],test:['--node-only','--windows-adapter','--json'],help:[],'--help':[]};
  if(!own(permitted,cmd)||new Set(opts).size!==opts.length||opts.some(o=>!permitted[cmd].includes(o))){process.stderr.write(HELP);return 2;}
  if(cmd==='help'||cmd==='--help'){process.stdout.write(HELP);return 0;}
  let out;try{
    if(cmd==='validate')out=validate(ROOT,{strict:opts.includes('--strict')});
    else if(cmd==='doctor')out=doctor();
    else if(cmd==='quickstart'){const checked=validate();out=checked.ok?simulate():checked;if(out.ok&&opts.includes('--mcp')){out.mcp=mcpQuickstart();out.ok=out.mcp.ok;}}
    else if(cmd==='workroom-demo'){const checked=validate();out=checked.ok?require('./workroom-demo.cjs').runDemo():checked;}
    else if(cmd==='continuity-demo'){const checked=validate();out=checked.ok?require('./owner-continuity-demo.cjs').runDemo():checked;}
    else if(cmd==='roaming-demo'){const checked=validate();out=checked.ok?require('./roaming-demo.cjs').runDemo():checked;}
    else if(cmd==='test')out=testAll(ROOT,{mcp:!opts.includes('--node-only'),windows:opts.includes('--windows-adapter')});
    else {const checked=validate();out=checked.ok?{ok:true,command:'capabilities',...product(),claimCeiling:'Declared release modules, not actual live capability.'}:checked;}
  }catch{out=fail('command-failed','Offline command could not complete. Use a clean source copy and documented runtime.');}
  // A single stable JSON response is the native interface; nonzero exit means not passed.
  process.stdout.write(JSON.stringify(out,null,opts.includes('--json')?0:2)+'\n');
  return out.ok?0:1;
}
module.exports={validate,validateProduct,product,simulate,mcpQuickstart,doctor,main};
if(require.main===module)process.exitCode=main(process.argv.slice(2));
