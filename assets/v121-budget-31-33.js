/* Budget route presenter. History tracks subviews; the shell keeps its dock.
 * Receipt selection stays in memory until explicit expense confirmation. */
(function (global) {
  'use strict';
  if (!document.body || document.body.dataset.screenId !== '06' || global.TravelMateBudget40) return;
  var budget = global.TravelMateBudget15, active = null;
  var reader = global.TravelMateBudgetRead, owner = null, overviewConverterIntent=null;
  function el(tag, cls, text) { var n=document.createElement(tag); if(cls)n.className=cls; if(text!=null)n.textContent=text; return n; }
  function icon(name) { var n=el('i','fa-solid fa-'+name);n.setAttribute('aria-hidden','true');return n; }
  function current(unavailableMessage, preserveDraftOnReadFailure) {
    if (!active) return null;
    var c=active.screen==='32' && reader.converterSnapshot ? reader.converterSnapshot(active.identity) : reader.snapshot();
    if (!c && preserveDraftOnReadFailure && (!active.related || active.related.current())) {
      var recovered=reader.snapshot();
      if (recovered?.expensesReady===true && reader.same(active.identity,recovered)) {
        announce('קריאת התקציב נכשלה זמנית. הטיוטה נשמרה בטופס. אפשר לנסות שוב.');
        return null;
      }
    }
    if (!reader.same(active.identity,c) || (active.related && !active.related.current())) {
      var related=active.related;
      if (owner) owner.retired = true;
      retire(false);
      if (related) related.back();
      else if (owner) unavailableRoute(owner.slot, unavailableMessage);
      return null;
    }
    return hidePrivateDraft(c) ? null : c;
  }
  function suspended(model) { return model?.mode==='verifying' || model?.mode==='unavailable'; }
  function hidePrivateDraft(model) {
    var session=active;
    if (!session?.screen || session.screen==='15') return false;
    // Reconnect temporarily withdraws the display grant for the full owner
    // read, including while another trip in that response is being checked.
    var matching=reader.same(session.identity,model) && !session.related && !session.saving &&
      (session.screen==='31' || session.screen==='33' || session.screen==='settings');
    var refresh=matching && model?.mode==='unavailable' &&
      global.TravelMateCloud?.pendingBudgetRefresh?.(model.tripId,model.userId,model.generation);
    if (matching && (model?.mode==='verifying' || refresh)) {
      if (!session.pausedEntry) {
        var stage=session.stage, focused=document.activeElement;
        session.pausedEntry={nodes:Array.from(stage.children),scroll:stage.scrollTop,
          focus:stage.contains(focused) ? focused : null};
        stage.replaceChildren();
        announce(session.screen==='settings' ? 'הגדרות התקציב מוסתרות בזמן האימות.' : 'פרטי ההוצאה מוסתרים בזמן אימות התקציב.');
      }
      var pause=session.pausedEntry;
      if (refresh && !pause.waiting) {
        pause.waiting=true;
        refresh.then(function(){
          if (active!==session || session.pausedEntry!==pause) return;
          pause.waiting=false;
          update(reader.model(session.identity));
        });
      }
      return true;
    }
    if (!suspended(model)) {
      var saved=session.pausedEntry;
      if (!saved) return false;
      var route=reader.context(), target=session.editExpense || session.attachmentTarget;
      if (route?.authority==='available' && reader.same(session.identity,route) &&
          model.expensesReady && (!target || findExpense(route.trip,target.id))) {
        session.pausedEntry=null;
        if (saved.back) {
          // The history owner already consumed this pop. Apply its one step
          // only on the same authorized route, never remount the discarded UI.
          if (document.body.dataset.tripView==='budget' && !global.history?.state?.travelMateOverlay)
            onHistoryBack();
          else retire(false);
          return true;
        }
        session.stage.replaceChildren(...saved.nodes);
        session.stage.scrollTop=saved.scroll;
        if (saved.focus?.isConnected && document.activeElement===document.body) saved.focus.focus({preventScroll:true});
        var changed=target && JSON.stringify(findExpense(route.trip,target.id)) !==
          (session.editExpense ? JSON.stringify(session.editExpense) : target.record);
        announce(changed ? 'ההוצאה השתנתה. הטיוטה נשארה פתוחה. בדקו את פרטי הקבלה לפני שמירה.' :
          'האימות הושלם. אפשר להמשיך בעריכת הטיוטה.');
        return false;
      }
    }
    var related=active.related;
    retire(false);
    if (related) related.back();
    else if (owner && !owner.retired) render(owner.slot,model);
    return true;
  }
  var localExpenseMessage='ההוצאה נשמרה במכשיר. הסנכרון לענן ממתין לאישור.';
  // Update only the still-visible result of this form. Events are wakeups,
  // never authority to display a result or to acknowledge a different write.
  function refreshExpenseNotice(session) {
    var notice=session.expenseNotice;
    if(!notice || session!==active) return;
    if(session.status.textContent!==notice.text){
      session.expenseNotice=null;
      return;
    }
    var route=reader.context();
    var trip=reader.same(session.identity,route) && route.trip;
    var row=findExpense(trip,notice.id), message='';
    if (!trip && route?.authority==='verifying' && reader.same(session.identity,route)) {
      // Suppress live feedback during revalidation, including the ACK handoff.
    } else if (!row || row.receiptContentDigest!==notice.digest) {
      session.expenseNotice=null;
    } else {
      if (trip.syncMutationId && trip.syncMutationId!==notice.mutation) {
        // The association following receipt upload has its own mutation.
        if (!notice.pending || !notice.admitted || row.receiptPending || !row.receiptPath || !notice.digest) {
          session.expenseNotice=null;
          session.status.textContent='';
          return;
        }
        notice.mutation=trip.syncMutationId;
        notice.pending=false;
      }
      var ack=trip.syncSaveAck;
      if(trip.syncConflict || trip.syncDispatch!=='offline' &&
          ['failed','unknown','conflict'].includes(trip.syncStatus)) {
        message='ההוצאה נשמרה במכשיר. אין אישור לסנכרון הטיול.';
      } else if (trip.syncStatus==='synced' && !trip.syncMutationId) {
        var confirmed=notice.mutation && ack?.mutationId===notice.mutation &&
          ack.actorId===route.userId && ack.ownerId===route.ownerId && String(ack.tripId)===route.tripId &&
          ack.revision===trip.cloudRevision && ack.timestamp===trip.cloudUpdatedAt;
        notice.admitted=confirmed;
        message=row.receiptPending ? 'ההוצאה נשמרה במכשיר. סנכרון הקבלה טרם הושלם.' :
          confirmed ? 'ההוצאה נשמרה במכשיר. סנכרון הטיול אושר.' : 'ההוצאה נשמרה במכשיר.';
      } else message=localExpenseMessage;
    }
    if (message!==notice.text) session.status.textContent=notice.text=message;
  }
  function announce(text) {
    if(active) active.expenseNotice=null;
    var n=active && active.status;
    if(n){n.textContent='';n.textContent=text;}
  }
  function unavailable() { announce('הפעולה אינה זמינה כעת: ממשק שמירה מאובטח להוצאות ולקבלות טרם חובר. לא נשמרה הוצאה ולא הועלה קובץ.'); }
  function button(text, fn, cls, glyph, key, signal) {
    var n=el('button',cls || 'b40-secondary',text);n.type='button';
    if(glyph)n.prepend(icon(glyph));
    if(key)n.dataset.b40Key=key;
    n.setAttribute('aria-describedby','b40-status');
    var session=active;
    n.addEventListener('click',function(){if(active===session && current())fn(n);},{signal:signal || session.screenController.signal});return n;
  }
  function control(tag, name, label, type) {
    var field=el('label','b40-field',label), input=el(tag);
    input.name=name;input.dataset.b40Field=name;
    if(type)input.type=type;
    field.append(input);return {field:field,input:input};
  }
  function option(select,value,text) {var n=el('option','',text || value);n.value=value;select.append(n);}
  function mountHeader(slot) {
    var session = active, ownedRoot = session.stage;
    var mount = global.TravelMateAppShell?.mountTripHeader;
    if (!mount) return function () {};
    var release = function () {};
    if (!document.querySelector('#travelmate-ai-panel:not([hidden])')) release = mount(slot);
    var visibleDialog = null, retired = false, previousInert = ownedRoot.inert;
    function currentHeader() {
      return !retired && active === session && slot.isConnected && reader.same(session.identity,reader.snapshot());
    }
    function syncDialog() {
      if (!currentHeader()) return;
      var next = document.querySelector('body > :is(.trip-notification-panel,[data-security-dialog],.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
      ownedRoot.inert = previousInert || Boolean(next);
      if (visibleDialog && !next && !ownedRoot.contains(document.activeElement)) {
        var selector = visibleDialog.matches('.trip-notification-panel') ? '.trip-notification-mobile' : '[data-trip-profile-avatar]';
        var opener = visibleDialog.id === 'travelmate-ai-panel' ? (ownedRoot.querySelector('.ai-orb') || document.querySelector('[data-v121-dock] .ai-orb')) : slot.querySelector(selector);
        if (opener && !opener.hidden) opener.focus({preventScroll:true});
      }
      visibleDialog = next;
    }
    function restoreHeader() {
      if (currentHeader() && !slot.querySelector('[data-trip-profile-avatar]')) { release(); release=mount(slot); }
    }
    window.addEventListener('travelmate:mate-dock-returned',restoreHeader);
    var observer = new MutationObserver(syncDialog);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
    syncDialog();
    return function () {
      if (retired) return;
      retired = true; observer.disconnect(); window.removeEventListener('travelmate:mate-dock-returned',restoreHeader); ownedRoot.inert = previousInert; release();
    };
  }
  function header(id,title,subtitle) {
    var head=el('header','b40-header'), bar=el('div','b40-bar');
    var slot = null;
    if (id !== '31' && id !== '33') {
    var profile=button('',function(){announce('פרופיל החשבון אינו זמין מתוך תצוגת התקציב.');},'b40-round b40-profile');
    var letter=String(active.identity.tripTitle || '').trim().slice(0,1);profile.textContent=letter || '●';profile.setAttribute('aria-label','פרופיל החשבון');
    var bell=button('',function(){announce('התראות אינן זמינות מתוך תצוגת התקציב.');},'b40-round','bell');bell.setAttribute('aria-label','התראות');
    }
    var back=button('',requestReturn,'b40-round b40-back','chevron-right','back');back.setAttribute('aria-label',receiptReturnsToExpense()?'חזרה לטיוטת ההוצאה':active.related?(active.related.kind==='transportActivity'?'חזרה לתחבורה':'חזרה ללינה'):active.overviewConverter?'חזרה לסקירת הטיול':active.listReturn?'חזרה לרשימת ההוצאות':'חזרה לתקציב');
    if (id === '31' || id === '33') { slot=el('div','b40-trip-tools');bar.append(slot,back); }
    else bar.append(bell,profile,back);
    var h=el('h1','',title);h.tabIndex=-1;
    head.append(bar,el('small','','טיול · '+(active.identity.tripTitle || 'הטיול שלי')),h,el('p','',subtitle));
    active.stage.dataset.screenId=id;active.stage.append(head);
    if (slot) active.releaseHeader=mountHeader(slot);
  }
  function card() {var n=el('section','b40-card');active.stage.append(n);return n;}
  function focusHeading() {active.stage.querySelector('h1')?.focus();}
  function clearStage(id) {
    if(!current())return false;
    if (active.releaseHeader) { active.releaseHeader(); active.releaseHeader=null; }
    active.screenController?.abort();active.screenController=new AbortController();
    if(active.view){active.view.dispose(false);active.view=null;}
    releaseFile();
    active.refreshFx=null;active.detailTarget=null;
    active.quickAddFocusFallback=null;
    active.stage.replaceChildren();active.stage.dataset.screenId=id;active.screen=id;active.root.dataset.waveScreen=id;
    setDialog(id==='31'||id==='32'||id==='33');
    active.expenseNotice=null;
    active.status.textContent='';return true;
  }
  function passiveProjection(session, model) {
    switch (session.screen) {
      case '15': return model ? JSON.stringify(model) : null;
      case 'detail':
        return JSON.stringify(model.expenses.filter(function(expense){
          return expense.id!=null && String(expense.id)===session.expenseId;
        }));
      case 'list': return JSON.stringify([model.expensesReady,model.expenses,model.currency,model.spent]);
      case 'categories': return JSON.stringify([model.categories,model.currency]);
      default: return null;
    }
  }
  function show15(restore) {
    if(!clearStage('15'))return;
    active.listView=null;active.listReturn=null;
    var session=active;
    // Per-visit input only. Never retain a calculated amount, quote or history payload.
    session.quickFx ||= {};
    active.view=budget.mount(active.stage,{
      quickFx:session.quickFx,
      snapshot:function(){return active===session ? current() : null;},
      close:function(){global.TravelMateHistory?.returnToOverview();},
      add:function(n){show('31',n);},convert:function(n){show('32',n);},
      list:function(n){show('list',n);},categories:function(n){show('categories',n);},
      detail:function(n,id){show('detail',n,id);},options:function(n){show('settings',n);}
    });
    if (active===session) session.passiveProjection=passiveProjection(session,reader.model(session.identity));
    if(restore && active){
      var key=active.returnKey, selector=key==='add'?'[data-b15-add]':key==='convert'?'[data-b15-action="convert"]':key==='list'?'[data-b15-action="list"]':key==='categories'?'[data-b15-action="categories"]':key==='settings'?'[data-b15-action="options"]':null;
      var target=selector && active.stage.querySelector(selector);
      if(target && target.tagName!=='BUTTON')target=target.querySelector('button');
      if(!target && key && key.startsWith('expense:'))target=Array.from(active.stage.querySelectorAll('[data-b15-expense-id]')).find(function(n){return n.dataset.b15ExpenseId===key.slice(8);});
      var heading=active.stage.querySelector('h1');
      if(key==='add' && target?.closest('[hidden],[inert]') && heading){
        heading.focus();
        active.quickAddFocusFallback=heading;
      }else (target || heading)?.focus();
    }
  }
  function codes(model) {
    var rates=(model.quote || model.fxEstimate)?.rates || {};
    var supported=Object.keys(rates).filter(function(code){return /^[A-Z]{3}$/.test(code) && typeof rates[code]==='number' && Number.isFinite(rates[code]) && rates[code]>0;});
    return Array.from(new Set([model.localCurrency,model.currency,model.secondaryCurrency,'EUR','ILS','USD'].concat(supported).filter(Boolean)));
  }
  function expenseServiceAvailable(session) {
    var cloud = global.TravelMateCloud;
    return global.TravelMateFeatures?.ensureExpenseService &&
      !session.identity.shared && cloud?.commitOwnedExpenses;
  }
  async function expenseService(session, signal, pendingOnly) {
    if (!expenseServiceAvailable(session)) throw new Error('EXPENSE_WRITE_UNAVAILABLE');
    var cloud = global.TravelMateCloud;
    var identity = reader.context();
    var generation = cloud.currentIdentityGeneration();
    function admitted() {
      var live = reader.context();
      return active === session && !session.controller.signal.aborted && !signal.aborted &&
        (!session.related || session.related.current()) && global.TravelMateCloud === cloud && cloud.currentUserId() === identity?.userId &&
        cloud.currentIdentityGeneration() === generation && reader.same(identity, live) &&
        live.authority === 'available' && !!live.trip;
    }
    if (!identity || !admitted()) throw new Error('AUTH_CONTEXT_CHANGED');
    if (identity.shared) throw new Error('BUDGET_ACCESS_FORBIDDEN');
    var factory = await global.TravelMateFeatures.ensureExpenseService();
    if (!factory) throw new Error('EXPENSE_WRITE_UNAVAILABLE');
    if (!admitted()) throw new Error('AUTH_CONTEXT_CHANGED');
    var context = { userId: identity.userId, trip: identity.trip, binding: { userId: identity.userId, generation: generation } };
    var state = { trip: identity.trip, expenses: identity.trip.expenses || [] };
    var service = factory.create({
      owned: true, shared: false, state: state, cloud: cloud,
      experienceContext: function () { return context; }, experienceIsCurrent: admitted,
      replacingReceipt: function (expense) {
        if (!session.draftReceipt || session.editExpense?.id !== expense.id ||
            session.editExpense.receiptLocalKey !== expense.receiptLocalKey) return false;
        session.deferredReceipt=true;
        return true;
      },
      waitForReceiptProjection: function () {
        // The owner ACK read is bounded by the cloud layer. Its completion
        // only wakes the waiting upload; the caller must recheck admission.
        function checking() {
          var live=reader.context();
          return active===session && !signal.aborted && !session.controller.signal.aborted &&
            reader.same(identity,live) && live.authority==='verifying';
        }
        if (!checking()) return;
        return new Promise(function (resolve) {
          var dispose=reader.subscribe(function (model) {
            if (!model || !checking()) finish();
          });
          function finish() {
            dispose();
            signal.removeEventListener('abort',finish);
            session.controller.signal.removeEventListener('abort',finish);
            resolve();
          }
          signal.addEventListener('abort',finish,{once:true});
          session.controller.signal.addEventListener('abort',finish,{once:true});
          if (!checking()) finish();
        });
      },
      tripId: function () { return identity.tripId; }, activeOwnerId: function () { return identity.ownerId; }
    });
    if (pendingOnly && !service.hasPendingReceiptWork()) return null;
    var account = await cloud.getSession();
    if (!admitted() || String(account?.user?.id || '') !== identity.userId) throw new Error('AUTH_CONTEXT_CHANGED');
    return { service: service, context: context, admitted: admitted };
  }
  function draftValues(form) {
    return Object.fromEntries(Array.from(form.querySelectorAll('[data-b40-field]')).filter(function (node) {
      return !node.disabled;
    }).map(function (node) { return [node.dataset.b40Field, node.value]; }));
  }
  function expenseDigits(currency) {
    return /^[A-Z]{3}$/.test(currency) ?
      new Intl.NumberFormat('en',{style:'currency',currency}).resolvedOptions().maximumFractionDigits : 2;
  }
  function originalExpenseAmount(value,currency,expense) {
    return expense && currency===expense.currency && value===String(expense.amount);
  }
  function exactExpenseAmount(value,digits) {
    // Compare decimal digits before numeric conversion can hide an extra fractional digit.
    var match=/^(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(value);
    if (!match) return false;
    var fraction=match[2] || '', units=(match[1]+fraction).replace(/^0+/,'');
    var shift=digits+Number(match[3] || 0)-fraction.length;
    if (!units || units.length+shift>16 || units.length+shift<1) return false;
    if (shift<0 && /[1-9]/.test(units.slice(shift))) return false;
    var exact=shift<0 ? units.slice(0,shift) : units+'0'.repeat(shift);
    return Number.isSafeInteger(Number(exact)) && Number(value).toFixed(digits).replace('.','').replace(/^0+/,'')===exact;
  }
  function expenseValues(draft,editing) {
    var amount = Number(draft.amount), date = new Date(draft.date + 'T00:00:00Z');
    if (!Number.isFinite(amount) || amount <= 0 || !/^[A-Z]{3}$/.test(draft.currency) || !draft.category ||
        (!originalExpenseAmount(draft.amount,draft.currency,editing) && !exactExpenseAmount(draft.amount,expenseDigits(draft.currency))) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== draft.date)
      throw new Error('INVALID_EXPENSE');
    return { amount: amount, currency: draft.currency, category: draft.category, note: String(draft.note || '').trim().slice(0, 500), date: draft.date };
  }
  function receiptNotice(container) {
    // This is an early explanation only. The service rechecks admission at the write.
    try {
      var actor = active.identity?.userId;
      if (actor && document.head.querySelector('meta[name="travelmate-receipt-journal-v2"][content="qualified"]') &&
          typeof global.navigator?.locks?.request === 'function' && typeof global.indexedDB?.open === 'function' &&
          global.localStorage.getItem('travelmate-receipt-cleanup:' + encodeURIComponent(actor)) === null) return;
    } catch (_) { /* Inaccessible storage cannot support a receipt write. */ }
    var target = active.attachmentTarget;
    var original = target ? findExpense(reader.context()?.trip,target.id) : active.editExpense;
    var attached = original?.receiptLocalKey || original?.receiptPath || original?.receiptData;
    var message = attached ?
      'שמירת קבלות אינה זמינה בסביבה זו. אי אפשר לשנות כאן הוצאה עם קבלה קיימת.' : target ?
      'שמירת קבלות אינה זמינה בסביבה זו. אפשר לבדוק קובץ בטיוטה בלבד. ההוצאה הקיימת לא תשתנה.' :
      'שמירת קבלות אינה זמינה בסביבה זו. אפשר לבדוק קובץ בטיוטה, להסיר אותו ולשמור את ההוצאה בנפרד.';
    var hint=el('p','b40-note',message);
    hint.id='b40-receipt-availability';
    container.append(hint);
  }
  function expenseEntry(model) {
    header('31',active.editExpense?'עריכת הוצאה':'הוצאה מהירה','ההוצאה שלך, במטבע ובקטגוריה המתאימים');
    var form=el('form','b40-card b40-form');active.stage.append(form);
    if (active.related) {
      var source=el('p','b40-note','מקור הטיוטה · '+(active.related.sourceLabel || active.related.label));
      source.dataset.b40DraftSource=active.related.itemId;
      source.dataset.b40DraftSourceKind=active.related.kind;
      form.append(source);
    }
    var pair=el('div','b40-pair'), amount=control('input','amount','סכום','number'), currency=control('select','currency','מטבע');
    amount.input.inputMode='decimal';amount.input.required=true;
    function updatePrecision() {
      var code=currency.input.value, digits=expenseDigits(code);
      var unit=(10**-digits).toFixed(digits);
      // An untouched historical amount remains editable even if precision rules have changed.
      var keep=originalExpenseAmount(amount.input.value,code,session.editExpense) &&
        !exactExpenseAmount(amount.input.value,digits);
      amount.input.min=keep?'0':unit;
      amount.input.step=keep?'any':unit;
      amount.input.placeholder=(0).toFixed(digits);
    }
    var names=typeof Intl.DisplayNames==='function' ? new Intl.DisplayNames('he-IL',{type:'currency',fallback:'none'}) : null;
    option(currency.input,'','בחירת מטבע');
    codes(model).forEach(function(code){
      var label=names && /^[A-Z]{3}$/.test(code) ? names.of(code) : null;
      option(currency.input,code,label ? code+' · '+label : code);
    });
    currency.input.value=model.localCurrency || model.currency;
    pair.append(amount.field,currency.field);form.append(pair);
    var category=control('select','category','קטגוריה');option(category.input,'','בחירת קטגוריה');model.categories.forEach(function(c){option(category.input,c.name);});category.input.required=true;form.append(category.field);
    var note=control('input','note','תיאור ההוצאה','text');note.input.placeholder='על מה שילמנו?';note.input.maxLength=500;form.append(note.field);
    var datePair=el('div','b40-pair'), date=control('input','date','תאריך','date'), payment=control('select','payment','אמצעי תשלום');
    var now=new Date();date.input.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
    option(payment.input,'','לא זמין');payment.input.disabled=true;date.input.required=true;datePair.append(date.field,payment.field);form.append(datePair);
    receiptNotice(form);
    form.append(button('צילום / צירוף קבלה',function(n){
      if (active.saving || active.expenseAttempt) return;
      if (active.related?.kind==='transportActivity') { transportReceipt(active); return; }
      active.entryDraft=draftValues(form);
      show('33',n);
    },'b40-secondary','camera','receipt'));
    if (form.querySelector('#b40-receipt-availability'))
      form.querySelector('[data-b40-key="receipt"]').setAttribute('aria-describedby','b40-receipt-availability');
    var save=el('button','b40-primary','שמירת הוצאה');save.type='submit';save.prepend(icon('check'));save.setAttribute('aria-describedby','b40-status b40-save-note');form.append(save);
    var session=active, signal=session.screenController.signal;
    if (session.related) form.append(button('ביטול טיוטה',requestReturn,'b40-secondary','xmark','cancel-draft'));
    var localNote='שמירה תעדכן את ההוצאה במכשיר. סנכרון לענן מתבצע בנפרד.';
    function incompleteStage() {
      var attempt=session.expenseAttempt;
      return !session.editExpense && !attempt?.candidate && Boolean(attempt?.stagedReceipt || attempt?.localKey);
    }
    var stageNote='לא ניתן לאמת את מצב הקבלה. יש לחזור לתקציב ולבדוק את ההוצאות לפני שמירה נוספת.';
    var noteText=el('p','b40-note',session.draftReceipt ? 'קבלה נבחרה להוצאה. יש להמתין לאישור השמירה.' : localNote);
    var original = session.editExpense;
    var hasOriginalReceipt = Boolean(original?.receiptPath || original?.receiptLocalKey || original?.receiptData);
    if (session.draftReceipt) {
      var selected = el('p','b40-note',hasOriginalReceipt ? 'קובץ להחלפה בטיוטה · ' : 'קובץ בטיוטה · ');
      selected.append(el('bdi','',session.draftReceipt.name));
      form.append(selected,button('הסרת הקבלה מהטיוטה בלבד',function(discard){
        if (session.saving || session.expenseAttempt || !session.draftReceipt) return;
        session.draftReceipt=null;
        resumeDeferredReceipt(session);
        selected.remove();
        discard.remove();
        noteText.textContent=localNote;
        announce(hasOriginalReceipt ? 'הבחירה הוסרה מהטיוטה בלבד. הקבלה המקורית לא נמחקה.' : 'הקבלה הוסרה מהטיוטה בלבד. ההוצאה טרם נשמרה.');
        form.querySelector('[data-b40-key="receipt"]')?.focus({preventScroll:true});
      },'b40-link','xmark','discard-draft-receipt'));
    }
    noteText.id='b40-save-note';active.stage.append(noteText);
    var completed=false;
    // On a double press Chromium can move focus from the disabled submit
    // control to the surrounding main, outside the dialog.
    save.addEventListener('pointerdown',function(event){
      if (session.saving && save.disabled) event.preventDefault();
    },{signal:signal});
    form.addEventListener('submit',async function(e){
      e.preventDefault();
      if(completed || incompleteStage() || active!==session || signal.aborted || session.saving || !current(undefined,true))return;
      if (!expenseServiceAvailable(session)) { unavailable(); return; }
      // A queued trip mutation can dispatch and settle at any await below.
      // Keep the draft in authorizable editing state until its proof returns.
      if (!session.retryOnly && (session.draftReceipt || !hasOriginalReceipt)) {
        var head=reader.context()?.trip;
        // A pending receipt on any expense can reverify the entire budget.
        var verifyingReceipts=session.editExpense?.receiptPending ||
          (Array.isArray(head?.expenses) && head.expenses.some(row=>row?.receiptPending && row.receiptLocalKey));
        if (verifyingReceipts && head?.syncMutationId && (head.syncDispatch==='queued' || head.syncDispatch==='attempted')) {
          announce('הטיוטה נשארה פתוחה. לאחר אישור הסנכרון של הטיול אפשר לשמור שוב את ההוצאה.');
          return;
        }
      }
      var values;
      try { values=session.retryOnly ? session.expenseAttempt.input : expenseValues(draftValues(form),session.editExpense); } catch (error) { announce('יש להזין פרטי הוצאה תקינים.'); return; }
      session.saving=true;
      var saveRoute=location.href, saveCloud=global.TravelMateCloud;
      var restoreSaveFocus=form.contains(document.activeElement);
      announce('השמירה מתבצעת. יש להמתין לאישור.');
      var disabled=Array.from(form.querySelectorAll('input,select,button')).filter(function(node){return !node.disabled;});
      disabled.forEach(function(node){node.disabled=true;});
      form.setAttribute('aria-busy','true');
      try {
        var owned=await expenseService(session, signal);
        if (!session.expenseAttempt) session.expenseAttempt={id:session.editExpense?.id ?? crypto.randomUUID(),input:values};
        session.expenseAttempt.input=values;
        var savedExpense=await owned.service.saveExpense(owned.context, session.expenseAttempt, values, session.editExpense, session.draftReceipt);
        if (!owned.admitted()) return;
        var resumeReceipt=Boolean(session.draftReceipt);
        // A related draft may stay mounted until the browser completes Back.
        completed=true;
        if (session.related) session.related.finish(relatedResult(savedExpense?.id,saveCloud,session.identity));
        clearDraft();
        returnFromSubview();
        if (active===session) {
          announce(localExpenseMessage);
          var savedRoute=reader.context();
          if (savedExpense && reader.same(session.identity,savedRoute) && savedRoute.trip) {
            session.expenseNotice={id:savedExpense.id,digest:savedExpense.receiptContentDigest,
              pending:!!savedExpense.receiptPending,mutation:savedRoute.trip.syncMutationId,text:localExpenseMessage};
            refreshExpenseNotice(session);
          }
        }
        if (resumeReceipt) {
          session.saving=false;
          void resumeReceiptSync(session);
        }
      } catch (error) {
        var partialMessage;
        if (error?.localWriteOutcome==='PARTIAL' && active===session && !signal.aborted &&
            global.TravelMateNext25Source?.ownerBudgetCurrent?.()===true &&
            saveRoute===location.href && saveCloud===global.TravelMateCloud &&
            saveCloud.currentUserId()===session.identity.userId && saveCloud.currentIdentityGeneration()===session.identity.generation) {
          partialMessage='שמירת ההוצאה הושלמה רק בחלקה. לא ניתן לאמת איזו גרסה נשמרה.';
        }
        if (active===session && !signal.aborted && current(partialMessage)) {
          var uncertain=Boolean(session.expenseAttempt?.candidate) && error?.localWriteOutcome!=='NOT_WRITTEN';
          session.retryOnly=Boolean(session.expenseAttempt?.candidate);
          // An edited receipt may already have a recovery record. Keep its existing retry path.
          if (session.editExpense && (session.expenseAttempt?.stagedReceipt || session.expenseAttempt?.localKey))
            form.querySelector('[data-b40-key="discard-draft-receipt"]')?.remove();
          if (!session.retryOnly && !incompleteStage()) session.expenseAttempt=null;
          if (incompleteStage()) {
            noteText.textContent=stageNote;
            announce(stageNote);
          } else if (!session.retryOnly && error?.message==='EXPENSE_SELECTION_CHANGED') {
            changedExpense();
          } else if (error?.message==='RECEIPT_WAIT_FOR_TRIP') {
            announce('הטיוטה נשארה פתוחה. לאחר אישור הסנכרון של הטיול אפשר לשמור שוב את ההוצאה.');
          } else if (!session.retryOnly && (session.draftReceipt || hasOriginalReceipt) &&
              error?.message==='RECEIPT_JOURNAL_TRANSITION_PENDING') {
            announce(hasOriginalReceipt
              ? 'לא ניתן לשמור שינויים בהוצאה עם קבלה בסביבה זו. הטיוטה נשארה פתוחה והקבלה המקורית לא הוחלפה.'
              : 'לא ניתן לשמור קבלה בסביבה זו. הטיוטה נשמרה בטופס בלבד. אפשר להסיר את הקבלה מהטיוטה ולשמור בנפרד את ההוצאה.');
          } else {
            if (session.retryOnly) noteText.textContent=uncertain
              ? 'מצב השמירה עדיין לא ידוע. לחיצה נוספת תבדוק את אותה הוצאה ותנסה לשמור אותה אם טרם נשמרה.'
              : 'הפרטים נעולים לניסיון נוסף של אותה הוצאה. אפשר ללחוץ שוב על שמירת הוצאה.';
            announce(uncertain ? 'השמירה דורשת אימות. ניתן לנסות שוב את אותה פעולה.' : 'לא ניתן לשמור כעת. הטיוטה נשארה פתוחה.');
          }
        }
      } finally {
        session.saving=false;
        form.removeAttribute('aria-busy');
        if(!completed && active===session && !signal.aborted) {
          disabled.forEach(function(node){node.disabled=Boolean(incompleteStage() || (session.retryOnly && node!==save));});
          if (restoreSaveFocus && !save.disabled && document.activeElement===document.body) save.focus();
        }
      }
    },{signal:signal});
    if (active.entryDraft) ['amount','currency','category','note','date'].forEach(function(k){
      if (!Object.hasOwn(active.entryDraft,k)) return;
      var n=form.querySelector('[data-b40-field="'+k+'"]'), value=active.entryDraft[k];
      if (!n || n.disabled || value==null) return;
      if (n.tagName==='SELECT' && value && !Array.from(n.options).some(function(o){return o.value===value;})) option(n,value);
      n.value=value;
    });
    updatePrecision();
    if (incompleteStage()) {
      noteText.textContent=stageNote;
      form.querySelectorAll('input,select,button').forEach(function(node){node.disabled=true;});
    }
    currency.input.addEventListener('change',updatePrecision,{signal});
    amount.input.addEventListener('input',updatePrecision,{signal});
  }
  function budgetSettings(model) {
    header('15-settings','עריכת תקציב','מסגרת התקציב של הטיול');
    var session=active, signal=session.screenController.signal, baseline=reader.context()?.trip;
    var store=global.TravelMateTripStore, binding=baseline && store?.captureEditScope(baseline);
    var form=card(), controls=el('form','b40-form');
    form.append(controls);
    var mode=control('select','budgetMode','סוג מסגרת התקציב');
    option(mode.input,'unset','לא הוגדר');option(mode.input,'amount','סכום מוגדר');option(mode.input,'unlimited','ללא הגבלה');
    mode.input.value=model.mode==='zero'?'amount':model.mode;
    var amount=control('input','budgetAmount','מסגרת תקציב ('+model.currency+')','number');
    amount.input.min='0';amount.input.step='any';amount.input.required=true;
    amount.input.value=Number.isFinite(model.limit)?model.limit:'';
    function toggleAmount(){amount.field.hidden=mode.input.value!=='amount';amount.input.disabled=amount.field.hidden;}
    toggleAmount();
    mode.input.addEventListener('change',toggleAmount,{signal:signal});
    var save=el('button','b40-primary','שמירת התקציב');save.type='submit';
    save.setAttribute('aria-describedby','b40-status');
    function staleBudget(){
      announce('לא ניתן לשמור את התקציב כעת. בדקו את הטיוטה לפני פתיחת התקציב מחדש.');
      session.status.scrollIntoView({block:'center',behavior:'instant'});
    }
    controls.append(mode.field,amount.field,save);
    controls.addEventListener('submit',async function(event){
      event.preventDefault();
      if(!binding || active!==session || signal.aborted || session.saving)return;
      var latest=current();
      if(!latest)return;
      if(latest.currency!==model.currency)return staleBudget();
      if(!['amount','unlimited','unset'].includes(mode.input.value)){
        announce('יש לבחור מסגרת תקציב.');
        mode.input.focus();
        return;
      }
      var specified=mode.input.value==='amount', unlimited=mode.input.value==='unlimited';
      var entered=amount.input.valueAsNumber, quote=latest.quote, euro=reader.convert(entered,model.currency,'EUR',quote);
      if(specified && (!Number.isFinite(euro) || euro<0)){
        announce('שמירת סכום במטבע זה דורשת שער המרה מאומת.');
        return;
      }
      session.saving=true;save.disabled=true;
      controls.setAttribute('aria-busy','true');
      amount.input.disabled=mode.input.disabled=true;
      try {
        if(active!==session || signal.aborted || !current())return;
        var draft={budgetSpecified:specified,budgetUnlimited:unlimited};
        if(specified) {
          draft.budget=euro;
          draft.budgetFx={enteredAmount:entered,enteredCurrency:model.currency,storedCurrency:'EUR',
            eurToEnteredCurrencyRate:model.currency==='EUR'?1:entered===0?null:quote.rates[model.currency],
            rateDate:model.currency==='EUR'||entered===0?null:quote.date,
            source:model.currency==='EUR'?'identity':entered===0?'zero-amount':quote.source,
            sourceUrl:model.currency==='EUR'||entered===0?null:quote.sourceUrl || null,
            retrievedAt:model.currency==='EUR'||entered===0?null:quote.savedAt,stale:false};
        }
        var saved=await store.saveOwnedBudgetSettings(baseline,draft,binding.options,function(){
          if (active!==session || signal.aborted) return false;
          var confirmed=current();
          if (!confirmed || confirmed.currency!==model.currency) return false;
          if (!specified || entered===0 || model.currency==='EUR') return true;
          // The owner lock can outlive the quote that produced the submitted EUR amount.
          var live=confirmed.quote, used=draft.budgetFx;
          return !!live && live.savedAt===used.retrievedAt && live.date===used.rateDate &&
            live.source===used.source && (live.sourceUrl || null)===used.sourceUrl &&
            live.rates[model.currency]===used.eurToEnteredCurrencyRate;
        });
        if(active!==session || signal.aborted || !current())return;
        if(!binding.admitted(saved))throw new Error('BUDGET_SAVE_UNCONFIRMED');
        returnFromSubview();
        announce(saved.syncMutationId?'התקציב נשמר במכשיר. הסנכרון לענן ממתין לאישור.':'מסגרת התקציב תואמת לשמירה הקיימת.');
      } catch(error) {
        if(active===session && !signal.aborted && current()){
          if(['REBASE_REQUIRED','TRIP_FIELD_CONFLICT'].includes(error?.code || error?.message))return staleBudget();
          announce('לא ניתן לשמור את התקציב כעת. אפשר לנסות שוב.');
        }
      } finally {
        session.saving=false;save.disabled=false;
        controls.setAttribute('aria-busy','false');
        mode.input.disabled=false;
        toggleAmount();
      }
    },{signal:signal});
  }
  function converter(model, entered) {
    header('32','מחשבון המרת מטבע','המטבע המקומי והמטבע שלך — בהקשר הטיול');
    var box=card(), intro=el('div','b40-intro'), pairLabel=el('bdi','','המרת מטבע');
    var explanation=el('p'), helpText, sameHelp='כשבוחרים אותו מטבע אין צורך בשער המרה.';
    var missingHelp='בהיעדר שער מאומת התוצאה אינה מחושבת. אין שימוש בשער לדוגמה.';
    intro.append(icon('right-left'),el('h2'),explanation);
    intro.querySelector('h2').append(pairLabel);
    box.append(intro);
    var amount=control('input','fxAmount','סכום במטבע המקור','number');amount.input.min='0';amount.input.step='any';amount.input.inputMode='decimal';amount.input.placeholder='0.00';box.append(amount.field);
    var from=control('select','fxFrom','מטבע מקור'), direction=control('select','direction','כיוון ההמרה');
    var own='ILS', optionSignature='';
    // Price availability can change mid-calculation. Keep the choices, never an old rate.
    const sessionCodes=new Set();
    function optionsFor(latest) {
      for(const code of codes(latest))sessionCodes.add(code);
      // Add validated choices only. calculate() still prices both legs from one table.
      if(latest.converterAlternate)for(const code of codes({quote:latest.converterAlternate}))sessionCodes.add(code);
      return Array.from(sessionCodes);
    }
    box.append(from.field,direction.field);
    function fillDirections(latest, preferred) {
      var origin=from.input.value, local=latest.localCurrency;
      direction.input.replaceChildren();
      option(direction.input,'','בחירת כיוון ההמרה');
      direction.input.disabled=!origin;
      if(!origin)return;
      var available=optionsFor(latest).map(function (target) { return origin+':'+target; });
      var reverse=origin===local ? own+':'+local : origin===own ? local+':'+own : '';
      if(local && local!==own && reverse)available.push(reverse);
      available.forEach(function (pair) { option(direction.input,pair,pair.replace(':',' → ')); });
      var defaultPair=local && origin+':'+(origin===own?(local!==own ? local : 'EUR'):own);
      direction.input.value=preferred==null ? (available.includes(defaultPair)?defaultPair:'') :
        (available.includes(preferred)?preferred:'');
    }
    function refreshChoices(latest) {
      var choices=optionsFor(latest);
      var signature=[latest.localCurrency,...choices].join(':');
      if(optionSignature===signature)return;
      const initial=!optionSignature;
      optionSignature=signature;
      var origin=from.input.value, pair=direction.input.value;
      from.input.replaceChildren();
      option(from.input,'','בחירת מטבע מקור');
      choices.forEach(function (code) { option(from.input,code); });
      if(initial && entered && choices.includes(entered.from) && choices.includes(entered.to)){
        amount.input.value=entered.amount;
        from.input.value=entered.from;
        fillDirections(latest,entered.from+':'+entered.to);
      }else{
        from.input.value=initial ? latest.localCurrency || '' : (choices.includes(origin)?origin:'');
        fillDirections(latest,initial?undefined:pair);
      }
    }
    var result=el('output','b40-result');result.setAttribute('aria-live','polite');result.append(el('small','','תוצאת ההמרה'),el('strong','','ממתין לסכום'));box.append(result);
    var unitRate=el('bdi','b40-unit-rate');unitRate.dir='ltr';result.append(unitRate);
    var source=el('p','b40-note');box.append(source);
    function calculate() {
      var m=current();if(!m)return;
      refreshChoices(m);
      var selected=direction.input.value.split(':'), raw=amount.input.value.trim(), value=raw===''?null:Number(raw);
      pairLabel.textContent=selected.length===2 ? selected.join(' ↔ ') : 'המרת מטבע';
      swap.disabled=selected.length!==2 || selected[0]===selected[1] || !sessionCodes.has(selected[1]);
      locationNote.hidden=Boolean(m.localCurrency);
      var rate=m.quote || m.fxEstimate;
      // Price both legs from one current publication. Preserve the original
      // source, date, estimates and same-currency behavior when no switch is needed.
      if (m.quote && m.converterAlternate && selected.length===2 && selected[0]!==selected[1]) {
        var covers=function(q){return selected.every(code=>code==='EUR' || Object.hasOwn(q.rates,code));};
        if (!covers(m.quote) && covers(m.converterAlternate)) rate=m.converterAlternate;
      }
      var invalid = amount.input.validity.badInput || (value !== null && (!Number.isFinite(value) || value < 0));
      if (invalid) amount.input.setAttribute('aria-invalid', 'true');
      else amount.input.removeAttribute('aria-invalid');
      var converted = !invalid && value !== null ? budget.convert(value,selected[0],selected[1],rate) : null;
      var unit = selected.length===2 ? budget.convert(1,selected[0],selected[1],rate) : null;
      var priced = Number.isFinite(unit) && unit>0;
      if (!priced && value!==0) converted=null;
      var quoteState=invalid?'invalid':raw===''?'empty':converted==null?'unavailable':'ready';
      result.dataset.quoteState=quoteState;
      unitRate.textContent=priced && quoteState==='ready' ? '1 '+selected[0]+' = '+
        new Intl.NumberFormat('he-IL',{maximumSignificantDigits:6}).format(unit)+' '+selected[1] : '';
      unitRate.hidden=!unitRate.textContent;
      var message = invalid ? 'סכום לא תקין' : raw === '' ? 'ממתין לסכום' :
        selected.length !== 2 ? 'בחרו מטבע מקור ויעד' : converted == null ? 'ממתין לשער מאומת' : budget.money(converted,selected[1]);
      result.querySelector('strong').textContent = message;
      var same=selected.length===2 && selected[0] && selected[0]===selected[1];
      explanation.textContent=same?sameHelp:'לפי מקור השער הקיים בטיול';
      if(helpText && active.status.textContent===helpText && helpText!==(same?sameHelp:missingHelp))announce('');
      helpText=same?sameHelp:missingHelp;
      source.dir=same?'ltr':'rtl';
      source.textContent=same ? 'המרה באותו מטבע · שער 1' :
        !priced && quoteState==='ready' && value===0 ? 'המרת אפס אינה דורשת שער. אין שער מאומת לצמד המטבעות.' : priced && rate ? (m.fxQuoteStatus==='stale'?'אומדן משער ישן מ־7 ימים · ':m.fxEstimate?'אומדן משער שמור · ':'')+
        rate.source+' · '+rate.date+' · עמלות אינן כלולות.' : 'אין שער עדכני עם מקור ותאריך מהשירות הקיים.';
    }
    var swap=button('היפוך מטבעות',function(){
      var latest=current(), selected=direction.input.value.split(':');
      if(!latest || selected.length!==2 || !selected.every(code=>sessionCodes.has(code)))return;
      from.input.value=selected[1];
      fillDirections(latest,selected[1]+':'+selected[0]);
      calculate();
    },'b40-secondary','right-left');
    box.append(swap,button('חישוב המרה',calculate,'b40-primary','right-left'));
    box.append(button('מצב ללא שער עדכני',function(){announce(helpText);},'b40-link','caret-left'));
    var signal=active.screenController.signal;
    // A resumed tab can become visible without a focus, input or network event.
    // Re-read both the owner lease and quote age before retaining the result.
    global.addEventListener('visibilitychange',function(){
      if (!document.hidden) calculate();
    },{capture:true,signal:signal});
    amount.input.addEventListener('input',calculate,{signal:signal});
    from.input.addEventListener('change',function () {
      var latest=current();if(!latest)return;
      fillDirections(latest);
      calculate();
    },{signal:signal});
    direction.input.addEventListener('change',function () {
      var latest=current();if(!latest)return;
      var pair=direction.input.value, origin=pair.split(':')[0];
      if(origin && origin!==from.input.value){from.input.value=origin;fillDirections(latest,pair);}
      calculate();
    },{signal:signal});
    var locationNote=el('p','b40-note','מטבע היעד אינו זמין כרגע. בחרו את מטבע המקור ואת מטבע היעד להמרה.');
    box.append(locationNote);
    active.refreshFx=calculate;
    calculate();
  }
  function releaseFile() {
    if(!active)return;
    active.stage?.querySelector('[data-budget-receipt-download]')?.remove();
    if(active.fileUrl){URL.revokeObjectURL(active.fileUrl);active.fileUrl=null;}
    active.file=null;
  }
  function resumeDeferredReceipt(session) {
    if (!session.deferredReceipt) return;
    session.deferredReceipt=false;
    queueMicrotask(function () {
      if (active!==session || session.saving) return;
      if (session.syncingReceipt) session.receiptAckWhileBusy=true;
      else void resumeReceiptSync(session,true);
    });
  }
  function clearDraft() {
    if (!active) return;
    resumeDeferredReceipt(active);
    active.pausedEntry=null;
    active.entryDraft=null; active.draftReceipt=null; active.editExpense=null;
    active.expenseAttempt=null; active.retryOnly=false; active.attachmentTarget=null;
  }
  // Transport owns the parent overlay. Only the receipt picker is a detail;
  // history stores the navigation marker, never the file or form values.
  function transportReceipt(session) {
    function display(open) {
      if (active!==session || session.saving || !current()) return false;
      if (open) {
        var form=session.stage.querySelector('form.b40-form');
        if (session.screen!=='31' || !form || session.expenseAttempt) return false;
        session.entryDraft=draftValues(form);
        show('33');
        if (active!==session || session.screen!=='33') return false;
        session.transportBack=function(confirm) {
          if (session.receiptReturning || active!==session || !current()) return;
          session.receiptReturning=confirm?'confirm':'cancel';
          try { global.history.back(); }
          catch (_) { session.receiptReturning=null; announce('לא ניתן לחזור כעת. נסו שוב.'); }
        };
        return true;
      }
      if (!session.transportBack || !receiptReturnsToExpense()) return false;
      var confirmed=session.receiptReturning==='confirm';
      if (confirmed) session.draftReceipt=session.file;
      session.transportBack=null;
      session.receiptReturning=null;
      show('31');
      if (active!==session) return false;
      session.stage.querySelector(confirmed?'[data-b40-field="amount"]':'[data-b40-key="receipt"]')?.focus({preventScroll:true});
      return true;
    }
    if (!global.TravelMateHistory?.pushOverlayDetail?.('transport-item',display) && active===session)
      announce('פתיחת צירוף הקבלה נכשלה. הטיוטה נשארה בטופס.');
  }
  function receiptReturnsToExpense() {
    return active?.screen === '33' && Boolean(active.entryDraft) && active.attachmentTarget == null;
  }
  function receipt() {
    header('33','קבלה להוצאה','צילום או קובץ · מכל סוג הוצאה');
    var box=card(), intro=el('div','b40-intro');intro.append(icon('file-lines'),el('h2','','מצרפים מסמך להוצאה'),el('p','','לינה, תחבורה, קניות או כל קטגוריה אחרת'));box.append(intro,el('hr'));
    receiptNotice(box);
    var preview=el('div','b40-receipt-preview');
    var cameraHint=el('p','','אם המכשיר אינו תומך בצילום, ייפתח בורר קבצים.');
    function resetPreview() { preview.replaceChildren(icon('file-image'),el('h2','','מצרפים קבלה'),cameraHint); }
    resetPreview();box.append(preview);
    var chosen=el('p','b40-note');chosen.setAttribute('role','status');
    var cancelSelection = receiptReturnsToExpense()
      ? button('ביטול הצירוף וחזרה לטיוטה', returnFromSubview, 'b40-link', 'xmark', 'cancel-receipt')
      : null;
    if (cancelSelection) box.append(cancelSelection);
    function picker(capture) {
      var input=el('input','b40-file');input.type='file';input.accept=capture?'image/*':'image/*,application/pdf';input.tabIndex=-1;input.setAttribute('aria-label',capture?'צילום קבלה':'בחירת קבלה');
      if(capture)input.setAttribute('capture','environment');
      var session=active;
      input.addEventListener('change',function(){
        if(active!==session || !current() || session.saving || session.receiptReturning)return;
        var file=input.files && input.files[0];
        if(!file){chosen.textContent=active.file?'הבחירה הקודמת נשמרה.':'לא נבחר קובץ.';return;}
        if(!/^(image\/(jpeg|png|webp|gif|heic|heif)|application\/pdf)$/.test(file.type) || file.size<=0 || file.size>5*1024*1024){
          chosen.textContent='הקובץ אינו נתמך. בחרו תמונה או PDF עד 5MB.'+(active.file?' הבחירה הקודמת נשמרה.':'');
          input.value='';return;
        }
        releaseFile();resetPreview();
        active.file=file;chosen.textContent=file.name+' · נבחר במכשיר בלבד, לא נשמר ולא הועלה.';
        preview.replaceChildren(icon('file-circle-check'),el('strong','',file.name));
        if(/image\/(jpeg|png|webp|gif)$/.test(file.type)){
          active.fileUrl=URL.createObjectURL(file);var img=el('img');img.src=active.fileUrl;img.alt='תצוגה מקומית של הקבלה שנבחרה';preview.prepend(img);
        }
      },{signal:session.screenController.signal});
      box.append(input);return input;
    }
    var camera=picker(true), file=picker(false), actions=el('div','b40-pair');
    actions.append(button('צילום קבלה',function(){camera.click();},'b40-primary','camera'),button('בחירת קובץ',function(){file.click();},'b40-secondary','folder-open'));box.append(actions,chosen);
    var note=control('input','receiptNote','הערה לקבלה','text');note.input.placeholder='לדוגמה: מספר עסקה או שם בית העסק';note.input.placeholder='לא זמין';note.input.disabled=true;box.append(note.field,button('שמירת הקבלה',async function(){
      if(!current() || !active.file){announce('יש לבחור קבלה תחילה.');return;}
      if (active.attachmentTarget!=null) { await expenseAction('attach',active.attachmentTarget.id,active.attachmentTarget); return; }
      if (active.transportBack) { active.transportBack(true); return; }
      active.draftReceipt=active.file;show('31');active.stage.querySelector('[data-b40-field="amount"]')?.focus();
    },'b40-primary','check'));
    box.append(el('p','b40-note','הקבלה מצורפת לטיוטה ותישמר רק באישור שמירת ההוצאה. זיהוי תוכן אוטומטי אינו מופעל.'));
  }
  function savingForm() { return active?.saving && (active.screen==='31' || active.screen==='settings'); }
  function requestReturn() {
    if (savingForm()) {
      announce('השמירה מתבצעת. המתינו לסיום לפני החזרה.');
      return;
    }
    returnFromSubview();
  }
  function returnFromSubview() {
    if (receiptReturnsToExpense()) {
      if (active.transportBack) { active.transportBack(false); return; }
      show('31');
      active?.stage.querySelector('[data-b40-key="receipt"]')?.focus();
      return;
    }
    if(active?.overviewConverter){global.TravelMateHistory?.returnToOverview();return;}
    if (active?.related) { active.related.back(); return; }
    clearDraft();
    if(!active.listReturn){returnTo15(true);return;}
    var key=active.listReturn;active.listReturn=null;show('list');
    if(!active)return;
    var control=Array.from(active.stage.querySelectorAll('[data-b40-key]')).find(function(n){return n.dataset.b40Key===key;});
    control?.focus();
  }
  function expenseList(model) {
    header('70','הוצאות הטיול','רשימה, קטגוריות ומטבע מקור');
    var state=active.listView || (active.listView={sort:'newest',category:''});
    var box=card();box.classList.add('b70-summary');
    var intro=el('div','b70-total'), copy=el('div');
    copy.append(el('small','','סך ההוצאות'),el('bdi','',!model.expensesReady?'לא זמין':model.spent==null?'ממתין לשער מאומת':budget.money(model.spent,model.currency)));
    intro.append(copy,icon('credit-card'));box.append(intro);
    var filters=el('div','b40-pair'), sort=control('select','expenseSort','מיון'), category=control('select','expenseCategory','קטגוריה');
    option(sort.input,'newest','חדש לישן');option(sort.input,'oldest','ישן לחדש');sort.input.value=state.sort;
    var group=function(e){return String(e.category || '').trim() || 'ללא קטגוריה';};
    option(category.input,'','הכול');
    Array.from(new Set(model.expenses.map(group))).sort(function(a,b){return a.localeCompare(b,'he');}).forEach(function(name){option(category.input,name);});
    category.input.value=state.category;state.category=category.input.value;
    filters.append(sort.field,category.field);box.append(filters);
    box.append(button('מחשבון מטבע',function(n){show('32',n);},'b40-link b70-fx','right-left','fx70'));
    var records=el('section','b70-expense-list');records.setAttribute('aria-label','רשימת הוצאות');active.stage.append(records);
    var date=function(e){return /^\d{4}-\d{2}-\d{2}$/.test(e.date || '')?e.date:'';};
    var refresh=new AbortController();active.screenController.signal.addEventListener('abort',function(){refresh.abort();},{once:true});
    function render(announceCount){
      refresh.abort();refresh=new AbortController();records.replaceChildren();
      var rows=model.expenses.filter(function(e){return !state.category || group(e)===state.category;});
      rows.sort(function(a,b){var ad=date(a),bd=date(b);return ad&&bd?(state.sort==='oldest'?ad.localeCompare(bd):bd.localeCompare(ad)):ad?-1:bd?1:0;});
      rows.forEach(function(e){
        var row=el('article','b70-expense'), badge=el('div','b70-badge'), content=el('div','b70-copy'), meta=el('div','b70-meta');
        badge.append(icon('credit-card'));badge.setAttribute('aria-hidden','true');
        content.append(el('h2','',e.note || group(e)));
        meta.append(el('bdi','',budget.money(e.amount,e.currency)));if(date(e))meta.append(el('time','',date(e)));meta.append(el('span','',group(e)));content.append(meta);
        if(e.id!=null){
          var details=button('פרטי הוצאה',function(n){show('detail',n,e.id);},'b40-link','chevron-left','expense70:'+e.id,refresh.signal);
          details.setAttribute('aria-label',['פרטי הוצאה',e.note || group(e),budget.money(e.amount,e.currency),date(e)].filter(Boolean).join(' · '));
          content.append(details);
        }
        row.append(badge,content);records.append(row);
      });
      if(!rows.length)records.append(el('p','b40-note',!model.expensesReady?'נתוני ההוצאות אינם זמינים כעת.':state.category?'אין הוצאות בקטגוריה זו.':'עדיין לא נשמרו הוצאות.'));
      if(announceCount)announce('הוצאות מוצגות: '+rows.length);
    }
    var signal=active.screenController.signal;
    sort.input.addEventListener('change',function(){state.sort=sort.input.value;render(true);},{signal:signal});
    category.input.addEventListener('change',function(){state.category=category.input.value;render(true);},{signal:signal});
    render(false);
    active.stage.append(button('הוספת הוצאה מהירה',function(n){show('31',n);},'b40-primary b70-add','plus','add70'));
    if(model.expensesReady && model.spent==null)active.stage.append(el('p','b40-note','ההוצאות מוצגות במטבע המקור. הסכום הכולל ממתין לשער המרה מאומת.'));
  }
  function findExpense(trip,id) {
    var rows=trip?.expenses;
    if (!Array.isArray(rows) || id==null) return null;
    var matches=rows.filter(function(row){return row?.id!=null && String(row.id)===String(id);});
    return matches.length===1 ? matches[0] : null;
  }
  function stillSelected(target,expense) {
    return !!target && !!expense && target.record===JSON.stringify(expense);
  }
  function changedExpense() { announce('ההוצאה השתנתה. חזרו לרשימה ובחרו את ההוצאה מחדש.'); }
  function listing(model, id, detailTrip) {
    header(id==='detail'?'15-detail':'15-list',id==='detail'?'פרטי הוצאה':id==='categories'?'פירוט לפי קטגוריות':'כל ההוצאות','נתונים שנשמרו בטיול');
    var box=card();
    if(id==='categories')model.categories.forEach(function(c){box.append(el('h2','',c.name),el('bdi','',budget.money(c.amount,model.currency)));});
    else {
      var records=id==='detail'?model.expenses.filter(function(e){return e.id!=null && String(e.id)===active.expenseId;}):model.expenses;
      var selected;
      if (id==='detail' && records.length) {
        // Pin only the chosen expense. A concurrent edit to another row is harmless.
        var raw=findExpense(detailTrip,active.expenseId);
        if (records.length!==1 || !raw) {
          box.append(el('p','b40-note','לא ניתן לזהות את ההוצאה באופן חד־משמעי. חזרו לרשימה ובדקו את הנתונים.'));
          if (records.length===1) return;
        } else active.detailTarget=selected={id:raw.id,record:JSON.stringify(raw)};
      }
      records.forEach(function(e){
        var row=el('article','b40-expense');row.append(el('h2','',e.note || e.category || 'הוצאה'),el('p','',[e.date,e.category].filter(Boolean).join(' · ')),el('bdi','',budget.money(e.amount,e.currency)));
        if(id==='detail' && !selected) { box.append(row); return; }
        if(id==='detail'){
          var receiptStatus=e.receiptRestricted?'הקבלה פרטית לחשבון שהעלה אותה.':
            e.receiptPending?'הקבלה ממתינה לסנכרון.':e.hasReceiptFileReference?'רשומה קבלה להוצאה':
              e.hasReceipt?'הקובץ אינו זמין לפתיחה.':'לא רשומה קבלה להוצאה';
          row.append(el('p','',receiptStatus));
          if(e.hasReceiptFileReference && !e.receiptRestricted)row.append(button('פתיחת קבלה',function(){expenseAction('open',e.id,selected);},'b40-secondary','file-lines','openReceipt'));
          row.append(button('צירוף קבלה',function(){
            if (active.saving) return;
            if (!stillSelected(selected,findExpense(reader.context()?.trip,e.id))) return changedExpense();
            clearDraft();active.attachmentTarget=selected;show('33');
          },'b40-secondary','camera','attachReceipt'),
            button('עריכת הוצאה',function(){expenseAction('edit',e.id,selected);},'b40-secondary','pen','editExpense'),
            button('מחיקת הוצאה',function(){expenseAction('delete',e.id,selected);},'b40-secondary','trash','deleteExpense'));
        }else if(e.id!=null)row.append(button('פרטי הוצאה',function(n){show('detail',n,e.id);},'b40-link','chevron-left'));
        box.append(row);
      });
      if(!records.length)box.append(el('p','b40-note',id==='detail'?'ההוצאה אינה זמינה בטיול הנוכחי.':model.expensesReady?'עדיין לא נשמרו הוצאות.':'נתוני ההוצאות אינם זמינים כעת.'));
    }
  }
  async function expenseAction(action,id,target) {
    var session=active, signal=session.screenController.signal;
    if (session.saving || !current()) return;
    if (!stillSelected(target,findExpense(reader.context()?.trip,id))) return changedExpense();
    var selectedFile=action==='attach' ? session.file : null;
    if (action==='delete' && !global.confirm('למחוק את ההוצאה מהתקציב?')) return;
    session.saving=true;
    if (action==='open' || action==='download') announce('');
    try {
      var owned=await expenseService(session,signal);
      if (!owned.admitted()) return;
      var expense=findExpense(owned.service.ownedTrip(owned.context),id);
      if (!stillSelected(target,expense)) return changedExpense();
      if (action==='edit' || action==='attach') {
        clearDraft();session.editExpense=expense;session.entryDraft=expense;session.draftReceipt=selectedFile;
        show('31');session.stage.querySelector('[data-b40-field="amount"]')?.focus();return;
      }
      if (action==='delete') {
        await owned.service.persistReceiptRemoval(owned.context,expense);
        if (!owned.admitted()) return;
        returnFromSubview();announce('ההוצאה הוסרה במכשיר. הסנכרון לענן ממתין לאישור.');return;
      }
      var blob=await owned.service.receiptBlob(expense);
      if (!owned.admitted()) return;
      var latest=findExpense(owned.service.ownedTrip(owned.context),id);
      if (!blob || !stillSelected(target,latest)) throw new Error('RECEIPT_NOT_AVAILABLE');
      if (action==='download') {
        var url=URL.createObjectURL(blob);
        var download=el('a');download.href=url;download.download=expense.receiptName || 'receipt';
        try { download.click(); }
        finally { global.setTimeout(function(){URL.revokeObjectURL(url);},60000); }
        return;
      }
      releaseFile();
      var link=button('הורדת הקבלה',function(){void expenseAction('download',id,target);},'b40-link');
      link.dataset.budgetReceiptDownload='';
      session.stage.append(link);link.focus();
    } catch (error) {
      if(active===session && !signal.aborted && current())
        announce(error.message==='RECEIPT_OWNER_MISMATCH'?'לא ניתן לאמת גישה לקבלה בחשבון זה.':'לא ניתן להשלים את הפעולה כעת. יש לבדוק את מצב החשבון והסנכרון.');
    } finally {
      session.saving=false;
      // Owner refreshes can arrive while the receipt operation holds the busy flag.
      // Re-read only a still-mounted read view, never an editor opened meanwhile.
      if (active===session && session.stage.isConnected && !session.controller.signal.aborted &&
          ['list','categories','detail'].includes(session.screen)) {
        var model=current();
        if (model && session===active) {
          var ownDetail=!signal.aborted && session.detailTarget===target;
          var changed=session.screen==='detail' && session.detailTarget &&
            !stillSelected(session.detailTarget,findExpense(reader.context()?.trip,session.expenseId));
          if (changed || passiveProjection(session,model)!==session.passiveProjection) {
            show(session.screen,null,session.expenseId,true);
            if (changed && ownDetail && active===session && session.screen==='detail') changedExpense();
          }
        }
      }
    }
  }
  async function resumeReceiptSync(session, pendingOnly, reconnect) {
    if (active!==session || session.saving || session.syncingReceipt || global.navigator?.onLine===false ||
        !expenseServiceAvailable(session)) return;
    var signal=session.controller.signal;
    // A cold mount may precede owner projection. Keep one pending check
    // on this view only. Ordinary redraws must not retry an admitted check.
    var route=reader.context();
    if (!reader.same(session.identity,route)) return;
    session.waitingForReceiptProjection=route.authority!=='available' || !route.trip;
    if (session.waitingForReceiptProjection) return;
    session.syncingReceipt=true;
    session.checkingReconnect=!!reconnect;
    try {
      var owned=await expenseService(session,signal,pendingOnly);
      if (!owned) return;
      await owned.service.syncPendingReceipts();
      await owned.service.flushReceiptCleanup();
    } catch (error) { /* The persisted local receipt remains pending. */ }
    finally {
      session.syncingReceipt=false;
      session.checkingReconnect=false;
      if (session.receiptAckWhileBusy || session.waitingForReceiptProjection) {
        session.receiptAckWhileBusy=false;
        void resumeReceiptSync(session,true);
      }
    }
  }
  function prepareOverviewConverter(opener){
    var model=reader?.snapshot();
    if(!model||!opener?.isConnected||opener.hidden||!opener.matches('[data-overview-converter-open]')||
       document.body.dataset.tripView!=='overview')return false;
    var intent={model:model,opener:opener};
    overviewConverterIntent=intent;
    // The existing document click owner consumes the intent after the anchor listener.
    setTimeout(function(){if(overviewConverterIntent===intent)overviewConverterIntent=null;},0);
    return true;
  }
  // The Overview shortcut can arrive before the first owner projection. Keep
  // the destination only while this untouched budget visit is waiting for it.
  function waitForConverter(session,intent) {
    if (session.screen!=='15' || session.related || session.resumeConverter ||
        document.body.dataset.tripView!=='budget' || document.hidden || global.navigator?.onLine===false) return;
    var route=location.href, cloud=global.TravelMateCloud, focus=document.activeElement;
    var message='ממתינים לאימות התקציב לפני פתיחת הממיר. אפשר לחזור לסקירה.';
    var signal=session.screenController.signal;
    function cancel() {
      session.resumeConverter=null;
      if(session.status.textContent===message)session.status.textContent='';
    }
    session.resumeConverter=function() {
      cancel();
      if(active!==session || session.screen!=='15' || signal.aborted || document.hidden ||
          document.body.dataset.tripView!=='budget' || location.href!==route || global.TravelMateCloud!==cloud ||
          !session.stage.isConnected || session.stage.closest('[inert],[hidden]') ||
          document.activeElement!==focus || !intent.opener.isConnected || intent.opener.hidden) return false;
      openScreen('32',null,null,false,intent);
      return active!==session || session.screen==='32';
    };
    ['pointerdown','click','keydown','wheel','visibilitychange'].forEach(function(name){
      document.addEventListener(name,cancel,{capture:true,signal:signal,once:true});
    });
    global.addEventListener('blur',cancel,{signal:signal,once:true});
    global.addEventListener('offline',cancel,{signal:signal,once:true});
    signal.addEventListener('abort',cancel,{once:true});
    announce(message);
  }
  function show(id,trigger,expenseId,passiveRefresh) {
    return openScreen(id,trigger,expenseId,passiveRefresh);
  }
  function openScreen(id,trigger,expenseId,passiveRefresh,resuming) {
    if(!active || !['31','32','33','list','detail','categories','settings'].includes(id))return;
    var c=current();if(!c)return;
    if(id==='32'&&!trigger&&(overviewConverterIntent||resuming)){
      var intent=resuming||overviewConverterIntent;overviewConverterIntent=null;
      if(!intent.opener.isConnected||intent.opener.hidden||!reader.same(c,intent.model))return;
      if(suspended(c)){
        if(!resuming)waitForConverter(active,intent);
        return;
      }
      active.overviewConverter=true;
    }
    if(suspended(c))return;
    const entered=id==='32' && active.screen==='15' && trigger?.matches('[data-b15-action="convert"]') ? active.quickFx?.input : null;
    if(active.screen==='15')active.returnKey=id==='31'?'add':id==='32'?'convert':id==='detail'?'expense:'+expenseId:id;
    if(active.screen==='list' && trigger && ['31','32','detail'].includes(id))active.listReturn=trigger.dataset.b40Key;
    if(id==='31' && trigger && active.screen!=='detail')clearDraft();
    if(id==='detail')active.expenseId=String(expenseId);
    var previousFocus=passiveRefresh && active.stage.contains(document.activeElement) ? document.activeElement : null;
    var focusKey=previousFocus?.dataset.b40Key, field=previousFocus?.dataset.b40Field;
    var scroll=passiveRefresh ? active.stage.scrollTop : null;
    if(!clearStage(id))return;
    if(!passiveRefresh && !active.historyOpen && !active.related && !active.overviewConverter) {
      active.historyOpen=true;
      global.TravelMateHistory?.pushOverlay('budget-subview', onHistoryBack);
    }
    var detail=id==='detail' ? reader.detailSnapshot(active.identity) : null;
    if (id==='detail' && (!detail || suspended(detail.model))) { show15();return; }
    var model=detail ? detail.model : c;
    if(id==='31')expenseEntry(model);else if(id==='32')converter(model,entered);else if(id==='33')receipt();else if(id==='list')expenseList(model);else if(id==='settings')budgetSettings(model);else listing(model,id,detail?.trip);
    active.passiveProjection=passiveProjection(active,model);
    if (passiveRefresh) {
      if (previousFocus) {
        var replacement=Array.from(active.stage.querySelectorAll('[data-b40-key],[data-b40-field]')).find(function(control){
          return Boolean(focusKey && control.dataset.b40Key===focusKey || field && control.dataset.b40Field===field);
        });
        (replacement || active.stage.querySelector('h1'))?.focus({preventScroll:true});
      }
      active.stage.scrollTop=scroll;
      return;
    }
    var initialField=active.overviewConverter?'fxAmount':id==='31'&&trigger?.matches('[data-b15-add],[data-b40-key="add70"]')?'amount':null;
    var initialControl=initialField && active.stage.querySelector('[data-b40-field="'+initialField+'"]:enabled');
    if(initialControl)initialControl.focus();else focusHeading();
  }

  function setDialog(on) {
    var stage = active.stage;
    if (on && !active.related) {
      stage.setAttribute('role','dialog');
      stage.setAttribute('aria-modal','true');
      stage.setAttribute('aria-label','פעולות תקציב');
    } else {
      stage.removeAttribute('role');
      stage.removeAttribute('aria-modal');
      stage.removeAttribute('aria-label');
    }
  }
  function returnTo15(restore, fromHistory) {
    if (!active) return;
    clearDraft();
    var hadSubview = active.historyOpen;
    active.historyOpen = false;
    show15(restore);
    if (hadSubview && !fromHistory) global.TravelMateHistory?.closeOverlay('budget-subview');
  }
  function onHistoryBack() {
    var session=active, entry=global.history?.state;
    // A view navigation also dismisses overlays, but still owns its overlay
    // entry. Only a real pop to the budget may back up one nested step.
    var budgetPop=entry?.travelMateTrip && entry.travelMateView==='budget' && !entry.travelMateOverlay;
    if (budgetPop && session?.pausedEntry) {
      session.pausedEntry.back=true;
      session.historyOpen=false;
      return;
    }
    var nested=budgetPop && !session?.saving && (receiptReturnsToExpense() || session?.listReturn);
    if (!savingForm() && !nested) { returnTo15(true,true); return; }
    if (!session || !current()) return;
    requestReturn();
    if (active!==session) return;
    var signal=session.screenController.signal;
    session.historyOpen=false;
    // The history owner clears callbacks after dismissal. Re-arm only the
    // surviving draft or list, with no private state in browser history.
    queueMicrotask(function(){
      if(active!==session || signal.aborted || session.historyOpen || !session.stage.isConnected ||
          document.body.dataset.tripView!=='budget' || !current()) return;
      session.historyOpen=true;
      global.TravelMateHistory?.pushOverlay('budget-subview',onHistoryBack);
    });
  }
  function retire(restore) {
    if (!active) return;
    var session = active;
    session.releaseHeader?.();
    releaseFile();
    clearDraft();
    if(session.quickFx)session.quickFx.input=null;
    active = null;
    session.controller.abort();
    session.screenController?.abort();
    session.view?.dispose(false);
    session.root.remove();
    if (session.historyOpen) global.TravelMateHistory?.closeOverlay('budget-subview');
    if (restore && session.trigger?.isConnected) session.trigger.focus();
  }
  function offerExpenseRecovery(slot) {
    var state=owner, cloud=global.TravelMateCloud;
    var capture=global.TravelMateNext25Source?.expenseRecoveryScope;
    if (state?.slot!==slot || state.identityRetired || !cloud?.inspectExpenseConflict || !capture)
      return;
    if (slot.querySelector('[data-b40-recovery]') || !cloud.canInspectExpenseConflict?.(capture())) return;
    var panel=el('section','b40-card');
    panel.dataset.b40Recovery='';
    panel.dir='rtl';
    var start=el('button','b40-secondary','בדיקת גרסאות השמירה');
    var feedback=el('p','b40-note');
    feedback.setAttribute('role','status');
    panel.append(start,feedback);
    slot.append(panel);
    var run=0, expiryTimer, choiceLife;
    function invalidate() {
      ++run;
      clearTimeout(expiryTimer);
      choiceLife?.abort();
      choiceLife=null;
    }
    function close(restore) {
      invalidate();
      panel.replaceChildren(start,feedback);
      start.disabled=false;
      feedback.textContent='';
      if (restore && start.isConnected) start.focus();
    }
    var events=new AbortController();
    function retire() {
      panel.remove();
      invalidate();
      events.abort();
      state.controller.signal.removeEventListener('abort',retire);
      if (state.retireRecovery===retire) state.retireRecovery=null;
      panel.replaceChildren();
    }
    state.retireRecovery?.();
    state.retireRecovery=retire;
    var options={signal:events.signal};
    global.addEventListener('travelmate:account-context-changed',retire,options);
    global.addEventListener('travelmate:canonical-trip-replaced',retire,options);
    global.addEventListener('pagehide',retire,options);
    global.addEventListener('offline',retire,options);
    state.controller.signal.addEventListener('abort',retire,{once:true});
    start.type='button';
    start.addEventListener('click',open,options);
    async function open() {
      invalidate();
      choiceLife=new AbortController();
      var token=run, route=capture(), signal=choiceLife.signal;
      function current() {
        return Boolean(route?.current() && token===run && owner===state &&
          panel.isConnected && !state.controller.signal.aborted);
      }
      if (!current()) { close(false); return; }
      start.disabled=true;
      feedback.textContent='הגרסאות נבדקות.';
      try {
        var factory=await global.TravelMateFeatures.ensureExpenseService();
        if (!current()) return;
        var scope={route:route,actor:route.actor,tripId:route.tripId,generation:route.generation,current:current,signal:signal};
        var context={userId:route.actor,trip:{id:route.tripId,ownerId:route.actor}};
        var service=factory.create({owned:true,shared:false,state:{trip:context.trip,expenses:[]},cloud:cloud,
          experienceContext:function(){return context;},experienceIsCurrent:current,
          tripId:function(){return route.tripId;},activeOwnerId:function(){return route.actor;}});
        var view=await cloud.inspectExpenseConflict(scope,service.readConflictReceipt);
        if (!current()) return;
        showChoice(view,current);
      } catch (error) {
        if (current()) {
          close(true);
          feedback.textContent=error.code==='EXPENSE_RECOVERY_LOCK_TIMEOUT' ?
            'זמן ההמתנה הסתיים. אפשר לבדוק שוב את הגרסאות.' : 'לא ניתן לאמת את הגרסאות או את זכות העריכה כעת.';
        } else if (token===run) close(false);
      }
    }
    function showChoice(view,current) {
      expiryTimer=setTimeout(function(){close(false);},Math.max(0,Math.min(view.expiresAt-Date.now(),2147483647)));
      var form=el('form','b40-form');
      form.dataset.b40ExpenseConflict='';
      var group=el('fieldset','b40-field');
      var legend=el('legend','','בחירת גרסת ההוצאה והקבלה');
      legend.tabIndex=-1;
      group.append(legend);
      if (view.retryChoice!==null) group.append(el('p','b40-note','השמירה הקודמת נקטעה. אפשר לאשר מחדש את אותה בחירה.'));
      view.versions.forEach(function(version,index){
        var item=el('label','b40-card');
        var input=el('input');
        input.type='radio';
        input.name='expense-recovery-choice';
        input.value=String(index);
        input.required=true;
        input.disabled=view.retryChoice!==null && view.retryChoice!==index;
        var where=index===0?'העותק הפעיל':'גיבוי הבעלים';
        var price=el('span','',where+' · ');
        price.append(el('bdi','',version.amount+' '+version.currency));
        item.append(input,price,
          el('p','',[version.note,version.category,version.date].filter(Boolean).join(' · ')),
          el('p','','קבלה: '+version.receipt.name));
        group.append(item);
      });
      var confirm=el('button','b40-primary','אישור הגרסה שנבחרה');
      confirm.type='submit';
      var cancel=el('button','b40-secondary','ביטול הבחירה');
      cancel.type='button';
      var lifetime={signal:choiceLife.signal};
      cancel.addEventListener('click',function(){close(true);},lifetime);
      form.addEventListener('keydown',function(event){
        if (event.key==='Escape' && !cancel.disabled){event.preventDefault();close(true);}
      },lifetime);
      form.addEventListener('submit',async function(event){
        event.preventDefault();
        var choice=form.querySelector('input:checked:not(:disabled)');
        if (!current() || !choice || confirm.disabled) return;
        confirm.disabled=cancel.disabled=true;
        group.disabled=true;
        feedback.textContent='השמירה נבדקת.';
        try {
          await cloud.resolveExpenseConflict(view,Number(choice.value));
          // The established local-storage-ready path can retire this view during publication.
          if (panel.isConnected && owner===state) {
            close(false);
            start.remove();
            feedback.textContent='הגרסה נשמרה במכשיר. הסנכרון לענן ממתין לאישור.';
            var model=reader.snapshot();
            if (model && !state.identityRetired) {
              state.retired=false;
              retire();
              update(model);
            }
          }
        } catch (error) {
          if (!current()) { if (form.isConnected) close(false); return; }
          close(true);
          if ((error.code||error.message)==='REBASE_REQUIRED') {
            feedback.textContent='הגרסאות השתנו. בדקו את הגרסאות העדכניות ובחרו מחדש.';
            if (cloud.canInspectExpenseConflict?.(capture())) void open();
          } else {
            feedback.textContent=error.code==='EXPENSE_RECOVERY_LOCK_TIMEOUT' ?
              'זמן ההמתנה הסתיים. בדקו מחדש את הגרסאות ובחרו שוב.' : 'השמירה טרם אומתה. אפשר לבדוק מחדש את הגרסאות.';
          }
        }
      },lifetime);
      feedback.textContent='';
      form.append(group,confirm,cancel);
      panel.replaceChildren(form,feedback);
      legend.focus({preventScroll:true});
    }
  }


  function unavailableRoute(slot, message) {
    offerExpenseRecovery(slot);
    if (slot.querySelector('[data-b40-admission]')) return;
    var status = el('p','b40-admission',message || 'התקציב אינו זמין כעת.');
    status.dataset.b40Admission = '';
    status.setAttribute('role','status');
    slot.append(status);
    if (message && owner?.slot===slot) {
      var clearOutcome=function(){status.textContent='התקציב אינו זמין כעת.';};
      var options={once:true,signal:owner.controller.signal};
      global.addEventListener('travelmate:account-context-changed',clearOutcome,options);
      global.addEventListener('travelmate:canonical-trip-replaced',clearOutcome,options);
    }
  }
  function render(slot, model, related) {
    if (!model || !budget) { unavailableRoute(slot); return; }
    slot.querySelector('[data-b40-admission]')?.remove();
    owner?.retireRecovery?.();
    var root = el('div','b40');
    root.dir = 'rtl';
    var stage = el('div','b40-stage'), status = el('p','b40-status');
    status.id = 'b40-status';
    status.setAttribute('role','status');
    status.setAttribute('aria-live','polite');
    status.setAttribute('aria-atomic','true');
    root.append(stage,status);
    var session = active = {identity:model,root:root,stage:stage,status:status,
      trigger:document.activeElement,controller:new AbortController(),historyOpen:false,related:related || null};
    slot.append(root);
    root.addEventListener('keydown',function(e){
      if(e.defaultPrevented || stage.inert || active!==session || !current())return;
      if(e.key==='Escape' && active.screen!=='15'){e.preventDefault();requestReturn();return;}
      if(e.key!=='Tab'||stage.getAttribute('role')!=='dialog')return;
      var nodes=Array.from(stage.querySelectorAll('button,input,select,a[href]')).filter(function(n){
        return !n.disabled && n.type!=='file' && n.getClientRects().length;
      });
      var first=nodes[0],last=nodes[nodes.length-1];
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last?.focus();}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus();}
    },{signal:session.controller.signal});
    if (related) {
      session.entryDraft={category:related.kind==='transportActivity'?'תחבורה':'לינה',note:related.label,...(related.date ? {date:related.date} : {})};
      show('31');
      reader.subscribe(function(){if(active===session) current();},{signal:session.controller.signal});
      return;
    }
    global.addEventListener('storage',function onOwnedStorage(event){
      if (active!==session || !owner || owner.retired || session.saving || session.passiveProjection==null ||
          !session.stage.isConnected || !event.isTrusted || event.storageArea!==global.localStorage ||
          event.key!=='travelmate-trips-user:'+session.identity.userId ||
          global.TravelMateCloud?.cacheChangeType(event.key)!=='trips') return;
      // An owner mirror write invalidates presentation only. Ignore its payload and reread the admitted model.
      var model=reader.model(session.identity);
      if (!model || hidePrivateDraft(model)) return;
      refreshExpenseNotice(session);
      if (session.screen==='15') {
        if (passiveProjection(session,model)!==session.passiveProjection) update(model);
      } else refreshReading(session,model);
    },{signal:session.controller.signal});
    show15();
    global.addEventListener('online',function(){void resumeReceiptSync(session,false,true);},{signal:session.controller.signal});
    global.addEventListener('travelmate:trip-synced',function(event){
      if (String(event.detail?.id)===String(session.identity.tripId) &&
          String(event.detail?.ownerId)===String(session.identity.ownerId)) {
        if (session.syncingReceipt) session.receiptAckWhileBusy=true;
        else void resumeReceiptSync(session);
      }
    },{signal:session.controller.signal});
    void resumeReceiptSync(session,true);
  }
  function refreshReading(session,model) {
    // A harmless refresh must not drop the focused download. The displayed
    // row alone cannot identify the receipt; its private key may have changed.
    if (passiveProjection(session,model)===session.passiveProjection) {
      if (session.screen!=='detail') return;
      var detail=reader.detailSnapshot(session.identity);
      if (detail && !suspended(detail.model) &&
          stillSelected(session.detailTarget,findExpense(detail.trip,session.expenseId)) &&
          passiveProjection(session,detail.model)===session.passiveProjection) return;
    }
    show(session.screen,null,session.expenseId,true);
  }
  function update(model) {
    if (!owner || owner.retired) return;
    if (!model || (active && !reader.same(active.identity, model))) {
      owner.retired = Boolean(active);
      retire(false);
      unavailableRoute(owner.slot);
      return;
    }
    if (!active) { render(owner.slot, model); return; }
    // A reconnect may suspend an independent draft. Coalesce one pending
    // check even when hiding the form or applying its deferred Back.
    var session=active;
    if (session.checkingReconnect && suspended(model)) session.waitingForReceiptProjection=true;
    var hidden=hidePrivateDraft(model);
    if (active===session && session.waitingForReceiptProjection && model.expensesReady)
      void resumeReceiptSync(session,true);
    if (hidden) return;
    refreshExpenseNotice(session);
    if (!suspended(model) && active.resumeConverter?.()) return;
    if(active.screen==='15'){
      var stage=active.stage, focused=document.activeElement;
      var hadQuickAddFocus=stage.contains(focused) && focused.matches('[data-b15-add]');
      active.view?.update();
      active.passiveProjection=passiveProjection(active,model);
      var heading=stage.querySelector('h1');
      if(hadQuickAddFocus && heading && document.activeElement===heading)active.quickAddFocusFallback=heading;
      if(active.quickAddFocusFallback && document.activeElement!==active.quickAddFocusFallback)active.quickAddFocusFallback=null;
      var add=active.quickAddFocusFallback && stage.querySelector('[data-b15-add]');
      if(add?.getClientRects().length && !add.closest('[hidden],[inert]')){
        active.quickAddFocusFallback=null;
        add.focus({preventScroll:true});
      }
    }
    else if(active.screen==='32')active.refreshFx?.();
    else if(!active.saving && ['list','detail','categories'].includes(active.screen))refreshReading(active,model);
  }
  function mount(slot) {
    if (owner?.slot === slot) return;
    unmount();
    var state = owner = {slot:slot,controller:new AbortController(),retired:false};
    if (!reader || !budget) { unavailableRoute(slot); return; }
    var signal=state.controller.signal;
    function checkOwner(){
      if(owner!==state || state.identityRetired)return;
      var model=reader.snapshot();
      if(model && !active && state.retired){ state.retired=false; }
      if(!state.retired)update(model);
      if(!model)offerExpenseRecovery(slot);
    }
    function checkExpenseRecovery(){ offerExpenseRecovery(slot); }
    global.addEventListener('focus',checkOwner,{signal:signal});
    global.addEventListener('online',checkOwner,{signal:signal});
    reader.subscribe(function(model, event){
      if (owner!==state) return;
      if (!model && (event==='travelmate:account-context-changed'||event==='travelmate:canonical-trip-replaced')) {
        state.retired=true;
        state.identityRetired=event==='travelmate:canonical-trip-replaced' ||
          !global.TravelMateNext25Source?.expenseRecoveryScope?.();
        retire(false);
        unavailableRoute(slot);
        return;
      }
      update(model);
    },{signal:state.controller.signal});
    var snapshot = reader.snapshot();
    update(snapshot);
    if (!snapshot) Promise.resolve(global.travelMateTripReady).then(checkOwner,function(){});
    global.addEventListener('travelmate:local-storage-ready',function(){queueMicrotask(checkOwner);},{signal:signal});
  }
  function unmount() {
    if (!owner) return;
    var previous = owner;
    owner = null;
    previous.controller.abort();
    retire(false);
    previous.slot.querySelector('[data-b40-admission]')?.remove();
    previous.slot.querySelector('[data-b40-recovery]')?.remove();
  }
  global.addEventListener('travelmate:financial-context-retired',function(){
    overviewConverterIntent=null;
    owner?.retireRecovery?.();
    active?.root.remove();
    clearDraft();
    unmount();
    retire(false); // Related expense drafts can be mounted without a route owner.
  });
  global.addEventListener('pagehide',unmount);
  global.addEventListener('pageshow',function(event){
    if (!event.persisted || document.body.dataset.tripView!=='budget') return;
    var slot = document.querySelector('#budget[data-v121-budget-route]');
    if (slot) mount(slot);
  });
  function refresh() { if (reader) update(reader.snapshot()); }
  // Related screens outlive this form. Re-authorize the exact expense on
  // every refresh, including the transient projection gap after an ACK.
  function relatedResult(id,cloud,ownerIdentity) {
    var route=reader.context(), row=findExpense(route?.trip,id);
    if (!row || !reader.same(ownerIdentity,route)) return function(){return 'retired';};
    var key={id:id,record:JSON.stringify(row)};
    var identity={userId:route.userId,ownerId:route.ownerId,tripId:route.tripId,
      epoch:route.epoch,generation:route.generation};
    return function(){
      var now=reader.context();
      if (cloud!==global.TravelMateCloud || !reader.same(identity,now)) return 'retired';
      if (now.authority==='verifying') return 'verifying';
      return stillSelected(key,findExpense(now.trip,id)) ? 'available' : 'retired';
    };
  }
  function openRelatedDraft(slot, related, acceptedKinds) {
    if (active || owner || !slot?.isConnected || !reader || !budget ||
        !acceptedKinds.includes(related?.kind) || !related.itemId || !related.label ||
        typeof related.current!=='function' || !related.current()) return null;
    var model=reader.snapshot();
    if (!model || suspended(model) || model.shared || model.ownerId!==related.ownerId || model.tripId!==related.tripId) return null;
    render(slot,model,related);
    var session=active;
    return function(){ if (active===session) retire(false); };
  }
  global.TravelMateBudget40 = Object.freeze({
    openLodgingDraft:function(slot,related){return openRelatedDraft(slot,related,['activity','savedPlace']);},
    openTransportDraft:function(slot,related){return openRelatedDraft(slot,related,['transportActivity']);},
    mount:mount, unmount:unmount, show:show, prepareOverviewConverter:prepareOverviewConverter,
    refresh:refresh, update:refresh,
    isAvailable:function(){return Boolean(reader && budget);}
  });
  document.dispatchEvent(new Event('travelmate:wave20-ready'));
})(window);
