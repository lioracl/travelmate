'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function handler(){let handle;vm.runInNewContext(fs.readFileSync('supabase/functions/travel-assistant/index.ts','utf8'),{Deno:{serve:f=>{handle=f},env:{get(){throw Error('No production env')}}},Response,Request,Headers,fetch(){throw Error('No network')}});return handle}
for(const origin of ['https://lioracl.github.io','http://127.0.0.1:8000','http://localhost:8000','http://127.0.0.1:8001','http://localhost:8001','https://localhost'])test('Edge actual handler permits preflight and retains auth for '+origin,async()=>{const run=handler(),options=await run(new Request('https://example.test/functions/v1/travel-assistant',{method:'OPTIONS',headers:{Origin:origin}}));assert.equal(options.status,200);assert.equal(options.headers.get('Access-Control-Allow-Origin'),origin);assert.equal(options.headers.get('Vary'),'Origin');const post=await run(new Request('https://example.test/functions/v1/travel-assistant',{method:'POST',headers:{Origin:origin}}));assert.equal(post.status,401);assert.equal((await post.json()).error,'AUTH_REQUIRED')});
for(const origin of ['https://evil.test','https://localhost.evil.test','http://localhost','https://localhost:444','null'])test('Edge rejects unknown origin '+origin,async()=>{for(const method of ['OPTIONS','POST']){const response=await handler()(new Request('https://example.test',{method,headers:{Origin:origin}}));assert.equal(response.status,403);assert.equal(response.headers.get('Access-Control-Allow-Origin'),null);assert.equal((await response.json()).error,'ORIGIN_NOT_ALLOWED')}});
function friendly(error,native=false){const source=fs.readFileSync('assets/ai-assistant.js','utf8');return vm.runInNewContext(source.slice(source.indexOf('  function friendlyError('),source.indexOf('  function appendAiNote('))+';friendlyError(error)',{error,window:{TravelMateVoice:{getSnapshot:()=>({provider:native?'android-native':'web-speech'})}}})}
for(const [error,pattern] of [[{context:{status:403},message:'FunctionsHttpError'},/הרשאת החיבור/],[{travelMateCode:'ORIGIN_NOT_ALLOWED'},/הרשאת החיבור/],[{context:{status:404},message:'FunctionsHttpError'},/לא הופעל/],[{context:{status:401},message:'FunctionsHttpError'},/להתחבר לחשבון/],[{travelMateCode:'INVALID_JWT'},/להתחבר לחשבון/],[{travelMateCode:'AI_NOT_CONFIGURED'},/הוגדר/],[{travelMateCode:'AI_PROVIDER_ERROR:403:PERMISSION_DENIED'},/ספק/],[{travelMateCode:'AI_PROVIDER_ERROR:404:NOT_FOUND'},/ספק/],[{message:'AI_TIMEOUT'},/בזמן/],[{travelMateCode:'DAILY_LIMIT_REACHED'},/מגבלת/],[{travelMateCode:'USAGE_CHECK_FAILED'},/מכסת/]])test('AI error classification '+JSON.stringify(error),()=>assert.match(friendly(error),pattern));
test('fetch/CORS transport failure on Android never claims missing Edge Function',()=>{const text=friendly({name:'FunctionsFetchError',message:'Failed to send a request to the Edge Function'},true);assert.match(text,/הרשאת החיבור/);assert.doesNotMatch(text,/לא הופעל|לא נפרס/);assert.doesNotMatch(friendly({message:'FunctionsHttpError'}),/לא הופעל/)});

function invokeFixture(reply) {
 const source = fs.readFileSync('assets/ai-assistant.js','utf8');
 function take(from,to) {
  const start = source.indexOf(from), end = source.indexOf(to,start+from.length);
  assert.ok(start >= 0 && end > start, from);
  return source.slice(start,end);
 }
 const session = {user:{id:'A'}, access_token:'synthetic-session', expires_at:Math.floor(Date.now()/1000)+120};
 const generation = 4, state = {lifecycleGeneration:1};
 const service = {
  getSession: async()=>session, currentIdentityGeneration:()=>generation,
  currentSessionLease:()=>({actor:'A',lineage:'synthetic-lineage',generation,expiresAt:session.expires_at*1000})
 };
 const request = {service,cloudGeneration:generation,generation:state.lifecycleGeneration,
  userId:'A',storageKey:'synthetic-chat',route:''};
 const calls = [];
 const client = {functions:{invoke:async(name,input)=>{calls.push({name,input});return reply;}}};
 const context = {
  window:{},location:{search:''},URLSearchParams,tripContext:null,document:{documentElement:{lang:'he'}},
  setTimeout,clearTimeout,financialReplies:new WeakSet(),state,notesPageHidden:false,
  activeCloud:()=>service,currentAuthUserId:()=>session.user.id,storageKey:request.storageKey
 };
 const invoke = vm.runInNewContext([
  take('  function validMessage(', '  function persistMessages('),
  take('  function withoutBudget(', '  function ownerSummary('),
  take('  function assistantRequestContext(', '  function sameRecommendationInputs('),
  take('  function requestIsCurrent(', '  async function getSession('),
  take('  async function invokeAssistant(', '  function renderHistory('),
  'invokeAssistant'
 ].join('\n'),context);
 return {calls,run:()=>invoke(client,[{role:'user',content:'Synthetic question'}],null,session,request),
  retire:()=>state.lifecycleGeneration++};
}

for (const code of ['ORIGIN_NOT_ALLOWED','INVALID_JWT','AI_NOT_CONFIGURED','AI_PROVIDER_ERROR']) {
 test('shared invoke reads structured '+code+' for every Mate request path',async()=>{
  const error = {message:'FunctionsHttpError',context:new Response(JSON.stringify({error:code}),{status:code==='INVALID_JWT'?401:403})};
  const f = invokeFixture({error});
  const result = await f.run();
  assert.equal(result.error.travelMateCode,code);
  assert.deepEqual(f.calls.map(call=>call.name),['travel-assistant']);
 });
}

test('shared invoke refuses a retired synthetic request before calling the provider',async()=>{
 const f = invokeFixture({data:{}});
 f.retire();
 await assert.rejects(f.run(),{message:'AI_REQUEST_STALE'});
 assert.equal(f.calls.length,0);
});
test('explicit missing function code remains distinct from provider NOT_FOUND',()=>assert.match(friendly({travelMateCode:'FUNCTION_NOT_FOUND'}),/לא הופעל/));
