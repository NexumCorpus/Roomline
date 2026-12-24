"""Actual read-only MCP room transition plan with synthetic fresh signed data."""
import hashlib,json,subprocess,sys,tempfile,time,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
def tree(root):return {p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file()}
class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)/'fixture'
        p=subprocess.run(['node',str(ROOT/'tools/roaming-demo.cjs'),'--fixture-dir',str(self.base)],capture_output=True,text=True,timeout=20,check=True)
        d=json.loads(p.stdout);self.assertTrue(d['ok']);self.assertEqual(d['total'],10)
    def tearDown(self):self.tmp.cleanup()
    def cli(self):return [sys.executable,'-B',str(ROOT/'mcp/server.py'),'--state-dir',str(self.base/'bridge-fixture')]
    def flags(self):return ['--roaming-dir',str(self.base/'bundle'),'--roaming-trust',str(self.base/'trust')]
    def calls(self,calls,enabled=True):
        msgs=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25'}},{'jsonrpc':'2.0','method':'notifications/initialized'},{'jsonrpc':'2.0','id':2,'method':'tools/list'}]
        for i,(name,args) in enumerate(calls,3):msgs.append({'jsonrpc':'2.0','id':i,'method':'tools/call','params':{'name':name,'arguments':args}})
        p=subprocess.run(self.cli()+(self.flags() if enabled else []),input='\n'.join(map(json.dumps,msgs))+'\n',text=True,capture_output=True,timeout=20,check=True)
        self.assertEqual(p.stderr,'');rows=list(map(json.loads,p.stdout.splitlines()));self.assertEqual(len(rows),2+len(calls));return rows
    def error(self,row):return bool(row.get('error') or row.get('result',{}).get('isError'))
    def test_explicit_roaming_opt_in_redaction_no_mutation(self):
        before=tree(self.base);rows=self.calls([('room_transition_plan',{}),('room_transition_plan',{'path':'unapproved'}),('join_room',{})])
        catalog=rows[1]['result']['tools'];self.assertEqual(len(catalog),11);self.assertTrue(all(t['annotations']['readOnlyHint'] for t in catalog))
        self.assertFalse(self.error(rows[2]));v=rows[2]['result']['structuredContent'];self.assertEqual(v['status'],'eligible_metadata_plan_only');self.assertEqual(v['participantCount'],2);self.assertEqual(v['potentialMicCount'],1)
        self.assertFalse(v['standingConsentReClickRequired']);self.assertTrue(v['requiresFreshTransportAdmission'])
        for k in ('privateContentIncluded','contextCarry','canExecute','autoTransmit','autoJoin','autoDeliver','mediaAuthorityGranted','liveIdentityVerified'):self.assertIs(v[k],False)
        self.assertTrue(self.error(rows[3]));self.assertTrue(self.error(rows[4]));self.assertEqual(before,tree(self.base))
        text=json.dumps(rows);self.assertNotIn(str(self.base),text);self.assertNotIn('1'*18,text);self.assertNotIn('fixture-target-call',text)
    def test_default_disabled_and_stale_snapshot(self):
        rows=self.calls([('room_transition_plan',{})],enabled=False);self.assertEqual(len(rows[1]['result']['tools']),10);self.assertTrue(self.error(rows[2]))
        time.sleep(3.6);before=tree(self.base);rows=self.calls([('room_transition_plan',{})]);self.assertTrue(self.error(rows[2]));self.assertEqual(before,tree(self.base))
    def test_checkpoint_tamper_and_distinct_paths_required(self):
        p=self.base/'trust'/'roaming-checkpoint.json';v=json.loads(p.read_text());bundle=json.loads((self.base/'bundle'/'roaming-bundle.json').read_text());p.write_text(json.dumps({**v,'seq':0,'digest':bundle['events'][0]['payload']['previousDigest']},separators=(',',':')));before=tree(self.base)
        rows=self.calls([('room_transition_plan',{})]);self.assertTrue(self.error(rows[2]));self.assertEqual(rows[2]['result']['structuredContent']['code'],'current-retained-checkpoint-required');self.assertEqual(before,tree(self.base))
        v['digest']='0'*64;p.write_text(json.dumps(v));before=tree(self.base)
        rows=self.calls([('room_transition_plan',{})]);self.assertTrue(self.error(rows[2]));self.assertEqual(before,tree(self.base))
        for flags in (['--roaming-dir',str(self.base/'bundle')],['--roaming-dir',str(self.base/'bundle'),'--roaming-trust',str(self.base/'bundle')]):
            q=subprocess.run(self.cli()+flags,input='',capture_output=True,text=True,timeout=5);self.assertNotEqual(q.returncode,0)
if __name__=='__main__':unittest.main(verbosity=2)
