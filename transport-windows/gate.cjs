'use strict';
// Offline coordination gate. No audio device, Discord socket, record/play, or model dependency.
// Transport must check this at frame delivery, not merely on input.
class Gate {
  constructor({guild,room,owner,bot,clock=()=>performance.now(),hardDeadline}) {
    if(!guild||!room||!owner||!bot||owner===bot||!Number.isFinite(hardDeadline)||hardDeadline<=clock()||hardDeadline-clock()>115000) throw Error('configuration');
    Object.assign(this,{guild,room,owner,bot,clock,hardDeadline,epoch:0,on:false,roster:new Set(),expiry:0,routes:null});
  }
  arm({source,consent,roster,guild,room,callReady,routes}) {
    this.revoke();
    if(this.clock()>=this.hardDeadline)return false;
    if(source!=='owner-local-control'||consent!==true||!callReady||guild!==this.guild||room!==this.room||!this.exact(roster))return false;
    // Only manually verified distinct, dedicated endpoint pairs. Never fallback to default/system sounds.
    let names=routes&&[routes.dotIn,routes.dotOut,routes.botIn,routes.botOut];
    if(!names||new Set(names).size!==4||names.some(x=>typeof x!=='string'||!x||/default|desktop|system mixer|loopback/i.test(x))||routes.verified!==true)return false;
    this.routes=Object.freeze({...routes});this.roster=new Set(roster);this.on=true;this.expiry=this.hardDeadline;
    return true;
  }
  exact(roster){return Array.isArray(roster)&&roster.length===2&&new Set(roster).size===2&&roster.includes(this.owner)&&roster.includes(this.bot)}
  revoke(){this.epoch++;this.on=false;this.expiry=0;this.routes=null;this.roster=new Set()}
  update({guild,room,roster,callReady,transportReady}) {if(!this.on||guild!==this.guild||room!==this.room||!this.exact(roster)||!callReady||!transportReady)this.revoke();}
  envelope(direction,source,endpoint){return {epoch:this.epoch,direction,source,endpoint}}
  permit(frame){
    if(!this.on||this.clock()>=this.expiry){if(this.on)this.revoke();return false}
    if(frame.epoch!==this.epoch||!this.routes)return false;
    if(frame.direction==='discord-to-dot')return frame.source===this.owner&&frame.endpoint===this.routes.botOut;
    if(frame.direction==='dot-to-discord')return frame.source==='native-dot-selected-output'&&frame.endpoint===this.routes.botIn;
    return false;
  }
}
module.exports={Gate};
