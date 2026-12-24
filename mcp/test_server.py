import copy,json,subprocess,sys,tempfile,unittest
from pathlib import Path
import server as s
import base_control as b
NOW=1000.0;OWNER=('1'*17+'1');ROOM=('2'*17+'2');GUESTS=[('3'*17+'3'),('4'*17+'4')]
SNAP={'mode':'speak','roomVerified':True,'rosterFresh':True,'consentCurrent':True,'observationAgeMs':100,'superseded':False,'roomAudience':'shared','permissions':{'read':True,'roomSpeak':True,'privateOwnerReply':True},'speaker':{'accountVerified':True,'ref':'fictional-owner','isVerifiedOwner':True},'addressee':{'observed':'direct-self','transportConfirmed':True,'inference':'none'},'floor':{'state':'open','recipientAnswerObserved':False},'preferences':{'expressive':True}}
PROPOSAL={'act':'answer','fit':'strong','contentAudience':'public-approved'}
class Test(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);self.package=self.root/'package';self.package.mkdir();self.store=b.BridgeStore(self.root,lambda:NOW);self.server=s.Server(self.store,package=self.package)
        self.server.dispatch({'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25'}});self.server.dispatch({'jsonrpc':'2.0','method':'notifications/initialized'})
    def tearDown(self):self.temp.cleanup()
    def call(self,name,args=None,server=None):return (server or self.server).dispatch({'jsonrpc':'2.0','id':2,'method':'tools/call','params':{'name':name,'arguments':{} if args is None else args}})
    def value(self,name,args=None,server=None):
        x=self.call(name,args,server)['result'];self.assertFalse(x['isError'],x);return x['structuredContent']
    def put(self,key,obj):(self.root/s.FIXTURES[key]).write_text(json.dumps(obj),encoding='utf8')
    def common(self):return {'schema_version':1,'source':'operator-supplied-sanitized','observed_at_unix':NOW-10}
    def plan(self):return {'mode':'public-general-lease-v1','room_id':ROOM,'owner_id':OWNER,'guest_ids':GUESTS,'requested_ttl_seconds':900}
    def test_session_plan_exact_ids_scopes_no_arm(self):
        x=self.value('plan_session_change',self.plan());self.assertFalse(x['arm_created']);self.assertEqual(x['participant_count'],3);self.assertIn('send-mic',x['role_requirements'][1]['required_scopes']);self.assertNotIn(OWNER,json.dumps(x));self.assertFalse((self.root/'permit.json').exists());self.assertEqual(x['max_qualified_mode_ttl_seconds'],900)
    def test_plan_invalid_mode_ttl_duplicate_guests_extra_path(self):
        for patch in [{'mode':'unknown'},{'requested_ttl_seconds':901},{'guest_ids':[GUESTS[0],GUESTS[0]]},{'guest_ids':[OWNER,GUESTS[0]]},{'room_id':'not-an-id'},{'path':'unexpected-input'}]:
            a=self.plan();a.update(patch);self.assertTrue(self.call('plan_session_change',a)['result']['isError'])
    def test_silent_mode_scope(self):
        a=self.plan();a.update(mode='public-general-silent-owner-v1',requested_ttl_seconds=115);x=self.value('plan_session_change',a);self.assertEqual(x['role_requirements'][0]['required_scopes'],['send-mic']);self.assertEqual(x['role_requirements'][1]['required_scopes'],[])
    def test_readiness_and_capability_ceiling(self):
        x=self.value('mode_readiness',{'mode':'public-general-lease-v1'});self.assertFalse(x['artifact_presence_ready']);self.assertIn('not checked',x['admission']);self.assertEqual(x['max_ttl_seconds'],900);self.assertIn('claim_ceiling',x);y=self.value('inspect_capability',{'capability_id':'interaction-lease'});self.assertEqual(y['status'],'staged_offline');self.assertIn('claim_ceiling',y)
    def test_last_receipt_absent_invalid_and_aggregate(self):
        self.assertEqual(self.value('last_session_receipt')['status'],'unavailable');d={**self.common(),'mode':'public-general-silent-owner-v1','duration_seconds':31,'inbound_frames':100,'outbound_frames':0,'dropped_frames':1,'suppressed_frames':2,'timer_misses':0,'stop_reason':'owner_stop','native_reply_observed':True};self.put('last_session_receipt',d);x=self.value('last_session_receipt');self.assertEqual(x['status'],'supplied_not_independently_verified');self.assertEqual(x['receipt']['outbound_frames'],0);self.assertEqual(x['age_seconds'],10)
        self.put('last_session_receipt',{**d,'transcript':'private data'});x=self.value('last_session_receipt');self.assertEqual(x['status'],'invalid');self.assertNotIn('private data',json.dumps(x))
        self.put('last_session_receipt',{**d,'observed_at_unix':NOW+1});self.assertEqual(self.value('last_session_receipt')['status'],'invalid')
    def test_route_scope_and_no_current_claim(self):
        d={**self.common(),'mode':'public-general-silent-owner-v1','dedicated_endpoints':2,'route_exclusive_reported':True,'device_binding_match_reported':True,'timer_misses':0,'outbound_stale_frames':0,'inbound_dropped_frames':0,'queue_high_water_frames':1};self.put('route_diagnostics',d)
        x=self.value('route_diagnostics',{'mode':d['mode']});self.assertEqual(x['expected_route']['bot_in'],'not used');self.assertEqual(x['observed_metadata']['status'],'supplied_not_independently_verified');y=self.value('route_diagnostics',{'mode':'public-general-lease-v1'});self.assertEqual(y['observed_metadata']['status'],'different_mode')
    def test_coarse_historical_receipts_no_invented_time_or_live_claim(self):
        meta={'schema_version':2,'source':'operator-supplied-sanitized','observed_date_local':'2026-12-23','timezone':'America/New_York','time_precision':'evening'}
        latest={**meta,'mode':'public-general-silent-owner-v1','owner_frames':474,'guest_subscriptions':0,'outbound_audio':False,'input_drops':0,'input_stale':0}
        self.put('last_session_receipt',latest);x=self.value('last_session_receipt');self.assertEqual(x['status'],'supplied_historical_transport_observation');self.assertIsNone(x['age_seconds']);self.assertFalse(x['receipt']['outbound_audio']);self.assertNotIn('observed_at_unix',x['receipt']);self.assertIn('not current connectivity',x['claim_ceiling'].lower())
        past={**meta,'mode':'public-general-duplex-v1','first_run':{'source_frames_delivered':[662,166,213],'reported_drops':78,'reported_stale':2},'second_run':{'outgoing_drops':0}}
        self.put('route_diagnostics',past);y=self.value('inspect_capability',{'capability_id':'voice-transport'})['historical_transport_receipt'];self.assertEqual(y['receipt']['second_run']['outgoing_drops'],0);self.assertIsNone(y['age_seconds']);self.assertEqual(self.value('route_diagnostics',{'mode':'public-general-silent-owner-v1'})['observed_metadata']['status'],'different_mode')
        self.put('last_session_receipt',{**latest,'timestamp':NOW});self.assertEqual(self.value('last_session_receipt')['status'],'invalid')
    def test_private_source_presence_and_planning_limit(self):
        active=s.Server(self.store,package=s.BASE);active.initialized=True
        x=self.value('mode_readiness',{'mode':'private-owner-v1'},active)
        self.assertTrue(x['packaged_source_present']);self.assertFalse(x['artifact_presence_ready']);self.assertFalse(x['live_ready']);self.assertEqual(x['max_ttl_seconds'],115)
        self.assertFalse(self.value('mode_readiness',{'mode':'public-general-silent-owner-v1'},active)['packaged_source_present'])
        a={**self.plan(),'mode':'private-owner-v1','guest_ids':[],'requested_ttl_seconds':115}
        x=self.value('plan_session_change',a);self.assertTrue(x['transport_packaged']);self.assertFalse(x['live_ready'])
        for patch in ({'requested_ttl_seconds':116},{'room_id':OWNER}):
            self.assertTrue(self.call('plan_session_change',{**a,**patch})['result']['isError'])
        self.assertTrue(self.call('plan_session_change',{**self.plan(),'room_id':GUESTS[0]})['result']['isError'])
        self.assertNotIn('Voicemeeter',json.dumps(self.value('route_diagnostics',{'mode':'private-owner-v1'})))
    def test_silent_contradiction_retained_not_success(self):
        d={**self.common(),'mode':'public-general-silent-owner-v1','duration_seconds':15,'inbound_frames':5,'outbound_frames':2,'dropped_frames':0,'suppressed_frames':0,'timer_misses':0,'stop_reason':'owner_stop','native_reply_observed':True}
        self.put('last_session_receipt',d);x=self.value('last_session_receipt')
        self.assertEqual(x['status'],'scope_violation');self.assertEqual(x['receipt']['outbound_frames'],2);self.assertIn('integrity_warning',x)
        coarse={'schema_version':2,'source':'operator-supplied-sanitized','observed_date_local':'2026-01-20','timezone':'Asia/Tokyo','time_precision':'morning','mode':'public-general-silent-owner-v1','owner_frames':5,'guest_subscriptions':1,'outbound_audio':False,'input_drops':0,'input_stale':0}
        self.put('last_session_receipt',coarse);x=self.value('last_session_receipt');self.assertEqual(x['status'],'scope_violation');self.assertIsNone(x['age_seconds']);self.assertFalse(x['timezone_verified'])
        self.put('last_session_receipt',{**coarse,'guest_subscriptions':0,'timezone':'UTC','time_precision':'date-only'});x=self.value('last_session_receipt');self.assertEqual(x['status'],'supplied_historical_transport_observation');self.assertIn('date-only',x['time_precision'])
        self.put('last_session_receipt',{**coarse,'timezone':'personal arbitrary label'});self.assertEqual(self.value('last_session_receipt')['status'],'invalid')
    def test_sanitized_status_and_json_rpc_reject_ambiguity(self):
        a={'mode':'private-owner-v1','source':'owner-local-control','consent':True,'callReady':True,'nonce':'fictional-marker-value','expires_at_unix':NOW+50}
        self.assertEqual(b.arm_summary(json.dumps(a).encode(),NOW)['state'],'permit_file_present')
        for extra in ({'unknown':True},{'nested':{'token':'fictional'}},{'expires_at_unix':NOW+116},{'mode':None}):
            with self.assertRaises(b.Denied):b.arm_summary(json.dumps({**a,**extra}).encode(),NOW)
        (self.root/'presence.json').write_text(json.dumps({'mode':'online','heartbeat':NOW,'extra':'fixture'}),encoding='utf8')
        self.assertEqual(self.value('bridge_status')['presence']['state'],'unavailable')
        for line in ('{"jsonrpc":"2.0","id":1,"method":"ping","method":"initialize"}','{"jsonrpc":"2.0","id":1,"method":"ping","params":{"number":NaN}}'):
            p=subprocess.run([sys.executable,'-B',str(s.BASE/'server.py'),'--state-dir',str(self.root)],input=line+'\n',capture_output=True,text=True,timeout=5,check=True)
            self.assertEqual(json.loads(p.stdout)['error']['code'],-32700)
    def test_stream_plan_on_demand_no_io(self):
        a={'room_id':ROOM,'streamer_id':GUESTS[0],'owner_confirmed':True,'streamer_confirmed':False,'requested_seconds':20};x=self.value('plan_stream_inspection',a);self.assertEqual(x['status'],'blocked_pending_explicit_consent');a['streamer_confirmed']=True;x=self.value('plan_stream_inspection',a);self.assertEqual(x['status'],'plan_only');self.assertFalse(x['capture_performed']);a['requested_seconds']=31;self.assertTrue(self.call('plan_stream_inspection',a)['result']['isError'])
    def test_optional_general_off_and_scoped(self):
        self.assertIn('error',self.call('general_coordination_receipt'));enabled=s.Server(self.store,allow_general=True,package=self.package);enabled.initialized=True;self.assertEqual(self.value('general_coordination_receipt',server=enabled)['status'],'unavailable');d={**self.common(),'scope':'exact General fixture','exact_channel_verified_by_supplier':True,'participant_count':4,'bot_count':1,'opted_listener_count':3,'opted_mic_count':2,'messages_considered':10};self.put('general_coordination_receipt',d);self.assertEqual(self.value('general_coordination_receipt',server=enabled)['status'],'supplied_not_independently_verified');self.put('general_coordination_receipt',{**d,'scope':'private room'});self.assertEqual(self.value('general_coordination_receipt',server=enabled)['status'],'invalid')
    def test_room_sense_direct_other_private_and_invalid(self):
        args={'snapshot':copy.deepcopy(SNAP),'proposal':copy.deepcopy(PROPOSAL)};x=self.value('room_sense',args);self.assertEqual(x['recommendation']['disposition'],'speak');self.assertFalse(x['recommendation']['autoTransmit']);args['snapshot']['addressee']['observed']='other-directed';args['snapshot']['floor']['state']='other-pending';x=self.value('room_sense',args);self.assertEqual(x['recommendation']['disposition'],'silent');args['snapshot']['speaker']['ref']=OWNER;self.assertTrue(self.call('room_sense',args)['result']['isError'])
    def test_room_sense_fabricated_consent_not_authority_and_wrong_audience(self):
        args={'snapshot':copy.deepcopy(SNAP),'proposal':copy.deepcopy(PROPOSAL)};x=self.value('room_sense',args)
        self.assertEqual(x['recommendation']['disposition'],'speak');self.assertFalse(x['permission_verified']);self.assertFalse(x['connection_verified']);self.assertFalse(x['can_transmit']);self.assertTrue(x['requires_fresh_live_gate']);self.assertIn('caller-supplied',x['observation_provenance'])
        args['snapshot']['roomAudience']='private-owner';args['snapshot']['speaker']['isVerifiedOwner']=False;y=self.value('room_sense',args);self.assertEqual(y['recommendation']['disposition'],'silent');self.assertFalse(y['recommendation']['autoTransmit'])
        args['snapshot']['roomAudience']='unknown';y=self.value('room_sense',args);self.assertNotEqual(y['recommendation']['audience'],'room');self.assertFalse(y['can_transmit'])
    def test_status_no_stop_ticket_by_default(self):
        (self.root/'permit.json').write_text(json.dumps({'mode':'group-duplex-v1','source':'owner-local-control','consent':True,'callReady':True,'nonce':'fixture-nonce-no-secret','expires_at_unix':NOW+50}));x=self.value('bridge_status');self.assertNotIn('stop_ticket',x['voice_permit']);self.assertEqual(x['voice_permit']['ttl_seconds'],50);self.assertIn('error',self.call('stop_bridge'))
    def test_effectful_tools_absent_even_if_requested(self):
        with self.assertRaises(b.Denied):s.Server(self.store,allow_stop=True,package=self.package)
        self.assertIn('error',self.call('stop_bridge',{'mode':'group-duplex-v1','confirmation':'anything'}))
    def test_stdio_actual_room_sense_and_tool_catalog(self):
        msgs=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25','clientInfo':{'name':'fixture','version':'1'},'capabilities':{}}},{'jsonrpc':'2.0','method':'notifications/initialized'},{'jsonrpc':'2.0','id':2,'method':'tools/list'},{'jsonrpc':'2.0','id':3,'method':'tools/call','params':{'name':'room_sense','arguments':{'snapshot':SNAP,'proposal':PROPOSAL}}},{'jsonrpc':'2.0','id':4,'method':'tools/call','params':{'name':'plan_session_change','arguments':self.plan()}}]
        p=subprocess.run([sys.executable,'-B',str(s.BASE/'server.py'),'--state-dir',str(self.root)],input='\n'.join(map(json.dumps,msgs))+'\n',capture_output=True,text=True,timeout=12,check=True);rows=list(map(json.loads,p.stdout.splitlines()));self.assertEqual(len(rows),4);names={t['name'] for t in rows[1]['result']['tools']};self.assertEqual(len(names),10);self.assertNotIn('stop_bridge',names);self.assertNotIn('general_coordination_receipt',names);self.assertEqual(rows[2]['result']['structuredContent']['recommendation']['disposition'],'speak');self.assertFalse(rows[2]['result']['structuredContent']['recommendation']['autoTransmit']);self.assertEqual(rows[3]['result']['structuredContent']['status'],'plan_only');self.assertEqual(p.stderr,'')
if __name__=='__main__':unittest.main(verbosity=2)

