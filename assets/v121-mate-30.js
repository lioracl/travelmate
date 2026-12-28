/* Screen 30 presents a synthetic MATE demo or a proposal from the Smart Trip owner. */
(function(global){
  'use strict';
  if(!document.body || document.body.dataset.screenId!=='06' || global.TravelMateMate30)return;
  var active=null,proposal=null,sequence=0;
  // Installed before the lazy trip history owner. Only the exact MATE detail Back is intercepted.
  global.addEventListener('popstate',function(event){
    var session=proposal;
    if(!event.isTrusted || !session?.detailSourceKey || global.navigation?.currentEntry?.key!==session.detailSourceKey)return;
    event.stopImmediatePropagation();closeProposal(false);session.restoreFromDetail?.();
  },true);
  function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
  function icon(name){var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n;}
  function current(){
    if(!active)return false;
    var owner=global.TravelMateVault40;
    if(active.panel.hidden || !active.panel.isConnected || !owner?.same(active.identity,owner.context())){close(false);return false;}
    return true;
  }
  function say(text){if(active)active.status.textContent=text;}
  function unavailable(){say('הפעולה אינה זמינה בהדגמה. לא נשמר מקום ולא השתנתה התוכנית.');}
  function button(label,key,fn,cls,glyph,unsupported){
    var n=el('button',cls || 'm30-secondary',label);n.type='button';n.dataset.m30Command=key;
    if(glyph)n.prepend(icon(glyph));n.setAttribute('aria-describedby','m30-status');
    if(unsupported){n.setAttribute('aria-disabled','true');n.title='הפעולה אינה זמינה בהדגמה';}
    var session=active,token=session.token;
    n.addEventListener('click',function(){if(active===session && token===sequence && current())fn(n);},{signal:session.controller.signal});return n;
  }
  function close(restore,fromHistory){
    if(!active)return;var a=active;active=null;sequence+=1;a.controller.abort();a.observer.disconnect();
    a.releaseHeader?.();a.root.replaceChildren();a.root.remove();delete a.panel.dataset.m30;
    a.children.forEach(function(p){p[0].inert=p[1];});a.panel.dataset.waveScreen='14';
    if(!fromHistory)global.TravelMateHistory?.closeOverlay('mate30');
    if(restore!==false && !a.panel.hidden && a.trigger?.isConnected)a.trigger.focus();
  }
  function open(trigger){
    if(active)return false;
    var panel=document.querySelector('#travelmate-ai-panel'),owner=global.TravelMateVault40,c=owner?.context(),history=global.TravelMateHistory;
    if(!panel || panel.hidden || !c || !history || !global.TravelMateMate14?.isCurrent())return false;
    var root=el('section','m30');root.dir='rtl';root.setAttribute('aria-label','סקירת הצעת MATE — הדגמה');
    var status=el('p','m30-status');status.id='m30-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
    active={identity:c,panel:panel,root:root,status:status,trigger:trigger || document.activeElement,token:++sequence,confirmed:false,controller:new AbortController(),children:[]};
    Array.from(panel.children).forEach(function(n){if(!n.matches('[data-v121-dock]')){active.children.push([n,n.inert]);n.inert=true;}});
    var head=el('header','m30-header'),back=button('','back',function(){close(true);},'m30-round','chevron-right');back.setAttribute('aria-label','חזרה ל־MATE ללא שינוי');
    var tools=el('div','m30-trip-controls');
    head.append(back,el('strong','','MATE · אישור שינוי'),tools);
    var main=el('div','m30-main'),sphere=el('div','v121-mate-sphere m30-sphere');sphere.setAttribute('aria-hidden','true');
    var title=el('h1','','נוסיף לתוכנית שלך?');title.tabIndex=-1;
    main.append(sphere,title,el('p','m30-subtitle','אפשר לבדוק ולערוך לפני אישור'));
    var place=el('article','m30-place'),image=el('img');image.src=new URL('v121-media/temple.jpg',document.currentScript?.src || new URL('../../assets/v121-mate-30.js',location.href)).href;image.alt='מקדש סנסו־ג׳י — תמונת דוגמה';image.width=96;image.height=104;
    var copy=el('div','m30-place-copy');copy.append(el('strong','','מקדש סנסו־ג׳י'),el('small','','טוקיו · אטרקציה'));
    var tags=el('div','m30-tags');tags.append(el('span','','דוגמה בלבד'),button('פרטי מקום','details',unavailable,'m30-place-details',null,true));copy.append(tags);
    var heart=button('','favorite',unavailable,'m30-heart','heart',true);heart.setAttribute('aria-label','שמירת מקום אינה זמינה בהדגמה');place.append(image,copy,heart);main.append(place);
    var review=el('section','m30-review');review.append(el('h2','','פרטי השינוי המוצע'));
    var day=el('div','m30-row'),time=el('div','m30-row');day.append(el('span','','יום'),el('strong','','שלישי, 18 במרץ'));time.append(el('span','','שעה ומשך'),el('span','','10:00 · 1.5 שעות'));
    review.append(day,time,el('p','m30-callout','התוכנית עדיין לא השתנתה. נדרשת פעולה מפורשת שלך.'));
    review.append(button('אישור בהדגמה','confirm',function(n){
      if(active.confirmed)return;active.confirmed=true;n.setAttribute('aria-disabled','true');
      n.dataset.actionState='DEMO_CONFIRMED';n.replaceChildren(icon('check'),el('span','','אושר בהדגמה בלבד'));
      say('אישור סינתטי בלבד נקלט בתצוגה. לא נוספה פעילות והתוכנית לא השתנתה.');
    },'m30-primary','check'),button('חזרה ללא שינוי','cancel',function(){close(true);},'m30-secondary','xmark'));
    main.append(review,el('p','m30-note','אין כאן מנוע פעולות אמיתי; Undo יוצג במוצר רק כשנתמך.'));root.append(head,main,status);
    panel.append(root);panel.dataset.m30='open';panel.dataset.waveScreen='30';
    active.releaseHeader=global.TravelMateAppShell?.mountTripHeader?.(tools);
    // This new review owns its scroll surface; keep the legacy body lock outside it.
    root.addEventListener('touchmove',function(event){event.stopPropagation();},{passive:true,signal:active.controller.signal});
    var session=active;active.observer=new MutationObserver(function(){if(active===session)current();});active.observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
    history.pushOverlay('mate30',function(){close(false,true);});title.focus();return true;
  }
  async function selectRemoval(trigger,parent,openingCurrent){
    const store=global.TravelMateTripStore,cloud=global.TravelMateCloud,source=global.TravelMateNext25Source;
    const identity=source?.snapshot(),lease=cloud?.currentSessionLease?.(),route=location.href;
    if(!identity?.tripId || !identity.userId || identity.ownerId!==identity.userId ||
       lease?.actor!==identity.userId || !lease.lineage || !store?.mateRemoval)return false;
    const actor=identity.userId,id=identity.tripId, params=new URL(route).searchParams;
    if(params.has('invite') || params.getAll('id').length!==1 || params.get('id')!==id ||
       params.getAll('owner').length!==1 || params.get('owner')!==actor)return false;
    function current(){
      const next=source.snapshot(),live=cloud.currentSessionLease();
      return route===location.href && trigger.isConnected && parent.contains(trigger) && !parent.hidden &&
        parent.dataset.waveScreen==='14' && global.TravelMateCloud===cloud && global.TravelMateTripStore===store &&
        global.TravelMateNext25Source===source && next?.epoch===identity.epoch && next?.userId===actor &&
        next.ownerId===actor && next.tripId===id && live?.actor===actor && live.lineage===lease.lineage &&
        live.generation===lease.generation && lease.expiresAt>Date.now();
    }
    if(!current())return false;
    const editable=row=>row && !row.archived && !row.archivedAt && row.isActive!==false &&
      !row.deleted && !row.deletedAt && !row.deleted_at && !row.deletePending && !row.syncConflict;
    const trip=store.getRouteTrip(id,actor);
    const opening=()=>current() && (!openingCurrent || openingCurrent());
    if(!editable(trip) || !await cloud.refreshOwnedItineraryProjection(trip,opening,true) || !opening())return false;
    const baseline=store.getRouteTrip(id,actor);
    if(!editable(baseline) || baseline.cloudRevision!==trip.cloudRevision || baseline.syncStatus!=='synced' ||
       cloud.budgetProjectionState(id,actor,trip.cloudRevision)!=='available')return false;
    const label=row=>[row.date,row.time,row.title].join(' · ');
    const candidates=baseline.activities.filter(row=>store.mateRemovable(baseline,row?.id) &&
      baseline.activities.filter(other=>other && label(other)===label(row)).length===1);
    if(!candidates.length)return false;
    let task;
    const flow={state:()=>task?.state()||'select',reset:()=>task?.reset(),
      confirm:()=>task.confirm(),apply:()=>task.apply(),undo:()=>task.undo()};
    const scope={current,parent,flow,expiresAt:lease.expiresAt,record:{},draft:{activityId:''},
      finish:()=>{if(current())trigger.focus();},candidates,
      choose(row,valid){
        task=store.mateRemoval(baseline,row.id,()=>current() && valid());
      }};
    return openProposal(trigger,{reason:'הסרה מהתוכנית בלבד. אפשר לבטל מתוך חלון זה כל עוד התוכנית לא השתנתה.'},scope);
  }

  function openProposal(trigger, item, scope) {
    var history=global.TravelMateHistory, parent=scope.parent || trigger.closest('.v121-smart-page');
    if(proposal || !parent || !history || !scope.current())return false;
    var sourceKey=scope.parent && global.navigation?.currentEntry?.key;
    if(scope.parent && (!sourceKey || historyState()?.travelMateOverlay!=='ai'))return false;
    var detailKey=scope.parent && global.crypto.randomUUID(), expireTimer;
    function historyState(){return global.history.state;}
    var draft=scope.draft, record=scope.record, flow=scope.flow, removal=!!scope.candidates;
    var root=el('section','m30 m30-product');root.dir='rtl';root.role='dialog';
    root.setAttribute('aria-modal','true');
    root.setAttribute('aria-labelledby','m30-product-title');
    root.dataset.waveScreen='30';root.dataset.activityId=draft.activityId;
    var dock=parent.querySelector('[data-v121-dock]'),controller=new AbortController();
    var background=Array.from(parent.children).filter(function(child){return child!==dock;}).map(function(child){
      var old=child.inert;child.inert=true;return [child,old];
    });
    proposal={root:root,parent:parent,trigger:trigger,controller:controller,flow:flow,dock:dock,background:background};
    var session=proposal, status=el('p','m30-status');
    session.finish=scope.finish;
    status.setAttribute('role','status');
    function control(key,label,glyph,cls,fn){
      var n=el('button',cls || 'm30-secondary',label);n.type='button';n.dataset.m30Command=key;
      if(glyph)n.prepend(icon(glyph));
      n.addEventListener('click',async function(event){
        if(removal && (!event.isTrusted || n.hidden || busy))return;
        if(proposal!==session || session.returning)return;
        if(!scope.current()){closeProposal();return;}
        if(scope.authorize && ['confirm','apply','undo','retry-sync'].includes(key)){
          if(session.admitting)return;
          session.admitting=true;n.disabled=true;
          var allowed=await scope.authorize();
          session.admitting=false;n.disabled=false;
          if(proposal!==session || session.returning)return;
          if(!allowed || !scope.current()){closeProposal();return;}
        }
        fn(event);
      },{signal:controller.signal});
      return n;
    }
    var header=el('header','m30-header'),back=control('back','','chevron-right','m30-round',function(){closeProposal();});
    back.setAttribute('aria-label','חזרה להצעת התכנון');
    var tools=el('div','m30-trip-controls');header.append(back,el('strong','','MATE · אישור שינוי'),tools);
    var main=el('div','m30-main'),sphere=el('div','v121-mate-sphere m30-sphere');
    sphere.setAttribute('aria-hidden','true');
    var title=el('h1','',removal?'בחירת פעילות להסרה':'לעדכן את שעת הפעילות?');title.tabIndex=-1;title.id='m30-product-title';
    var place=el('article','m30-place'),copy=el('div','m30-place-copy');
    var details=[record.locationName,record.duration ? record.duration+' דקות' : ''].filter(Boolean).join(' · ');
    copy.append(el('h2','',record.title),el('small','',details));place.append(icon('calendar-days'),copy);
    main.append(sphere,title,el('p','m30-subtitle','הצעה לפי התוכנית הנוכחית'),place);
    var review=el('section','m30-review');
    review.append(el('h2','','פרטי השינוי המוצע'));
    (removal?[]:[['יום',record.date],['שעה מקורית',draft.oldTime],['שעה מוצעת',draft.newTime]]).forEach(function(pair,index){
      var row=el('div','m30-row'),value=el('bdi','',pair[1]);
      if(index===2)value.dataset.m30NewTime='';
      row.append(el('span','',pair[0]),value);review.append(row);
    });
    var message=el('p','m30-callout',item.reason);
    var confirm=control('confirm',removal?'אישור הסרה':'אישור השינוי','check','m30-primary',function(){
      step('confirm',apply,'האישור התקבל. התוכנית תתעדכן בלחיצה על החלה.');
    });
    var apply=control('apply',removal?'הסרת הפעילות':'החלת השינוי','check','m30-primary',function(){
      step('apply',undo,removal?'הפעילות הוסרה מקומית. הסנכרון טרם אומת.':'שעת הפעילות עודכנה בתוכנית המקומית.');
    });
    var undo=control('undo','ביטול השינוי האחרון','rotate-left','m30-secondary',function(){
      step('undo',cancel,removal?'הפעילות שוחזרה במקומה המקורי מקומית. הסנכרון טרם אומת.':'שעת הפעילות המקורית שוחזרה.');
    });
    var cancel=control('cancel','חזרה ללא שינוי','xmark','m30-secondary',function(){closeProposal();});
    var busy=false, syncTicket=0, syncRunning=false, lastLocal=null, syncState=null;
    var retry=control('retry-sync','ניסיון סנכרון חוזר','rotate-left','m30-secondary',function(){
      if(!busy && !syncRunning && lastLocal) observeSync(lastLocal,++syncTicket);
    });
    function hide(control,hidden){control.hidden=hidden;if(detailKey)control.style.display=hidden?'none':'';}
    hide(retry,true);
    function live(){return proposal===session && !session.returning && !controller.signal.aborted && root.isConnected && scope.current();}
    function localMessage(result){
      return (result.state==='undone'?'השעה המקורית שוחזרה':'שעת הפעילות עודכנה')+
        (result.remote==='CONFIRMED'?' וסונכרנה.':' בתוכנית המקומית. ממתין לסנכרון.');
    }
    function observeSync(result,ticket){
      if(!live() || !result.synchronize || result.remote==='CONFIRMED')return;
      syncRunning=true;syncState='SENDING';hide(retry,true);
      result.synchronize().then(function(remote){
        if(!live() || ticket!==syncTicket)return;
        syncState=remote;status.textContent=localMessage({...result,remote});
        hide(retry,remote==='CONFIRMED');
      },function(error){
        if(!live() || ticket!==syncTicket)return;
        var conflict=['TRIP_CONFLICT','STALE_VERSION','SUPERSEDED_OR_BLOCKED'].includes(error?.message);
        syncState=conflict?'CONFLICT':'UNKNOWN';
        status.textContent=conflict?'השינוי נשמר מקומית. התנגשות גרסאות מונעת אישור סנכרון.':
          'השינוי נשמר מקומית. תשובת הסנכרון לא אומתה; אפשר לנסות שוב.';
        hide(retry,conflict);
      }).finally(function(){if(ticket===syncTicket)syncRunning=false;});
    }
    function errorMessage(error){
      var code=error?.message;
      if(['STALE_VERSION','TRIP_CONFLICT','ATTEMPT_CONFLICT','SMART_TRIP_UNDO_CONFLICT',
          'SMART_TRIP_STALE_PREVIEW','SMART_PREDECESSOR_PENDING'].includes(code))
        return 'התוכנית השתנתה או שיש בה שמירה ממתינה. ההצעה נשמרת לבדיקה.';
      if(['SMART_LOCAL_UNCERTAIN','COMMIT_UNKNOWN','PROJECTION_READBACK_FAILED'].includes(code))
        return 'מצב השמירה המקומית טרם אומת. אפשר לנסות שוב בלי ליצור פעולה נוספת.';
      return 'השמירה לא אושרה. ההצעה נשמרת ואפשר לנסות שוב.';
    }
    function step(name,next,text){
      if(busy || !live())return;
      var ticket=++syncTicket, button=name==='apply'?apply:name==='undo'?undo:confirm;
      syncRunning=false;
      function canRestoreFocus(){
        return document.activeElement===button || document.activeElement===document.body;
      }
      function finish(result){
        if(!live())return;
        var restoreFocus=canRestoreFocus();
        hide(confirm,true);hide(apply,next!==apply);hide(undo,next!==undo);
        cancel.textContent=next===undo?'סיום וחזרה':'חזרה להצעה';
        status.textContent=result?.receipt?localMessage(result):text;
        if(restoreFocus)next.focus();
        if(result?.receipt){lastLocal=result;syncState=result.remote;observeSync(result,ticket);}
      }
      function fail(error){
        if(!live())return;
        if(removal){
          hide(confirm,true);hide(apply,true);hide(undo,true);
          status.textContent='מצב השמירה לא אומת. יש לחזור לתוכנית ולבדוק את הפעילות.';
          cancel.textContent='סיום וחזרה';cancel.focus();return;
        }
        status.textContent=errorMessage(error);
        if(lastLocal && ['PENDING','UNKNOWN','SENDING'].includes(syncState))hide(retry,false);
        if(button.isConnected && canRestoreFocus())button.focus();
      }
      function done(){
        busy=false;button.removeAttribute('aria-disabled');review.removeAttribute('aria-busy');
      }
      try {
        var result=flow[name]();
        if(result && typeof result.then==='function'){
          busy=true;button.setAttribute('aria-disabled','true');review.setAttribute('aria-busy','true');hide(retry,true);
          status.textContent=name==='undo'?'ממתין לשמירת הביטול…':'ממתין לקליטה מקומית…';
          Promise.resolve(result).then(finish,fail).finally(done);
        }else finish(result);
      } catch(error){fail(error);}
    }

    if(removal){
      place.remove();hide(confirm,true);
      const select=el('select','m30-secondary');
      select.setAttribute('aria-label','פעילות להסרה');
      select.append(new Option('בחירת פעילות…',''));
      const describe=row=>[row.date,row.time,row.title].join(' · ');
      scope.candidates.forEach((row,index)=>select.append(new Option(describe(row),String(index))));
      const inspect=control('inspect','בדיקת הפעילות שנבחרה','circle-info','m30-secondary',event=>{
        if(!event.isTrusted || busy || proposal!==session || session.returning || !scope.current())return;
        hide(confirm,true);
        const row=scope.candidates[select.selectedIndex-1];
        if(!row)return;
        try{
          scope.choose(row,()=>live());
          root.dataset.activityId=row.id;
          title.textContent='להסיר את הפעילות מהתוכנית?';
          inspect.remove();select.replaceWith(el('p','m30-row',describe(row)));
          hide(confirm,false);confirm.focus();
        }catch(_){status.textContent='התוכנית השתנתה. יש לפתוח מחדש.';}
      });
      inspect.disabled=true;
      select.addEventListener('change',event=>{if(event.isTrusted)inspect.disabled=select.selectedIndex<1;},{signal:controller.signal});
      review.append(select,inspect);
    }
    hide(apply,true);hide(undo,true);
    review.append(message,confirm,apply,undo,retry,cancel,status);main.append(review);root.append(header,main);
    if(dock)root.append(dock);
    parent.append(root);
    if(scope.parent)parent.dataset.m30='open';
    session.releaseHeader=global.TravelMateAppShell?.mountTripHeader?.(tools);
    if(detailKey){
      if(!global.TravelMateMateHandoff?.pushExistingProposalDetail(parent,detailKey)){closeProposal(false);return false;}
      session.detailSourceKey=sourceKey;
      var detailEntry=global.navigation.currentEntry?.key;
      function recoverReturn(){
        if(proposal!==session || !session.returning)return;
        var entry=global.navigation?.currentEntry?.key, state=historyState();
        var ownDetail=detailEntry && entry===detailEntry && state?.travelMateOverlay==='ai' &&
          state.travelMateMateProposalDetail===detailKey;
        if(ownDetail){
          // A silently ignored Back leaves our marker on this entry. Preserve every other field.
          var next={...state};delete next.travelMateMateProposalDetail;
          try{global.history.replaceState(next,'');}catch(error){/* Still unlock the conversation. */}
        }
        closeProposal(false);
        if(ownDetail || entry===sourceKey)session.restoreFromDetail();
      }
      session.restoreFromDetail=function(){if(scope.current() && trigger.isConnected)trigger.focus({preventScroll:true});};
      session.returnFromDetail=function(){
        if(session.returning)return true;
        if(historyState()?.travelMateMateProposalDetail!==detailKey)return false;
        // Back is asynchronous. Revoke this proposal before any queued approval or trip lock can resume.
        session.returning=true;
        session.flow.reset();
        root.inert=true;root.hidden=true;
        clearTimeout(expireTimer);
        expireTimer=setTimeout(recoverReturn,1500);
        try {global.history.back();}
        catch(error){recoverReturn();}
        return true;
      };

      expireTimer=setTimeout(function(){if(proposal===session)closeProposal();},Math.max(0,Math.min(scope.expiresAt-Date.now(),2147483647)));
      controller.signal.addEventListener('abort',function(){clearTimeout(expireTimer);},{once:true});
    }
    if(!detailKey)history.pushOverlay('mate30-product',function(){
      if(proposal!==session)return;
      closeProposal(false);
      if(session.trigger.isConnected && scope.current())session.trigger.focus();
    });
    root.addEventListener('keydown',function(event){
      if(event.defaultPrevented || event.target?.closest?.('[data-security-dialog],.trip-notification-panel'))return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeProposal();return;}
      if(event.key!=='Tab')return;
      var focusable=Array.from(root.querySelectorAll('button,a[href],select')).filter(function(n){return !n.disabled&&n.getClientRects().length;});
      var first=focusable[0],last=focusable[focusable.length-1];
      if(event.shiftKey&&(document.activeElement===first||document.activeElement===title)){
        event.preventDefault();last?.focus();
      }else if(!event.shiftKey&&document.activeElement===last){
        event.preventDefault();first?.focus();
      }
      event.stopPropagation();
    },{signal:controller.signal});
    title.focus();return true;
  }
  function closeProposal(restore) {
    if(!proposal)return;
    var session=proposal;
    if(restore!==false && session.returnFromDetail?.())return;
    proposal=null;
    var applied=session.flow.state()==='undoable';
    session.controller.abort();if(!session.returning)session.flow.reset();session.releaseHeader?.();
    if(session.dock)session.parent.append(session.dock);
    session.root.replaceChildren();session.root.remove();
    if(session.returnFromDetail || session.parent.id==='travelmate-ai-panel')delete session.parent.dataset.m30;
    session.background.forEach(function(entry){entry[0].inert=entry[1];});
    if(session.dock && session.parent.isConnected)global.dispatchEvent(new Event('travelmate:mate-dock-returned'));
    if(!session.returnFromDetail)global.TravelMateHistory?.closeOverlay('mate30-product');
    if(restore===false)return;
    if(applied)session.finish();
    else if(session.trigger.isConnected)session.trigger.focus();
  }


  ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','pagehide'].forEach(function(n){global.addEventListener(n,function(){close(false);closeProposal(false);});});
  global.addEventListener('travelmate:viewchange',function(){close(false);closeProposal(false);});
  global.TravelMateMate30=Object.freeze({selectRemoval,open:open,close:close,openProposal:openProposal,closeProposal:closeProposal,isOpen:function(){return !!active;}});
})(window);
