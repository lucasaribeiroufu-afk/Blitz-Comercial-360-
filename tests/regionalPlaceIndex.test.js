import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegionalPlaceIndex} from '../src/server/regionalPlaceIndex.js';
const place={id:'fixture-id',name:'Fornecedor sintético',category:'medical_supply',confidence:.91,operatingStatus:'open',websites:['https://example-domain.com/catalogo']};
const snapshot=rows=>({release:'2026-12-16.0',region:'Uberlândia - MG',observedAt:'2026-12-30T12:00:00Z',rows});
const options={query:'gel para massagem 5 kg',location:'Uberlândia - MG'};
test('product and region select a storefront with source, not demand',async()=>{
 const r=await createRegionalPlaceIndex(snapshot([place]))(options);
 assert.equal(r.discovered,1);assert.equal(r.sources[0],'https://example-domain.com/catalogo');assert.equal(r.directory[0].purchaseConfirmed,false);assert.equal(r.directory[0].contactAuthorized,false);assert.match(r.attribution,/overturemaps/);
});
test('no unsupported region or product fallback',async()=>{
 const lookup=createRegionalPlaceIndex(snapshot([place]));
 assert.equal((await lookup({...options,query:'cimento'})).status,'unsupported_product');
 assert.equal((await lookup({...options,location:'Brasil'})).status,'unsupported_region');
});
test('rejects closed, uncertain, unrelated, social and reserved sites; ranks and deduplicates',async()=>{
 const rows=[{...place,id:'closed',operatingStatus:'temporarily_closed'},{...place,id:'low',confidence:.4},
 {...place,id:'unrelated',category:'animal_physical_therapy'}, {...place,id:'social',websites:['https://facebook.com/page']},
 {...place,id:'private',websites:['https://127.0.0.1/']},{...place,id:'secret',websites:['https://example-domain.com/?token=secret']},
 {...place,id:'duplicate',confidence:.7},{...place,id:'beauty',category:'beauty_product_supplier',confidence:.98,websites:['http://other-example-domain.com/catalogo']},place];
 const r=await createRegionalPlaceIndex(snapshot(rows))(options);
 assert.deepEqual(r.directory.map(x=>x.id),['fixture-id','beauty']);
 assert.deepEqual(r.sources,['https://example-domain.com/catalogo','https://other-example-domain.com/catalogo']);
});
test('invalid or excessive snapshots fail before serving',()=>{
 assert.throws(()=>createRegionalPlaceIndex({...snapshot([place]),release:'wrong'}),RangeError);
 assert.throws(()=>createRegionalPlaceIndex(snapshot(Array(251).fill(place))),RangeError);
});

test('missing status or confidence is explicitly unconfirmed; named facilities only',async()=>{
 const r=await createRegionalPlaceIndex(snapshot([
  {...place,id:'unknown',operatingStatus:null,confidence:null},
  {...place,id:'clinic',name:'Clínica sintética de fisioterapia',category:'physical_therapy',websites:['https://clinic-example-domain.com']},
  {...place,id:'individual',name:'Pessoa fictícia',category:'massage_therapy',websites:['https://individual-example-domain.com']},
 ]))(options);
 assert.deepEqual(r.directory.map(x=>x.id),['unknown','clinic']);
 assert.equal(r.directory[0].operatingStatus,'unconfirmed');
 assert.equal(r.directory[1].role,'potential_professional_user');
 assert.equal(r.directory[1].purchaseConfirmed,false);
});

test('prioritizes specialist establishments over general beauty retail and excludes observed profile intermediaries',async()=>{
 const r=await createRegionalPlaceIndex(snapshot([
  {...place,id:'bio',name:'Clínica Fisio',category:'physical_therapy',websites:['https://whatsbio.link/clinic']},
  {...place,id:'retail',category:'beauty_product_supplier',confidence:.99,websites:['https://retail-example-domain.com/local']},
  {...place,id:'clinic',name:'Clínica de Fisioterapia',category:'physical_therapy',confidence:.7,websites:['https://clinic-example-domain.com/uberlandia']},
  {...place,id:'listing',name:'Clínica de Fisioterapia',category:'physical_therapy',websites:['https://test.placeweb.site/']},
 ]))(options);
 assert.deepEqual(r.directory.map(x=>x.id),['clinic','retail']);
 assert.deepEqual(r.sources,['https://clinic-example-domain.com/uberlandia','https://retail-example-domain.com/local']);
});
