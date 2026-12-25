/* R1 integration adapter only: existing Home/History/assistant/data owners remain authoritative. */
(function(){
 'use strict';
 var home=document.body.classList.contains('home-page');
 function review(){var f=window.TravelMateOwnerReview;return f&&f.synthetic===true&&f.isolated===true&&f.purpose==='WAVE40_OWNER_REVIEW';}
 function status(text){var host=document.querySelector('[data-v121-home]'),n=(host||document.body).querySelector('[data-wave40-integration-status]');if(!n){n=document.createElement('p');n.dataset.wave40IntegrationStatus='';n.setAttribute('role','status');(host||document.body).append(n);}n.textContent=text;}
 if(home){
  document.addEventListener('click',function(e){var trigger=e.target.closest('.v121-home-header .v121-profile');if(!trigger||!window.TravelMateProfile40)return;
   // A signed-out profile click belongs to the existing Home/Auth23 handler.
   if(!window.TravelMateHomeOwner?.snapshot().user)return;
   e.preventDefault();e.stopImmediatePropagation();if(!window.TravelMateProfile40.open('17',trigger))status('הפרופיל עדיין נטען; לא נקרא ולא נשמר מידע אישי.');},true);
  return;
 }
 var panel=null,admitted=null,panelObserver=null,sleeping=false;
 var previewControls=new Map(),previewFeedback=null;
 function clearPreview(){
  previewControls.forEach(function(previous,button){
   if(previous===null)button.removeAttribute('aria-disabled');
   else button.setAttribute('aria-disabled',previous);
  });
  previewControls.clear();
  if(previewFeedback)previewFeedback.remove();
  previewFeedback=null;
 }
 function syncPreview(){
  if(!review()){if(previewControls.size || previewFeedback)clearPreview();return;}
  var firstPrompt=panel.querySelector('[data-ai-prompts] button');
  previewControls.forEach(function(previous,button){
   if(panel.contains(button))return;
   if(previous===null)button.removeAttribute('aria-disabled');
   else button.setAttribute('aria-disabled',previous);
   previewControls.delete(button);
  });
  panel.querySelectorAll('button').forEach(function(button){
   if(button===firstPrompt || button.classList.contains('v121-mate-keyboard') ||
      button.closest('[data-ai-close],[data-v121-dock],[data-m30-command],[data-m62-open],[data-m62-history]'))return;
   if(!previewControls.has(button))previewControls.set(button,button.getAttribute('aria-disabled'));
   button.setAttribute('aria-disabled','true');
  });
  if(!previewFeedback){
   previewFeedback=document.createElement('p');
   previewFeedback.dataset.wave40ReviewFeedback='';
   previewFeedback.setAttribute('role','status');
   previewFeedback.textContent='סקירה סינתטית בלבד. שירותי AI, הקלטה ושמירה אינם זמינים.';
   panel.append(previewFeedback);
  }
 }
 function context(){return window.TravelMateVault40?.context();}
 function releaseWatcher(){if(panelObserver)panelObserver.disconnect();panelObserver=null;clearPreview();panel=null;admitted=null;}
 function retire(){releaseWatcher();window.TravelMateMate30?.close(false);}
 function sync(){
  if(sleeping || !panel?.isConnected){retire();return;}
  syncPreview();
  if(panel.hidden){
   if(!review()){retire();return;}
   admitted=null;window.TravelMateMate30?.close(false);return;
  }
  if(!admitted)admitted=context();
  else if(!window.TravelMateVault40?.same(admitted,context()))retire();
 }
 function bind(){
  if(sleeping)return;
  var next=document.querySelector('#travelmate-ai-panel');
  if(!next || (next.hidden && !review())){retire();return;}
  if(next===panel && panelObserver)return;
  releaseWatcher();
  panel=next;
  panelObserver=new MutationObserver(sync);
  panelObserver.observe(panel,{childList:!!review(),subtree:!!review(),attributes:true,attributeFilter:['hidden','data-wave-screen']});
  sync();
 }
 window.TravelMateMate14=Object.freeze({isCurrent:function(){bind();sync();return !!panel&&!panel.hidden&&!!admitted&&window.TravelMateVault40?.same(admitted,context());}});
 window.addEventListener('travelmate:navo-ready',bind);bind();
 document.addEventListener('click',function(e){
  if(!review())return;
  var target=e.target.closest('#travelmate-ai-panel');if(!target||e.target.closest('[data-ai-close],[data-v121-dock],[data-m30-command],[data-m62-open],[data-m62-history]'))return;
  var b=e.target.closest('button');if(!b||b.classList.contains('v121-mate-keyboard'))return;
  e.preventDefault();e.stopImmediatePropagation();sync();
  if(b===target.querySelector('[data-ai-prompts] button')&&window.TravelMateMate14.isCurrent()){if(window.TravelMateMate30?.open(b))return;}
  bind();
  if(previewFeedback)previewFeedback.textContent='סקירה סינתטית בלבד. שירותי AI, הקלטה ושמירה אינם מופעלים; לא נשלחה בקשה ולא נשמר שינוי.';
 },true);
 document.addEventListener('submit',function(e){if(review()&&e.target.closest('#travelmate-ai-panel')){e.preventDefault();e.stopImmediatePropagation();}},true);
 document.addEventListener('keydown',function(e){if(review()&&e.key==='Enter'&&!e.shiftKey&&e.target.closest('#travelmate-ai-panel textarea')){e.preventDefault();e.stopImmediatePropagation();}},true);
 function retireContext(){
  var closing=review() && panel && !panel.hidden && panel.querySelector('[data-ai-close]');
  retire();
  if(closing)closing.click();
 }
 ['travelmate:account-context-changed','travelmate:canonical-trip-replaced'].forEach(function(name){window.addEventListener(name,retireContext);});
 // Close the preview before the assistant's pagehide handler releases its dock.
 window.addEventListener('pagehide',function(){if(review()){sleeping=true;retireContext();}},true);
 window.addEventListener('pagehide',function(){if(!sleeping){sleeping=true;retire();}});
 window.addEventListener('pageshow',function(e){if(e.persisted){sleeping=false;if(review())bind();}});
})();
