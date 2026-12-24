'use strict';
// Fixed one-shot stdio adapter for the reviewed pure room-sense policy.
const {adviseRoom}=require('./room_sense.cjs');
const MAX=8192;
let chunks=[],n=0;
process.stdin.on('data',c=>{n+=c.length;if(n>MAX){process.exitCode=2;process.stdin.destroy();return;}chunks.push(c);});
process.stdin.on('end',()=>{try{const x=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!x||typeof x!=='object'||Object.keys(x).sort().join(',')!=='proposal,snapshot')throw Error('schema');const y=adviseRoom(x.snapshot,x.proposal);if(y.autoTransmit!==false||y.deliveryRequiresFreshAuthorization!==true)throw Error('unsafe output');process.stdout.write(JSON.stringify(y)+'\n');}catch{process.exitCode=2;}});
