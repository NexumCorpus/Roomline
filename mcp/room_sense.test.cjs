'use strict';
const assert=require('node:assert/strict');
const {adviseRoom}=require('./room_sense.cjs');
const base={mode:'speak',roomVerified:true,rosterFresh:true,consentCurrent:true,observationAgeMs:100,superseded:false,roomAudience:'shared',
  permissions:{read:true,roomSpeak:true,privateOwnerReply:true},
  speaker:{accountVerified:true,ref:'fictional-person-a',isVerifiedOwner:true},
  addressee:{observed:'direct-self',transportConfirmed:true,inference:'none'},
  floor:{state:'open',recipientAnswerObserved:false},preferences:{expressive:true}};
const want={act:'answer',fit:'strong',contentAudience:'public-approved'};
const check=(snapshot,proposal,disposition,room)=>{const r=adviseRoom(snapshot,proposal);assert.equal(r.disposition,disposition);assert.equal(r.audience,room);assert.equal(r.autoTransmit,false);assert.equal(r.deliveryRequiresFreshAuthorization,true);return r;};
// Fictional "Lumen, what did you think of the lantern scene?"
check(base,want,'speak','room');
check({...base,mode:'presence-only'},want,'silent','none');
check({...base,mode:'read'},want,'consider','private-owner');
check({...base,mode:'read',speaker:{accountVerified:true,ref:'fictional-visitor',isVerifiedOwner:false}},want,'silent','none');
check({...base,rosterFresh:false},want,'silent','none');
check({...base,consentCurrent:false},want,'silent','none');
check({...base,observationAgeMs:2000},want,'silent','none');
check({...base,superseded:true},want,'silent','none');
check({...base,floor:{state:'overlap'}},want,'silent','none');
check({...base,floor:{state:'other-active'}},want,'consider','none');
// Fictional "Jun, did you finish the painting?" The assistant is not Jun.
const other={...base,addressee:{observed:'other-directed',transportConfirmed:true,inference:'none'},floor:{state:'other-pending'}};
check(other,want,'silent','none');
check({...other,floor:{state:'open',recipientAnswerObserved:true}},want,'silent','none');
// Jun answers, then an independent observation about paint might belong.
check({...other,floor:{state:'open',recipientAnswerObserved:true}},{...want,act:'contribution'},'consider','room');
// Fictional "The train is mysteriously on time." A small joke can be enough.
const open={...base,addressee:{observed:'open-room',transportConfirmed:false,inference:'none'}};
check(open,{...want,act:'reaction',fit:'light'},'consider','room');
check({...open,preferences:{expressive:false}},{...want,act:'reaction',fit:'light'},'silent','none');
// A mention in reported speech is not exact direct address.
check({...open,addressee:{observed:'mention-as-topic',transportConfirmed:false,inference:'none'}},want,'silent','none');
check({...open,addressee:{observed:'unknown',transportConfirmed:false,inference:'likely-self'}},want,'ask','room');
check({...open,speaker:{accountVerified:false,ref:'guessed-name',isVerifiedOwner:true},addressee:{observed:'unknown',transportConfirmed:false,inference:'likely-self'}},want,'silent','none');
// A public question that requires a private memory gets private consideration or silence.
check(base,{...want,contentAudience:'private-only'},'consider','private-owner');
check({...base,speaker:{accountVerified:true,ref:'fictional-not-owner',isVerifiedOwner:false}},{...want,contentAudience:'private-only'},'silent','none');
check(open,{...want,act:'contribution',contentAudience:'unknown'},'silent','none');
// An unverified owner claim cannot unlock a private reply.
check({...base,speaker:{accountVerified:false,ref:'fictional-guess',isVerifiedOwner:true}}, {...want,contentAudience:'private-only'},'silent','none');
check({...base,roomAudience:'private-owner',speaker:{accountVerified:true,ref:'fictional-not-owner',isVerifiedOwner:false}},want,'silent','none');
console.log('Room Sense: 23 fictional policy fixtures pass; no live audio, conversation data, transmission, or model calls.');

