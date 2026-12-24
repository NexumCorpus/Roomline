"""Actual read-only stdio checks over the independently reopened fixture workroom."""
import hashlib,json,subprocess,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
EXTRA={'workroom_summary','workroom_decisions','workroom_artifacts','workroom_handoffs','workroom_provenance'}
def digest_tree(root):
    return {p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for p in root.rglob('*') if p.is_file()}
class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)/'fixture'
        done=subprocess.run(['node',str(ROOT/'tools/workroom-demo.cjs'),'--fixture-dir',str(self.base)],capture_output=True,text=True,timeout=40,check=True)
        self.demo=json.loads(done.stdout);self.assertTrue(self.demo['ok']);self.assertTrue(self.demo['fixtureOnly'])
        self.assertEqual(self.demo['total'],14)
    def tearDown(self):self.tmp.cleanup()
    def run_calls(self,calls,enabled=True):
        msgs=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25'}},{'jsonrpc':'2.0','method':'notifications/initialized'},{'jsonrpc':'2.0','id':2,'method':'tools/list'}]
        for i,(name,args) in enumerate(calls,3):msgs.append({'jsonrpc':'2.0','id':i,'method':'tools/call','params':{'name':name,'arguments':args}})
        cli=[sys.executable,'-B',str(ROOT/'mcp/server.py'),'--state-dir',str(self.base/'bridge-fixture')]
        if enabled:cli+=['--workroom-dir',str(self.base/'journal'),'--workroom-trust',str(self.base/'trust')]
        done=subprocess.run(cli,input='\n'.join(map(json.dumps,msgs))+'\n',capture_output=True,text=True,timeout=30,check=True)
        self.assertEqual(done.stderr,'');rows=list(map(json.loads,done.stdout.splitlines()))
        self.assertEqual(len(rows),2+len(calls));return rows
    def value(self,row):
        self.assertFalse(row['result']['isError']);v=row['result']['structuredContent']
        self.assertTrue(v['readOnly']);self.assertFalse(v['autoDeliver']);self.assertFalse(v['liveIdentityVerified']);self.assertFalse(v['privateContentIncluded']);return v
    def is_error(self,row):return bool(row.get('error') or row.get('result',{}).get('isError'))
    def test_public_readonly_projection_and_exact_provenance(self):
        before=digest_tree(self.base)
        rows=self.run_calls([('workroom_summary',{}),('workroom_decisions',{}),('workroom_artifacts',{}),('workroom_handoffs',{})])
        tools=rows[1]['result']['tools'];self.assertEqual(len(tools),15);self.assertTrue(EXTRA.issubset({t['name'] for t in tools}));self.assertTrue(all(t['annotations']['readOnlyHint'] for t in tools))
        summary,decisions,artifacts,handoffs=[self.value(x) for x in rows[2:]]
        self.assertEqual(summary['publicActorCount'],2);self.assertEqual(summary['unresolvedDecisionCount'],1);self.assertEqual(summary['acceptedHandoffCount'],1);self.assertFalse(summary['globalCheckpointExposed'])
        self.assertTrue(any(r['state']=='awaiting_owner_decision' and r['unresolved'] for r in decisions['records']))
        self.assertTrue(any(r['state']=='historical_result_superseded' for r in decisions['records']))
        artifact=artifacts['records'][0];self.assertEqual(artifact['artifactDigest'],self.demo['artifactDigest']);self.assertFalse(artifact['artifactBytesVerified'])
        self.assertEqual(len(handoffs['records']),2)
        more=self.run_calls([('workroom_provenance',{'record_digest':artifact['recordDigest']}),('workroom_provenance',{'record_digest':'0'*64}),('workroom_summary',{'path':'unexpected'}),('workroom_append',{})])
        exact=self.value(more[2]);self.assertEqual(exact['record']['recordDigest'],artifact['recordDigest'])
        self.assertTrue(all(self.is_error(x) for x in more[3:]));self.assertEqual(before,digest_tree(self.base))
        self.assertNotIn('fixture-owner-only-marker',json.dumps(rows+more))
    def test_disabled_by_default_and_checkpoint_tamper(self):
        default=self.run_calls([('workroom_summary',{})],enabled=False);self.assertEqual(len(default[1]['result']['tools']),10);self.assertTrue(self.is_error(default[2]))
        p=self.base/'trust'/'checkpoint.json';checkpoint=json.loads(p.read_text());checkpoint['digest']='0'*64;p.write_text(json.dumps(checkpoint))
        before=digest_tree(self.base);rows=self.run_calls([('workroom_summary',{}),('workroom_artifacts',{})]);self.assertTrue(all(self.is_error(x) for x in rows[2:]));self.assertEqual(before,digest_tree(self.base))
    def test_both_independent_paths_required(self):
        base=[sys.executable,'-B',str(ROOT/'mcp/server.py'),'--state-dir',str(self.base/'bridge-fixture')]
        for options in (['--workroom-dir',str(self.base/'journal')],['--workroom-dir',str(self.base/'journal'),'--workroom-trust',str(self.base/'journal')]):
            p=subprocess.run(base+options,input='',capture_output=True,text=True,timeout=5);self.assertNotEqual(p.returncode,0)
if __name__=='__main__':unittest.main(verbosity=2)
