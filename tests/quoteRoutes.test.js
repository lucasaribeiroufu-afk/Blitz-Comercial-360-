import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import handler from '../api/quote-requests.js';
test('quote endpoint rejects non-POST without external access',async()=>{let code;await handler({method:'GET'},{setHeader(){},status(c){code=c;return this},json(){}});assert.equal(code,405);});
test('public form and Express route are shipped without creating offers or sending data on load',()=>{const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');const page=readFileSync(new URL('../public/orcamento.html',import.meta.url),'utf8');const script=readFileSync(new URL('../public/quote-form.js',import.meta.url),'utf8');assert.match(server,/app\.all\('\/api\/quote-requests', quoteHandler\)/);assert.match(page,/name="consent" type="checkbox" required/);assert.match(script,/action:'read'/);assert.match(script,/addEventListener\('submit'/);assert.match(script,/action:'request'/);assert.doesNotMatch(script,/innerHTML/);});
