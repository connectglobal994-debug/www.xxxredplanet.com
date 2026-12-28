import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {validateResearchReport} from '../lib/tradingTelemetryContract.ts';

const cwd=fileURLToPath(new URL('../integrations/red_planet_bot/',import.meta.url));
const python=process.platform==='win32'?'python':'python3';
function run(...args) {
  const p=spawnSync(python,['-B',...args],{cwd,encoding:'utf8',timeout:30000});
  assert.equal(p.status,0,p.error?.message||p.stderr);
  return p.stdout;
}
test('offline Python exporter safety checks',()=>{run('-m','unittest','test_mission_export');});
test('website accepts exports from each local Stage 6 format and rejects stale and mismatched reports',()=>{
  const result=run('-c',`
from test_mission_export import ExportTests, FIXTURES, PAIR, m, json
case=ExportTests()
case.setUp()
try:
    data=[m.export_snapshot(case.root,PAIR,report=case.archive(k).name) for k in FIXTURES]
    data.append(case.runtime(account={"simulated":True,"balance":0,"currency":"KES","positions":[]}))
    print(json.dumps([PAIR,data]))
finally:
    case.doCleanups()
`);
  const [pair,reports]=JSON.parse(result);
  const [workspace,account]=pair.split('/');
  assert.equal(reports.length,6);
  for(const report of reports){
    const seq=report.telemetry.sequence;
    assert.deepEqual(validateResearchReport(report,workspace,account,-1,seq),report);
    assert.equal(validateResearchReport(report,workspace,account,seq,seq),null);
    assert.equal(validateResearchReport(report,workspace,account,-1,seq+120001),null);
    assert.equal(validateResearchReport(report,account,workspace,-1,seq),null);
  }
});
