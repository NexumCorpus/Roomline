"""Actual stdio owner continuity opt-in: pinned scope, no content or mutation."""
import hashlib,json,subprocess,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
TOOLS={'owner_continuity_scope_status','owner_continuity_resume_status'}
def tree(root):return {p.relative_to(root).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for p in root.rglob('*') if p.is_file()}
class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.base=Path(self.tmp.name)/'fixture'
        p=subprocess.run(['node',str(ROOT/'tools/owner-continuity-demo.cjs'),'--fixture-dir',str(self.base)],capture_output=True,text=True,timeout=40,check=True)
        self.demo=json.loads(p.stdout);self.assertTrue(self.demo['ok']);self.assertEqual(self.demo['total'],12)
    def tearDown(self):self.tmp.cleanup()
    def cli(self):return [sys.executable,'-B',str(ROOT/'mcp/server.py'),'--state-dir',str(self.base/'bridge-fixture')]
    def flags(self):return ['--owner-continuity-dir',str(self.base/'owner-journal'),'--owner-continuity-trust',str(self.base/'owner-trust')]
    def calls(self,calls,enabled=True):
        msgs=[{'jsonrpc':'2.0','id':1,'method':'initialize','params':{'protocolVersion':'2025-11-25'}},{'jsonrpc':'2.0','method':'notifications/initialized'},{'jsonrpc':'2.0','id':2,'method':'tools/list'}]
        for i,(name,args) in enumerate(calls,3):msgs.append({'jsonrpc':'2.0','id':i,'method':'tools/call','params':{'name':name,'arguments':args}})
        p=subprocess.run(self.cli()+(self.flags() if enabled else []),input='\n'.join(map(json.dumps,msgs))+'\n',text=True,capture_output=True,timeout=30,check=True)
        self.assertEqual(p.stderr,'');rows=list(map(json.loads,p.stdout.splitlines()));self.assertEqual(len(rows),2+len(calls));return rows
    def value(self,row):
        self.assertFalse(row['result']['isError']);v=row['result']['structuredContent']
        self.assertTrue(v['readOnly']);self.assertEqual(v['anchor'],'matched')
        for k in ('privateContentReturned','nativeMemoryAccessed','sourceIdentityVerifiedHere','actionAuthorityGranted','disclosureAuthorized','canExecute'):self.assertIs(v[k],False)
        return v
    def error(self,row):return bool(row.get('error') or row.get('result',{}).get('isError'))
    def test_exact_opt_in_scope_and_partial_resume_no_mutation(self):
        before=tree(self.base)
        rows=self.calls([('owner_continuity_scope_status',{}),('owner_continuity_resume_status',{}),('owner_continuity_resume_status',{'handoff':{}}),('owner_continuity_scope_status',{'scope':{'task':'different'}}),('owner_continuity_append',{})])
        catalog=rows[1]['result']['tools'];self.assertEqual(len(catalog),12);self.assertTrue(TOOLS.issubset({t['name'] for t in catalog}));self.assertTrue(all(t['annotations']['readOnlyHint'] for t in catalog))
        scope,resume=self.value(rows[2]),self.value(rows[3]);self.assertEqual(scope['result']['activeDirections'],2)
        self.assertEqual(resume['result']['decision'],'review-required');self.assertEqual(resume['result']['changedCount'],1);self.assertEqual(resume['result']['retainedCount'],1);self.assertTrue(resume['result']['requiresCurrentAuthorization'])
        self.assertTrue(all(self.error(x) for x in rows[4:]));text=json.dumps(rows)
        for marker in ('Fictional owner segment','Fictional artifact check','fictional-task','fictional-workroom',str(self.base)):self.assertNotIn(marker,text)
        self.assertEqual(before,tree(self.base))
    def test_default_disabled_and_pinned_head_and_handoff_tamper(self):
        rows=self.calls([('owner_continuity_scope_status',{})],enabled=False);self.assertEqual(len(rows[1]['result']['tools']),10);self.assertTrue(self.error(rows[2]))
        trust=self.base/'owner-trust';checkpoint=trust/'owner-checkpoint.json';original=checkpoint.read_text();v=json.loads(original);v['expectedHead']='0'*64;checkpoint.write_text(json.dumps(v))
        before=tree(self.base);rows=self.calls([('owner_continuity_scope_status',{}),('owner_continuity_resume_status',{})]);self.assertTrue(all(self.error(x) for x in rows[2:]));self.assertEqual(before,tree(self.base))
        checkpoint.write_text(original);handoff=trust/'handoff.json';handoff.write_text(handoff.read_text()+' ')
        before=tree(self.base);rows=self.calls([('owner_continuity_scope_status',{}),('owner_continuity_resume_status',{})]);self.assertFalse(self.error(rows[2]));self.assertTrue(self.error(rows[3]));self.assertEqual(before,tree(self.base))
    def test_host_requires_both_non_nested_roots(self):
        for args in (['--owner-continuity-dir',str(self.base/'owner-journal')],['--owner-continuity-dir',str(self.base/'owner-journal'),'--owner-continuity-trust',str(self.base/'owner-journal')]):
            p=subprocess.run(self.cli()+args,input='',capture_output=True,text=True,timeout=5);self.assertNotEqual(p.returncode,0)
if __name__=='__main__':unittest.main(verbosity=2)
