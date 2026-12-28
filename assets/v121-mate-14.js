(function () {
  'use strict';
  function savedNote(row, id) {
    if (!id) return null;
    return window.TravelMateTripStore?.mateNotesForTrip?.(row).find(note => note.id === id) || null;
  }

  function createArchiveAccess(scope, isCurrent, signal, clearOnLogout) {
    var cloud = window.TravelMateCloud, store = window.TravelMateTripStore;
    var initial, retired=false, observed, subscription;
    var opened=cloud?.currentSessionLease?.(), deadline=opened?.expiresAt, timer;
    function retire() {
      if (retired || signal.aborted) return;
      retired=true;
      clearTimeout(timer);
      clearOnLogout();
    }
    // The note list is already visible when a shorter expiry arrives, even
    // without a trip update. Revoke that exact view before any later refresh.
    function visible() {
      if (retired || signal.aborted) return false;
      var lease=cloud?.currentSessionLease?.();
      if (window.TravelMateCloud!==cloud || window.TravelMateTripStore!==store ||
          !opened?.lineage || lease?.lineage!==opened.lineage ||
          lease.generation!==opened.generation || lease.actor!==scope.userId ||
          !(deadline>Date.now()) || !(lease.expiresAt>Date.now())) {
        retire();
        return false;
      }
      return true;
    }
    function watch() {
      clearTimeout(timer);
      if (!visible()) return;
      deadline=Math.min(deadline,cloud.currentSessionLease()?.expiresAt||0);
      var remaining=deadline-Date.now();
      if (remaining<=0) return retire();
      timer=setTimeout(watch,Math.min(remaining,2147483647));
    }
    function read() {
      if (!visible() || !isCurrent()) return null;
      return savedTrip(scope);
    }
    function readSession(found) {
      try {
        var token = found?.access_token?.split('.')[1];
        var claims = token && JSON.parse(atob(token.replace(/-/g,'+').replace(/_/g,'/')));
        var expires = Math.min(Number(claims?.exp),Number(found?.expires_at || claims?.exp))*1000;
        return read() && found?.user?.id === scope.userId && claims?.sub === scope.userId &&
          typeof claims.session_id === 'string' && claims.session_id && expires > Date.now()
          ? { id:claims.session_id, expires:expires } : null;
      } catch (_) { return null; }
    }
    async function session() {
      try {
        if (!read() || retired || signal.aborted || cloud?.currentUserId?.() !== scope.userId) return null;
        return readSession(await cloud.getSession());
      } catch (_) { return null; }
    }
    function observe(event, found) {
      if(event==='SIGNED_OUT')return retire();
      observed=readSession(found);
      if(!observed || (initial && initial.id!==observed.id))return retire();
    }
    function currentGrant(grant) {
      return grant && !retired && !signal.aborted && grant.expires>Date.now() && Boolean(read());
    }
    var unsubscribe=cloud?.onSessionLeaseChange?.(watch);
    signal.addEventListener('abort',function(){
      retired=true;clearTimeout(timer);unsubscribe?.();subscription?.unsubscribe();
    },{once:true});
    // A peer partition change can invalidate the owner before the SDK notifies us.
    window.addEventListener('travelmate:financial-context-retired',retire,{signal:signal});
    window.addEventListener('focus',watch,{signal:signal});
    window.addEventListener('pageshow',watch,{signal:signal});
    document.addEventListener('visibilitychange',watch,{signal:signal});
    watch();
    var opening = Promise.resolve().then(async function(){
      initial=await session();
      if(!initial || !currentGrant(initial) || (observed && observed.id!==initial.id))return null;
      try {
        var watch=await cloud.onAuthChange(observe,observe);
        subscription=watch?.data?.subscription;
        if(!currentGrant(initial))subscription?.unsubscribe();
        return subscription?.unsubscribe && currentGrant(initial) ? initial : null;
      }catch(_){return null;}
    });
    async function admit() {
      var grant=await opening, latest=grant && await session();
      if(!latest || latest.id!==grant.id){retire();return null;}
      return currentGrant(grant) ? grant : null;
    }
    return {read:read, visible:visible, admit:admit, currentGrant:currentGrant, store:store};
  }

  function buildSavedHistory(trip, backLabel, onBack, onDocuments, isCurrent, signal, scope) {
    var root = document.createElement('section');
    root.className = 'm62-history';
    root.dataset.m62History = '';
    root.setAttribute('aria-label','MATE — היסטוריה והערות');
    root.dir = 'rtl';
    function add(tag,text,parent) {
      var node = document.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    }
    function control(label,fn) {
      var node = document.createElement('button');
      node.type = 'button';node.textContent = label;
      node.addEventListener('click',function(){if (isCurrent()) fn();},{signal:signal});
      return node;
    }
    var hero = add('header','',root);
    var decoration = add('i','',hero);
    decoration.className = 'm62-hero-mark fa-regular fa-bookmark';
    decoration.setAttribute('aria-hidden','true');
    var toolbar = add('div','',hero);
    toolbar.className = 'm62-toolbar';
    var back = control('',onBack);
    back.className = 'm62-back';
    back.setAttribute('aria-label',backLabel);
    var backGlyph = add('i','',back);
    backGlyph.className = 'fa-solid fa-chevron-right';
    backGlyph.setAttribute('aria-hidden','true');
    toolbar.append(back);
    var tools = add('div','',toolbar);
    tools.dataset.m62Tools = '';
    add('small','MATE · שיחות ותשובות שמורות',hero).className = 'm62-context';
    var heading = add('h1','MATE — היסטוריה והערות',hero);
    heading.tabIndex = -1;
    add('p','השיחות והתשובות שבחרת לשמור',hero);

    var list = add('section','',root);
    var listHeading = add('div','',list);
    listHeading.className = 'm62-list-heading';
    add('h2','ההיסטוריה עם MATE',listHeading);
    add('small','שיחות והערות בטיול',listHeading);
    var entries = add('div','',list);
    entries.className = 'm62-entries';
    var dateFormat = new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'numeric'});
    var renderedNotes, pendingDelete=null, busy=false;
    // Navigation and the account projection can settle after the next paint.
    // Retire only this archive immediately and ignore its pending renders.
    var signedOut=false;
    var feedback=add('p','',list);feedback.setAttribute('role','status');
    var copyStatus=add('p','',list);copyStatus.setAttribute('role','status');
    var access=createArchiveAccess(scope,isCurrent,signal,function(){
      signedOut=true;
      awaitingSync=pendingDelete=renderedNotes=null;
      var focus=entries.contains(document.activeElement);
      copyStatus.textContent='';
      entries.replaceChildren();
      feedback.textContent='לא ניתן לאמת את הגישה לתשובות. יש לפתוח אותן מחדש לאחר החיבור.';
      if(focus && heading.isConnected)heading.focus({preventScroll:true});
    });

    function focusEntry(node) {
      (node?.isConnected && node.getClientRects().length ? node : heading).focus({preventScroll:true});
    }
    function matching(id, note) {
      return JSON.stringify(savedNote(access.read(),id)) === JSON.stringify(note);
    }
    var copying=false;
    async function copyNote(button, id, note) {
      if (copying || !button.isConnected) return;
      copying=true;
      copyStatus.textContent='';
      function current(){return button.isConnected && matching(id,note);}
      try {
        if (!current() || !await access.admit() || !current()) return;
        if (!navigator.clipboard?.writeText) {
          copyStatus.textContent='לא ניתן להעתיק את התשובה.';
          return;
        }
        await navigator.clipboard.writeText(note.question+'\n\n'+note.answer);
        if (current()) copyStatus.textContent='התשובה הועתקה.';
      } catch (_) {
        if (current()) copyStatus.textContent='לא ניתן להעתיק את התשובה.';
      } finally { copying=false; }
    }
    var awaitingSync;
    // An ACK advances the trip revision. Re-read under the original owner's
    // lease before showing any saved answer from that revision.
    window.addEventListener('travelmate:trip-synced',async function(event) {
      var pending=awaitingSync, ack=event.detail;
      if (!pending || !ack || ack.id!==scope.tripId || ack.ownerId!==scope.ownerId ||
          ack.mutationId!==pending.mutationId) return;
      awaitingSync=null;
      function current() {
        if (!access.currentGrant(pending.grant)) return false;
        var row=access.read();
        return row?.cloudRevision===ack.revision && row.cloudUpdatedAt===ack.timestamp &&
          row.syncStatus==='synced' && !row.syncMutationId;
      }
      try {
        if (!current() || !await access.admit() || !current()) return;
        var baseline=access.read();
        if (!Array.isArray(baseline.aiNotes) &&
            !await window.TravelMateCloud.refreshOwnedItineraryProjection(baseline,current,true)) return;
        if (current() && await access.admit() && current()) refreshNotes(access.read());
      } catch (_) { /* Leave the projection private until the next authorized read. */ }
    },{signal:signal});
    async function removeNote(button, id, note) {
      if (busy || !button.isConnected || pendingDelete?.id!==id || !matching(id,note)) return;
      var request=pendingDelete, edited=false;
      busy=true;button.disabled=true;
      try {
        var granted=await access.admit(), live=access.read();
        if (!granted || !live || pendingDelete!==request || !button.isConnected || !matching(id,note)) return;
        var edit=access.store.captureEditScope(live);
        if (edit.options.userId!==scope.userId || edit.options.ownerId!==scope.ownerId) return;
        var lease=window.TravelMateCloud.currentSessionLease?.();
        if (!lease?.lineage || lease.actor!==scope.userId) return;
        var receipt=await access.store.updateTrip(scope.tripId,function(draft,current){
          if (!access.currentGrant(granted) || !edit.current(current))
            throw new Error('AUTH_CONTEXT_CHANGED');
          if (JSON.stringify(savedNote(current,id))!==JSON.stringify(note)) return false;
          draft.aiNotes=current.aiNotes.filter(row=>row?.id!==id);
          edited=true;
          return draft;
        },{...edit.options,archiveLineage:lease.lineage});
        if (edited && receipt?.syncMutationId && access.currentGrant(granted))
          awaitingSync={mutationId:receipt.syncMutationId,grant:granted};
        if (!await access.admit()) return;
        var latest=access.read();
        if (edited && edit.admitted(receipt) && Array.isArray(latest?.aiNotes) &&
            !latest.aiNotes.some(row => row?.id === id)) {
          pendingDelete=null;refreshNotes(latest);
          feedback.textContent='התשובה נמחקה מהטיול.';
        } else {
          pendingDelete=null;
          if(latest)refreshNotes(latest,true);
          feedback.textContent='המחיקה לא אושרה. הרשימה מציגה את המצב העדכני.';
        }
      } catch (_) {
        if (!await access.admit()) return;
        var recovered=access.read();
        pendingDelete=null;
        if(recovered)refreshNotes(recovered,true);
        feedback.textContent='לא התקבל אישור למחיקה. הרשימה נבדקה מחדש.';
      } finally {
        busy=false;
        if(button.isConnected)button.disabled=false;
      }
    }
    // A silent same-document partition change must retire mounted answers
    // even if no SDK callback, focus or redraw follows.
    var panelPaint;
    function checkPanelPaint(){
      panelPaint=null;
      if(signal.aborted || signedOut || !entries.isConnected ||
         entries.firstElementChild?.tagName!=='DETAILS' || !access.visible())return;
      panelPaint=window.requestAnimationFrame(checkPanelPaint);
    }
    signal.addEventListener('abort',function(){
      if(panelPaint!=null)window.cancelAnimationFrame(panelPaint);
    },{once:true});
    function refreshNotes(trip, force, focus) {
      if(signedOut || !access.visible())return;
      var notes = window.TravelMateTripStore?.mateNotesForTrip?.(trip, true) || [];
      var signature = Array.isArray(trip.aiNotes) ? JSON.stringify(notes) : 'unavailable';
      if (!force && signature === renderedNotes) return;
      renderedNotes = signature;
      var preserved=new Map(), focused=document.activeElement;
      entries.querySelectorAll('details[data-m62-note]').forEach(function(row){
        preserved.set(row.dataset.m62Note,row.open);
        if(!focus && row.contains(focused))focus={id:row.dataset.m62Note, action:focused.dataset.m62Action};
      });
      if(pendingDelete && JSON.stringify(savedNote(trip,pendingDelete.id))!==pendingDelete.signature)
        pendingDelete=null;
      copyStatus.textContent='';
      entries.replaceChildren();
      var target;
      notes.forEach(function(note) {
        var id=note.id || null;
        var item = add('details','',entries);
        if(id){item.dataset.m62Note=id;item.open=preserved.get(id)===true;}
        var summary = add('summary','',item);
        summary.dataset.m62Action='expand';
        var glyph = add('i','',summary);
        glyph.className = 'fa-regular fa-comment';
        glyph.setAttribute('aria-hidden','true');
        var copy = add('span','',summary);
        copy.className = 'm62-entry-copy';
        add('strong',note.question,copy);
        var createdAt = note.createdAt;
        var date = typeof createdAt === 'string' || typeof createdAt === 'number' ? new Date(createdAt) : null;
        var dateLabel = date && Number.isFinite(date.getTime()) ? dateFormat.format(date) : 'תאריך לא זמין';
        add('small',dateLabel,copy).className = 'm62-entry-meta';
        var arrow = add('i','',summary);
        arrow.className = 'fa-solid fa-chevron-left';
        arrow.setAttribute('aria-hidden','true');
        add('p',note.answer,item);
        if(id){
          var renderedCopy=JSON.parse(JSON.stringify(note));
          var tools=add('div','',item), copyButton=control('העתקת תשובה',()=>copyNote(copyButton,id,renderedCopy));
          copyButton.dataset.m62Action='copy';tools.append(copyButton);
          if(pendingDelete?.id===id){
            var confirm=control('אישור מחיקה',()=>removeNote(confirm,id,note));
            var cancel=control('ביטול',function(){
              if(busy)return;
              pendingDelete=null;
              var latest=access.read();if(latest)refreshNotes(latest,true,{id:id,action:'delete'});
            });
            confirm.dataset.m62Action='confirm-delete';cancel.dataset.m62Action='cancel-delete';
            tools.append(confirm,cancel);
          }else{
            var remove=control('מחיקת תשובה',function(){
              if(busy || !remove.isConnected || !matching(id,note)) return;
              pendingDelete={id:id,signature:JSON.stringify(note)};
              var latest=access.read();if(latest)refreshNotes(latest,true,{id:id,action:'confirm-delete'});
            });
            remove.dataset.m62Action='delete';tools.append(remove);
          }
        }
        if(id && focus?.id===id)target=[...item.querySelectorAll('[data-m62-action]')].find(n=>n.dataset.m62Action===focus.action) || summary;
      });
      if (!entries.querySelector('details')) add('p',signature==='unavailable'?'התשובות השמורות אינן זמינות כרגע.':'עדיין אין תשובות שמורות בטיול הזה.',entries).className = 'm62-empty';
      else if(panelPaint==null && typeof window.requestAnimationFrame==='function' &&
              typeof window.cancelAnimationFrame==='function')panelPaint=window.requestAnimationFrame(checkPanelPaint);
      if(focus)focusEntry(target);
    }
    refreshNotes(trip);
    // On first entry the account may be ready before the owner projection.
    // Never infer an empty history from an unverified synced snapshot.
    if (trip.aiNotes === undefined && trip.syncStatus==='synced' &&
        Number.isSafeInteger(trip.cloudRevision) && trip.cloudRevision>0 &&
        trip.ownerId===scope.userId && navigator.onLine!==false) {
      void (async function(){
        try {
          var grant=await access.admit();
          function current() {
            if (!access.currentGrant(grant) || signedOut) return false;
            var row=access.read();
            return row?.cloudRevision===trip.cloudRevision && row.cloudUpdatedAt===trip.cloudUpdatedAt &&
              row.syncStatus==='synced' && !row.syncMutationId && !row.syncConflict &&
              !row.deletedAt && !row.deletePending;
          }
          if (!current()) return;
          var baseline=access.read();
          if (baseline.aiNotes===undefined &&
              !await window.TravelMateCloud.refreshOwnedItineraryProjection(baseline,current,true)) return;
          if (!current() || !await access.admit() || !current()) return;
          var latest=access.read();
          if (Array.isArray(latest?.aiNotes)) refreshNotes(latest);
        } catch (_) { /* Keep the unavailable state when proof cannot be refreshed. */ }
      })();
    }
    var personal = add('section','',root);
    add('h2','הערות שכתבתי',personal);
    var personalCard = add('div','',personal);
    personalCard.className = 'm62-personal';
    add('p','עריכת הערות אישיות אינה זמינה בגרסה זו.',personalCard);
    var edit = add('button','ערוך הערה — לא זמין',personalCard);
    edit.type = 'button';
    edit.disabled = true;
    add('p','התשובות השמורות נפרדות ממסמכים המוגנים בכספת.',root).className = 'm62-scope-note';
    root.append(control('מסמכי הטיול',onDocuments));
    return {root:root,heading:heading,tools:tools,refreshNotes:refreshNotes};
  }

  function savedTrip(scope) {
    var owner = window.TravelMateVault40;
    if (!owner?.same(scope,owner.context())) return null;
    var trip = window.TravelMateTripStore?.getTrip(scope.tripId,scope.ownerId);
    return trip && !trip.deleted && !trip.deletedAt && !trip.deleted_at && !trip.deletePending &&
      String(trip.id)===scope.tripId && String(trip.ownerId)===scope.userId ? trip : null;
  }

  if (document.body.dataset.screenId === '06') {
    window.TravelMateSavedHistory = Object.freeze({
      mountFromDocuments:function(host,scope,onBack) {
        var trip = savedTrip(scope);
        if (!trip) return null;
        var events = new AbortController();
        var view = buildSavedHistory(trip,'חזרה למסמכי הטיול',onBack,onBack,function(){
          return view.root.isConnected && window.TravelMateVault40.same(scope,window.TravelMateVault40.context());
        },events.signal,scope);
        host.append(view.root);
        var releaseHeader = window.TravelMateAppShell?.mountTripHeader?.(view.tools);
        view.heading.focus();
        var revision = Number.isSafeInteger(trip.cloudRevision) ? trip.cloudRevision : null;
        function dispose(){
          events.abort();
          releaseHeader?.();
          view.root.replaceChildren();
          view.root.remove();
        }
        dispose.refresh = function(){
          if (!view.root.isConnected || events.signal.aborted) return false;
          var latest = savedTrip(scope);
          if (!latest) return false;
          var nextRevision = Number.isSafeInteger(latest.cloudRevision) ? latest.cloudRevision : null;
          if (revision !== null && (nextRevision === null || nextRevision < revision)) return true;
          revision = nextRevision;
          view.refreshNotes(latest);
          return true;
        };
        return dispose;
      }
    });
  }

  function decorate() {
    var panel=document.querySelector('#travelmate-ai-panel');
    if(!panel||panel.dataset.v121MateReady)return;
    panel.dataset.v121MateReady='true';panel.dataset.waveScreen='14';panel.classList.add('v121-mate');
    var header = panel.querySelector('.ai-panel-header');
    var back = header?.querySelector('[data-ai-close]');
    if (back) {
      header.prepend(back);
      var backGlyph = back.querySelector('i');
      if (backGlyph) {
        backGlyph.classList.remove('fa-xmark');
        backGlyph.classList.add('fa-chevron-right');
      }
    }

    var intro=document.createElement('section');intro.className='v121-mate-intro';
    var title=document.createElement('h1');title.textContent='MATE';
    var note=document.createElement('p');note.textContent='לתכנן, לגלות וליהנות מהדרך';
    var sphere=document.createElement('div');sphere.className='v121-mate-sphere';sphere.setAttribute('aria-hidden','true');
    var help=document.createElement('h2');help.className='v121-mate-help-heading';help.textContent='במה אפשר לעזור?';
    // Approved visual waveform is decorative: it never reports microphone activity.
    var waveform=document.createElement('div');waveform.className='v121-mate-waveform';waveform.setAttribute('aria-hidden','true');
    Array.from({length:24},function(_,index){var bar=document.createElement('span');bar.style.animationDelay=String(-53*index)+'ms';waveform.append(bar);});
    intro.append(title,note,sphere,help,waveform);
    // Keep the canonical chat/composer handlers; only their containers change.
    var chat=panel.querySelector('[data-ai-chat]'),prompts=panel.querySelector('[data-ai-prompts]');
    var content=document.createElement('div');content.className='v121-mate-content';
    panel.insertBefore(content,chat);content.append(intro);if(prompts)content.append(prompts);content.append(chat);
    var sendIcon=panel.querySelector('[data-ai-send] i');
    if(sendIcon){sendIcon.classList.remove('fa-arrow-up');sendIcon.classList.add('fa-paper-plane');sendIcon.setAttribute('aria-hidden','true');}
    var form=panel.querySelector('[data-ai-form]'),input=panel.querySelector('textarea');
    if(form&&input){
      form.parentNode.classList.add('v121-mate-composer-wrap');
      var actions=document.createElement('div');actions.className='v121-mate-voice-actions';
      var controls=panel.querySelector('[data-ai-voice-controls]'),mic=panel.querySelector('[data-ai-voice]');
      if(controls){
        controls.hidden=false;var stop=controls.querySelector('[data-voice-stop]');
        var snapshot=window.TravelMateVoice?.getSnapshot(),phase=snapshot?.phase;
        if(stop){stop.disabled=!['listening','speaking','paused'].includes(phase);stop.setAttribute('aria-label',stop.textContent);}
        var pause=controls.querySelector('[data-voice-pause]'),resume=controls.querySelector('[data-voice-resume]');
        if(pause)pause.hidden=phase!=='speaking'||!snapshot?.canPause;
        if(resume)resume.hidden=phase!=='paused'||!snapshot?.canPause;
        actions.append(controls);
      }
      if(mic)actions.append(mic);
      var keyboard=document.createElement('button');keyboard.type='button';keyboard.className='v121-mate-keyboard';keyboard.setAttribute('aria-label','מעבר להקלדה');keyboard.title='מעבר להקלדה';
      var glyph=document.createElement('i');glyph.className='fa-regular fa-keyboard';glyph.setAttribute('aria-hidden','true');keyboard.append(glyph);
      keyboard.addEventListener('click',function(){if(!panel.hidden&&panel.isConnected&&!input.disabled)input.focus();});
      actions.append(keyboard);form.append(actions);
    }

    function addHistoryEntry() {
      if (document.body.dataset.screenId !== '06') return;
      var actions = panel.querySelector('.ai-panel-actions');
      if (!actions) return;
      var launch = document.createElement('button');
      launch.type = 'button';
      launch.className = 'ai-icon-button';
      launch.dataset.m62Open = '';
      launch.setAttribute('aria-label','היסטוריה והערות');
      launch.title = 'היסטוריה והערות';
      var icon = document.createElement('i');
      icon.className = 'fa-solid fa-bookmark';
      icon.setAttribute('aria-hidden','true');
      launch.append(icon);
      actions.prepend(launch);
      var active = null;
      function close(restore, fromHistory) {
        if (!active) return;
        var old = active;
        active = null;
        old.events.abort();
        old.releaseHeader?.();
        old.root.replaceChildren();
        old.root.remove();
        old.children.forEach(entry=>{entry.node.hidden=entry.hidden;entry.node.inert=entry.inert;});
        panel.dataset.waveScreen = '14';
        if (!fromHistory) old.history.closeOverlay('mate62');
        if (restore && !panel.hidden && launch.isConnected) launch.focus();
      }
      launch.addEventListener('click',function(event) {
        event.stopPropagation();
        if (active || panel.hidden || panel.dataset.waveScreen !== '14') return;
        var owner=window.TravelMateVault40, history=window.TravelMateHistory, scope=owner?.context();
        var trip=savedTrip(scope);
        if (!history || !trip) return;
        var children=Array.from(panel.children).filter(node=>!node.matches('[data-v121-dock]')).map(
          node=>({node,hidden:node.hidden,inert:node.inert}));
        var session={owner,scope,history,children,events:new AbortController()};
        var view=buildSavedHistory(trip,'חזרה לשיחת MATE',function(){close(true);},function(){
          // Close the canonical assistant before handing the dock to Documents.
          close(false);
          var dock = panel.querySelector('[data-v121-dock]');
          var showDocuments = function () {
            if (owner.same(scope,owner.context()) && panel.hidden) owner.open(dock?.querySelector('.ai-orb'),'16');
          };
          panel.querySelector('[data-ai-close]')?.click();
          // The existing dock observer releases the dock before the next microtask.
          queueMicrotask(showDocuments);
        },function(){
          if (active===session && owner.same(scope,owner.context())) return true;
          close(false);
          return false;
        },session.events.signal,scope);
        session.root=view.root;session.refresh=function(){var latest=savedTrip(scope);if(!latest)return false;view.refreshNotes(latest);return true;};
        active=session;
        children.forEach(entry=>{entry.node.hidden=true;entry.node.inert=true;});
        panel.dataset.waveScreen='62';
        panel.insertBefore(view.root,panel.querySelector('[data-v121-dock]'));
        session.releaseHeader = window.TravelMateAppShell?.mountTripHeader?.(view.tools);
        history.pushOverlay('mate62',function(){close(true,true);});
        view.heading.focus();
      });
      document.addEventListener('keydown',function(event){
        if (!active || event.key!=='Escape' || event.target?.closest?.('[data-security-dialog],.trip-notification-panel')) return;
        event.preventDefault();event.stopImmediatePropagation();close(true);
      },true);
      ['travelmate:trip-synced','travelmate:local-trips-updated'].forEach(function(name) {
        window.addEventListener(name,function(){
          if (active && !active.refresh()) close(false);
        });
      });
      var historyVisibility=new MutationObserver(function(){if(panel.hidden)close(false);});
      historyVisibility.observe(panel,{attributes:true,attributeFilter:['hidden']});
      ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:viewchange','pagehide'].forEach(
        name=>window.addEventListener(name,function(){close(false);}));
    }
    addHistoryEntry();
    var lease=null,sleeping=false;
    var headerSlot = null, releaseTripControls = null, tripControlsRetired = false;
    if (document.body.dataset.screenId === '06' && header && window.TravelMateAppShell?.mountTripHeader) {
      headerSlot = document.createElement('div');
      headerSlot.dataset.m14TripControls = '';
      header.append(headerSlot);
    }
    function syncTripControls() {
      var visible = headerSlot && !sleeping && !tripControlsRetired && !panel.hidden && panel.dataset.waveScreen === '14';
      if (visible && !releaseTripControls) releaseTripControls = window.TravelMateAppShell.mountTripHeader(headerSlot);
      else if (!visible && releaseTripControls) {
        releaseTripControls();
        releaseTripControls = null;
      }
    }
    ['travelmate:account-context-changed','travelmate:canonical-trip-replaced'].forEach(function(name) {
      window.addEventListener(name,function() {
        tripControlsRetired = !panel.hidden;
        syncTripControls();
      });
    });
    function syncDock(){
      if (panel.hidden) tripControlsRetired = false;
      syncTripControls();
      panel.dataset.v121Motion=!sleeping&&!panel.hidden&&!document.hidden?'running':'paused';
      if(!panel.hidden&&!lease){
        var dock=document.querySelector('[data-v121-dock]')||document.querySelector('[data-v121-home] .v121-home-dock');
        if(dock&&dock.dataset.profileLease!=='true'){lease={dock:dock,parent:dock.parentNode,next:dock.nextSibling};dock.dataset.mateLease='true';
          // Home keeps its own dock and navigation handlers. Close the overlay
          // through its existing control before a Home dock action navigates.
          if(dock.getAttribute('data-v121-dock')===null){
            lease.beforeNavigate=function(event){if(!panel.hidden&&event.target.closest('button'))panel.querySelector('[data-ai-close]')?.click();};
            dock.addEventListener('click',lease.beforeNavigate,true);
          }
          if(!window.TravelMateHistory){dock.querySelectorAll('[aria-current]').forEach(n=>n.removeAttribute('aria-current'));dock.querySelector('.ai-orb')?.setAttribute('aria-current','page');}panel.append(dock);}
      }else if(panel.hidden&&lease){
        var old=lease;if(old.beforeNavigate)old.dock.removeEventListener('click',old.beforeNavigate,true);var parent=old.parent&&old.parent.isConnected?old.parent:document.querySelector('[data-v121-home]')||document.body;
        parent.insertBefore(old.dock,old.next?.isConnected&&old.next.parentNode===parent?old.next:null);old.dock.dataset.mateLease='false';lease=null;
        window.dispatchEvent(new Event('travelmate:mate-dock-returned'));
      }
    }
    var observer=new MutationObserver(syncDock);
    function observe(){observer.observe(panel,{attributes:true,attributeFilter:['hidden','class','data-wave-screen']});}
    observe();
    document.addEventListener('visibilitychange',syncDock);
    window.addEventListener('pagehide',function(){sleeping=true;observer.disconnect();syncDock();});
    window.addEventListener('pageshow',function(){sleeping=false;observe();syncDock();});syncDock();
    var target=panel.querySelector('.ai-panel-title strong');if(target)target.textContent='MATE · העוזר של הטיול';
  }
  window.addEventListener('travelmate:navo-ready',decorate);decorate();
})();
