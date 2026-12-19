'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {vault,vaultDisk,record,samplePath,deferred,pause,until}=require('../tm22/vault-runtime.cjs');

const create=async(options={})=>vault(vaultDisk([]),options);
const intents=disk=>[...disk.local.entries()].filter(([k])=>k.startsWith('travelmate-document-upload:v1:')).map(([,v])=>JSON.parse(v));
const choose=async f=>{await f.select();await f.done();};
const category=f=>{
  f.form.elements.category.options.push({value:'flights'});
  f.row.dataset.documentCategory='flights';
};
const activate=async(f,mode)=>{
  if(mode==='keyboard')return f.all['[data-vault-drop]'].emit('keydown',{key:'Enter'});
  if(mode==='native')return f.input.emit('click');
  return f.click(f[mode]);
};

for(const mode of ['header','category','native','keyboard']){
  for(const transition of ['switch','ABA','trip','generation']){
    test('V23 '+mode+' chooser opened before '+transition+' cannot upload into the next context',async()=>{
      const f=await create();
      let generation=1;
      f.ctx.TravelMateCloud.currentIdentityGeneration=()=>generation;
      await activate(f,mode);
      if(transition==='switch'||transition==='ABA') f.q.switch('B');
      if(transition==='ABA') f.q.switch('A');
      if(transition==='trip') f.ctx.location.search='?id=another';
      if(transition==='generation') generation++;
      await pause();
      f.pass.value='synthetic-new-passphrase';
      await choose(f);
      assert.equal(f.calls.reads,0,'do not read the stale file');
      assert.equal(f.actions('upload').length,0);
      assert.equal(f.disk.metadata.length,0);
      assert.equal(f.input.value,'');
      assert.equal(f.pass.value,'synthetic-new-passphrase');
      assert.deepEqual(intents(f.disk),[]);
      if(transition==='trip')f.ctx.location.search='?id=synthetic';
      await activate(f,mode);
      await choose(f);
      assert.equal(f.disk.metadata.length,1,'a new selection is still allowed');
      assert.equal(f.disk.metadata[0].user_id,transition==='switch'?'B':'A');
      assert.equal(f.disk.metadata[0].trip_id,'synthetic');
    });
  }
}
for(const mode of ['header','category','keyboard','native']){
  test('V23 '+mode+' cancel preserves the selected file, note, category and key',async()=>{
    const f=await create();
    category(f);
    f.pass.value='';
    f.form.elements.note.value='my draft';
    await choose(f); // retained by the existing passphrase validation
    const choice=f.input.files[0];
    await activate(f,mode);
    await f.input.emit('cancel');
    assert.equal(f.input.value,'selected');
    assert.equal(f.input.files[0],choice);
    assert.equal(f.form.elements.category.value,'personal');
    assert.equal(f.form.elements.note.value,'my draft');
    assert.equal(f.pass.value,'');
    assert.equal(f.calls.reads,0);
    f.pass.value='synthetic-unlock';
    await f.form.emit('submit');await f.done();
    assert.equal(f.disk.metadata.length,1);
    assert.equal(f.disk.metadata[0].category,'personal');
    assert.equal(f.disk.metadata[0].note,'my draft');
  });
}
test('V23 category takes effect only for a new, authorized selection',async()=>{
  const f=await create();
  category(f);
  await f.click(f.category);
  assert.equal(f.form.elements.category.value,'personal');
  await choose(f);
  assert.equal(f.disk.metadata[0].category,'flights');
  assert.equal(f.calls.picks,1);
});
test('V23 stale trip while reading a file never starts encryption or transfer',async()=>{
  const f=await create(),gate=f.hold('read');
  await f.click(f.header);await f.select();await until(()=>gate.entered);
  f.ctx.location.search='?id=other';gate.resolve();await f.done();
  assert.equal(f.calls.encrypted,0);assert.equal(f.actions('upload').length,0);
});
for(const mode of ['different','missing']){
  test('V23 ACK for the correct path but '+mode+' ciphertext cannot publish metadata',async()=>{
    const disk=vaultDisk([]);
    const f=await vault(disk,{upload:async(path,bytes)=>{
      if(mode==='different')disk.objects.set(path,new Blob([new Uint8Array(bytes.size)]));
      else disk.objects.delete(path);
      return {data:{path}};
    }});
    await choose(f);
    assert.equal(f.actions('insert').length,0);
    assert.equal(f.actions('remove').length,0);
    assert.equal(intents(disk)[0].state,'pending');
    assert.match(f.status(),/לא ניתן לאמת/);
    assert.equal(f.input.value,'selected');
    const recovered=await vault(disk);
    await choose(recovered);
    if(mode==='different'){
      assert.equal(recovered.actions('upload').length,0);
      assert.equal(disk.metadata.length,0);
    }else{
      assert.equal(disk.metadata.length,1);
      assert.equal(disk.metadata[0].storage_path,intents(disk)[0].path);
    }
  });
}
test('V23 companion 378: A→B→A during DELETE preserves only A intent and defers cleanup to an authorized reconnect',async()=>{
  const gate=deferred(),disk=vaultDisk();
  const f=await vault(disk,{delete:async()=>{await gate.promise;disk.metadata=[];return {data:null};}});
  await f.erase(record());await until(()=>f.actions('delete').length===1);
  assert.deepEqual(f.pending('A'),[samplePath]);
  f.q.switch('B');f.q.switch('A');await pause();
  gate.resolve();await pause();
  assert.deepEqual(f.pending('A'),[samplePath]);
  assert.deepEqual(f.pending('B'),[]);
  assert.equal(f.actions('remove').length,0);
  await f.online();await until(()=>!f.pending('A').length);
  assert.deepEqual(f.actions('remove').map(row=>row.actor),['A']);
  assert.equal(f.actions('delete').length,1);
  assert.equal(disk.objects.size,0);
});

test('V23 retained draft cannot be submitted after the identity generation changes',async()=>{
  const f=await create();
  let generation=1;
  f.ctx.TravelMateCloud.currentIdentityGeneration=()=>generation;
  f.pass.value='';
  await f.click(f.header);await choose(f);
  assert.equal(f.input.value,'selected');
  generation++;
  f.pass.value='synthetic-unlock';
  await f.form.emit('submit');await f.done();
  assert.equal(f.input.value,'');assert.equal(f.calls.reads,0);assert.equal(f.disk.objects.size,0);
});
test('V23 category survives a real input click and the native label bubbling path',async()=>{
  const f=await create();category(f);
  const drop=f.all['[data-vault-drop]'];
  f.input.click=()=>{
    for(const node of [f.input,drop])for(const handler of node.listeners.click)
      handler({target:f.input,preventDefault(){assert.fail('denied an authorized picker');}});
  };
  await f.click(f.category);await choose(f);
  assert.equal(f.disk.metadata[0].category,'flights');
  assert.equal(f.actions('upload').length,1);
});
for(const transition of ['switch','revoked','trip']){
  test('V23 '+transition+' after upload suspends readback and insert',async()=>{
    const gate=deferred();
    const f=await create({upload:async path=>{gate.entered=true;await gate.promise;return {data:{path}};}});
    await f.select();await until(()=>gate.entered);
    if(transition==='switch') f.q.switch('B');
    if(transition==='revoked')f.q.accessDenied=true;
    if(transition==='trip')f.ctx.location.search='?id=other';
    gate.resolve();await f.done();await pause();
    assert.equal(f.actions('download').length,0);assert.equal(f.actions('insert').length,0);
    assert.equal(intents(f.disk)[0].state,'pending');
    assert.doesNotMatch(f.status(),/נשמרו בהצלחה/);
  });
}
test('V23 verified ciphertext is read once before publishing; a deliberate lock remains in effect',async()=>{
  const gate=deferred();
  const f=await create({rotate:true,upload:async path=>{gate.entered=true;await gate.promise;return {data:{path}};}});
  await f.select();await until(()=>gate.entered);f.pass.value='';gate.resolve();await f.done();
  assert.equal(f.pass.value,'');
  assert.deepEqual(f.history.filter(x=>['upload','download','insert'].includes(x.action)).map(x=>[x.source,x.action]),
    [['verified','upload'],['verified','download'],['verified','insert']]);
  assert.equal(f.disk.metadata[0].storage_path,f.actions('download')[0].path);
  assert.equal(intents(f.disk)[0].state,'committed');
});
