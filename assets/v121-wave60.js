/* Wave60 disposable presentation, not a data/router/service owner.
 * Existing Home/Trip identity and navigation owners admit and dismiss the view.
 * All content is synthetic. Service mutations are deliberately unavailable. */
(function (w) {
  'use strict';
  if (w.TravelMateWave60) return;
  var definitions = {}, active = null, sleeping = false, epoch = 0;
  var home = document.body.classList.contains('home-page');
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function icon(name) { var n = el('i', 'fa-solid fa-' + name); n.setAttribute('aria-hidden', 'true'); return n; }
  function navigation() { return home ? w.TravelMateHomeNavigation : w.TravelMateHistory; }
  function admissionFeedback() { var n=document.querySelector('[data-w60-admission]');if(!n){n=el('p','w60-admission');n.dataset.w60Admission='';n.setAttribute('role','status');document.body.append(n);}n.textContent='המסך אינו זמין עד אימות הקשר הטיול וסיום החלון הפעיל. לא הופעל שירות.'; }
  function dismiss(nav,name) { try { nav.closeOverlay(name); } catch (_) { admissionFeedback(); } }
  function context() {
    if (sleeping) return null;
    try {
      if (home) { var h = w.TravelMateHomeOwner?.snapshot(); return h?.ready === true && Number.isSafeInteger(h.generation) ? JSON.stringify([h.user?.id || '', h.generation, epoch]) : null; }
      var c = w.TravelMateNext25Source?.snapshot();
      if (!c?.userId || c.userId !== c.ownerId || !Number.isSafeInteger(c.epoch) || String(c.tripId) !== new URLSearchParams(location.search).get('id')) return null;
      var trip = w.TravelMateTripStore?.getTrip(c.tripId, c.ownerId);
      return trip && String(trip.id) === String(c.tripId) && String(trip.ownerId) === String(c.ownerId) ? JSON.stringify([c.userId,c.ownerId,c.tripId,c.epoch,epoch]) : null;
    } catch (_) { return null; }
  }
  function current() { if (!active) return false; if (!active.root.isConnected || navigation() !== active.navigation || context() !== active.identity) { close(false, false); return false; } return true; }
  function on(n, type, fn) {
    var admitted = active, stage = active.stageEpoch;
    var handler = function (e) { if (active === admitted && admitted.stageEpoch === stage && current()) fn(e); };
    n.addEventListener(type, handler); active.cleanup.push(function () { n.removeEventListener(type, handler); });
  }
  function say(text) { if (current()) active.status.textContent = text; }
  function unavailable(label) { say(label + ' — לא זמין בסקירה המקומית. לא נשלחה בקשה, לא התבקשה הרשאה ולא נשמר שינוי.'); }
  function button(key, label, fn, cls, blocked) {
    var b = el('button', cls || 'w60-button', label); b.type = 'button'; b.dataset.w60Action = key;
    b.dataset.actionState = blocked ? 'UNAVAILABLE' : 'PARTIAL';
    b.setAttribute('aria-describedby', 'w60-status');
    if (blocked) { b.setAttribute('aria-disabled', 'true'); b.title = label + ' — לא זמין בסקירה'; }
    on(b, 'click', function (e) { e.preventDefault(); e.stopPropagation(); b.focus({preventScroll:true}); if (blocked) unavailable(label); else fn(b); }); return b;
  }
  function targetAvailable(id) { return !!definitions[id] || (home && ['17','18'].includes(id) && typeof w.TravelMateProfile40?.open==='function') || (!home && ['06','07','08'].includes(id) && typeof active?.navigation.navigate==='function'); }
  function go(id) {
    id = String(id);
    if (!current()) return false;
    if (definitions[id]) return show(id);
    if (home && ['17','18'].includes(id) && typeof w.TravelMateProfile40?.open==='function') { var nav=active.navigation,opener=active.opener;close(false,true);try{var opened=w.TravelMateProfile40.open(id);if(opened===false){admissionFeedback();if(opener?.isConnected)opener.focus();}return opened;}catch(_){admissionFeedback();if(opener?.isConnected)opener.focus();return false;}finally{dismiss(nav,'wave60');} }
    if (!home && ['06','07','08'].includes(id) && targetAvailable(id)) { var routeNav=active.navigation;close(false);try{routeNav.navigate({'06':'overview','07':'plan','08':'places'}[id]);return true;}catch(_){admissionFeedback();return false;} }
    unavailable('מסך ' + id + ' אינו מחובר בהקשר הסקירה הזה'); return false;
  }
  function action(key, label, cls) {
    var a = (definitions[active.id].actions || []).find(function (x) { return x.key === key; });
    if (!a) throw new Error('Unknown approved action ' + key);
    active.used.add(key);
    var custom = definitions[active.id].handlers?.[key], available = !!custom || (a.target && targetAvailable(a.target));
    return button(key,label || a.label,function () { if (custom) custom(ui()); else go(a.target); },cls,!available);
  }
  function row(parent,key,title,sub,glyph,fn,blocked) {
    var b = button(key,'',fn,'w60-row',blocked), copy = el('span','w60-copy');
    b.setAttribute('aria-label',title); if (glyph) b.append(icon(glyph)); copy.append(el('strong','',title)); if (sub) copy.append(el('small','',sub)); b.append(copy,el('span','w60-chevron','‹')); parent.append(b); return b;
  }
  function actionRow(parent,key,title,sub,glyph) {
    var b = action(key,'','w60-row'), copy = el('span','w60-copy'); b.setAttribute('aria-label',title); b.append(icon(glyph || 'circle-info')); copy.append(el('strong','',title)); if(sub)copy.append(el('small','',sub)); b.append(copy,el('span','w60-chevron','‹')); parent.append(b); return b;
  }
  function card(parent,title) { var n = el('section','w60-card'); if(title)n.append(el('h2','',title)); parent.append(n); return n; }
  function note(parent,text,tone) { var n = el('p','w60-note '+(tone || ''),text); parent.append(n); return n; }
  function image(name,alt) { var n=el('img'); n.src=(home?'assets/':'../../assets/')+'v121-media/'+name+'.jpg'; n.alt=alt || ''; return n; }
  function hero(parent,title,sub,photo) { var n=el('div','w60-hero'); n.append(image(photo || 'temple')); var copy=el('div'); copy.append(el('small','',sub),el('h2','',title)); n.append(copy); parent.append(n); }
  function tabs(parent,items,key) {
    var nav=el('div','w60-tabs'); nav.setAttribute('role','group'); nav.setAttribute('aria-label','בחירת תצוגה');
    items.forEach(function(label,i){var b=button(active.id+'-'+key+'-'+i,label,function(){active.view[key]=i;render();},'w60-tab');b.setAttribute('aria-pressed',String((active.view[key]||0)===i));nav.append(b);}); parent.append(nav);
  }
  function ui() { return {el:el,icon:icon,card:card,row:row,actionRow:actionRow,action:action,button:button,note:note,image:image,hero:hero,tabs:tabs,say:say,unavailable:unavailable,go:go,view:active.view,main:active.main,render:render,on:on}; }
  function clearStage() { if (!active) return; active.stageEpoch++; active.cleanup.splice(0).forEach(function(fn){fn();}); active.root.querySelectorAll('input,textarea').forEach(function(n){n.value='';}); }
  function render() { try { renderStage();return !!active; } catch (_) { close(true);admissionFeedback();return false; } }
  function renderStage() {
    if(!current())return;
    var focusKey=active.root.dataset.waveScreen===active.id ? document.activeElement?.dataset.w60Action : null;
    clearStage(); var a=active,d=definitions[a.id]; a.used=new Set(); a.root.dataset.waveScreen=a.id; a.stage.replaceChildren();
    var head=el('header','w60-header '+(d.style==='compact'?'w60-compact':d.outside?'w60-outside':d.destinationHeader?'w60-destination':'w60-trip'));
    var bar=el('div','w60-bar'),backButton=button(a.id+'-back','',back,'w60-round');backButton.setAttribute('aria-label','חזרה');backButton.append(icon('chevron-right'));bar.append(backButton);
    if(d.style==='compact')bar.append(el('strong','',d.title));
    else bar.append(button(a.id+'-profile','ל',function(){go('17');},'w60-round',!targetAvailable('17')));
    var bell=button(a.id+'-bell','',function(){go('49');},'w60-round',!definitions['49']);bell.setAttribute('aria-label','התראות');bell.append(icon('bell'));bar.append(bell);head.append(bar);
    if(d.style!=='compact')head.append(el('small','',d.outside?'מחוץ לטיול · לא נבחר יעד פעיל':d.context||'טוקיו · טיול זוגי לדוגמה'));
    var h=el('h1',d.style==='compact'?'w60-sr':'',d.title);h.tabIndex=-1;head.append(h);
    head.append(el('p','',d.subtitle || 'פרטים וכלים בהקשר שלך'));a.stage.append(head);
    a.main=el('div','w60-main');a.stage.append(a.main);d.render(ui());
    var remaining=(d.actions||[]).filter(function(x){return !a.used.has(x.key);});
    if(remaining.length){var details=el('details','w60-extra');details.append(el('summary','','פעולות נוספות'));remaining.forEach(function(x){details.append(action(x.key));});a.main.append(details);}
    a.status=el('p','w60-status','סקירה סינתטית בלבד · ללא נתוני חשבון או שירותים חיצוניים');a.status.id='w60-status';a.status.setAttribute('role','status');a.status.setAttribute('aria-live','polite');a.status.setAttribute('aria-atomic','true');a.main.append(a.status);
    note(a.main,'TravelMate · Wave60 · דוגמת ממשק · ללא נתוני חשבון','w60-foot');
    // Stop local controls before bubble-phase legacy feature loaders.
    ['click','submit','input','change'].forEach(function(t){on(a.stage,t,function(e){e.stopPropagation();if(t==='submit')e.preventDefault();});});
    a.root.scrollTop=0;var focused=focusKey && Array.from(a.stage.querySelectorAll('[data-w60-action]')).find(function(n){return n.dataset.w60Action===focusKey;});(focused||h).focus({preventScroll:true});
  }
  function show(id,returning) {
    id=String(id);if(!current() || !definitions[id])return false;
    if(home && !definitions[id].outside && !['49','50','56'].includes(id)){unavailable('נדרש הקשר של טיול');return false;}
    if(!returning && active.id!==id)active.stack.push({id:active.id,key:document.activeElement?.dataset.w60Action});
    active.id=id;active.view={};return render();
  }
  function back() { if(!current())return;var p=active.stack.pop();if(p){if(show(p.id,true))active.root.querySelector('[data-w60-action="'+p.key+'"]')?.focus();}else close(true); }
  function close(restore,fromHistory) {
    if(!active)return;clearStage();var a=active;active=null;
    a.view={};a.stack=[];a.root.replaceChildren();a.root.remove();
    if(a.dock){a.dock.inert=a.dockInert;a.dockParent.insertBefore(a.dock,a.dockNext?.parentNode===a.dockParent?a.dockNext:null);delete a.dock.dataset.wave60Lease;}
    a.background.forEach(function(p){p[0].inert=p[1];});
    if(!fromHistory)dismiss(a.navigation,'wave60');
    if(restore!==false && a.opener?.isConnected)a.opener.focus({preventScroll:true});
  }
  function open(id,trigger) {
    id=String(id);if(active)return show(id);
    var nav=navigation(),identity=context();
    if(!definitions[id] || !identity || typeof nav?.pushOverlay!=='function' || typeof nav?.closeOverlay!=='function')return false;
    if(home && !definitions[id].outside && !['49','50','56'].includes(id))return false;
    // Retire the established account presenter before leasing its physical dock.
    var profileHandoff=false;
    try{profileHandoff=home && w.TravelMateProfile40?.isOpen?.();if(profileHandoff)w.TravelMateProfile40.close(false,true);}catch(_){admissionFeedback();return false;}
    if(context()!==identity){if(profileHandoff)dismiss(nav,'profile40');return false;}
    var dock=document.querySelector(home?'.v121-home-dock':'[data-v121-dock]');
    if(!dock || dock.dataset.wave60Lease || dock.dataset.mateLease==='true' || dock.closest('[role="dialog"]')){if(profileHandoff)dismiss(nav,'profile40');return false;}
    var root=el('section','w60'),stage=el('div','w60-stage');root.setAttribute('dir','rtl');root.setAttribute('lang','he');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','סקירת Wave60 — דוגמה מקומית');root.dataset.v121Synthetic='true';root.append(stage);
    active={id:id,identity:identity,navigation:nav,root:root,stage:stage,dock:dock,dockParent:dock.parentNode,dockNext:dock.nextSibling,dockInert:dock.inert,opener:trigger?.isConnected?trigger:document.activeElement,background:[],stack:[],view:{},stageEpoch:0,cleanup:[]};
    Array.from(document.body.children).forEach(function(n){if(n.tagName!=='SCRIPT'){active.background.push([n,n.inert]);n.inert=true;}});
    dock.dataset.wave60Lease='true';dock.inert=false;root.append(dock);document.body.append(root);
    var admitted=active;
    try{nav.pushOverlay('wave60',function(){if(active===admitted)close(true,true);});if(profileHandoff)dismiss(nav,'profile40');if(active!==admitted)return false;render();return active===admitted;}
    catch(_){if(active===admitted)close(true);if(profileHandoff)dismiss(nav,'profile40');admissionFeedback();return false;}
  }
  function entry(target) {
    var nearby=target?.closest?.('[data-home-action="nav:56"],[data-home-action="לגלות מקומות לידי"]');if(nearby&&definitions['56'])return {node:nearby,id:'56'};
    var routes=[['[data-screen41-open]','41'],['[data-view="transport"]','42'],['[data-view="group"]','43'],['[data-calendar-open]','44'],['[data-calendar-export-place]','45'],['[data-view="memories"]','46'],['[data-view="summary"]','47'],['[data-trip-replay]','48'],['[data-notifications-open],[data-overview-notifications]','49'],['[data-mobile-menu]','51'],['[data-view="destination-info"]','52'],['[data-place-directions]','53'],['[data-view="getaways"]','54'],['[data-free-time-open]','55'],['[data-nearby-open]','56'],['[data-about-open]','59'],['[data-pf40-command="privacy"]','40'],['[data-pf40-command="offline"]','50'],['[data-pf40-command="about"],[data-pf40-command="help"]','59'],['[data-pf40-command="notifications"],[data-home-action="notifications"]','49']];
    for(var i=0;i<routes.length;i++){var n=target?.closest?.(routes[i][0]);if(n && definitions[routes[i][1]])return {node:n,id:routes[i][1]};}return null;
  }
  document.addEventListener('click',function(e){
    if (w.TravelMateWave60PreviewEnabled !== true) return;
    if(active && e.target.closest?.('.w60-stage'))return;
    var next=entry(e.target);
    if(next){e.preventDefault();e.stopImmediatePropagation();if(!open(next.id,next.node))admissionFeedback();return;}
    if(active && e.target.closest?.('[data-v121-dock],.v121-home-dock'))close(false);
  },true);
  document.addEventListener('keydown',function(e){if(!current())return;
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back();}
    if(e.key==='Tab'){var ns=Array.from(active.root.querySelectorAll('button,input,select,textarea,summary,a[href]')).filter(function(n){if(n.disabled || n.tabIndex<0 || !n.getClientRects().length)return false;for(var p=n;p&&p!==active.root;p=p.parentNode){if(p.inert||p.hidden)return false;}return true;});var first=ns[0],last=ns[ns.length-1];if(!ns.includes(document.activeElement)){e.preventDefault();(e.shiftKey?last:first)?.focus();}else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}
  },true);
  ['travelmate:account-context-changed','travelmate:canonical-trip-replaced'].forEach(function(type){w.addEventListener(type,function(){epoch++;close(false);});});
  w.addEventListener('pagehide',function(){sleeping=true;epoch++;close(false);});w.addEventListener('pageshow',function(e){if(e.persisted)sleeping=false;});
  // Existing Home owner can rebuild/move its physical dock even with unchanged
  // identity. Retire before its bubble listeners; never leave the dock inert.
  ['travelmate:home-auth','travelmate:home-rendered','travelmate:assistant-shell-ready','travelmate:mate-dock-returned'].forEach(function(type){w.addEventListener(type,function(){if(home&&active)close(false);},true);});
  w.addEventListener('travelmate:viewchange',function(){if(active)close(false);});
  w.TravelMateWave60=Object.freeze({register:function(id,definition){if(definitions[id])throw Error('Duplicate Wave60 screen');definitions[id]=definition;},open:open,show:show,close:close,context:context,ids:function(){return Object.keys(definitions);}});
})(window);
