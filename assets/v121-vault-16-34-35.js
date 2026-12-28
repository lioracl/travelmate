/* document-vault.js owns category, encryption and storage. History owns
 * navigation; Next25Source and the private session broker own admission. */
(function (global) {
  'use strict';
  if (!document.body || document.body.dataset.screenId !== '06' || global.TravelMateVault40) return;
  var documents=document.getElementById('documents');
  if (!documents) return;
  // Set before the canonical initializer can subscribe to auth or clean storage.
  documents.dataset.v121Synthetic='true';
  var active=null, retired=false, accountRetired=false, generation=0, redirecting=false;
  var pending=document.body.dataset.tripView==='documents';
  var initialDocuments=location.search;
  function reviewEnabled(){
    var review=global.TravelMateOwnerReview;
    return review?.synthetic===true && review.isolated===true && review.purpose==='WAVE40_OWNER_REVIEW';
  }
  if(pending){document.body.dataset.tripView='overview';document.body.dataset.tripPrimaryView='overview';}
  function el(tag, cls, text) {var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n;}
  function icon(name) {var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n;}
  function context() {
    if(retired)return null;
    try {
      var c=global.TravelMateNext25Source && global.TravelMateNext25Source.snapshot(), store=global.TravelMateTripStore;
      const route=new URLSearchParams(location.search);
      if(!c || !store || !c.userId || typeof c.userId!=='string' || c.epoch==null || c.ownerId!==c.userId ||
        !['number','string'].includes(typeof c.tripId) || !String(c.tripId).trim() ||
        String(c.tripId)!==String(c.tripId).trim() || route.getAll('id').length!==1 || String(c.tripId)!==route.get('id') ||
        (route.has('owner') && (route.getAll('owner').length!==1 || route.get('owner')!==c.userId)))return null;
      var trip=store.getTrip(c.tripId,c.ownerId);
      if(!trip || !['number','string'].includes(typeof trip.id) || String(trip.id)!==String(c.tripId) ||
         trip.ownerId!==c.ownerId || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending)return null;
      return {ownerId:String(c.ownerId),userId:String(c.userId),tripId:String(c.tripId),epoch:c.epoch,generation:generation};
    } catch(error) {return null;}
  }
  function same(a,b) {return !!a && !!b && ['ownerId','userId','tripId','epoch','generation'].every(function(k){return a[k]===b[k];});}
  function current() {if(!active)return false;if(!same(active.identity,context())){close(false);return false;}return true;}
  function announce(text) {if(active)active.status.textContent=text;}
  function admissionFeedback() {
    var status=document.querySelector('[data-v40-admission]');
    if(!status){status=el('p','v40-admission');status.dataset.v40Admission='';status.setAttribute('role','status');status.setAttribute('aria-live','polite');document.body.append(status);}
    status.textContent='הכספת אינה זמינה עד השלמת טעינת הטיול וההרשאות. לא נקרא ולא נשמר מסמך.';
    return false;
  }
  function unsupported(text) {announce(text || 'הפעולה אינה זמינה בהדגמה. לא נפתח מסמך ולא נשמר שינוי.');}
  function button(label, key, fn, cls, glyph, unavailable) {
    var n=el('button',cls || 'v40-secondary',label);n.type='button';n.dataset.v40Command=key;
    if(glyph)n.prepend(icon(glyph));n.setAttribute('aria-describedby','v40-status');
    if(unavailable){n.setAttribute('aria-disabled','true');n.title=unavailable;}
    var session=active;
    n.addEventListener('click',function(){if(active===session && current())fn(n);},{signal:session.screenController.signal});return n;
  }
  function field(tag,name,label,type) {
    var box=el('label','v40-field',label),input=el(tag);input.name=name;input.dataset.v40Field=name;
    if(type)input.type=type;box.append(input);return {box:box,input:input};
  }
  function back() {
    if (!current()) return;
    if (active.closeSavedHistory) {
      if(active.savedHistoryUsesEntry) global.history.back();
      else restoreDocuments(active,true);
    }
    else if (active.screen==='16') close(true);
    else if(active.product){
      if(active.screen==='69'){show('35');return;}
      var key=active.screen==='34'?'add':active.indexEntry||'access-status';
      show('16');active.stage.querySelector('[data-v40-command="'+key+'"]')?.focus();
    }
    else if (active.screen==='34' && active.uploadFromSearch) {
      active.uploadFromSearch=false; show('69');
      active.stage.querySelector('[data-v40-command=search-upload]')?.focus();
    }
    else if(active.screen==='35' && active.unlockFromUpload){
      active.unlockFromUpload=false;show('34');
      active.stage.querySelector('[data-v40-command=file]')?.focus();
    }
    else if(active.screen==='34' && active.uploadFromLibrary){
      active.uploadFromLibrary=false;show('16');
      active.stage.querySelector('[data-v40-command=add]')?.focus();
    }
    else if (active.screen==='69') { show('16'); active.stage.querySelector('[data-v40-command=search]')?.focus(); }
    else show('16',true);
  }
  function header(id,title,subtitle) {
    var h=el('header','v40-header'),bar=el('div','v40-bar');
    var bell=button('','notifications',function(){announce('התראות אינן זמינות במסך המסמכים.');},'v40-round','bell',active.product?'התראות אינן זמינות כאן':null);bell.setAttribute('aria-label','התראות');
    var profile=active.product ? el('span','v40-round v40-profile') : button('ל','profile',function(){unsupported('פרופיל החשבון אינו זמין מתוך הדגמת הכספת.');},'v40-round v40-profile');
    if(active.product){profile.append(icon('circle-user'));profile.setAttribute('aria-hidden','true');}else profile.setAttribute('aria-label','פרופיל הדגמה');
    var returnButton=button('','back',back,'v40-round v40-back',id==='35'?'chevron-left':'chevron-right');returnButton.setAttribute('aria-label',id==='16'?'חזרה לטיול':id==='34'&&active.uploadFromSearch?'חזרה לחיפוש מסמכים':id==='35'&&active.unlockFromUpload?'חזרה להוספת מסמך':'חזרה למסמכים');
    var tripControls = active.product && id==='16' && global.TravelMateAppShell?.mountTripHeader;
    if (tripControls) {
      var slot = el('div','v40-trip-controls');
      slot.dataset.v40TripControls = '';
      bar.append(slot,returnButton);
    } else bar.append(bell,profile,returnButton);
    var titleNode=el('h1','',title);titleNode.tabIndex=-1;
    h.append(bar,el('small','',active.product?'הטיול הנוכחי':'טוקיו · טיול זוגי לדוגמה'),titleNode,el('p','',subtitle));active.stage.append(h);
    if (tripControls) mountLibraryHeader(active,slot);
  }
  function mountLibraryHeader(session,slot) {
    var dialogSelector = '[data-security-dialog],.trip-notification-panel';
    var release = global.TravelMateAppShell.mountTripHeader(slot);
    var permits = session.background.filter(function(entry){return entry[0].matches(dialogSelector);});
    permits.forEach(function(entry){entry[0].inert=entry[1];});
    var rootInert = session.root.inert;
    function syncDialog() {
      if (active!==session) return;
      var previous = session.headerDialog;
      var dialog = Array.from(document.body.children).find(function(node){
        return node.matches(dialogSelector) && !node.hidden && !node.inert;
      });
      session.headerDialog = dialog || null;
      session.root.inert = rootInert || Boolean(dialog);
      // The notification owner may have tried to restore focus while the library was inert.
      if (previous && !dialog && !session.root.contains(document.activeElement)) {
        var opener = previous.matches('.trip-notification-panel') ? '.trip-notification-mobile' : '[data-trip-profile-avatar]';
        slot.querySelector(opener)?.focus({preventScroll:true});
      }
    }
    var observer = new MutationObserver(syncDialog);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    session.releaseLibraryHeader = function() {
      observer.disconnect();
      session.headerDialog = null;
      session.root.inert = rootInert;
      permits.forEach(function(entry){entry[0].inert=true;});
      release();
    };
    syncDialog();
  }
  function card(cls) {var n=el('section','v40-card'+(cls?' '+cls:''));active.main.append(n);return n;}
  function intro(box,title,note) {var row=el('div','v40-intro'),copy=el('div');copy.append(el('h2','',title),el('p','v40-note',note));row.append(el('span','v40-lock'),copy);row.firstChild.append(icon('lock'));box.append(row);}
  function overview() {
    var box=card('v40-overview');intro(box,'כספת המסמכים','נעולה · אין גישה לתוכן מוגן');
    var actions=el('div','v40-actions');
    actions.append(button('הכנסת סיסמה','unlock',function(){show('35');},'v40-primary','lock'),
      button('הגדרת סיסמה','setup',function(){unsupported('הגדרה ושחזור של סיסמה אינם זמינים בהדגמה. סיסמת כספת קיימת לא השתנתה.');},'v40-secondary','key','הגדרת סיסמה אינה זמינה בהדגמה'));
    box.append(actions,el('p','v40-note','הדמיה מקומית בלבד. לא נשמרת סיסמה, לא מתבצעת הצפנה או גישה למסמכים אמיתיים. הגדרת סיסמה בפועל כפופה למנגנון הכספת הקיים.'));
    var tools=el('div','v40-actions v40-library-actions');
    tools.append(button('חיפוש וקטגוריות','search',function(){show('69');},'v40-secondary','magnifying-glass'),
      button('הוספת מסמך','add',function(){active.uploadFromLibrary=true;show('34');},'v40-secondary','plus'));
    box.append(tools);
    var locked=button('פתחו את הכספת כדי לראות את מסמכי הדוגמה','protected',function(){show('35');},'v40-protected','lock');active.main.append(locked);
    var archive=card('v40-archive');var title=el('h2','','תשובות MATE שמורות');title.prepend(icon('bookmark'));
    archive.append(title,el('p','v40-note','ארכיון התשובות הוא אזור נפרד מהכספת המוצפנת.'),button('מעבר לתשובות השמורות','archive',function(){
      // TravelMateDocuments remains the real archive owner. Do not activate its
      // hidden legacy presentation from an explicitly unavailable demo action.
      unsupported('תשובות שמורות אינן מוצגות בהדגמה זו. לא נקראו ולא שונו תשובות מהחשבון.');
    },'v40-archive-link','chevron-left','ארכיון החשבון אינו זמין בהדגמה'));
  }
  function productDocuments() {
    var box=card('v40-overview');
    var searchEnabled = indexEnabled();
    intro(box,'כספת המסמכים',searchEnabled ? 'הזנת סיסמת האינדקס מתבצעת במסך הגישה לכספת' :
      'למסמך מקומי, בחרו ״הכנת מסמך״ והזינו את סיסמת המסמך. סיסמת האינדקס אינה זמינה במסלול זה.');
    var actions=el('div','v40-actions');
    function lockedControl(label,key,glyph,style) {
      var note='הפעולה ״'+label+'״ אינה זמינה במסלול זה.';
      return button(label,key,function(){announce(note);},style,glyph,note);
    }
    actions.append(button('מצב הגישה לכספת','access-status',function(){active.indexEntry='access-status';show('35');},'v40-primary','lock'),
      searchEnabled ?
        button('פתיחה או הגדרה של סיסמת האינדקס','setup',function(){
          // Only the existing access screen may offer initialization, after checking the index state.
          active.indexEntry='setup';show('35');
        },'v40-secondary','key') :
        lockedControl('הגדרת סיסמה','setup','key','v40-secondary'));
    var tools=el('div','v40-actions v40-library-actions');
    tools.append(searchEnabled?
      button('חיפוש וקטגוריות','search',function(){active.indexEntry='search';show('35');},'v40-secondary','magnifying-glass'):
      lockedControl('חיפוש וקטגוריות','search','magnifying-glass','v40-secondary'),
      button('הכנת מסמך','add',function(){show('34');},'v40-secondary','plus'));
    box.append(actions,tools);

    var archive=card('v40-archive'), title=el('h2','','תשובות MATE שמורות');
    title.prepend(icon('bookmark'));
    var toggle=button('תשובות שמורות בטיול','archive',function(){
      var session=active, history=global.TravelMateHistory;
      function renderSavedHistory(showHistory){
        if(active!==session || !current() || session.screen!=='16')return false;
        if(!showHistory){
          restoreDocuments(session,true);
          return true;
        }
        if(session.closeSavedHistory)return true;
        var root=session.root;
        session.stage.hidden=true;
        session.status.hidden=true;
        root.dataset.waveScreen='62';
        root.setAttribute('aria-label','MATE — היסטוריה והערות');
        session.closeSavedHistory=global.TravelMateSavedHistory?.mountFromDocuments(root,session.identity,back);
        if(session.closeSavedHistory)return true;
        restoreDocuments(session);
        return false;
      }
      // Cached History can predate detail entries. Keep the view inside the existing Vault overlay.
      session.savedHistoryUsesEntry=typeof history?.pushOverlayDetail==='function';
      var opened=session.savedHistoryUsesEntry
        ? history.pushOverlayDetail('vault40',renderSavedHistory)
        : renderSavedHistory(true);
      if(!opened)announce('לא ניתן לפתוח את התשובות השמורות בטיול כעת.');
    },'v40-archive-link','chevron-left');
    archive.append(title,el('p','v40-note','תשובות שנשמרו בטיול מוצגות בנפרד מהמסמכים המוצפנים.'),toggle);
  }

  function restoreDocuments(session,focusArchive) {
    session.closeSavedHistory?.();
    session.closeSavedHistory=null;
    session.stage.hidden=false;
    session.status.hidden=false;
    session.root.dataset.waveScreen='16';
    if(focusArchive)session.stage.querySelector('[data-v40-command=archive]')?.focus();
    session.root.setAttribute('aria-label','מסמכי הטיול');
  }

  function mountRelatedDocument(slot,source) {
    var admitted=context(), open=global.TravelMateVaultLocal?.openLocalFiles;
    if(!admitted || !open || typeof source?.current!=='function' || !source.current() ||
       admitted.ownerId!==source.ownerId || admitted.tripId!==source.tripId)return null;
    var controller=new AbortController(),signal=controller.signal, files, busy=false, recorded=null;
    var box=el('section','v40-card'), heading=el('h2','','מסמך קשור');
    heading.tabIndex=-1;
    var password=field('input','relatedDocumentPassword','סיסמת המסמך','password');
    password.input.autocomplete='off';password.input.maxLength=128;
    var select=field('select','relatedDocument','מסמך מקומי');
    var status=el('p','v40-note','בודק גישה לכספת…');status.setAttribute('role','status');
    function currentScope(){return !signal.aborted && slot.isConnected && same(admitted,context()) && source.current();}
    function control(text,kind,click){
      var n=el('button','v40-secondary',text);n.type='button';n.dataset.v40Related=kind;
      n.addEventListener('click',click,{signal});return n;
    }
    function textFor(error){
      switch(error?.code){
        case 'PASSWORD_INVALID':return 'יש להזין את סיסמת המסמך.';
        case 'RELATION_UNLINKED':return 'אין מסמך משויך לפריט.';
        case 'RELATION_DOCUMENT_MISSING':return 'המסמך המשויך אינו זמין במכשיר זה.';
        case 'RELATION_CONFLICT':return 'קיים קישור אחר לפריט. לא שונה קישור.';
        default:return 'לא ניתן לאמת את המסמך או את ההרשאה.';
      }
    }
    async function run(operation){
      if(!currentScope() || !files || busy)return;
      busy=true;paint();
      try{await operation();}
      catch(error){if(files && currentScope())status.textContent=textFor(error);}
      finally{busy=false;if(currentScope())paint();}
    }
    var back=control('חזרה','back',source.back);
    var link=control('אישור קישור מסמך','link',async function(){await run(async function(){
      var chosen=select.input.value;
      if(!chosen)return;
      await files.linkDocument(chosen,signal);
      if(!currentScope() || !files)return;
      recorded='LINK_RECORDED';resetChoices();paint();
      status.textContent='הקישור אומת ונשמר בכספת המקומית.';
    });if(currentScope() && recorded==='LINK_RECORDED')retrieve.focus({preventScroll:true});});
    var retrieve=control('הורדת המסמך המשויך','retrieve',function(){void run(async function(){
      var record=await files.retrieveRelated(signal);
      if(!currentScope() || !files || files.signal.aborted)return;
      record.download();status.textContent='המסמך הקשור אומת ופוענח להורדה.';
    });});
    function clear(){password.input.value='';resetChoices();files=null;recorded=null;status.textContent='הגישה לכספת אינה זמינה.';}
    function resetChoices(){select.input.replaceChildren();}
    function paint(){
      var linked=recorded==='LINK_RECORDED';
      select.box.hidden=linked;link.hidden=linked;retrieve.hidden=!linked;
      link.style.display=linked?'none':'';retrieve.style.display=linked?'':'none';
      select.input.disabled=!files || busy;password.input.disabled=!files || busy;
      link.disabled=!files || busy || recorded!=='UNLINKED' || !select.input.value;
      retrieve.disabled=!files || busy || !linked;
    }
    select.input.addEventListener('change',paint,{signal});
    box.addEventListener('keydown',function(event){
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();source.back();}
    },{signal});
    box.append(heading,status,password.box,select.box,link,retrieve,back);
    slot.append(box);paint();heading.focus({preventScroll:true});
    signal.addEventListener('abort',clear,{once:true});
    var relation=Object.freeze({kind:source.kind,itemId:source.itemId});
    open(Object.freeze({...admitted,relation,signal,passphrase:function(){
      var secret=password.input.value;password.input.value='';return secret;
    }}),currentScope).then(async function(access){
      if(!currentScope()){access.dispose();return;}
      if(access.signal.aborted){clear();paint();return;}
      files=access;
      files.signal.addEventListener('abort',function(){clear();paint();},{once:true});
      try{
        const state=await files.relationStatus(signal);
        if(!currentScope() || files!==access || access.signal.aborted)return;
        recorded=state;
        if(recorded==='LINK_RECORDED')status.textContent='קיים קישור. הזינו את סיסמת המסמך כדי לאמת ולפתוח אותו.';
        else{
          var ids=await files.list(signal);
          if(!currentScope() || !files)return;
          var placeholder=el('option','','בחרו מסמך');placeholder.value='';select.input.append(placeholder);
          ids.forEach(function(id){var option=el('option','','מסמך מקומי · '+id.slice(-8));option.value=id;select.input.append(option);});
          status.textContent=ids.length?'אין מסמך משויך לפריט. אפשר לבחור ולקשר מסמך מהכספת.':'אין מסמך משויך ואין מסמכים מקומיים לקישור.';
        }
        paint();
      }catch(error){if(currentScope() && files===access){status.textContent=textFor(error);paint();}}
    },function(){if(currentScope())status.textContent='הגישה לכספת אינה זמינה.';});
    return function(){controller.abort();box.remove();};
  }

  function renderDocumentDraft() {
    var box=card('v40-upload');
    intro(box,'פרטי המסמך','הכנה זמנית לטיול הנוכחי');
    function blockedAction(label,key,glyph,style) {
      var message=label+' אינו זמין בשלב זה.';
      return button(label,key,function(){announce(message);},style,glyph,message);
    }
    var picks=el('div','v40-actions v40-picks');
    var session=active, signal=session.screenController.signal, files, selected, attempt, unresolved=null, busy=false;
    var selection=el('p','v40-note','לא נבחר קובץ'), saved=el('div','v40-actions');
    selection.setAttribute('role','status');
    var localDocuments=card('v40-local-documents');
    var localHeading=el('h2','','מסמכים מקומיים בכספת');
    localHeading.id='v40-local-documents-title';
    localDocuments.setAttribute('role','group');
    localDocuments.setAttribute('aria-labelledby',localHeading.id);
    localDocuments.hidden=true;
    localDocuments.append(localHeading,saved);
    // File selection and save messages must not overwrite a failed list read.
    const listStatus=el('p','v40-note');
    listStatus.id='v40-local-list-status';listStatus.tabIndex=-1;
    listStatus.setAttribute('role','status');listStatus.setAttribute('aria-live','polite');
    const retryList=button('טעינת הרשימה מחדש','retry-local-list',function(control){
      if(busy || control.hidden || !control.isConnected || !owns(files))return;
      listStatus.focus();
      if(owns(files))readList();
    });
    retryList.setAttribute('aria-describedby',listStatus.id);
    retryList.hidden=true;
    var password=field('input','documentPassword','סיסמת המסמך (15 תווים לפחות)','password');
    password.input.autocomplete='off';password.input.maxLength=128;password.input.disabled=true;
    function stillHere(){return active===session && !signal.aborted && current();}
    function takePassphrase(){var secret=password.input.value;password.input.value='';return secret;}
    function setControls(){
      const locked=!files || busy;
      retryList.disabled=locked || retryList.hidden;
      fileButton.disabled=locked;
      for(const input of [name.input,note.input,password.input])input.disabled=locked;
      category.input.disabled=locked || !hasCategory;
      saveLabel.textContent=unresolved?'בדיקת הקובץ הקודם בלבד':'שמירה בכספת';
      save.disabled=locked || !selected || !attempt || !hasCategory;
    }
    function clearDraft(){
      selected=null;attempt=null;unresolved=null;
      for(const input of [name.input,note.input,password.input,category.input])input.value='';
      selection.textContent='לא נבחר קובץ';
    }
    function owns(capability){return stillHere() && !!capability && files===capability && !capability.signal.aborted;}
    let listVersion=0;
    function errorText(error){
      if(error?.code==='PASSWORD_INVALID')return 'יש להזין את סיסמת המסמך, לפחות 15 תווים.';
      if(error?.code==='DOCUMENT_INVALID')return 'יש לבדוק את פורמט הקובץ, הגודל והשדות.';
      return 'לא ניתן לאמת את הפעולה. המסמכים שנשמרו בעבר נשארו בכספת.';
    }
    async function readList(verifiedId){
      const capability=files, request=++listVersion;
      // A confirmed save can invalidate every existing row before the refresh resolves.
      localDocuments.hidden=true;saved.replaceChildren();
      retryList.hidden=true;retryList.disabled=true;
      listStatus.textContent='טוענים את רשימת המסמכים המקומיים…';
      let ids;
      try{
        ids=await capability.list(signal);
        if(!Array.isArray(ids) || ids.some(id=>typeof id!=='string'))throw new Error('LIST_UNAVAILABLE');
      }catch(_){
        if(request!==listVersion || !owns(capability))return;
        listStatus.textContent='טעינת רשימת המסמכים המקומיים נכשלה. אפשר לטעון אותה מחדש.';
        retryList.hidden=false;retryList.disabled=busy;
        return;
      }
      if(!owns(capability) || request!==listVersion)return;
      listStatus.textContent=ids.length?'רשימת המסמכים המקומיים נטענה.':'לא נמצאו מסמכים מקומיים לטיול זה.';
      localDocuments.hidden=!ids.length;
      let verifiedRow;
      ids.forEach(function(id){
        const row=button('הורדת מסמך מקומי · '+id.slice(-8),'retrieve-local',async function(control){
          if(busy || !control.isConnected || !owns(capability))return;
          let retry=false;
          busy=true;setControls();control.setAttribute('aria-busy','true');
          try{
            var record=await capability.retrieve(id,signal);
            if(!owns(capability))return;
            if(record?.id!==id)throw new Error('DOCUMENT_UNCONFIRMED');
            record.download();
            announce('הקובץ אומת ופוענח להורדה.');
          }catch(error){
            retry=true;
            if(owns(capability))announce(error?.code==='PASSWORD_INVALID' ? errorText(error) :
              'לא ניתן לאמת את המסמך. בדקו שבחרתם את המסמך הנכון והזינו שוב את הסיסמה שלו.');
          }finally{
            busy=false;control.removeAttribute('aria-busy');
            if(owns(capability)){
              password.input.value='';setControls();
              if(retry && document.activeElement===control)password.input.focus();
            }
          }
        },'v40-secondary','download');
        saved.append(row);
        if(id===verifiedId && ids.indexOf(id)===ids.lastIndexOf(id))verifiedRow=row;
      });
      return verifiedRow;
    }
    var fileButton=button('בחירת קובץ','file',async function(){
      const capability=files;
      if(busy || !owns(capability))return;
      busy=true;setControls();
      try{
        var file=await capability.pick(signal);
        if(!file || !owns(capability))return;
        var replacementAttempt=global.crypto.randomUUID();
        var previousDefault=selected?.name.slice(0,120);
        if(!name.input.value || name.input.value===previousDefault)name.input.value=file.name.slice(0,120);
        selected=file;attempt=replacementAttempt;selection.textContent=file.name;announce('');
      }catch(error){if(owns(capability))announce(errorText(error));}
      finally{busy=false;if(stillHere())setControls();}
    },'v40-secondary','copy','נדרש אימות כניסה לכספת');
    picks.append(blockedAction('צילום מסמך','camera','camera','v40-primary'),fileButton);
    var name=field('input','name','שם המסמך','text'),category=field('select','category','קטגוריה'),
      note=field('input','note','הערה','text');
    name.input.maxLength=120;name.input.autocomplete='off';
    note.input.maxLength=180;note.input.autocomplete='off';
    name.input.placeholder='לדוגמה: אישור הזמנת מלון';
    note.input.placeholder='מידע שיקל למצוא את המסמך';
    var categories=Array.from(documents.querySelectorAll('[data-document-filter]')).filter(function(control){
      return !['all','mate'].includes(control.dataset.documentFilter);
    });
    var groupForCategory=global.TravelMateDocuments?.groupForCategory || global.TravelMateVaultLocal?.groupForCategory;
    categories.forEach(function(control){
      var label=control.querySelector('span')?.textContent.trim();
      if(!label || groupForCategory?.(label)!==control.dataset.documentFilter)return;
      var option=el('option','',label);option.value=control.dataset.documentFilter;category.input.append(option);
    });
    const hasCategory=category.input.children.length>0;
    if(!hasCategory){
      category.input.append(el('option','','קטגוריות הכספת אינן זמינות'));category.input.disabled=true;
    }
    var draft=el('div','v40-document-draft');
    draft.append(name.box,category.box,note.box);
    var actions=el('div','v40-actions v40-draft-actions');
    function fields(){return {name:name.input.value,category:category.input.value,note:note.input.value};}
    async function checkPrevious(capability,previous){
      // Never call commit for recovery: a missing row could otherwise be inserted.
      const ids=await capability.list(signal);
      if(!owns(capability) || unresolved!==previous)return;
      if(!Array.isArray(ids))throw new Error('DOCUMENT_UNCONFIRMED');
      if(!ids.includes(previous.id)){
        unresolved=null;
        announce('הקובץ הקודם לא נמצא ברשימה המקומית. הטיוטה נשמרה במסך בלבד. בדקו אותה לפני שמירה חדשה.');
        await readList();
        return;
      }
      const stored=await capability.retrieve(previous.id,signal);
      if(!owns(capability) || unresolved!==previous)return;
      const suffix=previous.file.name.slice(previous.file.name.lastIndexOf('.')).toLowerCase();
      let filename=previous.fields.name.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').replace(/[. ]+$/,'');
      if(!filename.toLowerCase().endsWith(suffix))filename+=suffix;
      if(stored.id!==previous.id || stored.filename!==filename || stored.blob.size!==previous.file.size)
        throw new Error('DOCUMENT_CONFLICT');
      const bytes=new Uint8Array(await stored.blob.arrayBuffer());
      try{
        const source=new Uint8Array(await previous.file.arrayBuffer());
        try{
          if(bytes.length!==source.length || !bytes.every((value,i)=>source[i]===value))throw new Error('DOCUMENT_CONFLICT');
        }finally{source.fill(0);}
      }finally{bytes.fill(0);}
      if(!owns(capability) || unresolved!==previous)return;
      unresolved=null;
      const same=attempt===previous.id && selected===previous.file && JSON.stringify(fields())===JSON.stringify(previous.fields);
      if(same){clearDraft();category.input.selectedIndex=0;}
      else if(attempt===previous.id){
        attempt=null;
        selection.textContent='השינויים בטיוטה בלבד. לשמירת מסמך נפרד יש לבחור קובץ מחדש.';
      }
      announce('שם הקובץ הקודם ותוכנו אומתו. ההערה והקטגוריה לא נבדקו.'+(same?'':' הטיוטה הנוכחית לא נשמרה.')+' מזהה מקומי: '+previous.id.slice(-8));
      return readList(previous.id);
    }
    var save=button('שמירה בכספת','save',async function(){
      const capability=files, expected=attempt;
      if(!selected || !attempt || busy || !hasCategory || !owns(capability))return;
      const restoreFocus=document.activeElement===save;
      busy=true;setControls();
      let invalidPassword=false, submitted, verifiedRow;
      try{
        if(unresolved){verifiedRow=await checkPrevious(capability,unresolved);return;}
        submitted={file:selected,id:expected,fields:fields()};
        const receipt=await capability.commit(selected,submitted.fields,expected,signal);
        if(!owns(capability))return;
        if(receipt?.id!==expected || receipt.version!==1 || receipt.status!=='COMMITTED')throw new Error('DOCUMENT_UNCONFIRMED');
        submitted=null;clearDraft();category.input.selectedIndex=0;
        announce('המסמך אומת ונשמר מוצפן במכשיר זה. מזהה מקומי: '+expected.slice(-8));
        try{verifiedRow=await readList(expected);}catch(_){if(owns(capability))announce('המסמך נשמר. רשימת המסמכים תיטען מחדש בפתיחה הבאה.');}
      }catch(error){
        invalidPassword=error?.code==='PASSWORD_INVALID';
        if(owns(capability)){
          if(submitted && !invalidPassword && error?.code!=='DOCUMENT_INVALID')unresolved=submitted;
          announce(unresolved && !invalidPassword?'השמירה הקודמת טרם אומתה. הזינו את סיסמת הקובץ הקודם לבדיקתו בלבד.':errorText(error));
        }
      }finally{
        busy=false;
        if(owns(capability)){
          password.input.value='';setControls();
          if(invalidPassword && [document.body,save,password.input].includes(document.activeElement))password.input.focus();
          else if(restoreFocus && verifiedRow?.isConnected && document.activeElement===document.body)
            verifiedRow.focus();
        }
      }
    },'v40-primary','lock','נדרש אימות כניסה לכספת');
    const saveLabel=el('span');
    save.replaceChildren(icon('lock'),saveLabel);
    actions.append(save,button('ביטול טיוטה','cancel-draft',back,'v40-secondary','xmark'));
    draft.append(password.box);
    box.append(picks,selection,draft,actions,listStatus,retryList);
    setControls();
    signal.addEventListener('abort',clearDraft,{once:true});
    var open=global.TravelMateVaultLocal?.openLocalFiles;
    if(typeof open!=='function')return;
    listStatus.textContent='בודק את הרשאת הגישה למסמכים…';
    open(Object.freeze({...session.identity,signal:signal,passphrase:takePassphrase}),stillHere).then(async function(capability){
      if(!stillHere()){capability.dispose();return;}
      function retireFiles(){
        const focused=document.activeElement;
        const refocus=localDocuments.contains(focused) ||
          [fileButton,save,retryList,name.input,note.input,password.input,category.input].includes(focused);
        files=null;clearDraft();saved.replaceChildren();
        listStatus.textContent='';retryList.hidden=true;
        localDocuments.hidden=true;
        setControls();
        if(!stillHere())return;
        listStatus.textContent='יש לפתוח מחדש את המסך כדי לאמת גישה לכספת.';
        if(refocus)listStatus.focus();
      }
      if(capability.signal.aborted){retireFiles();return;}
      files=capability;
      files.signal.addEventListener('abort',retireFiles,{once:true});
      [fileButton,save].forEach(function(control){control.removeAttribute('aria-disabled');control.removeAttribute('title');});
      setControls();
      try{await readList();}catch(error){if(stillHere())announce(errorText(error));}
    },function(){if(stillHere())listStatus.textContent='צריך לאמת את ההתחברות והרשאת הכספת כדי לצרף קובץ או לשמור אותו.';});
  }

  function validateDemoSelection(file,name,category,note) {
    if(!file)return 'missing';
    // Fixed synthetic metadata, not the real vault's upload validator or API.
    if(file.synthetic!==true || file.name!=='demo.txt' || file.type!=='text/plain' || file.text!=='TravelMate sample\n' || file.size!==file.text.length)return 'fixture';
    if(!name.trim() || name.trim().length>120)return 'name';
    if(!['כרטיסים','טיסות','לינה','ביטוח','אישי'].includes(category))return 'category';
    if(note.length>180)return 'note';
    return '';
  }
  function upload() {
    var box=card('v40-upload');intro(box,'המסמך שלך, בשליטתך','גישה לכספת לפי ההתחברות וסיסמה');
    var picks=el('div','v40-actions v40-picks');
    var selected=null,selection=el('p','v40-note','לא נבחר מסמך לדוגמה. בחירה זמינה רק מתוך הדוגמה המובנית.');selection.dataset.v40Selection='';selection.id='v40-selection';selection.setAttribute('role','status');
    function pick(){unsupported('צילום אינו זמין בהדגמה. אין גישה למצלמה או למסמכים אמיתיים.');}
    var fileButton=button('בחירת קובץ','file',function(){
      selected=Object.freeze({synthetic:true,name:'demo.txt',type:'text/plain',size:18,text:'TravelMate sample\n'});
      selection.dataset.selected='';
      selection.textContent='נבחר מסמך לדוגמה · demo.txt · טקסט סינתטי בלבד';
      if(!name.input.value.trim())name.input.value='מסמך לדוגמה';
      announce('נבחרה דוגמה מובנית בלבד. לא נפתח בורר קבצים ולא נקרא קובץ מהמכשיר.');
    },'v40-secondary','copy');fileButton.setAttribute('aria-describedby','v40-selection v40-status');
    picks.append(button('צילום מסמך','camera',pick,'v40-primary','camera','צילום אינו זמין בהדגמה'),fileButton);box.append(picks,selection);
    var form=el('form'),name=field('input','name','שם המסמך','text'),category=field('select','category','קטגוריה'),note=field('input','note','הערה','text');
    name.input.placeholder='לדוגמה: אישור הזמנת מלון';name.input.maxLength=120;note.input.placeholder='מידע שיעזור למצוא את המסמך';note.input.maxLength=180;
    ['כרטיסים','טיסות','לינה','ביטוח','אישי'].forEach(function(value){var o=el('option','',value);o.value=value;category.input.append(o);});
    form.append(name.box,category.box,note.box);
    var save=el('button','v40-primary','המשך לכספת');save.type='submit';save.dataset.v40Command='save';save.prepend(icon('lock'));if(!active.uploadFromLibrary || active.demoOpen)save.setAttribute('aria-disabled','true');save.setAttribute('aria-describedby','v40-save-note v40-status');form.append(save);
    var session=active;form.addEventListener('submit',function(e){
      e.preventDefault();if(active!==session || !current())return;
      var error=validateDemoSelection(selected,name.input.value,category.input.value,note.input.value);
      if(error){unsupported(({missing:'לא נבחר מסמך לדוגמה. הפרטים לא נשמרו בכספת.',fixture:'דוגמת המסמך אינה תקינה. לא נשמר דבר.',name:'יש להזין את שם המסמך, עד 120 תווים.',category:'יש לבחור קטגוריה מהרשימה.',note:'ההערה ארוכה מדי — עד 180 תווים.'})[error]);return;}
      var message='פרטי הדוגמה תקינים. שמירה מוצפנת אינה זמינה בהדגמה; המסמך והפרטים לא נשמרו בכספת.';
      if(active.uploadFromLibrary && !active.demoOpen){
        active.unlockFromUpload=true;
        show('35');
      }
      unsupported(message);
    },{signal:session.screenController.signal});
    box.append(form);var help=el('p','v40-note','הדגמה מקומית בלבד. אין העלאה, הצפנה או שמירה בחשבון מהאב־טיפוס.');help.id='v40-save-note';box.append(help);
  }
  function indexEnabled() {
    const api=global.TravelMateVaultSearch;
    try {
      return typeof api?.create==='function' && typeof api.isAvailable==='function' && api.isAvailable()===true;
    } catch (_) {return false;}
  }
  function resetIndex(session) {
    clearTimeout(session.indexTimer);
    session.index?.lock();
    session.indexBusy=false;session.indexRows=null;session.indexTarget=null;
    session.search={query:'',category:'הכול'};
  }
  function renderVaultAccess() {
    var box=card('v40-unlock'), graphic=el('div','v40-lock v40-lock-large');
    graphic.append(icon('lock'));
    var status=el('p','v40-note','גישה למסמכים מוגנים אינה זמינה במסלול זה.');
    status.dataset.v40AccessStatus='';
    var goBack=button('חזרה למסמכי הטיול','access-back',back,'v40-secondary','chevron-left');
    box.append(graphic,el('h2','','גישה מוגנת לכספת'),status,goBack);
    if(!indexEnabled())return;
    var session=active, screenSignal=session.screenController.signal;
    box.append(session.status);
    let index;
    try {
      index=session.index || global.TravelMateVaultSearch.create(session.identity,session.controller.signal);
      if(typeof index?.status!=='function' || typeof index.lock!=='function')return;
      session.index=index;
    } catch (_) {return;}
    function stillHere(){return active===session && !screenSignal.aborted && current();}
    function explain(error) {
      var code=error?.code || error?.message;
      if(code==='MFA_REQUIRED')return 'נדרש אימות דו־שלבי לפני הגישה לכספת.';
      if(code==='PASSWORD_INVALID')return 'הסיסמה שגויה או שהאישור אינו תואם.';
      if(code==='NOT_EMPTY')return 'האתחול לא הושלם. בדקו שוב את מצב הכספת.';
      return 'לא ניתן לאמת גישה לכספת כרגע.';
    }
    function formFor(state) {
      var setup=state==='EMPTY';
      var form=el('form','v40-index-form'), pass=field('input','indexPassword','סיסמת האינדקס','password');
      var confirm=setup?field('input','indexConfirmation','אישור סיסמת האינדקס','password'):null;
      [pass,confirm].filter(Boolean).forEach(function(item){
        item.input.autocomplete=setup?'new-password':'off';
        item.input.minLength=15;item.input.maxLength=128;item.input.required=true;
        item.input.setAttribute('aria-describedby','v40-index-help');
      });
      var help=el('p','v40-note',setup?'הגדירו סיסמה נפרדת של 15 תווים לפחות לאינדקס הריק.':'הזינו את סיסמת האינדקס. סיסמאות המסמכים נשארות נפרדות.');
      help.id='v40-index-help';
      var submit=el('button','v40-primary',setup?'אתחול אינדקס ריק':'פתיחת החיפוש');
      submit.type='submit';submit.dataset.v40Command=setup?'index-setup':'index-open';
      form.append(help,pass.box);
      if(confirm)form.append(confirm.box);
      form.append(submit);box.insertBefore(form,goBack);
      form.addEventListener('submit',async function(event){
        event.preventDefault();
        if(!stillHere() || session.indexBusy)return;
        session.indexBusy=true;submit.disabled=true;announce('');
        var first=pass.input.value, again=confirm?.input.value;
        pass.input.value='';if(confirm)confirm.input.value='';
        try {
          var pending=setup?index.initialize(first,again):index.unlock(first);
          first='';again='';
          await pending;
          if(!stillHere())return;
          if(setup){form.remove();display('READY');announce('האינדקס אותחל. הזינו את סיסמת האינדקס כדי לפתוח.');box.querySelector('[name=indexPassword]')?.focus();return;}
          status.textContent='בודק הרשאה לחיפוש…';
          var rows=await index.read();
          if(!stillHere())return;
          session.indexRows=rows;
          if(!show('69'))show('35');
        } catch (error) {
          if(stillHere()){
            status.textContent='הכספת נעולה.';announce(explain(error));
            if(setup && error?.code!=='PASSWORD_INVALID'){form.remove();refresh();}
            else pass.input.focus();
          }
        } finally {
          if(stillHere()){session.indexBusy=false;submit.disabled=false;}
        }
      },{signal:screenSignal});
    }
    function display(state) {
      status.textContent=({
        EMPTY:'הכספת ריקה. אתחול האינדקס דורש אישור מפורש.',
        READY:'האינדקס נעול.',
        LEGACY_PENDING_ENROLLMENT:'כספת קיימת ממתינה לאישור רישום.',
        UNKNOWN:'לא ניתן לאמת שהכספת ריקה.'
      })[state];
      if(state==='EMPTY' || state==='READY')formFor(state);
    }
    async function refresh() {
      status.textContent='בודק את מצב האינדקס…';
      try {
        const state=await index.status();
        if(stillHere())display(state);
      } catch (error) {
        if(stillHere())status.textContent=explain(error);
      }
    }
    refresh();
  }


  function locked() {
    var box=card('v40-unlock'),lock=el('div','v40-lock v40-lock-large');lock.append(icon('lock'));box.append(lock,el('h2','','הכספת נעולה'),el('p','v40-note','מזינים סיסמה כדי לפתוח את המסמכים'));
    var form=el('form'),pass=field('input','demoPassword','סיסמת הדגמה בלבד','password');
    pass.input.placeholder='אין להזין סיסמה אמיתית';pass.input.autocomplete='off';pass.input.maxLength=4;pass.input.minLength=4;pass.input.required=true;pass.input.setAttribute('aria-describedby','v40-password-help');
    var toggle=el('label','v40-toggle'),check=el('input');check.type='checkbox';toggle.append(check,el('span','','הצגת סיסמה'));
    var session=active;check.addEventListener('change',function(){if(active===session && current())pass.input.type=check.checked?'text':'password';},{signal:session.screenController.signal});
    var submit=el('button','v40-primary','פתיחה בהדגמה');submit.type='submit';submit.dataset.v40Command='demo-unlock';submit.prepend(icon('lock'));
    form.append(pass.box,toggle,submit);
    form.addEventListener('submit',function(e){e.preventDefault();if(active!==session || !current())return;
      var valid=pass.input.value.length===4;pass.input.value='';check.checked=false;pass.input.type='password';
      if(!valid){unsupported('להדגמה יש להזין ארבעה תווים בלבד. סיסמה לא נשמרה.');return;}
      active.demoOpen=true;active.unlockFromUpload=false;active.uploadFromLibrary=false;show('16');announce('נפתחה הדגמה סינתטית בלבד. הכספת האמיתית נשארה ללא שינוי.');
    },{signal:session.screenController.signal});
    var help=el('p','v40-note','זהו מסך עיצוב, לא כספת פעילה. הזינו ארבעה תווים כלשהם לבדיקה; הסיסמה אינה נשמרת ואינה נכללת בייצוא.');help.id='v40-password-help';box.append(form,help);
  }
  function demoDocuments() {
    var box=card('v40-demo-list');intro(box,'מסמכי הדוגמה','הדגמה בלבד · ללא מסמכים מהחשבון');
    box.append(button('הוספת מסמך','add',function(){show('34');},'v40-primary','plus'),button('חיפוש וקטגוריות','search',function(){show('69');},'v40-secondary','magnifying-glass'));
    var row=el('article','v40-demo-row');row.append(el('strong','','כרטיס לדוגמה'),el('small','','כרטיסים · קובץ סינתטי ללא תוכן'));
    row.append(button('תצוגה מקדימה','preview',function(){unsupported('תצוגה מקדימה אינה זמינה: למסמך הסינתטי אין קובץ. לא נפתח מסמך אמיתי.');},'v40-secondary','eye','אין קובץ לתצוגה'),
      button('טיפול / שחזור','recover',function(){unsupported('שחזור, הורדה ומחיקה אינם זמינים בהדגמה. לא בוצעה פעולה במסמך.');},'v40-secondary','key','שחזור אינו זמין בהדגמה'));
    box.append(row,button('נעילת ההדגמה','lock',function(){active.demoOpen=false;show('16');},'v40-secondary','lock'));
  }

  function searchDocuments() {
    var session=active,state=session.search, heading=el('div','v40-search-heading');
    heading.append(el('h2','','המסמכים שלי'),el('p','v40-note',session.product?'חיפוש בשמות ובקטגוריות':'חיפוש במטא־דאטה בלבד'));
    active.main.append(heading);
    var box=card('v40-document-search');
    var input=el('input');
    input.type='search';input.maxLength=120;input.value=state.query;
    input.setAttribute('aria-label','חיפוש בשם מסמך');
    input.placeholder='חיפוש בשם מסמך…';
    var categories=el('div','v40-search-categories');
    categories.setAttribute('role','group');categories.setAttribute('aria-label','קטגוריות מסמכים');
    var results=card('v40-search-results'),status=el('p','v40-note v40-search-count');
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    var items=session.product?session.indexRows:[
      {name:'כרטיס טיסה לדוגמה',category:'טיסות',protection:'נעול'},
      {name:'אישור הזמנה לדוגמה',category:'מלונות',protection:'מוגן'},
      {name:'אישור ביטוח לדוגמה',category:'ביטוח',protection:'מוגן'}
    ];
    function refresh() {
      if(session.product && !session.index.isOpen()){show('35');return;}
      var terms=state.query.normalize('NFKC').trim().toLocaleLowerCase('he').split(/\s+/).filter(Boolean);
      var visible=items.filter(function(item){
        if(state.category!=='הכול' && state.category!==item.category)return false;
        var metadata=[item.name,item.category].join(' ').normalize('NFKC').toLocaleLowerCase('he');
        return terms.every(function(term){return metadata.includes(term)});
      });
      results.replaceChildren();
      visible.forEach(function(item){
        var row=el('article','v40-demo-row');
        if(session.product)row.dataset.v40IndexResult='';else row.dataset.v40DemoResult='';
        var graphic=el('span','v40-result-icon'), copy=el('div');
        graphic.append(icon(item.protection==='נעול'?'lock':'file-lines'));
        copy.append(el('strong','',item.name),el('small','','קטגוריה: '+item.category));
        row.append(graphic,copy);
        if(!session.product)row.append(el('small','',item.protection));
        results.append(row);
      });
      status.textContent=session.product?(visible.length?visible.length+' מסמכים':'לא נמצאו מסמכים תואמים'):
        (visible.length?visible.length+' מסמכי דוגמה':'לא נמצאו מסמכי דוגמה תואמים');
    }
    var values=session.product?['הכול',...new Set(items.map(function(item){return item.category;}).filter(function(value){return value && value!=='הכול';}))]:['הכול','טיסות','מלונות','ביטוח'];
    values.forEach(function(value){
      var control=button(value,'category-'+(session.product?values.indexOf(value):value),function(){
        state.category=value;
        Array.from(categories.children).forEach(node=>node.setAttribute('aria-pressed',String(node===control)));
        refresh();
      },'v40-secondary');
      control.setAttribute('aria-pressed',String(value===state.category));
      categories.append(control);
    });
    input.addEventListener('input',function(){
      if(active!==session || !current())return;
      state.query=input.value;refresh();
    },{signal:active.screenController.signal});
    var search=el('div','v40-search-input');
    search.append(icon('magnifying-glass'),input);
    box.append(search,categories);
    results.after(status);
    if(session.product)active.main.append(button('נעילת החיפוש','index-lock',back,'v40-secondary','lock'));
    else active.main.append(button('העלאת מסמך','search-upload',function(){
      active.uploadFromSearch=true;show('34');
    },'v40-primary','upload'),
      el('p','v40-note','תוכן מוגן אינו נפתח בחיפוש. התוצאות סינתטיות בלבד.'));
    refresh();
  }
  function show(id,restore) {
    if(!current() || active.closeSavedHistory || !['16','34','35','69'].includes(id))return false;
    if(active.product && id==='69' && (!active.indexRows || !active.index?.isOpen()))return false;
    if(active.product && id==='69' && active.screen==='69')return true;
    if(active.product && id!=='69' && active.index)resetIndex(active);
    active.returnKey=active.stage.querySelector('[data-v40-command]:focus')?.dataset.v40Command || active.returnKey;
    active.releaseLibraryHeader?.();active.releaseLibraryHeader=null;
    active.screenController?.abort();active.screenController=new AbortController();
    active.stage.querySelectorAll('input').forEach(function(n){n.value='';});if(active.status.parentNode!==active.root)active.root.append(active.status);active.stage.replaceChildren();active.status.textContent='';
    active.screen=id;active.root.dataset.waveScreen=id;
    var titles={'16':['מסמכי הטיול','הסיסמה והגישה לכספת מאובטחת כאן'],'34':['הוספת מסמך','צילום, בחירת קובץ ושמירה בכספת'],'35':['כספת המסמכים','גישה מוגנת למסמכי הטיול'],'69':['כספת — חיפוש וקטגוריות','חיפוש מקומי בסקירה בלבד']};
    header(id,titles[id][0],active.product?(id==='34'?'צירוף ושמירה מוצפנת במכשיר זה':id==='35'?'מצב הגישה למסמכים מוגנים':id==='69'?'מסמכים בחשבון ובטיול הנוכחי':'כספת ותשובות שמורות בטיול'):titles[id][1]);active.main=el('div','v40-main');active.stage.append(active.main);
    if(active.product && id==='34')renderDocumentDraft();else if(active.product && id==='35')renderVaultAccess();else if(id==='69')searchDocuments();else if(active.product)productDocuments();else if(id==='34')upload();else if(id==='35')locked();else if(active.demoOpen)demoDocuments();else overview();
    if(active.product && id==='69'){
      var session=active;
      function revokeIndex(){if(active===session && session.screen==='69')show('35');}
      clearTimeout(session.indexTimer);
      session.indexTimer=setTimeout(revokeIndex,Math.max(0,session.index.expiresAt()-Date.now()));
      session.index.watch(revokeIndex);
    }
    var target=restore && active.returnKey && active.stage.querySelector('[data-v40-command="'+active.returnKey+'"]');
    (target || active.stage.querySelector('h1'))?.focus();syncDock();return true;
  }
  function syncDock() {
    if(!active || !active.dock)return;
    active.dock.querySelectorAll('[aria-current]').forEach(function(n){if(n!==active.more)n.removeAttribute('aria-current');});
    if(active.more && active.more.getAttribute('aria-current')!=='page')active.more.setAttribute('aria-current','page');
  }
  function focusReturnTarget(node) {
    if(!node?.isConnected || node===document.body || node===document.documentElement ||
      node.closest('[hidden],[inert],[aria-hidden="true"],:disabled,[aria-disabled="true"]') ||
      !node.getClientRects().length || (global.getComputedStyle?.(node).visibility || 'visible')!=='visible' ||
      node.checkVisibility?.({opacityProperty:true})===false)return false;
    node.focus();
    return document.activeElement===node;
  }
  function close(restore,fromHistory,retireDetail) {
    if(!active)return;var a=active;active=null;a.releaseLibraryHeader?.();if(a.index)resetIndex(a);a.closeSavedHistory?.();a.screenController?.abort();a.controller.abort();a.observer?.disconnect();
    a.root.querySelectorAll('input').forEach(function(n){n.value='';});a.demoOpen=false;
    if(a.dock){
      if(a.more){a.more.replaceChildren(...a.moreChildren);a.more.setAttribute('data-mobile-menu','');a.more.removeAttribute('data-v40-documents');a.more.removeAttribute('aria-current');if(a.moreLabel==null)a.more.removeAttribute('aria-label');else a.more.setAttribute('aria-label',a.moreLabel);}
      var parent=a.dockParent?.isConnected?a.dockParent:document.body;parent.insertBefore(a.dock,a.dockNext?.parentNode===parent?a.dockNext:null);
      a.selections.forEach(function(p){if(p[1])p[0].setAttribute('aria-current',p[1]);else p[0].removeAttribute('aria-current');});
    }
    a.background.forEach(function(p){p[0].inert=p[1];});a.root.replaceChildren();a.root.remove();
    delete document.body.dataset.vault40;
    if(!fromHistory){
      var history=global.TravelMateHistory;
      if(retireDetail && a.closeSavedHistory && a.savedHistoryUsesEntry)history?.retireOverlay('vault40');
      else history?.closeOverlay('vault40');
    }
    if(restore!==false && !active && same(a.identity,context()) && !focusReturnTarget(a.trigger)){
      // Opening Documents closes the quick menu. Its trip dock is back in place after teardown.
      var dock=document.querySelector('body > .v06-dock[data-v121-dock]');
      if(!focusReturnTarget(dock?.querySelector('[data-mobile-menu]')) &&
        !focusReturnTarget(dock?.querySelector('[data-v121-view][aria-current="page"]'))){
        focusReturnTarget(document.getElementById('main-content'));
      }
    }
  }
  function open(trigger,id,options) {
    var isolatedDemo=options?.preview===true && reviewEnabled();
    var product=!isolatedDemo;
    if(product && id && id!=='16')return false;
    if(active && active.product===product)return show(id || '16');
    if(active)close(false);var c=context(),history=global.TravelMateHistory;
    if(!c || !history)return admissionFeedback();
    initialDocuments=null;
    document.querySelector('[data-v40-admission]')?.remove();
    var root=el('section','v40');root.dir='rtl';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',product?'מסמכי הטיול':'מסמכי הטיול — הדגמה');
    root.dataset.v40DocumentMode=product?'product':'preview';
    var stage=el('div','v40-stage'),status=el('p','v40-status');status.id='v40-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');root.append(stage,status);
    var dock=document.querySelector('[data-v121-dock]');
    active={identity:c,product:product,root:root,stage:stage,status:status,trigger:trigger || document.activeElement,controller:new AbortController(),dock:dock,dockParent:dock?.parentNode,dockNext:dock?.nextSibling,selections:dock?Array.from(dock.querySelectorAll('[aria-current]')).map(function(n){return [n,n.getAttribute('aria-current')];}):[],background:[],demoOpen:false,search:{query:'',category:'הכול'}};
    if(dock){var more=dock.querySelector('[data-mobile-menu]');active.more=more;
      if(more){active.moreChildren=Array.from(more.childNodes);active.moreLabel=more.getAttribute('aria-label');more.replaceChildren(icon('copy'),el('span','','מסמכים'));more.removeAttribute('data-mobile-menu');more.dataset.v40Documents='';more.setAttribute('aria-label','מסמכים');}root.append(dock);}
    document.body.append(root);document.body.dataset.vault40='active';
    Array.from(document.body.children).forEach(function(n){if(n!==root && n.tagName!=='SCRIPT'){active.background.push([n,n.inert]);n.inert=true;}});
    var session=active, tripEntry=global.history?.state?.travelMateHistory;
    function dismissDocuments() {
      if(active!==session)return;
      var entry=global.history?.state;
      // Browser Back should clear the child just like the header does. The
      // parent is the already admitted library, never a retained document.
      if(!session.product || !['34','35','69'].includes(session.screen) ||
        !tripEntry || entry?.travelMateHistory!==tripEntry || entry.travelMateOverlay ||
        entry.travelMateView!==history.currentView() || !same(session.identity,context())){
        close(true,true);return;
      }
      back();
      // Navigation clears its overlay registry at the end of the pop.
      queueMicrotask(function(){
        if(active!==session || !session.root.isConnected)return;
        var state=global.history?.state;
        if(state?.travelMateHistory!==tripEntry || state.travelMateView!==entry.travelMateView ||
          state.travelMateOverlay || !same(session.identity,context())){
          close(false,true);return;
        }
        history.pushOverlay('vault40',dismissDocuments);
      });
    }
    history.pushOverlay('vault40',dismissDocuments);show(id || '16');
    if(dock){active.observer=new MutationObserver(syncDock);active.observer.observe(dock,{attributes:true,subtree:true,attributeFilter:['aria-current']});}
    document.addEventListener('keydown',function(e){
      if(active!==session || !current() || session.headerDialog) return;
      if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();back();return;}
      if(e.key!=='Tab')return;
      var nodes=Array.from(root.querySelectorAll('button,input,select,summary,a[href],[tabindex="0"]')).filter(function(n){return !n.disabled && !n.hidden && n.getClientRects().length;});var first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey && (document.activeElement===first || !root.contains(document.activeElement))){e.preventDefault();last?.focus();}
      else if(!e.shiftKey && (document.activeElement===last || !root.contains(document.activeElement))){e.preventDefault();first?.focus();}
    },{capture:true,signal:session.controller.signal});return true;
  }
  function entry(target) {
    if(!target?.closest)return null;
    var n=target.closest('[data-view="documents"],[data-v121-view="documents"],[data-v40-documents],[data-vault-pick]');if(n)return n;
    n=target.closest('a[href]');if(!n)return null;
    try {var u=new URL(n.getAttribute('href'),location.href),here=new URL(location.href);return u.origin===here.origin && u.pathname===here.pathname && u.searchParams.get('id')===here.searchParams.get('id') && (u.hash==='#documents' || u.searchParams.get('view')==='documents')?n:null;}catch(error){return null;}
  }
  // Capture before app.js: no lazy storage initializer, picker or live upload.
  document.addEventListener('click',function(e){
    var n=entry(e.target);
    if(n){
      e.preventDefault();
      document.dispatchEvent(new Event('travelmate:request-close-mobile-menu'));
      e.stopImmediatePropagation();
      if(active?.closeSavedHistory){back();return;}
      if(!open(n,'16')){
        n.title='הכספת אינה זמינה עד השלמת טעינת הטיול וההרשאות';
        return;
      }
      // The old upload control can open the product draft only after normal admission.
      if(Object.hasOwn(n.dataset,'vaultPick'))show('34');
      return;
    }
    if(active && e.target.closest?.('[data-v121-dock]'))close(false);
  },true);
  ['pointerenter','touchstart'].forEach(function(name){document.addEventListener(name,function(e){if(entry(e.target))e.stopImmediatePropagation();},{capture:true});});
  function resume(){
    if(!pending||retired||!global.TravelMateHistory)return;
    if(!context()){admissionFeedback();return;}
    pending=false;open();
  }
  global.addEventListener('travelmate:viewchange',function(e){
    if(e.detail?.view!=='documents'){
      if(!redirecting){pending=false;document.querySelector('[data-v40-admission]')?.remove();}
      return;
    }
    e.stopImmediatePropagation();if(retired)return;pending=true;
    redirecting=true;
    try{global.TravelMateHistory?.returnToOverview();}finally{redirecting=false;}
    resume();
  },true);
  global.addEventListener('travelmate:feature-ready',resume);
  document.addEventListener('DOMContentLoaded',function(){Promise.resolve(global.travelMateTripReady).then(resume,function(){pending=false;});},{once:true});
  function invalidate(retireDetail){generation+=1;pending=false;close(false,false,retireDetail);document.querySelector('[data-v40-admission]')?.remove();}
  // A new document can receive its first SDK partition before viewchange.
  // Keep only the original navigation intent. The regular context() and open()
  // must still recheck the trip snapshot, actor and owner.
  function firstDocumentProjection(d){
    try{
      if(!initialDocuments || active || retired || accountRetired || generation!==0 ||
         d?.previousUserId!==null || d.generation!==1 || d.storageReady===false ||
         typeof d.userId!=='string' || !d.userId || location.search!==initialDocuments)return false;
      var q=new URLSearchParams(initialDocuments), user=d.userId;
      if(q.getAll('view').length!==1 || q.get('view')!=='documents' ||
         q.getAll('id').length!==1 || !q.get('id') ||
         q.getAll('owner').length!==1 || q.get('owner')!==user)return false;
      var cloud=global.TravelMateCloud, ready=cloud.localStorageStatus();
      return ready.state==='READY' && ready.userId===user && ready.generation===d.generation &&
        cloud.currentUserId()===user && Array.isArray(d.trips) &&
        d.trips.filter(function(t){return t?.id===q.get('id') && t.ownerId===user;}).length===1;
    }catch(_){return false;}
  }
  global.addEventListener('travelmate:account-context-changed',function(e){
    var first=firstDocumentProjection(e.detail);
    initialDocuments=null;
    if(first)return;
    accountRetired=true;retired=true;invalidate(true);
  });
  global.addEventListener('travelmate:local-storage-ready',function(){initialDocuments=null;},{once:true});
  global.addEventListener('travelmate:canonical-trip-replaced',function(){invalidate(false);});
  ['travelmate:trip-synced','travelmate:local-trips-updated'].forEach(function(n){
    global.addEventListener(n,function(){
      if(!active || !current())return;
      if(active.closeSavedHistory){
        if(active.closeSavedHistory.refresh?.())return;
        restoreDocuments(active);
        if(active.savedHistoryUsesEntry)global.history.back();
      }
    });
  });
  function dismissIndex(){
    if(active?.product && active.index && ['35','69'].includes(active.screen))close(false);
  }
  document.addEventListener('visibilitychange',function(){if(document.hidden)dismissIndex();});
  global.addEventListener('offline',dismissIndex);
  global.addEventListener('travelmate:trip-write-forbidden',dismissIndex);
  global.addEventListener('pagehide',function(){retired=true;initialDocuments=null;invalidate(true);});
  global.addEventListener('pageshow',function(e){if(e.persisted && !accountRetired)retired=false;});
  global.TravelMateVault40=Object.freeze({open:open,close:close,show:show,context:context,same:same,mountRelatedDocument:mountRelatedDocument,isAvailable:function(){return !retired;}});
})(window);
