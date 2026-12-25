'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runtime,copy,pause}=require('./runtime.cjs');
async function setup(t){
  const c=await runtime(t);
  const {win}=c,calls=[],mock={invoke:async()=>{throw new Error('no response fixture');}};
  Object.assign(win,{URLSearchParams,location:{search:'',pathname:'/index.html',href:'http://127.0.0.1/index.html'},
    document:{documentElement:{lang:'he'},body:{classList:{contains:key=>key==='home-page'},dataset:{}},
      querySelector:()=>null,getElementById:()=>null,addEventListener(){}},
    __travelMateArchiveOnlyLoad:true});
  c.sdk.functions={invoke:async(name,args)=>{
    calls.push({name,args:copy(args)});
    return mock.invoke();
  }};
  c.load('assets/ai-assistant.js');
  const request=(ctx={destination:'Tokyo'})=>win.TravelMateNavo.request([{role:'user',content:'מסלול לטיול',receiptPath:'not sent'}],ctx);
  return {...c,mock,calls,request};
}
for(const code of ['ORIGIN_NOT_ALLOWED','INVALID_JWT','AI_NOT_CONFIGURED','AI_PROVIDER_ERROR']){
  test('N01 real request reports the original '+code+' and preserves the SDK response',async t=>{
    const c=await setup(t);
    const original={message:'FunctionsHttpError',context:new Response(JSON.stringify({error:code}),{status:code==='INVALID_JWT'?401:403})};
    c.mock.invoke=async()=>({error:original});
    await assert.rejects(c.request(),err=>err===original&&err.travelMateCode===code);
    assert.equal(original.context.bodyUsed,false);
    assert.deepEqual(await original.context.json(),{error:code});
    assert.equal(c.calls.length,1);assert.equal(c.calls[0].name,'travel-assistant');
    assert.equal(c.server.writes.length,0);
  });
}
test('N02 validated session, structured output and no financial or document metadata in a general request',async t=>{
  const c=await setup(t);
  c.mock.invoke=async()=>({data:{answer:'טוקיו'}});
  const outcome=await c.request({destination:'Tokyo',nested:[{expenses:[{amount:123}],receiptPath:'not sent',budget:7}]});
  assert.equal(outcome.answer,'טוקיו');assert.equal(outcome.financialContext,false);
  assert.deepEqual(c.calls[0].args.body.context,{destination:'Tokyo',nested:[{}]});
  assert.deepEqual(c.calls[0].args.body.messages,[{role:'user',content:'מסלול לטיול'}]);
  assert.equal(c.calls[0].args.body.locale,'he');assert.equal(c.calls.length,1);
});
test('N03 a budget-dependent request is refused when there is no owner budget projection',async t=>{
  const c=await setup(t);
  await assert.rejects(c.request({contextMode:'EXISTING_TRIP',id:'one',budget:1}),/AI_REQUEST_STALE/);
  assert.equal(c.calls.length,0);
});
for(const why of ['route','replacement','expired']){
  test('N04 an in-flight assistant response cannot cross a '+why+' boundary',async t=>{
    const c=await setup(t),gate=pause();
    c.mock.invoke=async()=>{await gate.wait();return {data:{answer:'stale'}};};
    const p=c.request();await gate.started;
    if(why==='route')c.win.location.search='?id=two';
    else if(why==='expired')await c.switchTo('A','TOKEN_REFRESHED',-5,'first');
    else await c.switchTo('A','SIGNED_IN',3600,'new');
    gate.resume();await assert.rejects(p,/AI_REQUEST_STALE/);
    assert.equal(c.calls.length,1);assert.equal(c.server.writes.length,0);
  });
}
test('N05 no token means no assistant request',async t=>{
  const c=await setup(t);await c.switchTo(null,'SIGNED_OUT');
  await assert.rejects(c.request(),/NAVO_AUTH_REQUIRED/);
  assert.equal(c.calls.length,0);
});
