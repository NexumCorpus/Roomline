'use strict';
const fs=require('node:fs'),path=require('node:path'),{inspectConfig}=require('./preflight.cjs');
const ROOT=__dirname;
const checks=[];
checks.push({name:'platform-windows',ok:process.platform==='win32'});
checks.push({name:'node-major-24',ok:process.versions.node.split('.')[0]==='24'});
for(const p of ['discord.js','@discordjs/voice','opusscript']){let ok=false;try{require.resolve(p);ok=true;}catch{}checks.push({name:'dependency:'+p,ok});}
const file=process.argv.length===4&&process.argv[2]==='--config'?path.resolve(process.argv[3]):path.join(ROOT,'config.json');
const m=inspectConfig(file);
checks.push({name:'four-endpoint-metadata',ok:m.ok,code:m.code,issues:m.issues||[],scope:m.scope,observedAtUnixMs:m.observedAtUnixMs,configSha256:m.configSha256});
console.log(JSON.stringify({schema:'roomline.doctor.v1',allChecksPassed:checks.every(c=>c.ok),openedStreams:false,nativeCallVerified:false,routesVerified:false,armed:false,checks},null,2));
process.exitCode=checks.every(c=>c.ok)?0:3;
