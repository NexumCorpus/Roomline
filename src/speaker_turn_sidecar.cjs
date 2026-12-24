'use strict';
// Ephemeral in-memory metadata only. This is not an audio or native API adapter.
// Exact Discord account attribution (from the subscribed stream) != native
// human-voice identity. Only a calibrated, fully contained audio span may match.
const id=x=>typeof x==='string'&&/^\d{17,20}$/.test(x);
class TurnSidecar {
  constructor({session,epoch,clockId,owner,guest,expiresAt,clock=()=>performance.now(),maxTurns=8,maxAgeMs=30000}){
    const now=clock();
    if(typeof session!=='string'||!session||typeof clockId!=='string'||!clockId||!Number.isSafeInteger(epoch)||epoch<1||!id(owner)||!id(guest)||owner===guest||!Number.isFinite(expiresAt)||expiresAt<=now||expiresAt>now+120000||!Number.isInteger(maxTurns)||maxTurns<1||maxTurns>8||!Number.isFinite(maxAgeMs)||maxAgeMs<1000||maxAgeMs>30000)throw Error('sidecar config');
    Object.assign(this,{session,epoch,clockId,expiresAt,clock,maxTurns,maxAgeMs,active:true,turns:[],accounts:new Map([[owner,'owner'],[guest,'guest']]),lastTurn:0});
  }
  clear(){this.active=false;this.turns.length=0;this.accounts.clear();}
  alive(epoch=this.epoch){
    if(!this.active)return false;
    const now=this.clock();
    if(now>=this.expiresAt){this.clear();return false;}
    // Never resurrect evicted or expired turns. Only bounded metadata remains.
    this.turns=this.turns.filter(t=>now-(t.closedAt??t.openAt)<=this.maxAgeMs);
    return epoch===this.epoch;
  }
  find(turn){return this.turns.find(t=>t.turn===turn);}
  open({epoch,turn,account,at}){
    if(!this.alive(epoch))return false;
    if(!this.accounts.has(account)){this.clear();return false;}
    if(!Number.isSafeInteger(turn)||turn<=this.lastTurn||!Number.isFinite(at)||at>this.clock()||this.clock()-at>this.maxAgeMs)return false;
    const prior=this.turns[this.turns.length-1];if(prior&&at<prior.openAt)return false;
    const openTurns=this.turns.filter(t=>t.closedAt===null||t.closedAt>at);
    for(const t of openTurns)t.uncertain=true;
    const t={turn,account,alias:this.accounts.get(account),openAt:at,closedAt:null,deliveredStart:null,deliveredEnd:null,lastSeq:null,deliveredFrames:0,uncertain:openTurns.length!==0};
    this.lastTurn=turn;this.turns.push(t);
    if(this.turns.length>this.maxTurns)this.turns.shift();
    return true;
  }
  delivered({epoch,turn,account,seq,at}){
    if(!this.alive(epoch))return false;
    const t=this.find(turn);
    if(!t||t.account!==account||!Number.isSafeInteger(seq)||seq<0||!Number.isFinite(at)||at<t.openAt||at>this.clock()||this.clock()-at>this.maxAgeMs)return false;
    // seq is qualified delivery sequence; omission/drop/reorder makes it
    // unsuitable for an exact continuous-window attribution.
    if((t.lastSeq===null&&seq!==0)||(t.lastSeq!==null&&(seq!==t.lastSeq+1||Math.abs(at-t.deliveredEnd)>1)))t.uncertain=true;
    if(t.deliveredStart===null)t.deliveredStart=at;
    t.deliveredEnd=at+20;t.lastSeq=seq;t.deliveredFrames++;
    return true;
  }
  close({epoch,turn,account,at}){
    if(!this.alive(epoch))return false;
    const t=this.find(turn);if(!t||t.account!==account||t.closedAt!==null||!Number.isFinite(at)||at<t.openAt||at>this.clock())return false;
    t.closedAt=at;return true;
  }
  mark({epoch,turn,reason}){
    if(!this.alive(epoch)||!['overlap','uncertain','drop','route-change'].includes(reason))return false;
    if(reason==='route-change'){this.clear();return true;}
    const t=this.find(turn);if(!t)return false;t.uncertain=true;return true;
  }
  snapshot(){
    if(!this.alive())return {active:false,turns:[]};
    // Private bounded snapshot contains account IDs intentionally; never publish.
    return {active:true,session:this.session,epoch:this.epoch,clockId:this.clockId,expiresAt:this.expiresAt,
      turns:this.turns.map(({lastSeq,...x})=>({...x}))};
  }
  correlate({session,epoch,clockId,windowKind,mappingVerified=false,spanStart,spanEnd,uncertaintyMs}={}){
    const no=reason=>({status:'unassigned',reason});
    if(!this.alive(epoch)||session!==this.session||clockId!==this.clockId)return no('inactive-or-wrong-session-clock');
    // A handoff receipt, transcript arrival or wall timestamp is not this span.
    if(windowKind!=='calibrated-native-utterance'||mappingVerified!==true||!Number.isFinite(spanStart)||!Number.isFinite(spanEnd)||spanEnd<=spanStart||!Number.isFinite(uncertaintyMs)||uncertaintyMs<0||uncertaintyMs>250)return no('utterance-clock-unverified');
    const start=spanStart-uncertaintyMs,end=spanEnd+uncertaintyMs;
    if(end>this.clock()||this.clock()-start>this.maxAgeMs)return no('outside-fresh-window');
    // Uncertain/unfinished turns are potential conflicts, not silently removed
    // to manufacture a unique match. Match only completed, contiguous delivery.
    const intersect=this.turns.filter(t=>t.deliveredStart!==null&&t.deliveredStart<end&&t.deliveredEnd>start||t.openAt<end&&(t.closedAt??this.clock())>start);
    if(intersect.length!==1)return no('no-unique-intersection');
    const t=intersect[0];
    if(t.closedAt===null||t.uncertain||t.deliveredStart===null||t.deliveredStart>start||t.deliveredEnd<end||t.deliveredFrames<1)return no('incomplete-or-uncertain-span');
    return {status:'matched-transport-account',alias:t.alias,sourceAccountId:t.account,epoch:this.epoch,turn:t.turn,scope:'calibrated delivered interval only; not human voice authentication or proof native model recognized the account'};
  }
}
module.exports={TurnSidecar};


