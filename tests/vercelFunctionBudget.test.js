import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync, existsSync} from 'node:fs';
import {join} from 'node:path';
const root = new URL('../', import.meta.url);
const cfg = JSON.parse(readFileSync(new URL('vercel.json', root),'utf8'));
function routes(dir) {
  return readdirSync(dir, {withFileTypes:true}).flatMap(f => f.isDirectory() ? routes(join(dir,f.name)) : /\.[cm]?[jt]sx?$/.test(f.name) ? [join(dir,f.name)] : []);
}
test('Vercel serverless source count stays within the current Hobby limit', () => {
  const functions = routes(new URL('api/',root).pathname);
  assert.ok(functions.length <= 12, `Found ${functions.length} API entrypoints; consolidate aliases before deploy`);
});
test('legacy B2C URL rewrites to its identical protected implementation', () => {
  assert.equal(existsSync(new URL('api/b2c-search.js',root)),false);
  assert.ok(existsSync(new URL('api/b2c-multifactor-search.js',root)));
  assert.deepEqual(cfg.rewrites[0],{source:'/api/b2c-search',destination:'/api/b2c-multifactor-search'});
  assert.match(readFileSync(new URL('api/b2c-multifactor-search.js',root),'utf8'),/protectedHandler\(startBuyerRadar\)/);
  assert.match(readFileSync(new URL('server.ts',root),'utf8'),/\['\/api\/b2c-search','\/api\/b2c-multifactor-search'\]/);
});
