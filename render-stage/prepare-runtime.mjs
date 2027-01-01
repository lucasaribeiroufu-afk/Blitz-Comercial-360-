// Create the stage-only runtime with its own immutable lockfile. No production install.
import {mkdir,copyFile,readFile,lstat} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const out=resolve(root,'.stage-runtime');
const sources=[
  "render-stage/server.mjs",
  "tests/renderStage.test.mjs",
  "ci/render-business-live.mjs",
  "render-stage/business-radar.mjs",
  "src/server/productRadar.js",
  "src/server/regionalProspectTransfer.js",
  "blitz-ativa/crawler.js",
  "blitz-ativa/config.js",
  "blitz-ativa/http.js",
  "blitz-ativa/extract.js",
  "blitz-ativa/publicPdf.js",
  "blitz-ativa/collection-policy.js",
  "src/server/verifiedSearch.js",
  "blitz-ativa/decodeHttp.js",
  "src/server/purchaseIntent.js",
  "blitz-ativa/signals.js",
  "blitz-ativa/observations.js",
  "blitz-ativa/applicationDiscovery.js",
  "blitz-ativa/relevance.js",
  "src/utils/searchScope.js",
  "src/server/professionalContacts.js",
  "src/server/businessContacts.js",
  "blitz-ativa/semanticCore.js",
  "render-stage/index.html",
  "render-stage/stage.js",
  "render-stage/stage.css",
  "tests/stageRuntime.test.mjs"
];
const manifest=JSON.parse(await readFile(resolve(root,'render-stage/runtime/package.json'),'utf8'));
const lock=JSON.parse(await readFile(resolve(root,'render-stage/runtime/package-lock.json'),'utf8'));
const expected=['cheerio','libphonenumber-js','robots-parser'];
if(JSON.stringify(Object.keys(manifest.dependencies).sort())!==JSON.stringify(expected)||manifest.devDependencies||manifest.scripts||lock.lockfileVersion!==3||JSON.stringify(lock.packages[''].dependencies)!==JSON.stringify(manifest.dependencies))throw Error('Unexpected stage dependency manifest');
for(const [path,entry] of Object.entries(lock.packages)){
 if(!path)continue;
 if(!path.startsWith('node_modules/')||!entry.integrity?.startsWith('sha512-')||!entry.resolved?.startsWith('https://registry.npmjs.org/')||entry.link||path.includes('firebase')||path.includes('vite')||path.includes('express')||path.includes('react'))throw Error('Unexpected package in stage lock: '+path);
}
// Never overwrite an old tree (or follow an existing symlink).
await mkdir(out);
for(const [source,dest] of [...sources.map(p=>[p,p]),['render-stage/runtime/package.json','package.json'],['render-stage/runtime/package-lock.json','package-lock.json']]){
 const from=resolve(root,source),to=resolve(out,dest);
 if(!(await lstat(from)).isFile())throw Error('Non-regular stage source: '+source);
 await mkdir(dirname(to),{recursive:true});
 await copyFile(from,to);
}
console.log('Stage prepared: '+(Object.keys(lock.packages).length-1)+' locked packages; '+sources.length+' source files.');
