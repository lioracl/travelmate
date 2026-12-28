(function () {
  'use strict';
  if (document.body.dataset.screenId !== '06') return;
  // Presentation adapter only. custom-trip owns admission and all tile data;
  // weather-widget owns requests, forecast state and its existing overlay.
  var alive = true, sharing = false, lifecycle = 0, sleeping = false;
  var retiredControlObserver;
  var weatherViewport, observedWeather;
  function syncWeatherMotion() {
    var widget = document.querySelector('[data-weather-top-widget]');
    if (typeof IntersectionObserver === 'function' && observedWeather !== (alive && widget || null)) {
      weatherViewport?.disconnect();
      observedWeather = alive && widget || null;
      if (observedWeather) {
        widget.dataset.v06Offscreen = 'true';
        weatherViewport = new IntersectionObserver(function (entries, observer) {
          if (observer !== weatherViewport || observedWeather !== widget) return;
          widget.dataset.v06Offscreen = String(!entries[entries.length - 1].isIntersecting);
          syncWeatherMotion();
        });
        weatherViewport.observe(widget);
      }
    }
    if (!widget) return;
    var covered = document.body.classList.contains('mobile-menu-open') ||
      document.body.classList.contains('ai-assistant-open') || widget.closest?.('[inert]') ||
      document.querySelector('.modal-backdrop.open');
    var motion = alive && widget.dataset.v06Offscreen !== 'true' && !sleeping && !document.hidden &&
      document.body.dataset.tripView === 'overview' && !covered ? 'running' : 'paused';
    if (widget.dataset.v06Motion !== motion) widget.dataset.v06Motion = motion;
  }
  // N2 admission: a visible V12 control must not land on an unfinished Legacy
  // destination. Keep each canonical owner in place until its V12 screen exists.
  var unavailable = [
    ['[data-v121-view="plan"],.sidebar [data-view="plan"]', '07'],
    ['[data-overview-budget] > a,.sidebar [data-view="budget"]', '15'],
    ['[data-v121-smart]', '28'],
    ['[data-trip-profile-avatar]', '17'],
    ['.mobile-trip-back,.sidebar > .back,.sidebar > .logo', '01'],
    ['[data-overview-attention-link]', 'attention'],
    ['[data-v121-view="places"],.sidebar [data-view="places"]', '08']
  ];
  var originalUnavailableStyles = new WeakMap();
  function decorateCountryFlag() {
    if (!alive) return;
    document.querySelectorAll('#overview [data-country-flag]').forEach(function (flag) {
      // Windows can display regional indicator letters instead of this emoji.
      // Use the approved circular Japan mark only for the owner's Japan value.
      if (flag.textContent.trim() !== '🇯🇵') return;
      var mark = document.createElement('span');mark.className = 'v06-japan-flag';mark.setAttribute('aria-hidden','true');
      flag.replaceChildren(mark);
    });
  }
  function decorateNextMeta() {
    if (!alive) return;
    var node = document.querySelector('[data-overview-next-meta]');
    if (!node || node.querySelector('.v06-meta-time')) return;
    var parts = node.textContent.split(' · ');
    var last = parts[parts.length - 1];
    if (parts.length === 1 && !/^עד \d{1,2}:\d{2}$/.test(last)) return;
    var place = parts.length > 1 && !/^(?:\d{1,2}:\d{2}|\u2066\d{2}:\d{2}–\d{2}:\d{2}\u2069(?: \(למחרת\))?)$/.test(last) ? parts.pop() : '';
    var rows = [['v06-meta-time', 'fa-regular fa-clock', parts.join(' · ')]];
    if (place) rows.push(['v06-meta-location', 'fa-solid fa-location-dot', place]);
    node.replaceChildren();
    rows.forEach(function (row) {
      var span = document.createElement('span'), glyph = document.createElement('i');
      span.className = row[0];
      glyph.className = row[1];
      glyph.setAttribute('aria-hidden', 'true');
      span.append(glyph);
      const interval = row[0] === 'v06-meta-time' && row[2].match(/^(.*?)\u2066(\d{2}:\d{2}–\d{2}:\d{2})\u2069(.*)$/);
      if (interval) {
        const copy = document.createElement('span'), range = document.createElement('bdi');
        range.dir = 'ltr';
        range.style.whiteSpace = 'nowrap';
        range.textContent = interval[2];
        copy.append(interval[1], range, interval[3]);
        span.append(copy);
      } else span.append(document.createTextNode(row[2]));
      node.append(span);
    });
  }
  function admittedPlacesEntry(node, target) {
    if (target === '08') return !!window.TravelMatePlaces40?.isAvailable();
    if (target !== 'attention' && target !== 'budget-card') return false;
    try {
      var href = node.getAttribute('href');
      if (!href) return false;
      var url = new URL(href, location.href), current = new URL(location.href);
      if (url.origin !== current.origin || url.pathname !== current.pathname || url.username || url.password ||
          ['id','owner','invite'].some(function (key) {
            return url.searchParams.getAll(key).length > 1 || current.searchParams.getAll(key).length > 1 ||
              url.searchParams.get(key) !== current.searchParams.get(key);
          })) return false;
      // custom-trip refreshes the attention arrow with a bare fragment. The router
      // resolves query view first, so a retained ?view=overview would open Overview again.
      const query = url.searchParams.get('view'), fragment = url.hash.slice(1);
      const relative = href === '#' + fragment;
      if (url.searchParams.getAll('view').length > 1 || (!relative && query && fragment && query !== fragment)) return false;
      var view = relative ? fragment : query || fragment;
      if (target === 'budget-card' && view !== 'budget') return false;
      if (relative && query && query !== view && ['plan','budget','places'].includes(view)) {
        url.hash = '';
        url.searchParams.set('view',view);
        node.setAttribute('href',url.href);
      }
      if (view === 'places') return !!window.TravelMatePlaces40?.isAvailable();
      return view === 'plan' ? !!window.TravelMateActivityPresentation :
        view === 'budget' ? !!window.TravelMateBudget40?.isAvailable() : false;
    }
    catch (error) { return false; }
  }
  function markUnavailable() {
    syncWeatherMotion();
    decorateCountryFlag();
    decorateNextMeta();
    var heroTools = document.querySelector('[data-v06-hero-tools]');
    if (heroTools) {
      var toolsScope = window.TravelMateNext25Source?.snapshot();
      heroTools.hidden = !alive || !toolsScope?.userId || toolsScope.ownerId !== toolsScope.userId;
    }
    unavailable.forEach(function (entry) {
      document.querySelectorAll(entry[0]).forEach(function (node) {
        if (entry[1] === '01' || (entry[1] === '17' && (node.closest('[data-chat58-tools]') || window.TravelMateAppShell?.ownsTripHeader?.(node) || avatarShortcutScope(node))) || (entry[1] === '07' && window.TravelMateActivityPresentation) || (entry[1] === '15' && window.TravelMateBudget40 && window.TravelMateBudget40.isAvailable()) || (entry[1] === '28' && window.TravelMateSmart28) || admittedPlacesEntry(node, entry[1])) {
          // Restore only a restriction imposed here. Keep unrelated locks and labels intact.
          var original = originalUnavailableStyles.get(node);
          if (!original) return;
          for (const name of ['style','aria-disabled','title']) {
            if (original[name] == null) node.removeAttribute(name);
            else node.setAttribute(name, original[name]);
          }
          if (node.tagName === 'BUTTON') node.disabled = original.disabled;
          originalUnavailableStyles.delete(node);
          ['data-v121-unavailable','data-v121-target-screen','data-feature-feedback-ready'].forEach(function(name){node.removeAttribute(name);});
          return;
        }
        if (node.dataset.v121Unavailable === 'true') return;
        if (!originalUnavailableStyles.has(node)) originalUnavailableStyles.set(node,{
          style:node.getAttribute('style'), title:node.getAttribute('title'),
          disabled:node.disabled, 'aria-disabled':node.getAttribute('aria-disabled')
        });
        node.dataset.v121Unavailable = 'true';
        node.dataset.v121TargetScreen = entry[1];
        node.setAttribute('aria-disabled', 'true');
        node.title = 'המסך המאושר עדיין אינו זמין';
        if (node.tagName === 'BUTTON') node.disabled = true;
      });
    });
  }
  markUnavailable();
  document.addEventListener('travelmate:wave20-ready',markUnavailable);
  var admissionObserver = new MutationObserver(markUnavailable);
  admissionObserver.observe(document.body, {childList:true,subtree:true});
  function currentCard(card) {
    return alive && !sleeping && !document.hidden && document.body.dataset.tripView === 'overview' &&
      card.isConnected && !card.closest('[hidden],[inert],[aria-hidden="true"]');
  }
  function currentCardLink(card, link) {
    return currentCard(card) && link?.isConnected && !link.hidden && !link.inert &&
      link.getAttribute('aria-disabled') !== 'true' && link.getAttribute('aria-hidden') !== 'true' &&
      admittedPlacesEntry(link,card.hasAttribute('data-overview-budget')?'budget-card':'attention');
  }
  // Admission can change between the last render and keyboard or pointer activation.
  function guardCardLink(event) {
    const link=event.target.closest('a');
    const card=link?.closest('[data-overview-budget],[data-overview-attention]');
    if (!card || card.querySelector(':scope > a')!==link || currentCardLink(card,link)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  document.addEventListener('click',guardCardLink,true);
  document.addEventListener('auxclick',guardCardLink,true);
  document.addEventListener('click', function (event) {
    if (!event.target.closest('[data-v121-unavailable="true"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-trip-share-whatsapp]');
    if (!button || !alive || button.dataset.v121ShareReady) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (sharing || !window.TravelMateFeatures) return;
    sharing = true;
    var admittedLifecycle = lifecycle;
    window.TravelMateFeatures.load('places').then(function (ready) {
      if (ready !== false && alive && admittedLifecycle === lifecycle && button.isConnected) { button.dataset.v121ShareReady = 'true'; button.click(); }
    }).catch(function () { if (alive && admittedLifecycle === lifecycle && button.isConnected) button.title = 'השיתוף אינו זמין כרגע'; }).finally(function () { sharing = false; });
  }, true);
  document.addEventListener('click', function (event) {
    if (!alive) return;
    var plainActivation = !event.defaultPrevented && event.button === 0 &&
      !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
    var overviewActivation = plainActivation && !sleeping && document.body.dataset.tripView === 'overview';
    var nextCard = event.target.closest('[data-overview-next]');
    if (overviewActivation && nextCard && !event.target.closest('a,button,input,textarea,select') && currentCard(nextCard) && window.TravelMateActivityPresentation && window.TravelMateHistory) {
      event.preventDefault(); window.TravelMateHistory.navigate('plan'); return;
    }
    var actionCard = event.target.closest('[data-overview-budget],[data-overview-attention]');
    if (actionCard && overviewActivation && !event.target.closest('a,button,input,textarea,select')) {
      var actionLink = actionCard.querySelector(':scope > a');
      if (currentCardLink(actionCard,actionLink)) {
        event.preventDefault();
        actionLink.click();
        return;
      }
    }
    var nav = event.target.closest('[data-v121-view]');
    if (plainActivation && !sleeping && nav && !nav.hidden && !nav.disabled && window.TravelMateHistory) {
      window.TravelMateHistory.navigate(nav.dataset.v121View);
    }
    if (overviewActivation && event.target.closest('[data-v121-forecast]')) {
      var weather = document.querySelector('[data-weather-top-widget]');
      if (weather) weather.click();
    }
  });

  // The sidebar remains the existing quick-navigation entry. The full tools
  // screen has one temporary presenter and shares the trip History and dock.
  var toolsLaunch = document.querySelector('[data-v121-more-launch]');
  var tools = null;
  function closeTools(restore, fromHistory) {
    if (!tools) return;
    var old = tools;
    tools = null;
    old.events.abort();
    old.releaseHeader?.();
    old.dock.parentNode?.removeChild(old.dock);
    old.parent.insertBefore(old.dock,old.next?.parentNode===old.parent?old.next:null);
    old.more.setAttribute('aria-expanded','false');
    old.opener.setAttribute('aria-expanded','false');
    old.background.forEach(function(entry){entry.node.inert=entry.inert;});
    old.root.replaceChildren();
    old.root.remove();
    if (!fromHistory) old.history.closeOverlay('tools51');
    if (restore) {
      var target = old.opener.isConnected ? old.opener : old.more;
      if (target.isConnected) target.focus({preventScroll:true});
    }
  }
  function toolElement(tag,text,parent) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  }
  function toolsCurrent(session) {
    var c = alive && !sleeping && window.TravelMateNext25Source?.snapshot();
    return tools === session && c && c.tripId === session.scope.tripId &&
      c.userId === session.scope.userId && c.ownerId === c.userId && c.epoch === session.scope.epoch;
  }
  var profileShortcutKey = 'travelmate:trip-profile-shortcut';
  function mateSettingsSession(session,actor) {
    try{
      var payload=session?.access_token?.split('.')[1];
      var claims=payload && JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/')));
      var until=Math.min(Number(session?.expires_at || claims?.exp),Number(claims?.exp))*1000;
      return session?.user?.id===actor && claims?.sub===actor && claims.session_id && until>Date.now()
        ? {id:claims.session_id,until}:null;
    }catch(_){return null;}
  }
  async function openMateSettings(target,opener,panel) {
    if(!['38','68'].includes(target) || !opener?.isConnected || panel?.hidden ||
      panel?.dataset.waveScreen!=='14' || !panel.contains(opener))return false;
    var scope=alive && !sleeping && window.TravelMateNext25Source?.snapshot();
    var cloud=window.TravelMateCloud, generation=cloud?.currentIdentityGeneration?.();
    var route=location.href, entry=window.navigation?.currentEntry;
    if(!scope?.userId || scope.userId!==scope.ownerId || !entry?.key ||
       history.state?.travelMateOverlay!=='ai')return false;
    try{
      var verified=mateSettingsSession(await cloud.getSession(),scope.userId);
      if(!verified || !profileShortcutScope(scope) || cloud!==window.TravelMateCloud ||
        cloud.currentIdentityGeneration()!==generation || location.href!==route ||
        window.navigation?.currentEntry?.key!==entry.key || !opener.isConnected || panel.hidden ||
        panel.dataset.waveScreen!=='14')return false;
      var hint={phase:'open',origin:'mate',screen:target,user:scope.userId,trip:String(scope.tripId),
        route:route,entry:entry.key,lineage:verified.id,expires:Math.min(Date.now()+10000,verified.until)};
      sessionStorage.setItem(profileShortcutKey,JSON.stringify(hint));
      location.assign(new URL('../../index.html?screen=01',location.href));
      return true;
    }catch(_){return false;}
  }
  async function resumeMateSettings(hint,scope,cloud,generation){
    function matches(entryKey=hint.entry){
      return profileShortcutScope(scope) && cloud===window.TravelMateCloud &&
        cloud.currentIdentityGeneration()===generation && hint.expires>Date.now() &&
        location.href===hint.route && window.navigation?.currentEntry?.key===entryKey;
    }
    var verified=mateSettingsSession(await cloud.getSession(),hint.user);
    if(!matches() || verified?.id!==hint.lineage)return false;
    await window.TravelMateFeatures?.ensureAssistant();
    if(!matches())return false;
    var panel=document.querySelector('#travelmate-ai-panel'),orb=document.querySelector('.ai-orb');
    if(!panel || !orb)return false;
    if(panel.hidden)orb.click();
    var focusEntry=window.navigation?.currentEntry?.key;
    var action=hint.screen==='68'?'14-03':'14-04';
    requestAnimationFrame(function(){
      if(focusEntry && matches(focusEntry) && !panel.hidden && panel.dataset.waveScreen==='14')
        panel.querySelector('[data-mate-existing-action="'+action+'"]')?.focus({preventScroll:true});
    });
    return true;
  }
  function profileShortcutScope(original) {
    var current=alive && !sleeping && window.TravelMateNext25Source?.snapshot();
    return current && current.tripId===original.tripId && current.userId===original.userId &&
      current.ownerId===current.userId && current.epoch===original.epoch;
  }
  function avatarShortcutScope(node) {
    if (!node?.matches('.trip-profile-avatar--hero') || !alive || sleeping ||
        document.body.dataset.tripView!=='overview' || node.closest('[role="dialog"]') ||
        window.TravelMateAppShell?.ownsTripHeader?.(node)) return null;
    var current=window.TravelMateNext25Source?.snapshot();
    return current?.userId && current.userId===current.ownerId ? current : null;
  }
  var openingAvatarShortcut=false;
  document.addEventListener('click',function(event){
    var node=event.target.closest('[data-trip-profile-avatar]'), scope=node && avatarShortcutScope(node);
    if (!scope || node.disabled || openingAvatarShortcut) return;
    event.preventDefault();event.stopImmediatePropagation();
    openingAvatarShortcut=true;
    openHomeShortcut({scope},'17',node,true).finally(()=>{openingAvatarShortcut=false;});
  },true);
  function shortcutSessionId(session) {
    try {
      var payload=session?.access_token?.split('.')[1];
      var id=payload && JSON.parse(atob(payload.replace(/-/g,'+').replace(/_/g,'/'))).session_id;
      return typeof id==='string' && id || null;
    } catch (_) { return null; }
  }
  async function openHomeShortcut(session, target, status, avatar) {
    var admitted=()=>avatar ? status.isConnected && avatarShortcutScope(status) && profileShortcutScope(session.scope) : toolsCurrent(session);
    var note=message=>{if (avatar) status.title=message;else status.textContent=message;};
    if (session.profileOpening || !admitted()) return;
    session.profileOpening=true;
    var cloud=window.TravelMateCloud, generation=cloud?.currentIdentityGeneration?.(), route=location.href;
    var scope=session.scope, user, timer;
    try {
      user=await Promise.race([
        cloud?.getSession?.(),
        new Promise(resolve=>{timer=setTimeout(resolve,400);})
      ]);
      if (!admitted() || cloud!==window.TravelMateCloud ||
          cloud?.currentIdentityGeneration?.()!==generation || location.href!==route) return;
      var lineage=shortcutSessionId(user);
      if (!lineage || user?.user?.id!==scope.userId) {note('לא ניתן לאמת את החשבון עבור הקיצור.');return;}
      var overlay=!avatar && history.state?.travelMateOverlay==='tools51';
      var envelope={phase:'open',screen:target,origin:avatar?'avatar':'tools',user:scope.userId,trip:String(scope.tripId),lineage:lineage,expires:Date.now()+10000};
      function depart() {
        if (!profileShortcutScope(scope) || cloud!==window.TravelMateCloud ||
            cloud?.currentIdentityGeneration?.()!==generation || route!==location.href) return;
        try { sessionStorage.setItem(profileShortcutKey,JSON.stringify(envelope)); } catch (_) {return;}
        location.assign(new URL('../../index.html?screen=01', location.href));
      }
      if (overlay) window.addEventListener('popstate',depart,{once:true});
      if (!avatar) closeTools(false);
      if (!overlay) depart();
    } catch (_) { if (admitted()) note('הקיצור אינו זמין כרגע.'); }
    finally { clearTimeout(timer);session.profileOpening=false; }
  }
  var refreshingProfileShortcut=false, profileReturnRetry=null;
  function readyProfileAvatar() {
    return [...document.querySelectorAll('[data-trip-profile-avatar].trip-profile-avatar--hero')]
      .find(node=>avatarShortcutScope(node) && !node.disabled && node.getClientRects().length);
  }
  async function restoreHomeShortcut() {
    if (refreshingProfileShortcut || sleeping) return;
    var hint;
    try { hint=JSON.parse(sessionStorage.getItem(profileShortcutKey)); } catch (_) {return;}
    if (hint?.phase!=='return' || !(hint.origin==='mate'?['38','68']:['17','18','59']).includes(hint.screen) || hint.expires<Date.now()) return;
    var current=alive && window.TravelMateNext25Source?.snapshot(), cloud=window.TravelMateCloud;
    if (!current || !dockProfileShortcutAvailable(current,hint)) return;
    if (hint.origin==='avatar' && !readyProfileAvatar()) {
      if (profileReturnRetry===null)
        profileReturnRetry=setTimeout(()=>{profileReturnRetry=null;restoreHomeShortcut();},100);
      return;
    }
    refreshingProfileShortcut=true;
    var gen=cloud?.currentIdentityGeneration?.();
    try {
      if(hint.origin==='mate'){
        sessionStorage.removeItem(profileShortcutKey);
        await resumeMateSettings(hint,current,cloud,gen);
        return;
      }
      var user=await cloud?.getSession?.();
      if (!profileShortcutScope(current) || gen!==cloud?.currentIdentityGeneration?.() || hint.expires<Date.now() ||
          user?.user?.id!==hint.user || shortcutSessionId(user)!==hint.lineage) {
        sessionStorage.removeItem(profileShortcutKey);return;
      }
      if (hint.origin==='avatar') {
        var avatar=readyProfileAvatar();
        if (!avatar) {
          if (profileReturnRetry===null)
            profileReturnRetry=setTimeout(()=>{profileReturnRetry=null;restoreHomeShortcut();},100);
          return;
        }
        sessionStorage.removeItem(profileShortcutKey);
        avatar.focus({preventScroll:true});
      } else {
        sessionStorage.removeItem(profileShortcutKey);
        openTools();
        tools?.root.querySelector('[data-tools51-home="'+hint.screen+'"]')?.focus({preventScroll:true});
      }
    } catch (_) {}
    finally { refreshingProfileShortcut=false; }
  }
  function dockProfileShortcutAvailable(scope,hint) {
    return scope.userId===hint.user && scope.ownerId===hint.user && String(scope.tripId)===hint.trip;
  }

  function openTools(event) {
    if (tools || !alive || sleeping) return;
    var scope=window.TravelMateNext25Source?.snapshot(),history=window.TravelMateHistory;
    var dock=document.querySelector('[data-v121-dock]');
    var more=dock?.querySelector('[data-mobile-menu]');
    if (!scope?.userId || scope.ownerId!==scope.userId || !history || !more || dock.closest('[role="dialog"]')) return;
    var opener=event?.currentTarget || more;
    var root=toolElement('section'), stage=toolElement('div','',root);
    root.className='v121-tools51';root.dataset.waveScreen='51';root.dir='rtl';
    root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');
    root.setAttribute('aria-label','כל כלי הטיול');
    stage.className='v121-tools51-stage';
    var background=Array.from(document.body.children).filter(node=>node!==dock && node.tagName!=='SCRIPT' && !node.matches('[data-security-dialog],.trip-notification-panel'))
      .map(node=>({node,inert:node.inert}));
    var session={scope,history,root,dock,more,opener,background,parent:dock.parentNode,next:dock.nextSibling,events:new AbortController()};
    tools=session;
    var signal=session.events.signal;
    function row(label,parent,action) {
      var control=toolElement('button',label,parent);control.type='button';
      if (action) control.addEventListener('click',function(){
        if (!toolsCurrent(session)) {closeTools(false);return;}
        action();
      },{signal});
      else control.disabled=true;
      return control;
    }
    var hero=toolElement('header','',stage);
    var image=getComputedStyle(document.getElementById('overview')).getPropertyValue('--tm-destination-image').trim();
    if (image && image!=='none') hero.style.backgroundImage='linear-gradient(0deg,#17305bd9,#17305b3d),'+image;
    var headerBar=toolElement('div','',hero);headerBar.className='v121-tools51-bar';
    var headerSlot=toolElement('div','',headerBar);headerSlot.className='v121-tools51-profile';headerSlot.dataset.tools51Profile='';
    var returnControl=row('',headerBar,()=>closeTools(true));
    returnControl.className='v121-tools51-back';
    returnControl.setAttribute('aria-label','חזרה לסקירה');
    var returnIcon=toolElement('i','',returnControl);
    returnIcon.className='fa-solid fa-chevron-right';
    returnIcon.setAttribute('aria-hidden','true');
    toolElement('p',scope.title,hero);
    var heading=toolElement('h1','עוד',hero);
    heading.tabIndex=-1;
    toolElement('p','כל כלי הטיול — בהקשר הטיול הנבחר',hero);
    var list=toolElement('div','',stage);list.className='v121-tools51-list';
    var direct = function(selector) {
      function admittedTarget() {
        var matches=document.querySelectorAll(selector), target=matches.length===1?matches[0]:null;
        return target?.isConnected && !target.disabled && target.getAttribute('aria-disabled')!=='true' ? target : null;
      }
      if (!admittedTarget()) return null;
      return function () {
        var target=admittedTarget();
        if (!target) {toolsStatus.textContent='הכלי אינו זמין כעת.';return;}
        closeTools(false,true);
        try {if(target.isConnected && !target.disabled)target.click();}
        finally {history.closeOverlay('tools51');}
      };
    };
    function openThrough(view, launch) {
      return function () {
        closeTools(false);
        var events=new AbortController(), signal=events.signal, timer;
        function cancel() {clearTimeout(timer);events.abort();}
        ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','pagehide'].forEach(name=>window.addEventListener(name,cancel,{signal}));
        function ready() {
          if (signal.aborted || history.currentView()!==view) return;
          var current=alive && window.TravelMateNext25Source?.snapshot();
          if (!current || current.tripId!==scope.tripId || current.userId!==scope.userId || current.epoch!==scope.epoch) {cancel();return;}
          if (launch()!==false) cancel();
        }
        window.addEventListener('travelmate:feature-ready',()=>queueMicrotask(ready),{signal});
        window.addEventListener('travelmate:viewchange',event=>{
          if (event.detail?.view && event.detail.view!==view) cancel();
          else queueMicrotask(ready);
        },{signal});
        document.addEventListener('travelmate:planner-ready',()=>queueMicrotask(ready),{signal});
        timer=setTimeout(cancel,2500);
        history.navigate(view);
        queueMicrotask(ready);
      };
    }
    var calendar=window.TravelMateActivityPresentation ? openThrough('plan',function(){
      var trigger=document.querySelector('[data-wave-plan-calendar]');
      if (!trigger) return false;
      trigger.click();
      return !!document.querySelector('[data-wave-screen="44"]');
    }) : null;
    var exportDay=window.TravelMateActivityPresentation?.openCalendarExport && window.TravelMateFeatures?.has('plan') ? openThrough('plan',function(){
      var trigger=document.querySelector('#plan .v121-plan-menu summary');
      return !!trigger && trigger.getClientRects().length>0 && window.TravelMateActivityPresentation.openCalendarExport(trigger);
    }) : null;
    var outings=window.TravelMatePlaces40?.isAvailable() ? openThrough('places',function(){
      var owner=window.TravelMatePlaces40;
      if (!document.querySelector('.p40')) return false;
      owner.open('54',more);
      return !!document.querySelector('.p40[data-wave-screen="54"]');
    }) : null;
    var toolsStatus=toolElement('p','',stage);
    toolsStatus.setAttribute('role','status');
    var featureLoading=false;
    function openFeature(view, failure) {
      return async function () {
        if (featureLoading) return;
        featureLoading=true;
        try {
          var ready=await window.TravelMateFeatures.load(view);
          if (!toolsCurrent(session)) return;
          if (!ready) {toolsStatus.textContent=failure;return;}
          closeTools(false);
          history.navigate(view);
        } catch (error) {
          if (toolsCurrent(session)) toolsStatus.textContent=failure;
        } finally {featureLoading=false;}
      };
    }
    var budget = window.TravelMateBudget40?.isAvailable() ? () => {closeTools(false);history.navigate('budget');} : null;
    var vault = window.TravelMateVault40?.isAvailable() ? () => {
      closeTools(false,true);
      try {window.TravelMateVault40.open(more,'16');}
      finally {history.closeOverlay('tools51');}
    } : null;
    [
      ['תקציב והוצאות',budget], ['מסמכים וכספת',vault],
      ['לינה',document.querySelector('[data-screen41-open]:not(:disabled)') ? direct('[data-screen41-open]') : null],
      ['תחבורה',window.TravelMateFeatures?.has('transport') ? openFeature('transport','מסך התחבורה אינו זמין כעת.') : null],
      ['שיתוף',window.TravelMateFeatures?.has('group') ? openFeature('group','מסך השיתוף אינו זמין כעת.') : null], ['לוח שנה פנימי',calendar], ['ייצוא ליומן',exportDay],
      ['זיכרונות',direct('[data-a63-open="46"]')], ['סיכום',direct('[data-a63-open="47"]')],
      ['טיולי יום',outings]
    ].forEach(function(entry){row(entry[0]+(entry[1]?'':' — לא זמין'),list,entry[1]);});
    [['פרופיל','17'],['הגדרות','18'],['עזרה ואודות','59']].forEach(function(entry){
      var shortcut=row(entry[0],list,()=>openHomeShortcut(session,entry[1],toolsStatus));
      shortcut.dataset.tools51Home=entry[1];
    });
    var back=toolElement('a','חזרה לכל הטיולים',list);
    back.href='../../index.html?screen=01';back.dataset.v121MoreExit='';
    toolElement('p','קונספטים עתידיים זמינים בסקירה בלבד.',list);
    history.pushOverlay('tools51',()=>closeTools(true,true));
    document.dispatchEvent(new Event('travelmate:request-close-mobile-menu'));
    background.forEach(function(entry){entry.node.inert=true;});
    more.setAttribute('aria-expanded','true');
    opener.setAttribute('aria-expanded','true');
    root.append(dock);document.body.append(root);
    session.releaseHeader=window.TravelMateAppShell?.mountTripHeader?.(headerSlot);
    heading.focus();
    dock.addEventListener('click',function(event){
      var button=event.target.closest('button');
      if (!button) return;
      if (button===more) {event.stopPropagation();closeTools(true);return;}
      closeTools(false);
    },{capture:true,signal});
    root.addEventListener('keydown',function(event){
      if (event.key==='Escape') {event.stopPropagation();event.preventDefault();closeTools(true);return;}
      if (event.key!=='Tab') return;
      var focusable=Array.from(root.querySelectorAll('button:not(:disabled),a[href]')).filter(n=>n.getClientRects().length);
      var index=focusable.indexOf(document.activeElement);
      if (index<0 || event.shiftKey && index===0 || !event.shiftKey && index===focusable.length-1) {
        event.preventDefault();(event.shiftKey?focusable.at(-1):focusable[0])?.focus();
      }
    },{signal});
  }
  toolsLaunch?.addEventListener('click',openTools);
  document.querySelector('[data-v06-hero-tools] button')?.addEventListener('click',openTools);
  window.addEventListener('pageshow',()=>queueMicrotask(restoreHomeShortcut));
  window.addEventListener('travelmate:feature-ready', restoreHomeShortcut);
  Promise.resolve(window.travelMateTripReady).then(()=>{markUnavailable();restoreHomeShortcut();},()=>{});
  ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:viewchange','pagehide']
    .forEach(name=>window.addEventListener(name,()=>closeTools(false)));
  // The existing More link owns departure. Carry only a short-lived UI hint
  // across the document navigation, bound to the already admitted session.
  var leavingForAllTrips = null;
  document.addEventListener('click', async function (event) {
    var link = event.target.closest('.sidebar > a.back,.mobile-trip-back,[data-v121-more-exit]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || document.body.dataset.tripView !== 'overview') return;
    var target = new URL(link.href, location.href);
    if (target.origin !== location.origin || target.searchParams.get('screen') !== '01') return;
    event.preventDefault();
    if (leavingForAllTrips?.link.isConnected) return;
    var attempt = {link:link};
    leavingForAllTrips = attempt;
    var key = 'travelmate:all-trips-return', hint = { expires: Date.now() + 10000 };
    var epoch = lifecycle, route = location.href, cloud = window.TravelMateCloud, timer;
    try {
      var trip = alive && window.TravelMateNext25Source?.snapshot();
      var generation = cloud?.currentIdentityGeneration();
      if (trip && trip.userId && trip.ownerId === trip.userId) {
        var session = await Promise.race([
          cloud.getSession(),
          new Promise(function (resolve) { timer = setTimeout(resolve, 400); })
        ]);
        var payload = session?.access_token?.split('.')[1];
        var lineage = payload && JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).session_id;
        var current = alive && window.TravelMateNext25Source?.snapshot();
        if (current && epoch === lifecycle && cloud === window.TravelMateCloud &&
            current.epoch === trip.epoch && current.tripId === trip.tripId &&
            current.userId === trip.userId && current.ownerId === trip.ownerId && cloud.currentIdentityGeneration() === generation &&
            session?.user?.id === trip.userId && typeof lineage === 'string' && lineage) {
          Object.assign(hint, { user: trip.userId, trip: trip.tripId, lineage: lineage });
        }
      }
    } catch (_) { /* An unavailable session permits only the heading fallback. */ }
    finally { clearTimeout(timer); }
    if (leavingForAllTrips !== attempt || !link.isConnected || sleeping || epoch !== lifecycle ||
        route !== location.href || document.body.dataset.tripView !== 'overview') {
      if (leavingForAllTrips === attempt) leavingForAllTrips = null;
      return;
    }
    try { sessionStorage.setItem(key, JSON.stringify(hint)); } catch (_) {}
    location.assign(target.href);
  }, true);
  // custom-trip's travelmate:account-context-changed admission remains authoritative.
  function each(selector, action) {
    document.querySelectorAll(selector).forEach(function (node) {
      try { action(node); }
      catch (error) { console.error('TravelMate Overview privacy node cleanup failed', error); }
    });
  }
  function scrubControlText(control) {
    // These labels belong to the shell. Restore them from literals, never from
    // a retired trip's DOM. Keep the elements and their bound controls in place.
    var labels = new Map();
    [
      ['[data-overview-budget] > div > small', 'מצב התקציב'],
      ['[data-overview-attention] [data-overview-attention-heading]', 'דורש תשומת לב', 'מצב הטיול'],
      ['[data-overview-lodging] > div > small', 'מקום לינה']
    ].forEach(function (entry) {
      var label = control.querySelector(entry[0]);
      if (label) labels.set(label, label.textContent === entry[2] ? entry[2] : entry[1]);
    });
    var walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      var label = labels.get(node.parentElement);
      if (label) labels.delete(node.parentElement);
      if (node.data !== (label || '')) node.data = label || '';
    }
    labels.forEach(function (text, label) {
      label.append(document.createTextNode(text));
    });
  }
  function scrubOverview() {
    document.title = 'TravelMate';
    document.body.style.removeProperty('--trip-bg-image');
    each('[data-v121-title],[data-city],[data-country],[data-country-flag],[data-dates],[data-days],[data-type],[data-budget],'+
      '[data-overview-budget-title],[data-overview-budget-meta],[data-overview-next-label],[data-overview-next-title],[data-overview-next-meta],'+
      '[data-overview-attention-title],[data-overview-attention-meta],[data-overview-lodging-title],[data-overview-lodging-meta],'+
      '[data-v121-budget-percent],[data-trip-today],[data-today-focus]', function (node) { node.replaceChildren(); });
    each('[data-overview-budget]', function (node) { node.classList.remove('is-over-budget'); });
    each('[data-overview-converter-open]', function (node) { node.hidden=true; });
    each('[data-overview-attention] .overview-status-icon i', function (node) {
      node.classList.remove('fa-triangle-exclamation', 'fa-circle-check');
    });
    each('[data-overview-control-center] img,#overview img,.mobile-header img,#destination-info img', function (node) {
      node.hidden = true; ['src','srcset','alt','title','aria-label'].forEach(function (name) { node.removeAttribute(name); });
    });
    each('[data-maps],[data-wiki],[data-tourism],[data-search],[data-overview-attention-link]', function (node) {
      node.removeAttribute('href'); node.removeAttribute('title');
    });
    each('#overview,[data-overview-control-center],.mobile-header,#destination-info', function (root) {
      [root].concat(Array.from(root.querySelectorAll('*'))).forEach(function (node) {
        Array.from(node.attributes).forEach(function (attribute) {
          if (/^data-destination(?:-|$)/.test(attribute.name)) node.removeAttribute(attribute.name);
          if (/^(title|aria-description|aria-label)$/.test(attribute.name)) node.removeAttribute(attribute.name);
        });
        node.style.removeProperty('--tm-destination-image');
        node.style.removeProperty('background-image');
      });
    });
    var hero = document.querySelector('#overview');
    if (hero) {
      hero.style.removeProperty('--tm-destination-image');
      hero.style.removeProperty('background-image');
      hero.removeAttribute('data-destination-request');
      hero.inert = true;
    }
    var control = document.querySelector('[data-overview-control-center]');
    if (retiredControlObserver) retiredControlObserver.disconnect();
    if (control) {
      control.inert = true;
      scrubControlText(control);
      retiredControlObserver = new MutationObserver(function () {
        if (!alive) scrubControlText(control);
      });
      retiredControlObserver.observe(control, {childList:true, characterData:true, subtree:true});
    }
    var quick = document.querySelector('.v06-quick'); if (quick) quick.inert = true;
    var resources = document.querySelector('#destination-info'); if (resources) resources.inert = true;
    var progress = document.querySelector('[data-v121-budget-progress]');
    if (progress) { progress.hidden = true; progress.removeAttribute('value'); }
  }
  function invalidate() {
    alive = false;
    lifecycle++;
    syncWeatherMotion();
    try { if (window.TravelMateWeatherWidget) window.TravelMateWeatherWidget.retire(); }
    catch (error) { console.error('TravelMate weather retirement failed', error); }
    try { scrubOverview(); }
    catch (error) { console.error('TravelMate Overview privacy cleanup failed', error); }
  }
  window.TravelMateOverview06 = Object.freeze({openMateSettings:openMateSettings,invalidate: invalidate, isActive: function () { return alive; }, activate: function () {
    var control = document.querySelector('[data-overview-control-center]');
    if (retiredControlObserver) {
      retiredControlObserver.disconnect();
      retiredControlObserver = null;
      if (control) scrubControlText(control);
    }
    alive = true;
    syncWeatherMotion();
    var hero = document.querySelector('#overview'); if (hero) hero.inert = false;
    if (control) control.inert = false;
    var quick = document.querySelector('.v06-quick'); if (quick) quick.inert = false;
    var resources = document.querySelector('#destination-info'); if (resources) resources.inert = false;
    if (hero) hero.setAttribute('aria-label', 'סקירת הטיול');
    if (control) control.setAttribute('aria-label', 'מצב הטיול עכשיו');
    each('[data-overview-budget] > a', function (link) { link.setAttribute('aria-label', 'פתיחת התקציב'); });
    each('[data-v121-budget-progress]', function (meter) { meter.setAttribute('aria-label', 'ניצול התקציב'); });
    each('[data-trip-share-whatsapp]', function (button) { button.setAttribute('aria-label', 'שיתוף הטיול'); });
    each('[data-maps]', function (link) { link.setAttribute('aria-label', 'פתיחת מפת היעד'); });
    var nextOpen = document.querySelector('[data-next25-open]'); if (nextOpen) nextOpen.setAttribute('aria-label', 'פרטי הפעילות הבאה');
    var lodgingOpen = document.querySelector('[data-screen41-open]'); if (lodgingOpen) lodgingOpen.setAttribute('aria-label', 'פתיחת מקומות לינה');
    if (window.TravelMateWeatherWidget) window.TravelMateWeatherWidget.activate();
  }});
  // No additional dock/assistant launcher: app.js binds the one pre-existing orb.
  window.addEventListener('travelmate:viewchange', function () {
    syncWeatherMotion();
    var orb = document.querySelector('.ai-orb');
    var host = document.querySelector('[data-v121-orb-host]');
    var view = document.body.dataset.tripView;
    if (view !== 'overview') leavingForAllTrips = null;
    var dockView = ['overview','plan','budget','transport','getaways','destination-info','group'].includes(view) ||
      (view === 'places' && window.TravelMatePlaces40?.isAvailable());
    var target = dockView && host ? host : document.body;
    if (orb && orb.parentNode !== target) {
      var label = host && host.querySelector('#screen06-mate-label');
      target.insertBefore(orb, label && label.parentNode === target ? label : null);
    }
  });
  // Screen 42 restores focus with preventScroll. Reveal a returned action
  // only when the restored list would leave it outside the usable viewport.
  document.addEventListener('focusin', function (event) {
    var action=event.target;
    if (document.body.dataset.tripView!=='transport' ||
        !action.matches?.('#transport[data-v121-transport] [data-transport-segments] button:is([data-transport-expense],[data-transport-document])') ||
        action.matches(':active')) return;
    requestAnimationFrame(function () {
      if (sleeping || !alive || document.body.dataset.tripView!=='transport' ||
          document.activeElement!==action || !action.isConnected || action.closest('[inert],[hidden]')) return;
      var rect=action.getBoundingClientRect(), bottom=window.innerHeight;
      document.querySelectorAll('[data-v121-dock], [data-v121-dock] .ai-orb').forEach(function (node) {
        var box=node.getBoundingClientRect();
        if (box.height && box.right>rect.left && box.left<rect.right) bottom=Math.min(bottom,box.top);
      });
      if (rect.height && (rect.top<0 || rect.bottom>bottom))
        action.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    });
  });
  document.addEventListener('visibilitychange', syncWeatherMotion);
  window.addEventListener('travelmate:weather-context-change', syncWeatherMotion);
  window.addEventListener('pagehide', function () { sleeping = true; leavingForAllTrips = null; syncWeatherMotion(); });
  window.addEventListener('pageshow', function () { sleeping = false; syncWeatherMotion(); });
  // Observe overlay classes and inert backgrounds, not every
  // animated frame or data update. The weather data owner remains untouched.
  var motionObserver = new MutationObserver(syncWeatherMotion);
  motionObserver.observe(document.body, {attributes:true,subtree:true,attributeFilter:['class','inert']});

  // Package A G1: Group43 presentation only. Collaboration retains all data/actions.
  (function group43HeaderPresentation() {
    var headerLease = null, pendingFrame = 0, retired = false;
    function scope() { try { return window.TravelMateNext25Source?.snapshot(); } catch (_) { return null; } }
    function same(a,b) { return a && b && a.userId===b.userId && a.ownerId===b.ownerId && a.tripId===b.tripId && a.epoch===b.epoch; }
    function release(removeSlot) {
      var old=headerLease;headerLease=null;
      if (!old) return;
      old.release?.();
      old.root.inert=old.inert;
      if (removeSlot && old.slot.isConnected) old.slot.remove();
    }
    function visibleDialog() {
      return document.querySelector('body > :is([data-security-dialog],.trip-notification-panel,.pf40,#travelmate-ai-panel):not([hidden]):not([inert])');
    }
    function sync() {
      pendingFrame=0;
      if (retired) return;
      var root=document.querySelector('#group[data-v121-group]'), current=scope();
      if (document.body.dataset.tripView!=='group' || !root?.isConnected || !current?.userId || !Number.isSafeInteger(current.epoch)) { release(true);return; }
      if (root.hasAttribute('data-v121-chat-open') || root.querySelector('[data-invite-dialog]:not([hidden])')) { release(false);return; }
      if (headerLease && (!same(headerLease.scope,current) || headerLease.root!==root)) release(true);
      var dialog=visibleDialog();
      if (!headerLease && dialog) return;
      if (!headerLease || !headerLease.slot.querySelector('[data-trip-profile-avatar]') && !dialog) {
        release(false);
        var heading=root.querySelector('.collaboration-heading');
        if (!heading || !window.TravelMateAppShell?.mountTripHeader) return;
        var slot=heading.querySelector('[data-group43-tools]');
        if (!slot) {slot=document.createElement('div');slot.dataset.group43Tools='';heading.append(slot);}
        headerLease={root:root,slot:slot,scope:current,inert:root.inert,dialog:null,release:window.TravelMateAppShell.mountTripHeader(slot)};
      }
      var lease=headerLease, previous=lease.dialog;
      var inert=lease.inert || Boolean(dialog);
      if (root.inert!==inert) root.inert=inert;
      lease.dialog=dialog;
      if (previous && !dialog && !previous.matches('#travelmate-ai-panel') && !root.contains(document.activeElement)) {
        lease.slot.querySelector(previous.matches('.trip-notification-panel')?'.trip-notification-mobile':'[data-trip-profile-avatar]')?.focus({preventScroll:true});
      }
    }
    function schedule() {if(retired)return;if(document.body.dataset.tripView!=='group'){if(pendingFrame)cancelAnimationFrame(pendingFrame);pendingFrame=0;release(true);return;}if(!pendingFrame)pendingFrame=requestAnimationFrame(sync);}
    function retire() {retired=true;if(pendingFrame)cancelAnimationFrame(pendingFrame);pendingFrame=0;observer.disconnect();release(true);}
    var observer=new MutationObserver(schedule);
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-trip-view','data-v121-chat-open','hidden','inert']});
    window.addEventListener('travelmate:viewchange',function(){if(document.body.dataset.tripView!=='group')release(true);schedule();});
    window.addEventListener('travelmate:mate-dock-returned',schedule);
    ['travelmate:account-context-changed','travelmate:canonical-trip-replaced'].forEach(function(name){window.addEventListener(name,retire);});
    window.addEventListener('pagehide',function(){if(pendingFrame)cancelAnimationFrame(pendingFrame);pendingFrame=0;release(true);});
    window.addEventListener('pageshow',schedule);
    schedule();
  })();
})();
