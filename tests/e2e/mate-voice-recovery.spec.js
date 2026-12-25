const {test,expect}=require('@playwright/test');
const {seedVoiceSdk}=require('./tm98-ci-legacy-sdk.cjs');
async function boot(page,theme='light'){
 await seedVoiceSdk(page,'voice-retest');
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.addInitScript(theme=>{
  localStorage.setItem('travelmate-theme',theme);if (!localStorage.getItem('travelmate-active-user')) localStorage.setItem('travelmate-active-user','voice-retest');
  window.qaVoice={listeners:{},calls:[],requests:[],pending:false};const qa=qaVoice;
  const plugin={addListener:async(name,f)=>{qa.listeners[name]=f;return{remove:async()=>delete qa.listeners[name]}},getCapabilities:async()=>({canSpeak:true,canRecognize:true,canStop:true,canPause:false,voices:[{voiceURI:'he-one',name:'Hebrew device 1',lang:'he-IL',localService:true},{voiceURI:'he-two',name:'Hebrew device 2',lang:'he-IL',localService:true}]}),startListening:async args=>{qa.session=args.sessionId;qa.calls.push({name:'mic',...args});qa.listeners.voiceEvent({type:'stt-start',sessionId:qa.session})},stopListening:async()=>{},cancel:async args=>qa.calls.push({name:'cancel',...args}),speak:async args=>{qa.calls.push({name:'speak',...args});qa.listeners.voiceEvent({type:'tts-start',sessionId:args.sessionId,value:'he-IL'});return{voiceURI:args.voiceURI,currentLanguage:'he-IL'}}};
  window.Capacitor={isNativePlatform:()=>true,getPlatform:()=> 'android',isPluginAvailable:n=>n==='TravelMateVoice',Plugins:{TravelMateVoice:plugin}};window.SpeechRecognition=undefined;window.SpeechSynthesisUtterance=undefined;Object.defineProperty(window,'speechSynthesis',{value:undefined});
 },theme);
 await page.goto('/trip/japan-2027/index.html');await page.locator('.ai-orb').click();await expect(page.locator('.ai-panel')).toBeVisible();
 await page.waitForFunction(()=>window.TravelMateVoice&&window.TravelMateNavo&&typeof TravelMateSettings.getVoicePreferences==='function');
 await expect.poll(()=>page.evaluate(()=>window.TravelMateCloud?.currentUserId())).toBe('voice-retest');
}
async function emit(page,type,value,session){await page.evaluate(({type,value,session})=>(qaVoice.listeners.voiceEvent||qaVoice.stale)({type,value,sessionId:session||qaVoice.session}),{type,value,session})}
async function count(page,n){await expect.poll(()=>page.evaluate(()=>qaVoice.requests.length)).toBe(n)}
for(const width of [360,390,430])for(const theme of ['light','dark'])test('native auto-send final once, keyboard layout '+width+' '+theme,async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.setViewportSize({width,height:844});await boot(page,theme);
 expect(await page.evaluate(()=>TravelMateSettings.getVoicePreferences().autoSend)).toBe(true);
 await page.locator('[data-ai-voice]').click();await expect(page.locator('[data-ai-status]')).toContainText('תישלח אוטומטית');
 await emit(page,'stt-result','מה כדאי לבדוק היום?');await count(page,0);await expect(page.locator('.ai-panel textarea')).toHaveValue('מה כדאי לבדוק היום?');
 await emit(page,'stt-end');await count(page,1);await emit(page,'stt-result','duplicate');await emit(page,'stt-end');await count(page,1);
 expect(await page.evaluate(()=>qaVoice.requests[0].body.messages.at(-1).content)).toBe('מה כדאי לבדוק היום?');await expect(page.locator('.ai-chat')).toContainText('תשובה מדומה מבוקרת');
 await page.setViewportSize({width,height:480});await page.locator('.ai-panel textarea').focus();await expect(page.locator('[data-ai-send]')).toBeInViewport();await expect(page.locator('[data-ai-voice]')).toBeInViewport();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);expect(errors).toEqual([]);
});
test('auto-send OFF persists across settings, reload and trip scope; manual edit and Send work',async({page})=>{
 await boot(page);await page.locator('[data-ai-close]').click();await page.evaluate(async()=>{await TravelMateFeatures.ensureAccount();TravelMateSettings.open()});const section=page.locator('[data-settings-voice]');await expect(section.locator('[data-voice-auto-send]')).toBeChecked();await section.locator('[data-voice-auto-send]').uncheck();await section.locator('[data-voice-style]').selectOption('friendly');await section.locator('[data-voice-choice]').selectOption('he-two');await page.locator('[data-security-close]').click();await page.evaluate(()=>TravelMateSettings.open());await expect(section.locator('[data-voice-auto-send]')).not.toBeChecked();await page.locator('[data-security-close]').click();
 await page.reload();await page.locator('.ai-orb').click();await page.waitForFunction(()=>window.TravelMateVoice&&window.TravelMateNavo&&typeof TravelMateSettings.getVoicePreferences==='function');expect(await page.evaluate(()=>TravelMateSettings.getVoicePreferences())).toMatchObject({autoSend:false,style:'friendly',voiceURI:'he-two'});
 await page.locator('[data-ai-voice]').click();await emit(page,'stt-result','טיוטה לעריכה');await emit(page,'stt-end');await count(page,0);await expect(page.locator('.ai-panel textarea')).toBeFocused();await page.locator('.ai-panel textarea').fill('נוסח שנערך');await page.locator('[data-ai-send]').click();await count(page,1);expect(await page.evaluate(()=>qaVoice.requests[0].body.messages.at(-1).content)).toBe('נוסח שנערך');
 await page.evaluate(()=>{history.replaceState(history.state,'','?id=other-trip');});expect(await page.evaluate(()=>TravelMateSettings.getVoicePreferences().autoSend)).toBe(false);
});
for(const code of ['not-allowed','no-speech','network','service-not-allowed','aborted'])test('native '+code+' never auto-sends even after result/end race',async({page})=>{await boot(page);await page.locator('[data-ai-voice]').click();await emit(page,'stt-result','לא לשלוח');await emit(page,'stt-error',code);await emit(page,'stt-end');await count(page,0);await expect(page.locator('.ai-panel textarea')).toBeEnabled()});
async function deliverAfterAccountSwitch(page) {
 const initial = await page.evaluate(() => {
  const qa = window.qaVoice, callback = qa.listeners.voiceEvent, sessionId = qa.session;
  const cloud = window.TravelMateCloud;
  const previousGeneration = cloud.currentIdentityGeneration();
  if (typeof callback !== 'function' || !sessionId) throw Error('NO_OLD_VOICE_SESSION');
  const canceled = () => qa.calls.some(call => call.name === 'cancel' && call.sessionId === sessionId);
  const phase = () => {
   let value;
   // getSnapshot may cancel on a scope change; subscribe only observes.
   const unsubscribe = TravelMateVoice.subscribe(snapshot => { value = snapshot.phase; });
   unsubscribe();
   return value;
  };
  const trigger = document.createElement('button');
  trigger.dataset.qaVoiceSwitch = '';
  trigger.textContent = 'Switch synthetic voice account';
  document.body.prepend(trigger);
  trigger.addEventListener('click', () => window.tm98VoiceAuth.switchToB(), {once:true});
  sessionStorage.setItem('tm98-voice-fence-requests', '0');
  function accountChanged(event) {
   if (event.detail?.userId !== 'B') return;
   window.removeEventListener('travelmate:account-context-changed', accountChanged);
   const panel = document.querySelector('.ai-panel');
   const draft = panel.querySelector('textarea');
   const chat = panel.querySelector('[data-ai-chat]');
   const before = {draft:draft.value, chat:chat.textContent};
   const canceledBeforeDelivery = canceled();
   callback({type:'stt-result', value:'מאוחר', sessionId});
   callback({type:'stt-end', sessionId});
   // The real trip shell reloads this document. Persist only synthetic proof
   // synchronously, before the old execution context is discarded.
   sessionStorage.setItem('tm98-voice-fence-receipt', JSON.stringify({
    actor:cloud.currentUserId(), storage:cloud.localStorageStatus().state,
    generationRetired:cloud.currentIdentityGeneration() !== previousGeneration,
    canceled:canceledBeforeDelivery, delivered:true,
    draftCleared:before.draft === '',
    draftUnchanged:draft.value === before.draft && !draft.value.includes('מאוחר'),
    chatUnchanged:chat.textContent === before.chat && !chat.textContent.includes('מאוחר'),
    phase:phase(), requests:qa.requests.length
   }));
  }
  window.addEventListener('travelmate:account-context-changed', accountChanged);
  return {
   actor:cloud.currentUserId(), canceled:canceled(), phase:phase(),
   draft:document.querySelector('.ai-panel textarea').value, requests:qa.requests.length
  };
 });
 expect(initial).toEqual({actor:'voice-retest', canceled:false, phase:'listening', draft:'ישן', requests:0});
 await page.locator('[data-qa-voice-switch]').dispatchEvent('click');
 await page.waitForFunction(() => !document.querySelector('[data-qa-voice-switch]') &&
  window.TravelMateCloud?.currentUserId() === 'B' &&
  window.TravelMateCloud.localStorageStatus().state === 'READY', null, {timeout:7000});
 expect(await page.evaluate(() => ({
  receipt:JSON.parse(sessionStorage.getItem('tm98-voice-fence-receipt') || 'null'),
  requestsAcrossReload:sessionStorage.getItem('tm98-voice-fence-requests'),
  requestsInNewDocument:window.qaVoice.requests.length
 }))).toEqual({
  receipt:{actor:'B', storage:'READY', generationRetired:true, canceled:true, delivered:true,
   draftCleared:true, draftUnchanged:true, chatUnchanged:true, phase:'idle', requests:0},
  requestsAcrossReload:'0', requestsInNewDocument:0
 });
 await page.locator('.ai-orb').click();
 await expect(page.locator('.ai-panel textarea')).toHaveValue('');
 await expect(page.locator('.ai-chat')).not.toContainText(/ישן|מאוחר/);
}
for(const action of ['cancel','close','viewchange','account','background'])test('native stale dictation after '+action+' cannot send',async({page})=>{await boot(page);await page.locator('[data-ai-voice]').click();await emit(page,'stt-result','ישן');if(action==='cancel')await page.locator('[data-voice-stop]').click();if(action==='close')await page.locator('[data-ai-close]').click();if(action==='viewchange')await page.evaluate(()=>dispatchEvent(new CustomEvent('travelmate:viewchange')));if(action==='account'){await deliverAfterAccountSwitch(page);return;}if(action==='background')await page.evaluate(()=>{qaVoice.stale=qaVoice.listeners.voiceEvent;qaVoice.listeners.voiceLifecycle();});await emit(page,'stt-result','מאוחר');await emit(page,'stt-end');await count(page,0)});
test('empty dictation and manual send during listening never cause duplicate request',async({page})=>{await boot(page);await page.locator('[data-ai-voice]').click();await emit(page,'stt-result','  ');await emit(page,'stt-end');await count(page,0);await page.locator('[data-ai-voice]').click();await emit(page,'stt-result','להקליד ולשלוח');await page.evaluate(()=>qaVoice.pending=true);await page.locator('[data-ai-send]').click();await count(page,1);await emit(page,'stt-end');await count(page,1);await expect(page.locator('[data-ai-send]')).toBeDisabled();await page.evaluate(()=>qaVoice.resolve({data:{answer:'done'},error:null}));await expect(page.locator('[data-ai-send]')).toBeEnabled()});
test('actual exposed device voices persist independently of all six style previews',async({page})=>{await boot(page);await page.locator('[data-ai-close]').click();await page.evaluate(async()=>{await TravelMateFeatures.ensureAccount();TravelMateSettings.open()});const section=page.locator('[data-settings-voice]');await expect(section.locator('[data-voice-choice] option')).toHaveCount(3);await section.locator('[data-voice-choice]').selectOption('he-two');for(const style of ['auto','calm','friendly','professional','energetic','clear']){await section.locator('[data-voice-style]').selectOption(style);await section.locator('[data-voice-preview]').click();expect(await page.evaluate(()=>qaVoice.calls.at(-1).voiceURI)).toBe('he-two');await section.locator('[data-voice-preview-stop]').click();}expect(await page.evaluate(()=>qaVoice.calls.filter(c=>c.name==='mic').length)).toBe(0);const presets=await page.evaluate(()=>qaVoice.calls.filter(c=>c.name==='speak'));expect(new Set(presets.map(x=>x.rate+':'+x.pitch)).size).toBe(6)});
