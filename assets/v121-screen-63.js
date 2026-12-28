/* Screen 63 uses TripStore and TripAnalytics for itinerary data. Screen 46 delegates text-only changes to the local memory owner. */
(function (global) {
  'use strict';
  const launchers = [...document.querySelectorAll('[data-a63-open]')];
  if (!launchers.length) return;
  let active = null;
  let opening = null;
  let retired = false;
  const presenterScript = document.currentScript?.src;
  let memoryLoad;

  function admission() {
    if (retired) return null;
    const owner = global.TravelMateNext25Source?.snapshot();
    if (!owner?.userId || owner.userId !== owner.ownerId ||
        !Number.isSafeInteger(owner.epoch) ||
        String(owner.tripId) !== new URLSearchParams(location.search).get('id')) return null;
    const trip = global.TravelMateTripStore?.getTrip(owner.tripId, owner.ownerId);
    if (!trip || String(trip.id) !== String(owner.tripId) || trip.ownerId !== owner.ownerId) return null;
    return {userId:owner.userId, tripId:String(trip.id), epoch:owner.epoch, generation:global.TravelMateCloud?.currentIdentityGeneration?.()};
  }

  function same(a, b) {
    return !!b && a.userId === b.userId && a.epoch === b.epoch && a.tripId === b.tripId && a.generation === b.generation;
  }

  function scalarFields(record, keys) {
    const result = {};
    for (const key of keys) {
      const value = record?.[key];
      if (['string','number','boolean'].includes(typeof value)) result[key] = value;
    }
    return result;
  }

  function loadMemoryOwner() {
    if (global.TravelMateLocalTextMemories || !presenterScript)
      return Promise.resolve(global.TravelMateLocalTextMemories);
    if (!memoryLoad) memoryLoad = new Promise(resolve => {
      const presenter = new URL(presenterScript);
      const source = new URL('trip-experience.js', presenter);
      source.search = presenter.search;
      const script = document.createElement('script');
      script.src = source.href;
      script.dataset.travelmateMemoryOnly = 'true';
      script.onload = () => resolve(global.TravelMateLocalTextMemories);
      script.onerror = () => { script.remove(); memoryLoad = null; resolve(null); };
      document.head.append(script);
    });
    return memoryLoad;
  }

  function itineraryFor(scope) {
    const trip = global.TravelMateTripStore.getTrip(scope.tripId, scope.userId);
    if (!trip || trip.ownerId!==scope.userId || String(trip.id)!==scope.tripId)
      throw new Error('TRIP_CONTEXT_CHANGED');
    const visitFields = ['id','title','name','date','localDate','time','done','category','lat','latitude',
      'lon','lng','longitude','travelMode','transportMode','travelMinutesBefore','transitionMinutes','travelMinutes'];
    const visits = rows => Array.isArray(rows) ? rows.map(row => scalarFields(row,visitFields)) : [];
    const memories = Array.isArray(trip.memories) ? trip.memories.map(memory => {
      const item = scalarFields(memory,['note','date','localDate']);
      // Only the attachment count is used by Album and Replay.
      if (Array.isArray(memory?.attachments)) item.attachments = new Array(memory.attachments.length);
      return item;
    }) : [];
    return {...scalarFields(trip,['name','city','country','start','end']),
      activities:visits(trip.activities), savedPlaces:visits(trip.savedPlaces), memories};
  }

  function element(tag, text, parent) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  }

  function button(text, parent, action, session) {
    const control = element('button', text, parent);
    control.type = 'button';
    if (action) control.addEventListener('click', action, {signal:session.events.signal});
    return control;
  }

  function identityChanged({scope}) {
    const cloud = global.TravelMateCloud;
    return retired || scope.generation !== cloud?.currentIdentityGeneration?.() ||
      (typeof cloud?.currentUserId === 'function' && scope.userId !== cloud.currentUserId());
  }

  function close(session, restore, fromHistory, stayOnTrip) {
    if (!session || session !== active) return;
    const replacing = identityChanged(session);
    active = null;
    session.clearFinancials?.();
    session.events.abort();
    session.releaseHeader?.();
    const {dock, parent, next, background, root, history} = session;
    if (parent.isConnected) parent.insertBefore(dock,next?.parentNode === parent ? next : null);
    else document.body.append(dock);
    root.replaceChildren();
    root.remove();
    background.forEach(([node, inert]) => { node.inert = inert; });
    // The SDK identity can change before the account event obtains the trip
    // lock. Only the coordinator may navigate away from that document.
    if (!fromHistory) {
      if (replacing) history.retireOverlay('analytics63');
      else history.closeOverlay('analytics63', session.archiveEntry && stayOnTrip);
    }
    if (restore && !replacing) {
      const target = session.launcher.getClientRects().length ? session.launcher : dock.querySelector('[data-mobile-menu]');
      if (target?.isConnected) target.focus({preventScroll:true});
    }
  }

  function controlledDisclosure(parent, title, session) {
    const details = element('details', null, parent);
    element('summary', title, details);
    details.addEventListener('toggle', () => {
      if (active === session && !same(session.scope, admission())) close(session, false);
    }, {signal:session.events.signal});
    return details;
  }

  function render(session, analytics) {
    const {root, scope} = session;
    // Retained itinerary and Replay inputs have no trip-level budget or expense records.
    let itinerary = itineraryFor(scope);
    let model = analytics.build(itinerary);
    let itineraryKey = JSON.stringify(itinerary);
    let refreshRelated = null;
    const date = new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'numeric',timeZone:'UTC'});
    const number = new Intl.NumberFormat('he-IL',{maximumFractionDigits:2});
    const moneyFormatters = new Map();
    const stage = element('div', null, root);
    stage.className = 'a63-stage';
    const hero = element('header', null, stage);
    const heroImage = document.querySelector('#overview');
    const source = heroImage && getComputedStyle(heroImage).getPropertyValue('--tm-destination-image').trim();
    if (source && source !== 'none') hero.style.backgroundImage = 'linear-gradient(0deg,#163356de,#16335630),' + source;
    const toolbar = element('div', null, hero);
    toolbar.className = 'a63-toolbar';
    const back = button('', toolbar, () => close(session, true), session);
    back.className = 'a63-main-back';
    back.setAttribute('aria-label','חזרה');
    const backIcon = element('i',null,back);
    backIcon.className = 'fa-solid fa-chevron-right';
    backIcon.setAttribute('aria-hidden','true');
    const tools = element('div',null,toolbar);
    tools.dataset.a63Tools = '';
    const headerDialogs = session.background.filter(([node]) => node.matches('[data-security-dialog],.trip-notification-panel'));
    function mountHeader(slot = tools) {
      session.releaseHeader?.();
      headerDialogs.forEach(([node,inert]) => { node.inert = inert; });
      const mount = global.TravelMateAppShell?.mountTripHeader;
      if (!mount) { session.releaseHeader = null; return; }
      const screen = root.dataset.waveScreen, previousInert = root.inert;
      const release = mount(slot);
      let retired = false, visibleDialog = null;
      function syncDialog() {
        if (retired || active !== session || !slot.isConnected || root.dataset.waveScreen !== screen || !same(scope, admission())) return;
        const next = document.querySelector('body > :is(.trip-notification-panel,[data-security-dialog],.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
        root.inert = previousInert || Boolean(next);
        if (visibleDialog && !next && !root.contains(document.activeElement)) {
          const opener = slot.querySelector(visibleDialog.matches('.trip-notification-panel') ? '.trip-notification-mobile' : '[data-trip-profile-avatar]');
          if (opener && !opener.hidden) opener.focus({preventScroll:true});
        }
        visibleDialog = next;
      }
      const observer = new MutationObserver(syncDialog);
      observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});
      session.releaseHeader = () => { if (retired) return; retired = true; observer.disconnect(); root.inert = previousInert; release(); };
      syncDialog();
    }
    const tripLabel = element('p', itinerary.name || 'הטיול הנוכחי', hero);
    const heading = element('h1', 'אנליטיקה ונתוני הטיול', hero);
    heading.tabIndex = -1;
    element('p', 'המספרים מאחורי החוויות', hero);

    const content = element('div', null, stage);
    content.className = 'a63-content';
    const intro = element('div', null, content);
    intro.className = 'a63-overview-heading';
    element('h2','אנליטיקה',intro);
    element('small','לפי נתוני הטיול השמורים',intro);
    const metrics = element('dl', null, content);
    metrics.className = 'a63-metrics';
    const chart = element('section', null, content);
    chart.className = 'a63-card a63-chart';
    function renderMetrics() {
      metrics.replaceChildren();
      chart.replaceChildren();
      [
        ['completed','הושלמו',model.completedVisits],
        ['planned','תוכננו',model.plannedItems],
        ['remaining','חסרים',Math.max(0,model.plannedItems - model.completedVisits)]
      ].forEach(([key,label,value]) => {
        const row = element('div', null, metrics);
        element('dt', label, row);
        element('dd', number.format(value), row).dataset.a63Value = key;
      });

      element('h2', 'פעילויות לפי יום', chart);
      if (!model.days.length) element('p','עדיין אין פעילויות שסומנו כהושלמו.',chart);
      else {
        const max = Math.max(...model.days.map(row => row.completedVisits));
        const series = element('ul', null, chart);
        series.className = 'a63-series';
        model.days.forEach(row => {
          const item = element('li', null, series);
          const day = date.format(new Date(row.date + 'T12:00:00Z'));
          const label = day + ' · ' + number.format(row.completedVisits);
          const meter = element('meter', null, item);
          meter.max = max;
          meter.value = row.completedVisits;
          meter.setAttribute('aria-label',label);
          const bar = element('span',null,item);
          bar.className = 'a63-bar';
          bar.style.setProperty('--a63-ratio',String(row.completedVisits / max));
          bar.setAttribute('aria-hidden','true');
          element('span',label,item);
        });
      }

      element('p','פעילויות שסומנו כהושלמו · לא מד צעדים',chart).className = 'a63-chart-note';
    }
    renderMetrics();
    const disclosures = element('div',null,content);
    disclosures.className = 'a63-disclosures';
    const confidence = controlledDisclosure(disclosures,'דיוק הנתונים',session);
    function disclosureCaption(section, name) {
      const summary = section.querySelector('summary');
      const label = summary.textContent;
      summary.textContent = '';
      const glyph = element('i',null,summary);
      glyph.className = 'fa-solid fa-' + name;
      glyph.setAttribute('aria-hidden','true');
      const copy = element('span',null,summary);
      copy.className = 'a63-disclosure-copy';
      element('strong',label,copy);
      const meta = element('small',null,copy);
      const arrow = element('i',null,summary);
      arrow.className = 'fa-solid fa-chevron-left';
      arrow.setAttribute('aria-hidden','true');
      return meta;
    }
    const distanceCaption = disclosureCaption(confidence,'circle-info');
    element('p','הביקורים מבוססים על סימון השלמה. תכנון אינו ביקור מאומת.',confidence);
    const distance = element('p',null,confidence);
    function renderDistance() {
      distanceCaption.textContent = model.status.distance === 'estimated'
        ? 'מרחק משוער · ללא נתוני בריאות' : 'אין מרחק מאומת · ללא נתוני בריאות';
      distance.textContent = model.status.distance === 'estimated'
        ? 'מרחק משוער: ' + number.format(model.movement.distanceKm) + ' ק״מ.'
        : 'אין נתוני מרחק מאומתים.';
    }
    renderDistance();
    element('p','לא נאספים צעדים או נתוני בריאות.',confidence);
    const disclosureNote = element('p',null,content);
    disclosureNote.className = 'a63-scope-note';
    const disclosureIcon = element('i',null,disclosureNote);
    disclosureIcon.className = 'fa-solid fa-circle-info';
    disclosureIcon.setAttribute('aria-hidden','true');
    element('span','תכנון אינו ביקור. דיוק המרחק תלוי במידע שנשמר.',disclosureNote);

    function formatTotal(amount, currency) {
      if (currency === 'UNKNOWN') return amount + ' · מטבע לא ידוע';
      if (!moneyFormatters.has(currency)) {
        const {maximumFractionDigits} = new Intl.NumberFormat('he-IL', {style:'currency',currency}).resolvedOptions();
        moneyFormatters.set(currency, new Intl.NumberFormat('he-IL', {maximumFractionDigits}));
      }
      return moneyFormatters.get(currency).format(amount) + ' ' + currency;
    }

    let summarySlots = null;
    const financialNodes = [];
    function clearFinancials() {
      for (const node of financialNodes) {
        node.replaceChildren();
        node.remove();
      }
      financialNodes.length = 0;
    }
    session.clearFinancials = clearFinancials;
    function financeContext() {
      const finance = global.TravelMateBudgetRead?.context?.();
      return finance?.authority === 'available' && finance.trip && same(scope,finance) && finance.ownerId === scope.userId ? finance : null;
    }
    function refreshFinancials() {
      const wasOpen = currentScreen === '63' && financialNodes[0]?.open;
      const hadFocus = financialNodes.some(node => node.contains(document.activeElement));
      clearFinancials();
      if (active !== session || !['63','47'].includes(currentScreen)) return;
      if (currentScreen === '47' && !summarySlots) return;
      const finance = financeContext();
      if (!finance) {
        if (hadFocus) confidence.querySelector('summary').focus({preventScroll:true});
        return;
      }
      const records = Array.isArray(finance.trip.expenses) ? finance.trip.expenses : [];
      const expenses = analytics.build({expenses:records.map(row => scalarFields(row,['amount','currency','category']))}).expenses;
      const totals = Object.entries(expenses.totals);
      if (currentScreen === '47') {
        const count = element('div');
        const section = element('div');
        element('dt','הוצאות',count);
        element('dd',number.format(expenses.count),count);
        element('h2','תקציב והוצאות',section);
        if (!totals.length) element('p','לא נרשמו הוצאות.',section);
        for (const [currency,amount] of totals) element('p',formatTotal(amount,currency),section).dir='auto';
        if (!financeContext()) return;
        financialNodes.push(count,section);
        summarySlots.stats.append(count);
        summarySlots.facts.append(section);
        return;
      }
      // Use a native disclosure without a per-refresh event listener retaining the old subtree.
      const details = element('details');
      element('summary','הוצאות לפי קטגוריה',details);
      const meta = disclosureCaption(details,'money-bill');
      if (!totals.length) {
        meta.textContent = 'אין הוצאות שמורות';
        element('p','אין הוצאות שמורות.',details);
      } else {
        totals.forEach(([currency,amount],index) => {
          if (index) meta.append(' · ');
          element('bdi',formatTotal(amount,currency),meta);
        });
        const rows = element('ul',null,details);
        for (const category of expenses.categories) {
          const row = element('li',null,rows);
          element('strong',category.name,row);
          for (const [currency,amount] of Object.entries(category.totals))
            element('span',formatTotal(amount,currency),row).dir='auto';
        }
      }
      if (!financeContext()) return;
      financialNodes.push(details);
      disclosures.prepend(details);
      details.open = Boolean(wasOpen);
      if (hadFocus) details.querySelector('summary').focus({preventScroll:true});
    }

    function memorySearch(nav, body, rows) {
      const search = element("div",null,body);
      search.className = "a63-memory-search";
      search.id = "a63-memory-search";
      search.hidden = true;
      body.prepend(search);
      const label = element("label","חיפוש בזיכרונות",search);
      const input = element("input",null,label);
      input.type = "search";
      const status = element("p",null,search);
      status.setAttribute("role","status");
      const toggle = button("",nav,() => setOpen(search.hidden),session);
      toggle.className = "a63-memory-search-toggle";
      toggle.setAttribute("aria-label","חיפוש בזיכרונות");
      toggle.setAttribute("aria-controls",search.id);
      toggle.setAttribute("aria-expanded","false");
      const glyph = element("i",null,toggle);
      glyph.className = "fa-solid fa-magnifying-glass";
      glyph.setAttribute("aria-hidden","true");
      function filter() {
        if (active !== session || !search.isConnected) return;
        if (!same(scope, admission())) { close(session, false); return; }
        const query = input.value.trim().toLocaleLowerCase("he-IL");
        let count = 0;
        for (const {row,text} of rows) {
          row.hidden = !text.includes(query);
          if (!row.hidden) count++;
        }
        status.textContent = query ? (count === 1 ? "נמצא זיכרון אחד" : count ? "נמצאו "+number.format(count)+" זיכרונות" : "לא נמצאו זיכרונות תואמים") : "";
      }
      function setOpen(open) {
        if (active !== session || !search.isConnected) return;
        if (!same(scope, admission())) { close(session, false); return; }
        search.hidden = !open;
        toggle.setAttribute("aria-expanded",String(open));
        if (open) input.focus();
        else { input.value = ""; filter(); toggle.focus({preventScroll:true}); }
      }
      input.addEventListener("input",filter,{signal:session.events.signal});
      search.addEventListener("keydown",event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      },{signal:session.events.signal});
    }
    function renderRelated(id, target) {
      if (active !== session || !same(scope, admission())) { close(session, false); return; }
      const nav = element('nav', null, target);
      nav.setAttribute('aria-label','ניווט בסיכום הטיול');
      const title = {'46':'זיכרונות ואלבום','47':'סיכום הטיול','48':'Replay — המסלול שלי'}[id];
      const backControl = button('חזרה',nav,backFromRelated,session);
      if (['46','47','48'].includes(id)) {
        backControl.setAttribute('aria-label', id==='47' && session.archiveEntry && !summaryFromAlbum ? 'חזרה לארכיון הטיול' : 'חזרה');
        backControl.classList.add('a63-related-back');
        backControl.textContent = '';
        const glyph = element('i', null, backControl);
        glyph.className = 'fa-solid fa-chevron-right';
        glyph.setAttribute('aria-hidden', 'true');
      }
      const relatedHeading = element('h1',title,nav);
      relatedHeading.tabIndex = -1;
      const relatedTools = element('div',null,nav);
      relatedTools.dataset.a63RelatedTools = '';
      mountHeader(relatedTools);
      const body = element('div',null,target);
      body.className = 'a63-content';
      if (id==='46') {
        const cover=element('header',null,body);
        cover.className='a63-summary-hero';
        if (source && source !== 'none') cover.style.backgroundImage='linear-gradient(0deg,#163356de,#16335630),'+source;
        element('p','זיכרונות ותמונות',cover);
        element('h2','הרגעים מהטיול',cover);
        const album=element('section',null,body);
        album.className='a63-card';
        element('h2','האלבום שלי',album);
        const authority=global.TravelMateLocalTextMemories;
        let localRows=[], storageAvailable=Boolean(authority);
        try { if (authority) localRows=authority.read(scope); } catch (_) { storageAvailable=false; }
        const live=()=>active===session && album.isConnected && !root.inert && same(scope,admission());
        const records=[...itinerary.memories,...localRows].filter(memory=>memory && typeof memory.note==='string' && memory.note.trim());
        const status=element('p','',album);
        status.setAttribute('role','status');
        function refresh(message) {
          showRelated('46');
          const next=root.querySelector('[data-a63-memory-status]');
          if (next) next.textContent=message;
          root.querySelector('[data-a63-add-memory]')?.focus({preventScroll:true});
        }
        status.dataset.a63MemoryStatus='';
        if (authority && !storageAvailable) status.textContent='הזיכרונות המקומיים אינם זמינים כרגע.';
        if (!records.length) element('p','עדיין אין זיכרונות שמורים.',album);
        const rows = records.slice().reverse().map(memory=>{
          const raw=memory.localDate || memory.date;
          const valid=/^\d{4}-\d{2}-\d{2}/.test(raw || '') ? new Date(raw.slice(0,10)+'T12:00:00Z') : null;
          const label=valid && Number.isFinite(valid.getTime()) ? 'זיכרון שמור · '+date.format(valid) : 'זיכרון שמור';
          const row=controlledDisclosure(album,label,session);
          element('p',memory.note,row);
          if (Array.isArray(memory.attachments) && memory.attachments.length) element('p','תצוגת קבצים מצורפים אינה זמינה.',row);
          if (storageAvailable && localRows.includes(memory) && Array.isArray(memory.attachments) && !memory.attachments.length) {
            const remove=button('מחיקת זיכרון',row,()=>{
              if (!live() || row.querySelector('[data-a63-memory-confirm]')) return;
              const confirm=element('div',null,row);
              confirm.dataset.a63MemoryConfirm='';
              element('p','למחוק את הזיכרון המקומי הזה?',confirm);
              const removeNow=button('אישור מחיקה',confirm,async ()=>{
                if (!live() || removeNow.disabled) return;
                removeNow.disabled=cancel.disabled=true;
                try {
                  await authority.remove(scope,memory.id,()=>live() && confirm.isConnected);
                  if (live()) refresh('הזיכרון המקומי נמחק.');
                } catch (_) {
                  if (live() && confirm.isConnected) {
                    status.textContent='לא ניתן לאמת את המחיקה המקומית.';
                    removeNow.disabled=cancel.disabled=false;
                  }
                }
              },session);
              const cancel=button('ביטול מחיקה',confirm,()=>{confirm.remove();remove.focus();},session);
              cancel.focus();
            },session);
          }
          return {row,text:(label+" "+memory.note).toLocaleLowerCase("he-IL")};
        });
        memorySearch(nav,body,rows);
        button('בחירת תמונות — לא זמינה',body).disabled=true;
        const add=button('הוספת זיכרון',body,()=>{
          if (!storageAvailable || !live() || body.querySelector('[data-a63-memory-form]')) return;
          const form=element('form',null,body);
          form.dataset.a63MemoryForm='';
          add.after(form);
          const label=element('label','טקסט הזיכרון',form);
          const input=element('textarea',null,label);
          input.required=true; input.maxLength=500;
          const save=element('button','שמירת זיכרון',form);
          save.type='submit';
          const dismiss=()=>{form.remove();add.focus({preventScroll:true});};
          const cancel=button('ביטול',form,dismiss,session);
          form.addEventListener('keydown',event=>{
            if (event.key!=='Escape' || save.disabled) return;
            event.preventDefault();event.stopPropagation();dismiss();
          }, {signal:session.events.signal});
          form.addEventListener('submit',async event=>{
            event.preventDefault();
            if (!live() || !form.isConnected || save.disabled || !input.value.trim()) return;
            save.disabled=cancel.disabled=true;
            try {
              await authority.add(scope,input.value,()=>live() && form.isConnected);
              if (live()) refresh('הזיכרון נשמר במכשיר.');
            } catch (_) {
              if (live() && form.isConnected) {
                status.textContent='לא ניתן לאמת את השמירה המקומית. הטיוטה נשמרה בטופס.';
                save.disabled=cancel.disabled=false;
              }
            }
          }, {signal:session.events.signal});
          input.focus();
        },session);
        add.dataset.a63AddMemory='';
        add.disabled=!storageAvailable || !navigator.locks?.request;
        if (!authority) loadMemoryOwner().then(owner=>{
          if (owner && live()) showRelated('46');
          else if (live()) status.textContent='הזיכרונות המקומיים אינם זמינים כרגע.';
        });
        button('סיכום הטיול',body,()=>showRelated('47'),session);
      } else if (id==='47') {
        const cover=element('header',null,body);
        cover.className='a63-summary-hero';
        if (source && source !== 'none') cover.style.backgroundImage='linear-gradient(0deg,#163356de,#16335630),'+source;
        element('p','סיכום לפי מה שסומן כהושלם',cover);
        element('h2','הטיול במספרים',cover);
        const stats=element('dl',null,body);
        stats.className='a63-metrics';
        const facts=element('section',null,body);
        facts.className='a63-card';
        const factsHeading=element('header',null,facts);
        factsHeading.className='a63-summary-facts-heading';
        element('h2','מה עשיתי בפועל?',factsHeading);
        element('span','לפי הסימונים שלך',factsHeading);
        const completion=element('div',null,facts);
        completion.className='a63-summary-completion';
        refreshRelated=()=>{
          stats.replaceChildren();
          completion.replaceChildren();
          [['ימים פעילים',model.activeDays],['ביקורים שסומנו',model.completedVisits]]
            .forEach(([label,value])=>{
              const tile=element('div',null,stats);
              element('dt',label,tile);
              element('dd',number.format(value),tile);
            });
          element('h3','פריטים שסומנו כהושלמו',completion);
          element('p',number.format(model.completedVisits)+' מתוך '+number.format(model.plannedItems)+' פריטים מתוכננים',completion);
          if (model.plannedItems) {
            const progress=element('progress',null,completion);
            progress.max=model.plannedItems;
            progress.value=model.completedVisits;
            progress.setAttribute('aria-label','השלמת התכנון');
            const percent=new Intl.NumberFormat('he-IL',{style:'percent',maximumFractionDigits:0});
            element('p',percent.format(progress.position)+' הושלמו',completion).className='a63-summary-percentage';
          }
        };
        refreshRelated();
        summarySlots = {stats,facts};
        refreshFinancials();
        const launchReplay=button(replayReady?'הצג Replay':'Replay — לא זמין',body,()=>showRelated('48'),session);
        if (replayReady) {
          const mapIcon=element('i');
          mapIcon.className='fa-solid fa-map';
          mapIcon.setAttribute('aria-hidden','true');
          launchReplay.prepend(mapIcon);
        }
        launchReplay.disabled=!replayReady;
        button('אנליטיקה',body,showAnalytics,session);
        element('p','נתוני בריאות ויצירת סיפור אינם זמינים במסך זה.',body);
      } else {
        const map=element('section',null,body);
        map.className='a63-map';
        element('h2','מסלול הטיול',map);
        element('p','מפה חיה אינה זמינה. ציר הזמן משתמש בסימוני השלמה ובזיכרונות ששמרת.',map);
        element('h2','מה באמת בוצע?',body);
        const toSummary=button('סיכום הטיול',body,()=>showRelated('47'),session);
        button('אנליטיקה',body,showAnalytics,session);
        const days=new Map();
        const empty=element('p','אין עדיין ביקורים או זיכרונות מתועדים.');
        refreshRelated=()=>{
          const replay=global.TravelMateTripReplay.build(itinerary);
          const remaining=new Set(days.keys());
          const focused=document.activeElement;
          const inDay=Array.from(days.values()).some(group=>group.contains(focused));
          if (replay.days.length) empty.remove();
          else body.insertBefore(empty,toSummary);
          replay.days.forEach(day=>{
            let group=days.get(day.date);
            if (!group) {
              group=controlledDisclosure(body,date.format(new Date(day.date+'T12:00:00Z')),session);
              days.set(day.date,group);
              element('ul',null,group);
            }
            const list=group.querySelector('ul');
            list.replaceChildren();
            day.done.forEach(item=>element('li',(item.time?item.time+' · ':'')+item.title+' · סומן שהושלם',list));
            day.memories.forEach(item=>element('li',item.note,list));
            body.insertBefore(group,toSummary);
            remaining.delete(day.date);
          });
          remaining.forEach(key=>{days.get(key).remove();days.delete(key);});
          if (inDay) (focused.isConnected ? focused : relatedHeading).focus({preventScroll:true});
        };
        refreshRelated();
      }
      relatedHeading.focus({preventScroll:true});
    }

    let currentScreen='63', summaryFromAlbum=false;
    function backFromRelated() {
      if (currentScreen==='46' || currentScreen==='63') close(session, true);
      else if (currentScreen==='47' && summaryFromAlbum) showRelated('46');
      else if (currentScreen==='47' && session.archiveEntry) close(session, false);
      else if (currentScreen==='48' && session.previous==='47') showRelated('47');
      else showAnalytics();
    }
    const related = element('div');
    related.className='a63-related';
    function showAnalytics() {
      if (active !== session || !same(scope, admission())) { close(session, false); return; }
      clearFinancials();
      summarySlots = null;
      refreshRelated = null;
      session.releaseHeader?.();
      session.releaseHeader = null;
      related.replaceChildren();
      related.remove();
      root.prepend(stage);
      currentScreen=root.dataset.waveScreen='63';
      refreshFinancials();
      mountHeader();
      stage.scrollTop=0;
      heading.focus({preventScroll:true});
    }
    function showRelated(id) {
      if (active !== session || !same(scope, admission())) { close(session, false); return; }
      clearFinancials();
      summarySlots = null;
      refreshRelated = null;
      if (id==='47') {
        summaryFromAlbum=currentScreen==='46' || (currentScreen==='48' && session.previous==='47' && summaryFromAlbum);
      }
      session.previous=currentScreen;
      currentScreen=root.dataset.waveScreen=id;
      session.releaseHeader?.();
      session.releaseHeader = null;
      headerDialogs.forEach(([node]) => { node.inert = true; });
      stage.remove();
      root.prepend(related);
      related.replaceChildren();
      related.scrollTop=0;
      renderRelated(id,related);
    }

    const routes = element('div', null, content);
    routes.className = 'a63-links';
    const replayReady=typeof global.TravelMateTripReplay?.build==='function';
    const replayControl=button(replayReady?'Replay':'Replay — לא זמין',routes,()=>showRelated('48'),session);
    replayControl.disabled=!replayReady;
    button('סיכום הטיול',routes,()=>showRelated('47'),session);

    root.append(session.dock);
    session.dock.addEventListener('click', event => {
      if (event.target.closest('button')) close(session, false, false, true);
    }, {capture:true,signal:session.events.signal});
    heading.focus({preventScroll:true});
    root.addEventListener('keydown', event => {
      if (active !== session || root.inert || event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        backFromRelated();
      }
      if (event.key !== 'Tab') return;
      const focusable = [...root.querySelectorAll('button:not(:disabled),summary,input[type="search"],textarea:not(:disabled)')].filter(n=>n.getClientRects().length);
      const first = focusable[0], last = focusable.at(-1), focused = document.activeElement;
      if (!focusable.includes(focused) || event.shiftKey && focused === first || !event.shiftKey && focused === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }, {signal:session.events.signal});
    const events = {signal:session.events.signal};
    disclosures.addEventListener('toggle',event => {
      if (event.target === financialNodes[0] && !financeContext()) refreshFinancials();
    }, {capture:true,signal:session.events.signal});
    // An opening read can finish after the archive is visible. Rebuild only
    // factual fields, preserving the current route, controls and any album draft.
    function refreshTrip() {
      if (active!==session) return;
      try {
        if (!same(scope,admission())) { close(session, false);return; }
        const latest=itineraryFor(scope);
        const key=JSON.stringify(latest);
        if (key!==itineraryKey) {
          itinerary=latest;
          itineraryKey=key;
          model=analytics.build(itinerary);
          tripLabel.textContent=itinerary.name || 'הטיול הנוכחי';
          renderMetrics();
          renderDistance();
          refreshRelated?.();
        }
        refreshFinancials();
      } catch (_) { close(session, false); }
    }
    for (const event of ['travelmate:local-trips-updated','travelmate:trip-synced',
      'travelmate:trip-cloud-refreshed','focus','pageshow']) {
      global.addEventListener(event, refreshTrip, events);
    }
    global.addEventListener('travelmate:financial-context-retired', () => {
      if (identityChanged(session)) close(session, false);
      else clearFinancials();
    }, events);
    global.addEventListener('travelmate:trip-finance-authority-changed',refreshFinancials,events);
    global.addEventListener('popstate',refreshFinancials,events);
    document.addEventListener('visibilitychange',refreshTrip,events);
    if (['46','47'].includes(session.initialScreen)) showRelated(session.initialScreen);
    else { refreshFinancials(); mountHeader(); }
  }

  async function open(launcher, archiveEntry = false) {
    if (opening || active) return;
    const scope = admission();
    const history = global.TravelMateHistory;
    const dock = document.querySelector('[data-v121-dock]');
    if (!scope || !history || !dock || dock.closest('[role="dialog"]')) return;
    if (archiveEntry && (!history.archiveSummaryEntry || new URLSearchParams(location.search).get('owner') !== scope.userId)) return;
    const attempt = {};
    opening = attempt;
    launcher.setAttribute('aria-busy','true');
    try {
      const analytics = await global.TravelMateFeatures?.ensureTripAnalytics();
      if (analytics && typeof global.TravelMateFeatures?.ensureTripReplay==='function') await global.TravelMateFeatures.ensureTripReplay();
      const latest = admission();
      if (opening !== attempt || !same(scope, latest) || dock.closest('[role="dialog"]')) return;
      if (!analytics) {
        launcher.closest('details').querySelector('[data-a63-status]').textContent = 'נתוני האנליטיקה אינם זמינים כרגע.';
        return;
      }
      const root = element('section');
      root.dataset.waveScreen = '63';
      root.className = 'a63';
      root.dir = 'rtl';
      root.setAttribute('role','dialog');
      root.setAttribute('aria-modal','true');
      root.setAttribute('aria-label','אנליטיקה ונתוני הטיול');
      const background = [...document.body.children].filter(n=>n !== dock && n.tagName !== 'SCRIPT').map(n=>[n,n.inert]);
      const session = {root,scope:latest,history,dock,launcher,archiveEntry,initialScreen:launcher.dataset.a63Open,parent:dock.parentNode,next:dock.nextSibling,background,events:new AbortController()};
      active = session;
      history.pushOverlay('analytics63', () => close(session, true, true), archiveEntry);
      document.dispatchEvent(new Event('travelmate:request-close-mobile-menu'));
      background.forEach(([n]) => { n.inert = true; });
      document.body.append(root);
      render(session, analytics);
    } catch (_) {
      if (opening !== attempt) return;
      close(active, !archiveEntry, false, archiveEntry);
      launcher.closest('details').querySelector('[data-a63-status]').textContent = 'לא ניתן להציג אנליטיקה עבור הטיול כרגע.';
    } finally {
      if (opening === attempt) opening = null;
      launcher.removeAttribute('aria-busy');
    }
  }
  launchers.forEach(launcher => launcher.addEventListener('click', () => open(launcher)));

  let archivePending = new URLSearchParams(location.search).get('archiveSummary') === '1';
  function resumeArchiveEntry() {
    if (!archivePending || !global.TravelMateHistory || !admission() || !document.querySelector('[data-v121-dock]')) return;
    archivePending = false;
    if (!global.TravelMateHistory.archiveSummaryEntry) return;
    const launcher = launchers.find(node => node.dataset.a63Open === '47');
    if (launcher) void open(launcher, true);
  }
  if (archivePending) {
    Promise.resolve(global.travelMateTripReady).then(resumeArchiveEntry, () => {archivePending = false;});
    global.addEventListener('travelmate:feature-ready', resumeArchiveEntry);
  }

  ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:viewchange','pagehide'].forEach(name => {
    global.addEventListener(name, () => {
      if (name === 'travelmate:account-context-changed') retired = true;
      if (name==='travelmate:account-context-changed' || name==='pagehide') archivePending = false;
      opening = null;
      close(active, false, name==='pagehide', true);
    });
  });
  ['travelmate:trip-synced','travelmate:local-trips-updated'].forEach(name => {
    global.addEventListener(name, () => {
      if (active && !same(active.scope, admission())) close(active, false);
    });
  });
})(window);
