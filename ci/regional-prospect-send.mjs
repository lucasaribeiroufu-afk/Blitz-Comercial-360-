// Operator-only one-shot explicit review; no recurring calls or automatic contacts.
import {readFile,stat} from 'node:fs/promises';
import {projectRegionalReport,prospectTransferConfig,transferReviewedProspects} from '../src/server/regionalProspectTransfer.js';
const [file,runId,commit,...ids]=process.argv.slice(2);
if(!file||!ids.length||(await stat(file)).size>100000)throw Error('Bounded private report and selected directory IDs required');
const rows=projectRegionalReport(JSON.parse(await readFile(file,'utf8')),ids,{runId,commit});
const result=await transferReviewedProspects(rows,prospectTransferConfig(),{timeoutMs:90000});
console.log(JSON.stringify(result));
