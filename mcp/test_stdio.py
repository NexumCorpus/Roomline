"""Independent actual stdio process probes against sanitized temporary fixtures."""
import json, subprocess, sys, tempfile, time, unittest
from pathlib import Path
from test_server import SNAP, PROPOSAL
BASE=Path(__file__).resolve().parent
EXPECTED={'bridge_status','capability_catalog','release_health','plan_session_change','mode_readiness','inspect_capability','last_session_receipt','route_diagnostics','plan_stream_inspection','room_sense'}
class Stdio(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.state=Path(self.temp.name)
    def tearDown(self):self.temp.cleanup()
    def run_calls(self,calls):
        msgs=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25','clientInfo':{'name':'fixture','version':'1'},'capabilities':{}}},{'jsonrpc':'2.0','method':'notifications/initialized'},{'jsonrpc':'2.0','id':2,'method':'tools/list'}]
        for i,(name,args) in enumerate(calls,3):msgs.append({'jsonrpc':'2.0','id':i,'method':'tools/call','params':{'name':name,'arguments':args}})
        p=subprocess.run([sys.executable,'-B',str(BASE/'server.py'),'--state-dir',str(self.state)],input='\n'.join(map(json.dumps,msgs))+'\n',text=True,capture_output=True,timeout=15,check=True)
        self.assertEqual(p.stderr,'');rows=list(map(json.loads,p.stdout.splitlines()))
        self.assertEqual(len(rows),2+len(calls));self.assertEqual({t['name'] for t in rows[1]['result']['tools']},EXPECTED)
        self.assertTrue(all(t['annotations']['readOnlyHint'] for t in rows[1]['result']['tools']))
        return rows[2:]
    def result(self,row):return row['result']['structuredContent']
    def status(self):
        value=self.result(self.run_calls([('bridge_status',{})])[0])
        self.assertNotIn('stop_ticket',value['voice_permit'])
        self.assertIn('not established',value['voice_permit']['voice_connected'])
        return value['voice_permit']['state']
    def test_state_directory_required_and_mutation_absent(self):
        for args in ([],['--state-dir',str(self.state),'--allow-stop']):
            p=subprocess.run([sys.executable,'-B',str(BASE/'server.py'),*args],input='',text=True,capture_output=True,timeout=5)
            self.assertNotEqual(p.returncode,0)
        self.assertIn('error',self.run_calls([('stop_bridge',{})])[0])
    def test_actual_stdio_plan_and_advisory(self):
        a={'mode':'public-general-duplex-v1','room_id':'1'*18,'owner_id':'2'*18,'guest_ids':['3'*18,'4'*18],'requested_ttl_seconds':110}
        rows=self.run_calls([('room_sense',{'snapshot':SNAP,'proposal':PROPOSAL}),('plan_session_change',a),('plan_session_change',{**a,'requested_ttl_seconds':121}),('release_health',{})])
        x=self.result(rows[0]);self.assertEqual(x['recommendation']['disposition'],'speak');self.assertFalse(x['recommendation']['autoTransmit']);self.assertFalse(x['permission_verified']);self.assertFalse(x['can_transmit'])
        y=self.result(rows[1]);self.assertEqual(y['status'],'plan_only');self.assertFalse(y['arm_created']);self.assertNotIn(a['owner_id'],json.dumps(y));self.assertTrue(rows[2]['result']['isError'])
        self.assertTrue(self.result(rows[3])['package_hashes_match'])
    def test_actual_stdio_metadata_negatives(self):
        p=self.state/'permit.json';self.assertEqual(self.status(),'no_permit_file')
        a={'mode':'private-owner-v1','source':'owner-local-control','consent':True,'callReady':True,'nonce':'fixture-marker-only','expires_at_unix':time.time()+40}
        p.write_text(json.dumps(a),encoding='utf8');self.assertEqual(self.status(),'permit_file_present')
        p.write_text(json.dumps({**a,'expires_at_unix':time.time()-20}),encoding='utf8');self.assertEqual(self.status(),'expired_permit_file')
        p.write_text('{"source":"a","source":"b"}',encoding='utf8');self.assertEqual(self.status(),'unreadable_or_invalid_permit')
        p.write_text(' '*5000,encoding='utf8');self.assertEqual(self.status(),'unreadable_or_invalid_permit')
        p.write_text(json.dumps({**a,'renewKey':'fictional-key-field'}),encoding='utf8');self.assertEqual(self.status(),'unreadable_or_invalid_permit')
        self.assertEqual(p.read_text(encoding='utf8'),json.dumps({**a,'renewKey':'fictional-key-field'}))
if __name__=='__main__':unittest.main(verbosity=2)
