'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/ai-assistant.js','utf8');
const fn=source.slice(source.indexOf('  function currentContextRows('),source.indexOf('  function collectTripContext('));
const admitted=vm.runInNewContext(fn+'\ncurrentContextRows');
const trip={id:'T',ownerId:'A'};
const row=(id,extra={})=>({id,ownerId:'A',tripId:'T',...extra});
function ids(rows){return Array.from(admitted(rows,trip),r=>r.id);}
test('Mate projection does not count ambiguous row identities, even across foreign/deleted collisions',()=>{
 assert.deepEqual(ids([row('a'),row('a'),row('b'),row('b',{ownerId:'B'}),row('c'),row('c',{deleted:true}),row('valid')]),['valid']);
});
test('Mate projection rejects invalid explicit identity and recognizes numeric/string collision',()=>{
 assert.deepEqual(ids([row(false),row([]),row(' '),row(1),row('1'),row('valid')]),['valid']);
});
test('Mate projection preserves legacy missing IDs, uniquely scoped rows and separate collection namespaces',()=>{
 const legacy={title:'legacy'}, ambiguous=row('dup');
 assert.deepEqual(ids([legacy,row('unique'),row('foreign',{ownerId:'B'}),ambiguous,ambiguous]),[undefined,'unique']);
 assert.deepEqual(ids([row('unique')]),['unique']);
});
