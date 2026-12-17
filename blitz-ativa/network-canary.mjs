// Diagnostic only: fixed public control, no business data, no resolver override.
import {crawl} from './crawler.js';
import {config} from './config.js';
import {summarizeCollection,planSources} from './collection-policy.js';
const source='https://example.com/';
const input=config({query:'diagnostic control',location:'Brasil',audience:'b2c',discover:false,sources:[source],maxPages:1,maxDepth:1});
const started=Date.now();
const result=await crawl(input,{deadline:started+22000});
console.log(JSON.stringify({networkCanary:{control:'example.com',elapsedMs:Date.now()-started,summary:summarizeCollection(result.pages,planSources([source])),collected:result.pages.some(p=>p.status==='collected')}}));
