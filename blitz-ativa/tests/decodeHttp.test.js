import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeHttpBody} from '../decodeHttp.js';

const title='Descartáveis, Fisioterapia e Massagem';
const latin=s=>Buffer.from(s,'latin1');
test('declared ISO-8859-1 HTTP encoding preserves Portuguese',()=>{
  assert.equal(decodeHttpBody(latin(title),'text/html; charset=ISO-8859-1'),title);
});
test('legacy HTML meta content-type and direct charset are decoded',()=>{
  for(const declaration of ['<meta charset=windows-1252>','<meta content="text/html; charset=iso-8859-1" http-equiv="content-type">']) {
    const html=declaration+'<title>'+title+'</title>';
    assert.equal(decodeHttpBody(latin(html),'text/html'),html);
  }
});
test('UTF-8 declaration wins over conflicting HTML meta; BOM wins over HTTP',()=>{
  const html='<meta charset=iso-8859-1>'+title;
  assert.equal(decodeHttpBody(Buffer.from(html),'text/html; charset=UTF-8'),html);
  assert.equal(decodeHttpBody(Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from(title)]),'text/html; charset=latin1'),title);
});
test('undeclared HTML prefers strict UTF-8, then valid Windows-1252',()=>{
  assert.equal(decodeHttpBody(Buffer.from(title),'text/html'),title);
  assert.equal(decodeHttpBody(latin(title),'text/html'),title);
  assert.equal(decodeHttpBody(Buffer.from([0x80]),'text/html'),'€');
});
test('commented declaration does not override real declaration',()=>{
  const html='<!-- <meta charset=utf-8> --><meta charset=latin1>'+title;
  assert.equal(decodeHttpBody(latin(html),'text/html'),html);
});
test('JSON is strict UTF-8 regardless of misleading charset',()=>{
  const json=JSON.stringify({title});
  assert.equal(decodeHttpBody(Buffer.from(json),'application/json; charset=latin1'),json);
  assert.throws(()=>decodeHttpBody(latin(json),'application/json; charset=latin1'),/Codificação/);
});
test('unsupported declaration and malformed non-HTML data fail closed',()=>{
  assert.throws(()=>decodeHttpBody(Buffer.from(title),'text/html; charset=not-real'),/Codificação/);
  assert.throws(()=>decodeHttpBody(latin(title),'text/plain'),/Codificação/);
});
