'use strict';
const fs=require('node:fs'),path=require('node:path');
const {boundedRead,validConfig,makeArm}=require('./policy.cjs');
const {inspectConfig}=require('./preflight.cjs');
try{
 if(process.argv.length!==3||process.argv[2]!=='--operator-attested')throw Error('explicit local attestation required');
 const checked=inspectConfig(path.join(__dirname,'config.json'));if(!checked.ok)throw Error('metadata preflight refused');
 const c=checked.config.value;
 if(!validConfig(c))throw Error('invalid config');
 if(fs.existsSync(path.join(__dirname,'.session-lock')))throw Error('session lock exists');
 fs.writeFileSync(path.join(__dirname,'ARM-PCM.json'),JSON.stringify(makeArm(c)),{flag:'wx',mode:0o600});
 console.log('115-second local arm created; remove ARM-PCM.json to revoke.');
}catch(e){console.error('No arm created; check valid config, no existing arm/lock, and explicit acknowledgement.');process.exitCode=2;}
