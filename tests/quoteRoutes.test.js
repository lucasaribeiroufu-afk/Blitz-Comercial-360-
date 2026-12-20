import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import handler from '../api/quote-requests.js';
test('quote endpoint rejects non-POST without external access',async()=>{let code;await handler({method:'GET'},{setHeader(){},status(c){code=c;return this},json(){}});assert.equal(code,405);});
test('public form and Express route are shipped without creating offers or sending data on load',()=>{const server=readFileSync(new URL('../server.ts',import.meta.url),'utf8');const page=readFileSync(new URL('../public/orcamento.html',import.meta.url),'utf8');const script=readFileSync(new URL('../public/quote-form.js',import.meta.url),'utf8');assert.match(server,/app\.all\('\/api\/quote-requests', quoteHandler\)/);assert.match(page,/name="consent" type="checkbox" required/);assert.match(script,/action:'read'/);assert.match(script,/addEventListener\('submit'/);assert.match(script,/action:'request'/);assert.doesNotMatch(script,/innerHTML/);});


test('buyer revocation UI and CRM guarded entry points ship without automatic actions',()=>{
 const page=readFileSync(new URL('../public/orcamento.html',import.meta.url),'utf8');
 const script=readFileSync(new URL('../public/quote-form.js',import.meta.url),'utf8');
 const card=readFileSync(new URL('../src/components/ContactCard.tsx',import.meta.url),'utf8');
 const table=readFileSync(new URL('../src/components/ContactTableView.tsx',import.meta.url),'utf8');
 assert.match(page,/id="revoke"/);assert.match(script,/action:'buyer-revoke'/);
 assert.doesNotMatch(script,/localStorage|sessionStorage|innerHTML/);
 assert.match(card,/if \(contact.id\?\.startsWith\('quote-'\)\) return/);
 assert.match(table,/listToExport = listToExport.filter/);
 assert.match(table,/if \(contact.id\?\.startsWith\('quote-'\)\) return/);
});
