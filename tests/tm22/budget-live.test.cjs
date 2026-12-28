'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openBudget,values,quote,fixed,settle,copy}=require('./budget-runtime.cjs');
test('F01 full Budget route converts CZK into EUR and preserves the exact rate provenance',async t=>{
  const b=await openBudget(t);
  assert.equal(b.reader.snapshot().currency,'CZK');
  assert.equal(b.reader.convert(2500,'CZK','EUR',b.reader.snapshot().quote),100);
  b.configure();await b.submit();await settle();
  const row=b.disk();
  assert.equal(row.budget,100,b.status());
  assert.deepEqual(row.budgetFx,{enteredAmount:2500,enteredCurrency:'CZK',storedCurrency:'EUR',eurToEnteredCurrencyRate:25,rateDate:quote.date,source:quote.source,sourceUrl:quote.sourceUrl,retrievedAt:quote.savedAt,stale:false});
  assert.deepEqual(b.backup().budgetFx,row.budgetFx);
});
test('F02 expense submit preserves the captured fields and schedules just one local record offline',async t=>{
  const b=await openBudget(t,{offline:true});
  b.entry();
  const first=b.submit();
  b.fill({amount:999,note:'changed'});
  await Promise.all([first,b.submit()]);await settle();
  const row=b.disk();
  assert.equal(row.expenses.length,1,b.status());
  for(const [k,v]of Object.entries(values))assert.equal(row.expenses[0][k],v,k);
  assert.ok(row.syncMutationId);
  assert.deepEqual(b.backup().expenses,row.expenses);
  assert.equal(b.server.writes.length,0);
});
for(const [what,how]of [
  ['quote removed',b=>b.setQuote(null)],
  ['missing provenance',b=>b.setQuote({...quote,source:''})],
  ['rounded value copied from another currency',b=>b.setQuote({...quote,rates:{ILS:4,JPY:100}})],
  ['future retrieval',b=>b.setQuote({...quote,savedAt:fixed+1})],
  ['impossible date',b=>b.setQuote({...quote,date:'2026-11-31'})],
  ['expired 12-hour cache',b=>b.setNow(quote.savedAt+43200000)],
  ['eight days after publication',b=>b.setQuote({...quote,date:'2026-12-09'})],
  ['disconnected account',b=>{b.nav.onLine=false;}]
])test('F03 foreign budget save is denied when '+what,async t=>{
  const b=await openBudget(t);b.configure();const before=b.disk();
  how(b);await b.submit();await settle();
  assert.deepEqual(b.disk(),before);
  assert.match(b.status(),/שער/);
  assert.equal(b.server.writes.length,0);
});
for(const [what,how] of [
  ['different rate',b=>b.setQuote({...quote,rates:{...quote.rates,CZK:26}})],
  ['different provenance',b=>b.setQuote({...quote,source:'other'})],
  ['expired at admission',b=>b.setNow(quote.savedAt+43200000)],
  ['offline',b=>{b.nav.onLine=false;}],
  ['retired view',b=>b.retire()]
])test('F04 '+what+' inside the actual lock cannot commit the prepared amount',async t=>{
  const b=await openBudget(t);b.configure();
  const before=b.disk(), request=b.nav.locks.request;
  let injected=false;
  b.nav.locks.request=(name,opt,run)=>request(name,opt,async lock=>{
    if(!injected){injected=true;how(b);}
    return run(lock);
  });
  await b.submit();await settle();
  assert.equal(injected,true);
  assert.deepEqual(b.disk(),before);
  assert.equal(b.server.writes.length,0);
});
for(const [currency,amount,mode]of [['EUR',29,'amount'],['CZK',0,'amount'],['CZK',null,'unlimited']]){
  test('F05 offline no-quote mode '+currency+' '+mode+' '+amount,async t=>{
    const b=await openBudget(t,{row:{budgetCurrency:currency},quote:null,offline:true});
    b.configure(amount??1);b.fill({budgetMode:mode});
    await b.submit();await settle();
    const row=b.disk();
    if(mode==='amount'){
      assert.equal(row.budget,amount,b.status());
      assert.equal(row.budgetFx.source,currency==='EUR'?'identity':'zero-amount');
      assert.equal(row.budgetFx.rateDate,null);
    }else{assert.equal(row.budgetUnlimited,true,b.status());assert.equal(row.budgetSpecified,false);}
    assert.equal(b.server.writes.length,0);
    assert.equal(b.backup().syncMutationId,row.syncMutationId);
  });
}
for(const invalid of [0,-8,NaN,Infinity,-Infinity]){
  test('F06 reject '+String(invalid)+' in the real expense service without partial persistence',async t=>{
    const b=await openBudget(t),s=b.service(),before=b.disk();
    await assert.rejects(s.save({id:'e1'},{...values,amount:invalid}),/INVALID_EXPENSE/);
    assert.deepEqual(b.disk(),before);
  });
}
test('F07 shipping declares one qualified journal and an unqualified host never leaves a file or expense-only row',async t=>{
  const b=await openBudget(t),s=b.service(),before=b.disk();
  const file=new File(['%PDF-1.5 test'],'synthetic.pdf',{type:'application/pdf'});
  const html=require('node:fs').readFileSync('trip/custom/index.html','utf8');
  const marker='<meta name="travelmate-receipt-journal-v2" content="qualified">';
  assert.equal(html.split('travelmate-receipt-journal-v2').length,2);
  assert.ok(html.match(/<head>([\s\S]*?)<\/head>/i)?.[1].includes(marker));
  assert.equal(b.win.document.head.children.length,0);
  await assert.rejects(s.save({id:'e1'},values,null,file),/RECEIPT_JOURNAL_TRANSITION_PENDING/);
  assert.deepEqual(b.disk(),before);
  assert.deepEqual(b.backup().expenses,[]);
  assert.equal(b.server.writes.length,0);
});
test('F08 Screen 33 selection is a draft and never claims a receipt was saved when admission is missing',async t=>{
  const b=await openBudget(t,{offline:true});b.entry();
  await b.at('[data-b40-key="receipt"]').emit('click');
  const [photo,file]=b.slot.querySelectorAll('input').filter(n=>n.type==='file');
  assert.equal(photo.getAttribute('capture'),'environment');
  file.files=[new File(['%PDF-1.5 test'],'synthetic.pdf',{type:'application/pdf'})];
  await file.emit('change');
  assert.equal(b.disk().expenses.length,0);
  assert.match(b.slot.textContent,/נבחר במכשיר בלבד/);
  await b.slot.querySelectorAll('button').find(n=>n.textContent.includes('שמירת הקבלה')).emit('click');
  assert.equal(b.field('amount').value,String(values.amount));
  await b.submit();await settle();
  assert.equal(b.disk().expenses.length,0);
  assert.match(b.status(),/לא ניתן לשמור|אימות/);
  assert.equal(b.field('note').value,values.note);
});
test('F09 overlapping expense service admission has one winner and one stable local identity',async t=>{
  const b=await openBudget(t,{offline:true}),s=b.service(),attempt={id:'e1'};
  const out=await Promise.allSettled([s.save(attempt),s.save(attempt)]);
  assert.equal(out.filter(x=>x.status==='fulfilled').length,1);
  assert.match(out.find(x=>x.status==='rejected').reason.message,/EXPENSE_SAVE_IN_PROGRESS/);
  assert.equal(b.disk().expenses.length,1);
  assert.equal(b.disk().expenses[0].id,'e1');
});
test('F10 in-flight service save preserves the originally supplied amount and note',async t=>{
  const b=await openBudget(t,{offline:true}),s=b.service(),draft={...values};
  const promise=s.save({id:'e1'},draft);
  Object.assign(draft,{amount:812,note:'not confirmed'});
  await promise;
  assert.equal(b.disk().expenses[0].amount,values.amount);
  assert.equal(b.disk().expenses[0].note,values.note);
});
test('F11 an ambiguous expense identity cannot remove either of two independent records',async t=>{
  const rows=[{...values,id:'e1'},{...values,id:'e1',amount:55,note:'other'}];
  const b=await openBudget(t,{row:{expenses:rows}}),s=b.service(),before=b.disk();
  assert.equal(before.expenses.length,2);
  await assert.rejects(async()=>s.instance.persistReceiptRemoval(s.context,rows[0]),/RECEIPT_EXPENSE_CHANGED/);
  assert.deepEqual(b.disk(),before);
});
test('F12 owner loses the open expense form on an account switch and a detached submit is inert',async t=>{
  const b=await openBudget(t);b.entry();
  const form=b.at('form');
  await b.switchTo('B');await form.emit('submit');await settle();
  assert.equal(b.reader.context(),null);
  assert.equal(b.backup('one','A','A').expenses.length,0);
  assert.equal(b.server.writes.length,0);
});
test('F13 two records with a duplicate expense id cannot be edited as one canonical expense',async t=>{
  const rows=[{...values,id:'e1'},{...values,id:'e1',amount:55,note:'other'}];
  const b=await openBudget(t,{row:{expenses:rows}}),s=b.service(),before=b.disk();
  assert.equal(before.expenses.length,2);
  await assert.rejects(s.save({id:'e1'},{...values,amount:24},rows[0]),/RECEIPT_EXPENSE_CHANGED|EXPENSE.*CONFLICT|EXPENSE_MIGRATION_REQUIRED/);
  assert.deepEqual(b.disk(),before);
});
test('F14 pending save never switches to a new attempt id after dispatch',async t=>{
  const b=await openBudget(t,{offline:true}),s=b.service(),attempt={id:'first'};
  const saving=s.save(attempt);
  attempt.id='second';
  await Promise.allSettled([saving]);
  assert.ok(!b.disk().expenses.some(x=>x.id==='second'));
  assert.ok(!b.backup().expenses.some(x=>x.id==='second'));
});
test('F15 true foreign user, invited route, ambiguous URL and receipt-only user lack budget authority',async t=>{
  const b=await openBudget(t);
  for(const search of ['?id=one&owner=B','?id=one&invite=invalid','?id=one&id=one','?id=one&owner=A&owner=B']){
    b.win.location.search=search;
    assert.equal(b.reader.snapshot(),null);
  }
  b.win.location.search='?id=one&owner=A';b.retire();
  assert.equal(b.reader.snapshot(),null);
});
test('F16b immediate ACK followed by a fresh authoritative pull, both mirrors and server identity',async t=>{
  const b=await openBudget(t,{offline:true,row:{budgetCurrency:'EUR'}});
  b.entry();await b.submit();await settle();
  const original=b.disk();
  assert.equal(original.expenses[0].amount,12);
  b.dispose();
  const again=await require('./runtime.cjs').runtime(t,b.server,{storage:b.storage});
  assert.deepEqual(again.disk().expenses,original.expenses);
  await again.cloud.syncLocalTrips();
  const committed=again.disk();
  assert.equal(committed.syncSaveAck.actorId,'A');
  assert.equal(committed.syncSaveAck.tripId,'one');
  assert.equal(committed.syncSaveAck.mutationId,original.syncMutationId);
  await again.cloud.syncLocalTrips();
  assert.equal(again.server.writes.length,1);
  assert.equal(again.disk().syncStatus,'synced');
  assert.equal(again.disk().syncSaveAck,undefined);
  assert.equal(again.disk().cloudRevision,committed.syncSaveAck.revision);
  assert.equal(again.server.writes[0].mutation,original.syncMutationId);
  assert.deepEqual(again.backup().expenses,original.expenses);
  assert.deepEqual(again.disk().expenses,original.expenses);
  assert.deepEqual(again.server.get('one','A').doc.expenses,original.expenses);
});
test('F17 owner request for a malformed currency or invalid calendar day is rejected by the service',async t=>{
  const b=await openBudget(t),s=b.service(),before=b.disk();
  for(const patch of [{currency:'ils'},{currency:['EUR']},{currency:'$'},{date:'2026-02-29'},{date:['2028-02-29']},{note:44},{category:42}]){
    await assert.rejects(s.save({id:'e1'},{...values,...patch}),/INVALID_EXPENSE/);
    assert.deepEqual(b.disk(),before);
  }
});
test('F18 fresh confirmation and next projection preserve server mutation identity while distinguishing a transient local ACK',async t=>{
  const b=await openBudget(t,{offline:true,row:{budgetCurrency:'EUR'}});
  b.entry();await b.submit();await settle();
  const original=b.disk();
  b.dispose();
  const again=await require('./runtime.cjs').runtime(t,b.server,{storage:b.storage,online:false});
  assert.equal(again.disk().syncMutationId,original.syncMutationId);
  again.nav.onLine=true;
  await again.cloud.syncLocalTrips();
  const ack=again.disk();
  console.log('F18 first',ack.syncStatus,ack.cloudRevision,Boolean(ack.syncSaveAck),'match',ack.syncSaveAck?.mutationId===original.syncMutationId);
  await again.cloud.syncLocalTrips();
  console.log('F18 subsequent',again.disk().syncStatus,again.disk().cloudRevision,Boolean(again.disk().syncSaveAck));
  assert.deepEqual(again.server.writes,[{actor:'A',name:'wp_a_save_trip',id:'one',mutation:original.syncMutationId,rev:5}]);
  assert.equal(ack.syncSaveAck.mutationId,original.syncMutationId);
  assert.equal(again.disk().syncStatus,'synced');
  assert.equal(again.disk().cloudRevision,5);
  assert.deepEqual(again.server.get('one','A').doc.expenses,original.expenses);
  assert.deepEqual(again.backup().expenses,original.expenses);
  assert.deepEqual(again.disk().expenses,original.expenses);
});
test('F19 invalid inputs cannot be changed into valid ones after submission',async t=>{
  const b=await openBudget(t),s=b.service(),draft={...values,amount:-2};
  const promise=s.save({id:'not-admitted'},draft);
  draft.amount=18;
  await assert.rejects(promise,/INVALID_EXPENSE/);
  assert.equal(b.disk().expenses.length,0);
});
test('F20 a newly duplicated record cannot turn a retry into implicit confirmation',async t=>{
  const prior={...values,id:'e1'};
  const b=await openBudget(t,{row:{expenses:[prior,{...prior}]}}),s=b.service(),before=b.disk();
  await assert.rejects(s.save({id:'e1',candidate:prior}),/RECEIPT_EXPENSE_CHANGED|EXPENSE_MIGRATION_REQUIRED/);
  assert.deepEqual(b.disk(),before);
});
test('F21 an exact second submission of a saved attempt remains one logical mutation',async t=>{
  const b=await openBudget(t,{offline:true}),s=b.service(),attempt={id:'expense1'};
  await s.save(attempt);const first=b.disk();
  assert.equal(first.expenses.length,1);
  await s.save(attempt);
  const second=b.disk();
  assert.deepEqual(first.expenses,second.expenses);
  assert.equal(first.syncMutationId,second.syncMutationId);
  assert.equal(second.syncMutationId,b.backup().syncMutationId);
});
test('F22 a previously saved attempt cannot be redirected by changing its id',async t=>{
  const b=await openBudget(t,{offline:true}),s=b.service(),attempt={id:'expense1'};
  await s.save(attempt);const first=b.disk();
  attempt.id='another';
  await assert.rejects(s.save(attempt),/RECEIPT_EXPENSE_CHANGED|INVALID_EXPENSE_ID/);
  assert.deepEqual(b.disk(),first);
});
test('F23 inactive routes cannot start a save after timing out',async t=>{
  const b=await openBudget(t),s=b.service(),before=b.disk();
  b.retire();
  await assert.rejects(s.save({id:'e1'}),/AUTH_CONTEXT_CHANGED/);
  assert.deepEqual(b.disk(),before);
});
for(const id of [NaN,Infinity,-Infinity,Number.MAX_SAFE_INTEGER+1]){
  test('F24 non-canonical numeric ID '+String(id)+' cannot enter either projection',async t=>{
    const b=await openBudget(t,{offline:true}),s=b.service(),before=b.disk();
    await assert.rejects(s.save({id}),/INVALID_EXPENSE_ID/);
    assert.deepEqual(b.disk(),before);
    assert.equal(b.backup().expenses.length,0);
  });
}
test('F25 an existing safe numeric legacy expense still supports a legitimate edit',async t=>{
  const row={...values,id:8};
  const b=await openBudget(t,{offline:true,row:{expenses:[row]}}),s=b.service();
  await s.save({id:8},{...values,amount:44},row);
  assert.equal(b.disk().expenses[0].id,8);
  assert.equal(b.disk().expenses[0].amount,44);
  assert.deepEqual(b.backup().expenses,b.disk().expenses);
});
for(const [name,inconsistent]of [['negative',{amount:-2}],['nonfinite',{amount:NaN}],['date',{date:'2026-02-30'}],['currency',{currency:['EUR']}]]){
  test('F26 invalid '+name+' retry metadata cannot bypass normal value checks',async t=>{
    const b=await openBudget(t,{offline:true}),s=b.service(),before=b.disk();
    await assert.rejects(s.save({id:'e1',candidate:{...values,id:'e1',...inconsistent}}),/INVALID_EXPENSE/);
    assert.deepEqual(b.disk(),before);
    assert.equal(b.backup().expenses.length,0);
  });
}

for(const mode of ['replaced','deleted','draft','account','current','download replacement','download exit']){
 test('15 | delayed receipt action respects latest detail: '+mode,async t=>{
  const expense={...values,id:'r',receiptLocalKey:'A:qa',receiptName:'QA.png'};
  const b=await openBudget(t,{row:{expenses:[expense]}});
  const gate=require('./runtime.cjs').pause();
  let calls=0,urls=0;
  const download=mode.startsWith('download');
  b.win.URL=class extends URL {static createObjectURL(){urls++;throw Error('Unexpected download');}};
  b.win.TravelMateFeatures.ensureExpenseService=async()=>({create:()=>({
   ownedTrip:()=>b.reader.context()?.trip,
   async receiptBlob(){calls++;if(!download||calls===2)await gate.wait();return new Blob(['QA']);}
  })});
  b.ui.show('detail',null,'r');
  const button=b.at('[data-b40-key="openReceipt"]');assert.ok(button);
  await button.emit('click');await settle();assert.equal(calls,1,b.status());
  if(download){
    await b.at('[data-budget-receipt-download]').emit('click');await settle();assert.equal(calls,2);
  }
  if(mode==='draft'||mode==='download exit')b.entry({note:'new draft'});
  if(mode==='account')b.retire();
  if(mode==='deleted'||mode==='replaced'||mode==='download replacement'){
   for(const key of ['travelmate-trips','travelmate-trips-user:A']){
    const rows=JSON.parse(b.storage.get(key));
    rows[0].expenses=mode==='deleted'?[]:[{...expense,note:'updated',receiptLocalKey:'A:changed'}];
    b.storage.set(key,JSON.stringify(rows));
   }
   b.ui.refresh();
  }
  gate.resume();await settle();
  assert.equal(urls,0);assert.equal(!!b.at('[data-budget-receipt-download]'),mode==='current');
  if(mode==='draft'||mode==='download exit')assert.equal(b.field('note').value,'new draft');
  if(mode==='deleted')assert.equal(!!b.at('[data-b40-key="openReceipt"]'),false);
  if(mode==='replaced')assert.equal(b.at('.b40-expense').querySelector('h2').textContent,'updated');
 });
}

for(const mode of ['list','draft']){
 test('15 | delayed receipt action recomputes deletion without replacing '+mode,async t=>{
  const expense={...values,id:'r'};
  const b=await openBudget(t,{row:{expenses:[expense]}});
  const gate=require('./runtime.cjs').pause();
  b.win.confirm=()=>true;
  let calls=0;
  b.win.TravelMateFeatures.ensureExpenseService=async()=>({create:()=>({
    ownedTrip:()=>b.reader.context()?.trip,
    async persistReceiptRemoval(){calls++;await gate.wait();}
  })});
  b.ui.show('detail',null,'r');
  await b.at('[data-b40-key="deleteExpense"]').emit('click');await settle();assert.equal(calls,1);
  if(mode==='list')b.ui.show('list');else b.entry({note:'new draft'});
  for(const key of ['travelmate-trips','travelmate-trips-user:A']){
   const rows=JSON.parse(b.storage.get(key));rows[0].expenses=[];b.storage.set(key,JSON.stringify(rows));
  }
  b.ui.refresh();gate.resume();await settle();
  if(mode==='draft'||mode==='download exit')assert.equal(b.field('note').value,'new draft');
  else {
    assert.equal(!!b.at('[data-b40-key="expense70:r"]'),false);
    assert.match(b.at('.b70-total').querySelector('bdi').textContent,/^\D*0(?:[.,]00)?\D*$/);
  }
 });
}

test('15 | delayed receipt action rebinds a different detail with equal display values',async t=>{
 const item={...values,id:'r',receiptLocalKey:'A:qa',receiptName:'QA.png'};
 const b=await openBudget(t,{row:{expenses:[item,{...item,id:'b',receiptLocalKey:'A:other'}]}});
 const gate=require('./runtime.cjs').pause(),keys=[];
 b.win.TravelMateFeatures.ensureExpenseService=async()=>({create:()=>({
  ownedTrip:()=>b.reader.context()?.trip,
  async receiptBlob(record){keys.push(record.receiptLocalKey);if(keys.length===1)await gate.wait();return new Blob(['QA']);}
 })});
 const open=async()=>{await b.at('[data-b40-key="openReceipt"]').emit('click');await settle();};
 b.ui.show('detail',null,'r');await open();
 b.ui.show('list');b.ui.show('detail',null,'b');
 for(const key of ['travelmate-trips','travelmate-trips-user:A']){
  const rows=JSON.parse(b.storage.get(key));
  rows[0].expenses.find(e=>e.id==='b').receiptLocalKey='A:latest';
  b.storage.set(key,JSON.stringify(rows));
 }
 b.ui.refresh();gate.resume();await settle();
 assert.equal(!!b.at('[data-budget-receipt-download]'),false);
 await open();assert.deepEqual(keys,['A:qa','A:latest']);
 assert.ok(b.at('[data-budget-receipt-download]'));
});
