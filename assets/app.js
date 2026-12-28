var appScript=document.currentScript;
// Presentation only: every Plan renderer uses this label owner; stored codes stay intact.
window.TravelMatePlaceLabels=Object.freeze({category:function(value,fallback){
  var labels={attraction:'אטרקציה',attractions:'אטרקציות',restaurant:'מסעדה',restaurants:'מסעדות',cafe:'בית קפה',hotel:'מלון',museum:'מוזיאון',park:'פארק',shopping:'קניות',food:'אוכל ושתייה',nature:'טבע',beach:'חוף',bakery:'מאפייה',supermarket:'סופרמרקט',transport:'תחבורה',other:'אחר'};
  var raw=String(value||'').trim();return labels[raw.toLowerCase()]||raw||fallback||'מקום';
}});
// Trip features retain closures over the loaded trip. Re-enter every trip
// page after an account change so those closures use the new account state.
if (/\/trip\//.test(location.pathname)) window.addEventListener('travelmate:account-context-changed', function (event) {
  var page = window.TravelMateTripLifecycle;
  if (page && page.deferInitialNavigation && page.deferInitialNavigation()) return;
  // An unreadable same-account partition is not evidence that its trip vanished.
  // Account replacement still leaves this page so old trip closures cannot run.
  var change = event.detail || {};
  if (change.storageReady === false && (!change.previousUserId || change.previousUserId === change.userId)) return;
  var trips = event.detail && event.detail.trips || [];
  var id = new URLSearchParams(location.search).get('id');
  var nextTrip = trips.find(function (trip) { return trip && String(trip.id) === String(id); });
  // The old account's document is always discarded. The new owner
  // must re-enter Budget under a fresh session and prove the pair again.
  var recovery = change.storageReady === false && change.reopenExpenseRoute === true &&
    change.userId && change.userId === new URLSearchParams(location.search).get('owner') &&
    change.userId === window.TravelMateCloud?.currentUserId?.();
  if (!id || nextTrip || recovery) location.reload();
  else location.replace(new URL('../../index.html', location.href).href);
});
// Consume only an account transition missed before this coordinator loaded.
(function () {
  var target = window.TravelMateTripLifecycle?.takeEarlyNavigation?.();
  if (target === 'reload') location.reload();
  else if (target === 'home') location.replace(new URL('../../index.html', location.href).href);
})();
var appAssetVersion=(function(){try{return new URL(appScript.src,location.href).searchParams.get('v')||'20261015-03'}catch(error){return'20261015-03'}})();
(function(){
  var version=appAssetVersion;
  var loadedStyles={},loadedScripts={},featureLoads={},readyFeatures={};
  var isHomePage=Boolean(document.body&&document.body.classList.contains('home-page'));
  var baseStyles=['language.css','mobile-menu.css','navigation-memory.css','network-usage.css','trip-redesign.css','modal-system.css','theme.css','ai-assistant.css','fixed-reminders.css'];
  var homeBaseStyles=['language.css','network-usage.css','theme.css'];
  var finalStyle='readable-glass.css';
  var dynamicSectionViews={transport:true,getaways:true,group:true,memories:true};
  var features={
    overview:{styles:['weather-widget.css','trip-intelligence.css'],scripts:['weather-widget.js']},
    intelligence:{styles:['smart-trip-mode.css'],scripts:['trip-context.js','learned-preferences.js','learned-profile.js','personalized-suggestions.js','smart-trip-decisions.js','smart-trip-mode.js','smart-trip-actions.js','trip-intelligence.js']},
    assistant:{styles:['ai-assistant.css','smart-hub.css'],scripts:['settings-preferences.js','voice-providers.js','mate-voice.js','trip-context.js','ai-assistant.js','smart-hub.js']},
    account:{styles:['profile-wizard.css','security-center.css','admin-center.css'],scripts:['settings-preferences.js','voice-providers.js','mate-voice.js','learned-preferences.js','learned-profile.js','learned-profile-ui.js','profile-wizard.js','security-center.js','admin-center.js']},
    places:{styles:['nearby.css','place-planner.css','lodging-manager.css','place-auto-fill.css','smart-plan-tools.css','place-directions.css','place-sharing.css'],scripts:['trip-context.js','learned-preferences.js','learned-profile.js','personalized-suggestions.js','lodging-manager.js','place-auto-fill.js','place-directions.js']},
    plan:{styles:['calendar-export.css','smart-trip-mode.css','auto-planner.css','place-planner.css','lodging-manager.css','place-auto-fill.css','smart-plan-tools.css','place-directions.css','plan-ux-polish.css','free-time-finder.css'],scripts:['calendar-export.js','calendar-export-ui.js','trip-context.js','auto-planner.js','lodging-manager.js','place-auto-fill.js','place-directions.js','plan-ux-polish.js','free-time-finder.js','smart-trip-decisions.js','smart-trip-mode.js','smart-trip-actions.js']},
    notesArchive:{styles:['ai-assistant.css'],scripts:['ai-assistant.js']},
    documents:{styles:['document-vault.css'],scripts:['document-vault.js']},
    budget:{styles:['trip-experience.css'],scripts:['currency-metadata.js','trip-experience.js']},
    memories:{styles:['trip-experience.css','trip-replay.css'],scripts:['trip-context.js','trip-analytics.js','currency-metadata.js','trip-experience.js','trip-replay.js']},
    summary:{styles:['trip-experience.css','trip-replay.css'],scripts:['trip-context.js','trip-analytics.js','currency-metadata.js','trip-experience.js','trip-replay.js']},
    group:{styles:['collaboration.css','chat-place-sharing.css','place-directions.css'],scripts:['place-directions.js','collaboration.js']},
    transport:{styles:['transport-planner.css','travel-services.css','place-directions.css'],scripts:['travel-services.js','transport-planner.js','place-directions.js']},
    getaways:{styles:['travel-services.css'],scripts:['travel-services.js']},
    about:{styles:['about.css'],scripts:['about.js']}
  };
  function assetUrl(file){return new URL(file,appScript.src).href+'?v='+version}
  function loadStyle(file){
    if(loadedStyles[file])return loadedStyles[file];
    loadedStyles[file]=new Promise(function(resolve){
      var existing=document.querySelector('link[data-travelmate-style="'+file+'"],link[href*="/assets/'+file+'"]');
      if(existing){resolve(true);return}
      var style=document.createElement('link');style.rel='stylesheet';style.href=assetUrl(file);style.dataset.travelmateStyle=file;style.onload=function(){resolve(true)};style.onerror=function(){console.error('TravelMate style failed to load:',file);style.remove();delete loadedStyles[file];resolve(false)};var finalLink=document.querySelector('link[data-travelmate-style="'+finalStyle+'"]');if(file!==finalStyle&&finalLink)document.head.insertBefore(style,finalLink);else document.head.appendChild(style)
    });
    return loadedStyles[file]
  }
  function loadScript(file,fxOnly){
    var nearbyCacheOnly=file==='nearby.js' && document.body?.dataset.screenId==='06';
    var key=fxOnly?'trip-experience.js:fx':nearbyCacheOnly?'nearby.js:cache':file;
    if(fxOnly && window.TravelMateFx) return Promise.resolve(true);
    if(loadedScripts[key])return loadedScripts[key];
    var expected=new URL(assetUrl(file));
    var existing=[].slice.call(document.scripts).find(function(script){
      if(!script.src || (script.dataset?.travelmateFxOnly === 'true') !== Boolean(fxOnly) ||
         (script.dataset?.travelmateNearbyCacheOnly === 'true') !== nearbyCacheOnly)return false;
      try {
        var candidate=new URL(script.src,expected);
        return candidate.protocol===expected.protocol &&
          candidate.host===expected.host && candidate.pathname===expected.pathname;
      } catch(error) {
        return false;
      }
    });
    function initialized() {
      if (fxOnly) return typeof window.TravelMateFx?.refreshBudget === 'function';
      if (nearbyCacheOnly) return typeof window.TravelMateNearby?.lookupDestination === 'function';
      if (file === 'currency-metadata.js') return typeof window.TravelMateCurrencyMetadata?.lookup === 'function';
      if (file === 'document-vault.js') return typeof window.TravelMateVaultSearch?.create === 'function';
      return true;
    }
    if (existing && !initialized()) existing = null;
    if(existing && file==='about.js' && existing.hasAttribute('data-about-metadata-only'))existing=null;
    if(existing){loadedScripts[key]=Promise.resolve(true);return loadedScripts[key]}
    loadedScripts[key] = new Promise(function(resolve) {
      var script = document.createElement('script');
      if(fxOnly)script.dataset.travelmateFxOnly='true';
      if(nearbyCacheOnly)script.dataset.travelmateNearbyCacheOnly='true';
      script.src = expected.href;
      script.async = false;
      script.onerror=function(){console.error('TravelMate feature failed to load:',file);script.remove();delete loadedScripts[key];resolve(false)};
      script.onload = function () { if (initialized()) resolve(true); else script.onerror(); };
      document.head.appendChild(script);
    });
    return loadedScripts[key]
  }
  async function nearbyCategoryOptions(){
    if(!window.TravelMateNearby?.categories && !await loadScript('nearby.js'))return [];
    return (window.TravelMateNearby?.categories||[]).map(({key,he})=>({key,he}));
  }
  async function lookupNearbyResults(trip,category,radius,signal,current) {
    function admitted() {
      return !signal.aborted && current()===true && document.body?.dataset.screenId==='06' &&
        document.body.dataset.tripView==='places' && ['08','56'].includes(document.body.dataset.places40Screen);
    }
    if (!admitted() || !trip?.city || !trip.country) return null;
    var point;
    try {
      var key='travelmate-destination-coords:'+String(trip.city+'|'+trip.country).toLowerCase();
      point=JSON.parse(localStorage.getItem(key));
    } catch (error) { return null; }
    if (!Number.isFinite(point?.lat) || !Number.isFinite(point.lon) ||
        Math.abs(point.lat)>90 || Math.abs(point.lon)>180) return null;
    if (typeof window.TravelMateNearby?.lookupDestination!=='function' && !await loadScript('nearby.js'))
      throw new Error('PLACES_UNAVAILABLE');
    if (!admitted()) return null;
    var age=Date.now()-point.savedAt;
    var cachedOnly=!Number.isFinite(point.savedAt) || age<0 || age>=2592000000;
    var places=cachedOnly ? window.TravelMateNearby.readDestinationCache(point,category,radius,'') :
      await window.TravelMateNearby.lookupDestination(point,category,radius,signal,admitted);
    if (!admitted() || (cachedOnly && !places.length)) return null;
    return {places,point:{lat:point.lat,lon:point.lon},loadGuidance:()=>
      loadSequence(['trip-context.js','opening-hours.js'])};
  }
  async function savedPlacesMap(container,places,signal,current,choose,center){
    function admitted(){
      return !signal.aborted && navigator.onLine!==false && container.isConnected &&
        document.body?.dataset.screenId==='06' && document.body.dataset.tripView==='places' &&
        document.body.dataset.places40Screen==='10' && current()===true;
    }
    if(!admitted())return false;
    if(!window.TravelMateNearby?.mountResultMap && !await loadScript('nearby.js'))return false;
    return admitted() && window.TravelMateNearby.mountResultMap(container,places,signal,admitted,choose,null,center);
  }
  async function nearbyInteractive(signal,current,action,usesLocation=false){
    function admitted(){
      return !signal.aborted && current()===true && navigator.onLine!==false &&
        document.body?.dataset.screenId==='06' && document.body.dataset.tripView==='places' &&
        document.body.dataset.places40Screen==='56';
    }
    if (!admitted()) return null;
    if (typeof window.TravelMateNearby?.lookupCurrentArea!=='function' && !await loadScript('nearby.js'))
      throw new Error('PLACES_UNAVAILABLE');
    if (!admitted()) return null;
    if (usesLocation && !window.TravelMateTripContext && !await loadScript('trip-context.js'))
      throw new Error('PLACES_CONTEXT_UNAVAILABLE');
    if (!admitted()) return null;
    return action(window.TravelMateNearby,admitted);
  }
  function loadExpenseService(){return loadScript('budget-expense-service.js').then(function(ready){return ready && window.TravelMateExpenseService || null;})}
  function loadSequence(files){return files.reduce(function(chain,file){return chain.then(function(ok){return ok===false?false:file==='trip-experience.js'?loadExpenseService().then(function(service){return service?loadScript(file):false;}):loadScript(file)})},Promise.resolve(true))}
  function waitForSection(view){
    if(!dynamicSectionViews[view])return Promise.resolve(true);
    if(document.getElementById(view))return Promise.resolve(true);
    return new Promise(function(resolve){var deadline=Date.now()+2500;(function check(){if(document.getElementById(view)){resolve(true);return}if(Date.now()>=deadline){resolve(false);return}requestAnimationFrame(check)})()})
  }
  function loadTodayActivities(){if(document.body.dataset.screenId==='06')return Promise.resolve(true);return Promise.all([loadStyle('today-activities.css'),loadScript('today-activities.js')])}
  function loadPlanTravelIntelligence(){return Promise.all([loadScript('opening-hours.js'),loadScript('live-routing.js')]).then(function(ready){var jobs=[];if(ready[0]!==false)jobs.push(loadScript('plan-opening-hours.js'));if(ready[1]!==false)jobs.push(loadScript('plan-live-routing.js'));return Promise.all(jobs)}).catch(function(){return false})}
  function loadFeature(view){
    var ready = loadFeatureAssets(view);
    if (view === 'assistant') return ready.then(function (loaded) {
      if (loaded === false) return false;
      return window.TravelMateNavo?.activateAssistant() === true;
    });
    if (view !== 'documents' || activeView() !== 'documents') return ready;
    return ready.then(function (loaded) {
      if (loaded === false || activeView() !== 'documents') return loaded;
      // The existing Notes owner can mount without configuring the assistant.
      window.__travelMateArchiveOnlyLoad = true;
      return loadFeatureAssets('notesArchive').then(function () { return loaded; });
    });
  }
  function refreshBudgetFx(event){
    if (activeView() !== 'budget') return;
    var context=window.TravelMateBudgetRead?.context();
    if (context?.authority !== 'available') {
      window.TravelMateFx?.retireBudget();
      return;
    }
    if (event?.type === 'travelmate:trip-cloud-refreshed' &&
        (event.detail?.id !== context.tripId || event.detail?.ownerId !== context.ownerId)) return;
    if (typeof window.TravelMateCurrencyMetadata?.lookup !== 'function') return;
    loadScript('trip-experience.js',true).then(function (ready) {
      if (ready && activeView() === 'budget') return window.TravelMateFx.refreshBudget(event?.type === 'online');
    });
  }
  function loadFeatureAssets(view){
    if (view === 'budget' && document.querySelector('#budget[data-v121-budget-route]')) {
      if (!window.TravelMateBudget40?.isAvailable()) return Promise.resolve(false);
      var loaded = typeof window.TravelMateCurrencyMetadata?.lookup === 'function';
      return (loaded ? Promise.resolve(true) : loadScript('currency-metadata.js')).then(function (ready) {
        if (!ready) return false;
        if (!loaded) window.TravelMateBudget40.refresh();
        refreshBudgetFx();
        return true;
      });
    }
    if(view==='intelligence'&&document.body.dataset.screenId==='06')return Promise.resolve(false);
    var feature=features[view];if(!feature)return Promise.resolve(true);
    if(readyFeatures[view])return Promise.resolve(true);
    if(featureLoads[view])return featureLoads[view];
    featureLoads[view]=Promise.all((feature.styles||[]).map(loadStyle)).then(function(results){
      if(results.some(function(result){return result===false}))return false;
      var scripts = feature.scripts || [];
      if ((view === 'assistant' || view === 'notesArchive') && typeof window.TravelMateNavo?.activateAssistant === 'function') {
        scripts = scripts.filter(function (script) { return script !== 'ai-assistant.js'; });
      }
      return loadSequence(scripts)
    }).then(function(ready){
      if(ready===false)return false;
      return waitForSection(view)
    }).then(function(ready){
      if(ready===false)return false;
      window.dispatchEvent(new CustomEvent('travelmate:feature-ready',{detail:{view:view}}));
      if(view==='plan')loadPlanTravelIntelligence();
      return true
    }).then(function(ready){
      delete featureLoads[view];
      if(ready!==false)readyFeatures[view]=true;
      return ready
    },function(error){
      delete featureLoads[view];
      throw error
    });
    return featureLoads[view]
  }
  function ensureLazyNavigation(){
    var nav=document.querySelector('.sidebar nav');if(!nav)return;
    [].slice.call(nav.querySelectorAll('.sidebar-lazy-feature,.sidebar-service')).forEach(function(link){
      if(/^(transport|getaways|group|memories)$/.test(link.dataset.view||''))link.remove()
    })
  }
  function canWarmNonCritical(){var connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection||null;return !document.hidden&&!(connection&&connection.saveData)&&!(connection&&/^(slow-2g|2g)$/i.test(String(connection.effectiveType||'')))}
  function scheduleIdleFeature(view,delay){if(document.body.dataset.screenId==='06'&&view==='intelligence')return;var run=function(){if(canWarmNonCritical())loadFeature(view)};setTimeout(function(){if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:1800});else run()},delay)}
  function createAssistantShell(){
    var orb=document.querySelector('.ai-orb');
    if(!orb){orb=document.createElement('button');orb.className='ai-orb';orb.type='button';orb.dataset.aiShell='';orb.setAttribute('aria-label','פתיחת העוזר האישי');orb.setAttribute('aria-expanded','false');orb.innerHTML='<span class="ai-orb-ring"></span><i class="fa-solid fa-wand-magic-sparkles"></i><span class="ai-orb-badge">AI</span>';document.body.appendChild(orb)}
    var sidebarMenu=document.querySelector('.trip-sidebar-more-menu'),sidebarButton=document.querySelector('[data-ai-sidebar-open]');
    if(!sidebarButton&&sidebarMenu){sidebarButton=document.createElement('button');sidebarButton.type='button';sidebarButton.className='trip-sidebar-mate';sidebarButton.dataset.aiSidebarOpen='';sidebarButton.innerHTML='<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i><span>Mate <small>עוזר אישי</small></span>';var smartHub=sidebarMenu.querySelector('[data-smart-hub-open]');if(smartHub)smartHub.insertAdjacentElement('beforebegin',sidebarButton);else sidebarMenu.appendChild(sidebarButton)}
    var loading=false;
    const tripOrb=!isHomePage && Boolean(orb.closest('[data-v121-orb-host]'));
    function requestAssistant(source){
      if(window.__travelMateAiAssistantLoaded){window.TravelMateEvents.emit(window.TravelMateEvents.names.askAi,{source:source});return}
      if(loading)return;loading=true;
      if(tripOrb && source==='assistant-shell'){
        const cloud=window.TravelMateCloud, actor=cloud?.currentUserId?.(), generation=cloud?.currentIdentityGeneration?.();
        const view=activeView(), route=location.href, pending=new AbortController();
        const options={signal:pending.signal};
        function current(){
          return !pending.signal.aborted && orb.isConnected && view===activeView() && route===location.href &&
            cloud===window.TravelMateCloud && actor===cloud?.currentUserId?.() &&
            generation===cloud?.currentIdentityGeneration?.();
        }
        function finish(){pending.abort();loading=false;orb.removeAttribute('aria-busy');}
        orb.setAttribute('aria-busy','true');
        window.addEventListener('pagehide',finish,options);
        window.addEventListener('travelmate:account-context-changed',finish,options);
        window.addEventListener('travelmate:viewchange',function(){if(!current())finish();},options);
        document.addEventListener('keydown',function(e){if(e.key==='Escape')finish();},options);
        document.addEventListener('click',function(e){if(!orb.contains(e.target))finish();},{...options,capture:true});
        coreReady.then(function(ok){return ok!==false && current() && loadFeature('assistant');}).then(function(ready){
          if(ready && current())window.TravelMateEvents.emit(window.TravelMateEvents.names.askAi,{source:source});
        }).catch(function(){}).finally(function(){if(!pending.signal.aborted)finish();});
        return;
      }
      loadFeature('assistant').then(function(ready){loading=false;if(ready===false)return;window.TravelMateEvents.emit(window.TravelMateEvents.names.askAi,{source:source})}).catch(function(){loading=false})
    }
    function activate(event){
      if(tripOrb && loading){event.preventDefault();event.stopImmediatePropagation();return;}
      if(window.__travelMateAiAssistantLoaded){orb.removeEventListener('click',activate,true);return}
      event.preventDefault();event.stopImmediatePropagation();
      requestAssistant('assistant-shell')
    }
    if(orb.dataset.aiShell!==undefined&&!orb.dataset.aiShellBound){orb.dataset.aiShellBound='1';orb.addEventListener('click',activate,true)}
    if(sidebarButton&&!sidebarButton.dataset.aiSidebarBound){sidebarButton.dataset.aiSidebarBound='1';sidebarButton.addEventListener('click',function(event){event.preventDefault();requestAssistant('sidebar')})}
  }
  var tripProfileRenderGeneration=0, tripProfileActor=null, tripProfileHadLease=false;
  var tripProfileAction='פתיחת הפרופיל וההגדרות האישיות';
  function ensureTripProfileChrome(){
    if(isHomePage)return {floating:null,sidebar:null};
    var header=document.querySelector('.mobile-header'),sidebar=document.querySelector('.workspace>.sidebar');
    var floating=document.querySelector('[data-trip-profile-avatar]');
    if(!floating&&header){floating=document.createElement('button');floating.type='button';floating.className='trip-profile-avatar-button';floating.dataset.tripProfileAvatar='';floating.dataset.securityOpen='';floating.dataset.lazyAccount='';floating.setAttribute('aria-label','פתיחת הפרופיל וההגדרות האישיות');floating.innerHTML='<span data-trip-profile-avatar-image aria-hidden="true"></span>';header.appendChild(floating)}
    var profileButton=document.querySelector('[data-trip-sidebar-profile]');
    if(!profileButton&&sidebar){profileButton=document.createElement('button');profileButton.type='button';profileButton.className='trip-sidebar-profile';profileButton.dataset.tripSidebarProfile='';profileButton.dataset.securityOpen='';profileButton.dataset.lazyAccount='';profileButton.setAttribute('aria-label','פתיחת הפרופיל וההגדרות האישיות');profileButton.innerHTML='<span class="trip-sidebar-profile-avatar" data-trip-sidebar-avatar aria-hidden="true"></span><span class="trip-sidebar-profile-copy"><small>הפרופיל שלי</small><strong data-trip-sidebar-profile-name>TravelMate</strong></span><i class="fa-solid fa-chevron-left" aria-hidden="true"></i>';var logo=sidebar.querySelector(':scope > .logo');if(logo)logo.insertAdjacentElement('afterend',profileButton);else sidebar.prepend(profileButton)}
    return {floating:floating,sidebar:profileButton}
  }
  function paintTripProfile(user){
    if(isHomePage)return;
    var chrome=ensureTripProfileChrome(),helper=window.TravelMateUserProfile;
    tripProfileActor=user?.id||null;
    tripProfileHadLease=Boolean(tripProfileActor&&window.TravelMateCloud?.currentSessionLease?.()?.actor===tripProfileActor);
    var profile=user&&helper?.fromUser({user_metadata:user.user_metadata});
    var name=profile?.name&&!profile.name.includes('@')?profile.name:'';
    var avatarUrl=profile?.avatarUrl||'',initials=name?profile.initials:'';
    var controls=[chrome.floating,chrome.sidebar].filter(Boolean);
    var avatars=controls.map(function(node){return node.querySelector('[data-trip-profile-avatar-image],[data-trip-sidebar-avatar]')}).filter(Boolean);
    var generation=String(++tripProfileRenderGeneration);
    function fallback(avatar){
      avatar.textContent=initials;
      if(user&&!initials){
        var icon=document.createElement('i');icon.className='fa-solid fa-user';icon.setAttribute('aria-hidden','true');avatar.appendChild(icon);
      }
    }
    avatars.forEach(function(avatar){
      if(avatarUrl)avatar.textContent='';else fallback(avatar);
      avatar.classList.toggle('has-image',Boolean(avatarUrl));
      avatar.style.backgroundImage=avatarUrl?'url("'+avatarUrl.replace(/"/g,'%22')+'")':'';
      avatar.dataset.avatarUrl=avatarUrl;
    });
    controls.forEach(function(node){
      node.hidden=!user;
      var label=tripProfileAction+(name?' · '+name:'');
      // Account identity is literal. Keep the language scanner from restoring
      // an older label when the existing control is moved into another header.
      node.setAttribute('data-no-translate','');
      node.setAttribute('aria-label',label);
      node.dataset.avatarGeneration=generation;
    });
    var sidebarName=chrome.sidebar?.querySelector('[data-trip-sidebar-profile-name]');
    if(sidebarName)sidebarName.textContent=name||'הפרופיל שלי';
    if(avatarUrl&&typeof window.Image==='function'){
      var probe=new window.Image();
      probe.onerror=function(){
        if(generation!==String(tripProfileRenderGeneration))return;
        avatars.forEach(function(avatar){
          if(avatar.dataset.avatarUrl!==avatarUrl)return;
          avatar.classList.remove('has-image');avatar.style.backgroundImage='';avatar.dataset.avatarUrl='';fallback(avatar);
        });
      };
      probe.src=avatarUrl;
    }
  }
  function refreshTripProfile(){
    if(isHomePage)return;
    var cloud=window.TravelMateCloud;if(!cloud||typeof cloud.getSession!=='function'){paintTripProfile(null);return}
    var generation=cloud.currentIdentityGeneration?.(),render=tripProfileRenderGeneration;
    function current(){return window.TravelMateCloud===cloud&&cloud.currentIdentityGeneration?.()===generation&&render===tripProfileRenderGeneration}
    cloud.getSession().then(function(session){
      if(current())paintTripProfile(session?.user?.id&&session.user.id===cloud.currentUserId?.()?session.user:null);
    }).catch(function(){if(current())paintTripProfile(null)});
  }
  function wireTripProfile(){
    if(isHomePage)return;
    paintTripProfile(null);
    var cloud=window.TravelMateCloud;
    function paintCurrentUser(user){
      if(window.TravelMateCloud===cloud&&user?.id&&user.id===cloud.currentUserId?.())paintTripProfile(user);
    }
    var run=function(){setTimeout(refreshTripProfile,0)};
    if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
    window.addEventListener('travelmate:profile-change',function(event){paintCurrentUser(event.detail?.user)});
    window.addEventListener('travelmate:account-context-changed',function(){paintTripProfile(null)});
    window.addEventListener('pagehide',function(){if(tripProfileActor)paintTripProfile(null)});
    window.addEventListener('pageshow',refreshTripProfile);
    cloud?.onSessionLeaseChange?.(function(){
      if(!tripProfileActor)return;
      var lease=cloud.currentSessionLease();
      if(window.TravelMateCloud!==cloud||cloud.currentUserId?.()!==tripProfileActor||
          tripProfileHadLease&&lease?.actor!==tripProfileActor)paintTripProfile(null);
      else if(lease?.actor===tripProfileActor)tripProfileHadLease=true;
    });
    if(cloud&&typeof cloud.onAuthChange==='function')cloud.onAuthChange(function(event,session){
      if(window.TravelMateCloud!==cloud)return;
      if(event==='SIGNED_OUT'||!session?.user)paintTripProfile(null);else paintCurrentUser(session.user);
    }).catch(function(){});
  }
  function activeView(){var view=document.body&&document.body.dataset.tripView||new URLSearchParams(location.search).get('view')||'overview';return view==='car-rental'?'transport':view}
  if(isHomePage){
    var homeBaseReady=Promise.all(homeBaseStyles.map(loadStyle));
    var homeCoreReady=homeBaseReady.then(function(){return loadSequence(['language.js','theme.js','user-profile.js'])});homeCoreReady.then(function(){createAssistantShell();window.dispatchEvent(new Event('travelmate:assistant-shell-ready'));});
    Promise.all([homeBaseReady,loadStyle(finalStyle),homeCoreReady]);
  }else{
    ensureLazyNavigation();
    var baseReady=Promise.all(baseStyles.map(loadStyle));
    // The custom trip already renders a usable MATE button before lazy styles settle.
    if(document.querySelector('[data-v121-orb-host] .ai-orb[data-ai-shell]'))createAssistantShell();
    else baseReady.then(createAssistantShell);
    var coreReady=baseReady.then(function(){return loadSequence(['language.js','navigation-memory.js','trip-redesign.js','theme.js','user-profile.js','fixed-reminders.js'])});
    coreReady.then(function(){wireTripProfile()});
    var initialView=activeView();
    var featureReady=coreReady.then(function(){return loadFeature(initialView)});
    window.addEventListener('online',refreshBudgetFx);
    window.addEventListener('travelmate:trip-finance-authority-changed',refreshBudgetFx);
    window.addEventListener('travelmate:trip-cloud-refreshed',refreshBudgetFx);
    Promise.all([baseReady,loadStyle(finalStyle),coreReady,featureReady,initialView==='overview'?baseReady.then(loadTodayActivities):Promise.resolve(true)]).then(function(){if(initialView==='overview')scheduleIdleFeature('intelligence',250)});
  }
  window.addEventListener('travelmate:viewchange',function(event){
    var view=event.detail&&event.detail.view;
    if (view !== 'budget') window.TravelMateFx?.retireBudget();
    loadFeature(view).then(function(){if(view==='overview'){loadTodayActivities();scheduleIdleFeature('intelligence',250)}});
  });
  document.addEventListener('pointerenter',function(event){var link=event.target.closest&&event.target.closest('[data-view]');if(link&&link.dataset.view!=='plan'){loadFeature(link.dataset.view);if(link.dataset.view==='overview'){loadTodayActivities();loadFeature('intelligence')}}},{capture:true,passive:true});
  document.addEventListener('touchstart',function(event){var link=event.target.closest&&event.target.closest('[data-view]');if(link&&link.dataset.view!=='plan'){loadFeature(link.dataset.view);if(link.dataset.view==='overview')loadFeature('intelligence')}},{capture:true,passive:true});
  document.addEventListener('click',function(event){var button=event.target.closest&&event.target.closest('[data-lazy-about]');if(!button)return;event.preventDefault();event.stopImmediatePropagation();loadFeature('about').then(function(ready){if(ready===false)return;button.removeAttribute('data-lazy-about');button.click()})},true);
  document.addEventListener('click',function(event){
    var button=event.target.closest&&event.target.closest('[data-lazy-account],[data-smart-hub-open]');
    if(!button)return;
    event.preventDefault();event.stopImmediatePropagation();
    var smartHub=button.hasAttribute('data-smart-hub-open');
    loadFeature(smartHub?'assistant':'account').then(function(ready){
      if(ready===false)return;
      if(smartHub){if(window.TravelMateSmartHub)window.TravelMateSmartHub.open();return}
      button.removeAttribute('data-lazy-account');button.click();
    });
  },true);
  window.TravelMateFeatures=Object.freeze({load:loadFeature,has:function(view){return Boolean(features[view])},ensureAssistant:function(){return loadFeature('assistant')},ensureAccount:function(){return loadFeature('account')},ensureExpenseService:loadExpenseService,ensureCalendarExport:function(){return loadSequence(['calendar-export.js','calendar-export-ui.js']);},ensurePlanHours:function(){return loadSequence(['opening-hours.js','plan-opening-hours.js'])},nearbyCategoryOptions,lookupNearbyResults:lookupNearbyResults,nearbyInteractive:nearbyInteractive,savedPlacesMap:savedPlacesMap,ensureLearnedProfile:function(){return loadSequence(['learned-preferences.js','learned-profile.js']).then(function(ready){return ready&&window.TravelMateLearnedProfile||null;});},ensureTripAnalytics:function(){return loadSequence(['trip-context.js','trip-analytics.js']).then(function(ready){return ready&&window.TravelMateTripAnalytics||null;});},ensureTripReplay:function(){return loadScript('trip-replay.js');}});
})();

window.addEventListener('beforeinstallprompt',function(event){
  event.preventDefault();
  window.TravelMateInstallPrompt=event;
});

(function scheduleServiceWorkerRegistration(){
  if((window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform())||!('serviceWorker' in navigator)||location.protocol==='file:'||window.__travelMateServiceWorkerScheduled)return;
  window.__travelMateServiceWorkerScheduled=true;
  var rootUrl=new URL('../',appScript.src),registration=null,accepted=false,reloaded=false,lastCheck=0,button=null;
  window.TravelMateWebDiagnostics={build:window.TravelMateWebBuild||null,activeCacheRevision:null};
  function readWorkerBuild(){
    var worker=navigator.serviceWorker.controller;if(!worker)return;
    var channel=new MessageChannel(),timer=setTimeout(function(){channel.port1.close();},3000);
    channel.port1.onmessage=function(event){clearTimeout(timer);channel.port1.close();window.TravelMateWebDiagnostics.activeCacheRevision=event.data.cacheRevision;window.dispatchEvent(new Event('travelmate:web-build-diagnostics'));};
    worker.postMessage({type:'GET_BUILD'},[channel.port2]);
  }
  function offerUpdate(){
    if(button)return;
    var notice=document.createElement('div'),later=document.createElement('button'),returnFocus=null;
    notice.setAttribute('role','group');notice.setAttribute('aria-label','עדכון האפליקציה');notice.dir='rtl';
    notice.className='pwa-update-offer';
    button=document.createElement('button');button.type='button';button.dataset.pwaUpdate='';button.textContent='גרסה חדשה זמינה — רענון';
    later.type='button';later.textContent='אחר כך';
    notice.addEventListener('focusin',function(event){
      if(!notice.contains(event.relatedTarget))returnFocus=event.relatedTarget;
    });
    later.addEventListener('click',function(){
      if(accepted||!notice.isConnected)return;
      notice.remove();button=null;
      if(returnFocus?.isConnected && document.activeElement===document.body)returnFocus.focus({preventScroll:true});
    });
    button.addEventListener('click',function(){
      if(accepted||!notice.isConnected)return;
      accepted=true;later.disabled=true;
      if(registration&&registration.waiting){button.disabled=true;registration.waiting.postMessage({type:'SKIP_WAITING'});}
      else reloadOnce();
    });
    notice.append(button,later);document.body.appendChild(notice);
  }
  function reloadOnce(){if(reloaded)return;reloaded=true;location.reload();}
  var hadController=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',function(){readWorkerBuild();if(accepted)reloadOnce();else if(hadController)offerUpdate();hadController=true;});
  function check(){if(!registration||document.visibilityState==='hidden'||!navigator.onLine||Date.now()-lastCheck<30000)return;lastCheck=Date.now();registration.update().catch(function(){});}
  function register(){
    navigator.serviceWorker.register(new URL('sw.js',rootUrl).href,{updateViaCache:'none'}).then(function(value){
      registration=value;window.TravelMateServiceWorkerRegistration=registration;
      if(registration.waiting&&navigator.serviceWorker.controller)offerUpdate();
      registration.addEventListener('updatefound',function(){var worker=registration.installing;if(!worker)return;worker.addEventListener('statechange',function(){if(worker.state==='installed'&&navigator.serviceWorker.controller)offerUpdate();});});
      window.dispatchEvent(new CustomEvent('travelmate:service-worker-ready',{detail:{registration:registration}}));
      readWorkerBuild();check();
    }).catch(function(){});
  }
  window.addEventListener('online',check);window.addEventListener('pageshow',check);window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',check);
  function schedule(){if('requestIdleCallback' in window)requestIdleCallback(register,{timeout:3000});else setTimeout(register,700);}
  if(document.readyState==='complete')schedule();else window.addEventListener('load',schedule,{once:true});
})();
var lastModalTrigger=null;
var destinationModalEpoch=0;
var modalFocusEpoch=0;
function notifyDestinationModal(modal){modalFocusEpoch+=1;if(modal.id!=='modal-destination')return;destinationModalEpoch+=1;modal.dispatchEvent(new CustomEvent('travelmate:destination-visibility'));}
// A temporary focus entitlement, not another modal or navigation controller.
// App-owned transitions advance the generation synchronously. Other dialog
// owners are observed only until the pending MATE focus completion is released.
function captureModalFocusLease(ignoredRoot,sourceModal){
  var epoch=modalFocusEpoch,owner=window.TravelMateModalHandoff,observer,disposed=false,revoked=false;
  var sourceClosed=!sourceModal,known=new Map(),boundaries=new Set();
  function ignored(node){return !node||node===ignoredRoot||(ignoredRoot&&ignoredRoot.contains(node))||node===sourceModal||(sourceModal&&sourceModal.contains(node));}
  function dialogs(node){
    if(ignored(node)||!node.querySelectorAll)return [];
    var found=[].slice.call(node.querySelectorAll('[role="dialog"],dialog,.modal-backdrop'));
    if(node.matches&&(node.matches('[role="dialog"]')||node.matches('dialog')||node.matches('.modal-backdrop')))found.unshift(node);
    return found.filter(function(dialog){return !ignored(dialog);});
  }
  function hasOpen(value){return /(^|\s)open(\s|$)/.test(value||'');}
  function semanticVisible(dialog,overrides,classControllers){
    function attribute(node,name){
      var values=overrides&&overrides.get(node);
      if(values&&values.has(name))return values.get(name);
      if(name==='hidden'&&node.hidden)return '';
      return node.getAttribute?node.getAttribute(name):null;
    }
    for(var node=dialog;node;node=node.parentElement){
      if(attribute(node,'hidden')!==null||attribute(node,'aria-hidden')==='true')return false;
      if(node.tagName==='DIALOG'&&attribute(node,'open')===null)return false;
      var classes=attribute(node,'class')||'';
      if((/(^|\s)modal-backdrop(\s|$)/.test(classes)||(classControllers&&classControllers.has(node)))&&!hasOpen(classes))return false;
    }
    return true;
  }
  function visible(dialog){return semanticVisible(dialog)&&(!dialog.isConnected||!dialog.getClientRects||dialog.getClientRects().length>0);}
  function remember(){dialogs(document.body).forEach(function(dialog){
    known.set(dialog,visible(dialog));
    for(var node=dialog;node;node=node.parentElement)boundaries.add(node);
  });}
  function inspectRecords(records){
    if(disposed)return;
    // A dialog boundary's removal or relocation retires this entitlement even
    // when it ends hidden. We do not infer past exposure from the final tree or
    // reconstruct a general DOM history. Ordinary leaf/background edits do not
    // remove a recorded boundary and remain neutral. Only this temporary lease
    // is retired; no dialog is opened, closed, moved or otherwise controlled.
    if(records.some(function(record){return record.type==='childList'&&
      [].slice.call(record.removedNodes||[]).some(function(node){
        return !ignored(node)&&(boundaries.has(node)||dialogs(node).length>0);
      });}))revoked=true;
    // Mutation records expose old values, while the DOM already contains the
    // final values. Rewind the batch so combined hidden/aria/class transitions
    // and a complete open-close within one task retain their actual ordering.
    var overrides=new Map(),classControllers=new Set();
    records.forEach(function(record){
      if(record.type==='attributes'&&record.attributeName==='class'&&dialogs(record.target).length&&
          (hasOpen(record.oldValue)||hasOpen(record.target.getAttribute('class'))))classControllers.add(record.target);
    });
    for(var i=records.length-1;i>=0;i-=1){
      var record=records[i];if(record.type!=='attributes')continue;
      var affected=dialogs(record.target),after=affected.map(function(dialog){return semanticVisible(dialog,overrides,classControllers);});
      var values=overrides.get(record.target);if(!values){values=new Map();overrides.set(record.target,values);}
      values.set(record.attributeName,record.oldValue);
      if(affected.some(function(dialog,index){return after[index]!==semanticVisible(dialog,overrides,classControllers);}))revoked=true;
    }
    if(records.some(function(record){
      if(record.type!=='childList')return false;
      var added=[].slice.call(record.addedNodes||[]),removed=[].slice.call(record.removedNodes||[]);
      return added.some(function(node){return dialogs(node).some(visible);})||removed.some(function(node){
        return dialogs(node).some(function(dialog){return known.has(dialog)?known.get(dialog):visible(dialog);});
      });
    }))revoked=true;
    remember();
  }
  function observe(records){try{inspectRecords(records);}catch(error){revoked=true;release();}}
  function release(){
    if(disposed)return;disposed=true;
    try{if(observer)observer.disconnect();}catch(error){}
    window.removeEventListener('pagehide',release);known.clear();boundaries.clear();
  }
  function read(){
    if(disposed||window.TravelMateModalHandoff!==owner)return false;
    try{observe(observer.takeRecords());return !disposed&&!revoked;}catch(error){release();return false;}
  }
  try{
    remember();if(Array.from(known.values()).some(Boolean))return null;
    observer=new window.MutationObserver(observe);
    if(typeof observer.takeRecords!=='function'||typeof observer.disconnect!=='function')throw new Error('Modal observation unavailable');
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:['class','hidden','aria-hidden','open']});
    window.addEventListener('pagehide',release);
    if(!read()){release();return null;}
  }catch(error){release();return null;}
  return Object.freeze({sourceClosed:function(){
    if(!read())return false;
    if(!sourceClosed){
      if(modalFocusEpoch!==epoch+1||sourceModal.classList.contains('open')){revoked=true;return false;}
      epoch=modalFocusEpoch;sourceClosed=true;
    }
    return modalFocusEpoch===epoch;
  },current:function(){return read()&&sourceClosed&&modalFocusEpoch===epoch;},release:release});
}
function closeModal(){var trigger=lastModalTrigger;lastModalTrigger=null;document.querySelectorAll('.modal-backdrop.open').forEach(function(modal){modal.classList.remove('open');notifyDestinationModal(modal)});restoreModalOpener(trigger)}
window.TravelMateModalHandoff = Object.freeze({captureFocusLease:captureModalFocusLease,destinationToMate:function(){
  var modal=document.getElementById('modal-destination'), mate=window.TravelMateMateHandoff;
  if(!modal||!modal.classList.contains('open')||modal.dataset.wizardStage!=='dates'||!mate||typeof mate.prepare!=='function')return false;
  try {
    var capability=typeof mate.availability==='function'&&mate.availability();
    if(!capability||!capability.available){
      if(window.TravelMateAppShell&&window.TravelMateAppShell.pilot)window.TravelMateAppShell.pilot.sync();
      return false;
    }
  } catch(error) {
    if(window.TravelMateAppShell&&window.TravelMateAppShell.pilot)window.TravelMateAppShell.pilot.sync();
    return false;
  }
  var reservation;
  try{reservation=mate.prepare({sourceModal:modal,onSourceReturn:function(){
    if(!canOpenMate())return false;
    lastModalTrigger=trigger;modal.classList.add('open');notifyDestinationModal(modal);focusModal(modal);
    restoreDatesButton();
    return true;
  }})}catch(error){
    if(window.TravelMateAppShell&&window.TravelMateAppShell.pilot)window.TravelMateAppShell.pilot.sync();
    return false;
  }
  if(!reservation)return false;
  var cloud=window.TravelMateCloud, owner=cloud&&cloud.currentUserId?String(cloud.currentUserId()||''):'',
    generation=cloud&&cloud.currentIdentityGeneration?cloud.currentIdentityGeneration():null,
    route=location.pathname,stage=modal.dataset.wizardStage,trigger=lastModalTrigger,epoch=destinationModalEpoch;
  function sameContext(){return document.contains(modal)&&location.pathname===route&&modal.dataset.wizardStage===stage&&
    (!cloud||!cloud.currentUserId||String(cloud.currentUserId()||'')===owner)&&
    (!cloud||!cloud.currentIdentityGeneration||cloud.currentIdentityGeneration()===generation);}
  // A successful dates handoff dismantles the dock. Only the original live
  // draft may reclaim its button once the shell has rebuilt an identical one.
  var selector='[data-pilot-dock] button[data-pilot-action="mate"]',sourceButton=document.activeElement;
  var draftApi=window.TravelMateWizardDraft,entry=window.navigation?.currentEntry;
  var draft=sourceButton?.matches?.(selector)&&modal.contains(sourceButton)&&entry&&draftApi?.current?.();
  function restoreDatesButton(){
    if(!draft?.active||!draft.ownerId)return;
    Promise.resolve().then(function(){
      if(!sameContext()||destinationModalEpoch!==epoch+2||!modal.classList.contains('open')||
         window.navigation?.currentEntry!==entry||window.TravelMateWizardDraft!==draftApi||
         document.activeElement!==modal.querySelector('[data-wizard-dates-back]'))return;
      var current=draftApi.current(),fresh=modal.querySelector(selector);
      if(!current?.active||current.ownerId!==draft.ownerId||current.generation!==draft.generation||
         current.revision!==draft.revision||!fresh||sourceButton.isConnected||
         !sourceButton.isEqualNode(fresh)||!modalFocusable(modal).includes(fresh))return;
      fresh.replaceWith(sourceButton);
      sourceButton.focus({preventScroll:true});
    });
  }
  closeModal();
  if(window.TravelMateAppShell&&window.TravelMateAppShell.pilot)window.TravelMateAppShell.pilot.sync();
  function canOpenMate(){return sameContext()&&destinationModalEpoch===epoch+1&&
    !modal.classList.contains('open')&&!document.querySelector('.modal-backdrop.open');}
  if(!canOpenMate()){if(reservation.dispose)reservation.dispose();return false;}
  function finish(outcome){
    try{
    if(outcome===true&&reservation.opened&&reservation.opened()&&canOpenMate())return true;
    if(sameContext()&&destinationModalEpoch===epoch+1&&!document.querySelector('.modal-backdrop.open')&&
      reservation.claimSourceRestore&&reservation.claimSourceRestore(outcome)){
      lastModalTrigger=trigger;modal.classList.add('open');notifyDestinationModal(modal);focusModal(modal);
    }
    return false;
    }finally{if(reservation.dispose)reservation.dispose();}
  }
  try{
    var result=reservation.commit(canOpenMate);
    if(result&&result.pending)return result.pending.then(finish);
    return finish(result);
  }catch(error){return finish(false)}
}});
function modalFocusable(modal){return [].slice.call(modal.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(function(node){
  if(node.tabIndex < 0 || node.closest?.('[inert], [aria-hidden="true"]') || node.matches?.(':disabled'))return false;
  if(node.checkVisibility)return node.checkVisibility({visibilityProperty:true});
  return node.offsetParent!==null || Boolean(node.getClientRects?.().length);
})}
function otherDialogHasFocus(modal){
  var active=document.activeElement;
  if(!active || modal?.contains?.(active))return false;
  var dialog=active.closest?.('[aria-modal="true"],dialog[open]');
  return !!dialog && !dialog.closest?.('[inert],[hidden],[aria-hidden="true"],.modal-backdrop:not(.open)') &&
    (!dialog.getClientRects || dialog.getClientRects().length>0);
}
// The closing dialog owns only its own opener. A visibility callback may already
// have opened another layer and assigned the next opener to the shared slot.
function restoreModalOpener(lastModalTrigger){
  if(!lastModalTrigger || otherDialogHasFocus() || document.querySelector('.modal-backdrop.open') || !document.contains(lastModalTrigger) ||
     lastModalTrigger.closest?.('[inert], [hidden], [aria-hidden="true"]') || lastModalTrigger.matches?.(':disabled') ||
     lastModalTrigger.checkVisibility?.({visibilityProperty:true})===false)return;
  lastModalTrigger.focus();
}
function focusModal(modal){
  var epoch=modalFocusEpoch;
  requestAnimationFrame(function(){
    if(epoch!==modalFocusEpoch || !modal.classList.contains('open') || !document.contains(modal) ||
       modal.contains?.(document.activeElement) || otherDialogHasFocus(modal))return;
    // Paint can rebuild the wizard stage, disable a button, or retire the dialog.
    var target=modalFocusable(modal)[0];
    if(target)target.focus();
  });
}
function trapGenericModalFocus(event){
  if(event.key!=='Tab')return;
  var modal=document.querySelector('.modal-backdrop.open:not(#modal-weather-live):not(#modal-smart-hub)');
  if(!modal || otherDialogHasFocus(modal))return;
  var active=document.activeElement;
  var child=modal.id==='modal-destination'&&modal.querySelector('[data-wizard-mate-modal]:not([hidden]) .navo-intelligence-sheet');
  if(child){
    if(event.defaultPrevented)return;
    var foreground=active?.closest('[aria-modal="true"]');
    if(foreground&&!child.contains(foreground))return;
    modal=child;
  }
  var targets=modalFocusable(modal);
  if(!targets.length){event.preventDefault();return;}
  var first=targets[0],last=targets[targets.length-1];
  if(event.shiftKey&&(active===first||!modal.contains(active))){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&(active===last||!modal.contains(active))){event.preventDefault();first.focus();}
}
function showDayToast(message){var toast=document.getElementById('day-toast');if(!toast)return;toast.textContent=message;toast.classList.add('show');clearTimeout(window.__dayToastTimer);window.__dayToastTimer=setTimeout(function(){toast.classList.remove('show')},2600)}
function minutesFromTime(value){var parts=(value||'00:00').split(':').map(Number);return (parts[0]||0)*60+(parts[1]||0)}
function checkDayConflicts(panel){if(!panel)return false;var items=[].slice.call(panel.querySelectorAll('.day-item'));var hasConflict=false;var previousStart=-1;var previousEnd=-1;items.forEach(function(item){var start=minutesFromTime(item.dataset.time);var duration=Number(item.dataset.duration||60);if(start<previousStart||start<previousEnd)hasConflict=true;previousStart=start;previousEnd=start+duration});if(hasConflict)showDayToast('יש חפיפה או סדר שעות לא רציף, אבל השינוי נשמר.');return hasConflict}
function activeDayPanel(){return document.querySelector('.day-panel.active')}
function initDayPlanner(){document.querySelectorAll('.day-panel').forEach(checkDayConflicts)}

document.addEventListener('click',function(event){
  var trigger=event.target.closest('[data-modal]');
  if(trigger){var id='modal-'+trigger.dataset.modal;var modal=document.getElementById(id);if(trigger.dataset.alert){var title=document.getElementById('alert-title');if(title)title.textContent=trigger.dataset.alert}closeModal();if(modal){lastModalTrigger=trigger;modal.classList.add('open');notifyDestinationModal(modal);focusModal(modal);if(id==='modal-day')initDayPlanner()}}
  if(event.target.matches('[data-close]')||event.target.closest('[data-close]')||event.target.classList.contains('modal-backdrop'))closeModal();
});

document.addEventListener('click',function(event){
  var tab=event.target.closest('[data-day-tab]');
  if(tab){var index=tab.dataset.dayTab;document.querySelectorAll('.day-tab').forEach(function(item){item.classList.toggle('active',item===tab)});document.querySelectorAll('.day-panel').forEach(function(panel){panel.classList.toggle('active',panel.dataset.dayPanel===index)});checkDayConflicts(activeDayPanel())}
  var hold=event.target.closest('.hold-btn');
  if(hold){var item=hold.closest('.day-item');item.classList.toggle('hold');hold.classList.toggle('active');var label=item.querySelector('.state-label');if(label)label.textContent=item.classList.contains('hold')?'בהשהיה':'מתוכנן'}
  var tentative=event.target.closest('.tentative-btn');
  if(tentative){var item2=tentative.closest('.day-item');item2.classList.toggle('tentative');tentative.classList.toggle('active');var label2=item2.querySelector('.state-label');if(label2)label2.textContent=item2.classList.contains('tentative')?'החלטה במקום':(item2.classList.contains('hold')?'בהשהיה':'מתוכנן')}
  var del=event.target.closest('.delete-btn');
  if(del){var panel=del.closest('.day-panel');del.closest('.day-item').remove();checkDayConflicts(panel);showDayToast('הפעילות נמחקה מהיום.')}
  if(event.target.closest('#copy-link')){var copyButton=event.target.closest('#copy-link');var strong=copyButton.querySelector('strong');var done=function(){if(strong)strong.textContent='הקישור הועתק'};if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(location.href).then(done)}else{var input=document.createElement('textarea');input.value=location.href;input.style.position='fixed';input.style.opacity='0';document.body.appendChild(input);input.select();document.execCommand('copy');input.remove();done()}}
});

document.addEventListener('change',function(event){if(event.target.classList.contains('duration-select')){var item=event.target.closest('.day-item');item.dataset.duration=event.target.value;var label=item.querySelector('.duration-label');if(label)label.textContent='משך: '+event.target.value+' דק׳';checkDayConflicts(item.closest('.day-panel'))}});
document.addEventListener('submit',function(event){var form=event.target.closest('[data-add-activity]');if(!form)return;event.preventDefault();var panel=form.closest('.day-panel');var list=panel.querySelector('[data-sortable-day]');var time=form.elements.time.value||'11:00';var title=form.elements.title.value||'פעילות חדשה';var category=form.elements.category.value||'פעילות';var duration=form.elements.duration.value||'60';var item=document.createElement('article');item.className='day-item upcoming';item.draggable=true;item.dataset.activityId='new-'+Date.now();item.dataset.time=time;item.dataset.duration=duration;item.innerHTML='<button class="drag-handle" type="button" aria-label="גרירת פעילות"><i class="fa-solid fa-grip-vertical"></i></button><time>'+escapePlannerText(time)+'</time><div class="day-dot"><i class="fa-solid fa-location-dot"></i></div><div><span>חדש · '+escapePlannerText(category)+'</span><strong>'+escapePlannerText(title)+'</strong><p>מיקום יתווסף בהמשך · אפשר לערוך לפי הצורך</p><div class="day-meta"><span class="duration-label">משך: '+escapePlannerText(duration)+' דק׳</span><span class="state-label">מתוכנן</span></div></div><div class="activity-controls"><select class="duration-select" aria-label="משך פעילות"><option value="30">30 דק׳</option><option value="60">שעה</option><option value="90">שעה וחצי</option><option value="120">שעתיים</option><option value="180">3 שעות</option></select><button class="mini-btn hold-btn" type="button">השהיה</button><button class="mini-btn tentative-btn" type="button">?</button><button class="mini-btn danger delete-btn" type="button">מחיקה</button></div>';item.querySelector('.duration-select').value=duration;var empty=list.querySelector('.empty-day');if(empty)empty.remove();list.appendChild(item);form.elements.title.value='';checkDayConflicts(panel);showDayToast('הפעילות נוספה ליום הזה.')});
document.addEventListener('dragstart',function(event){var item=event.target.closest('.day-item');if(!item)return;item.classList.add('dragging');event.dataTransfer.effectAllowed='move'});
document.addEventListener('dragend',function(event){var item=event.target.closest('.day-item');if(!item)return;item.classList.remove('dragging');checkDayConflicts(item.closest('.day-panel'))});
document.addEventListener('dragover',function(event){var list=event.target.closest('[data-sortable-day]');if(!list)return;event.preventDefault();var dragging=list.querySelector('.dragging');if(!dragging)return;var siblings=[].slice.call(list.querySelectorAll('.day-item:not(.dragging)'));var next=siblings.find(function(item){return event.clientY<item.getBoundingClientRect().top+item.getBoundingClientRect().height/2});list.insertBefore(dragging,next||null)});
document.addEventListener('keydown',function(event){trapGenericModalFocus(event);if(event.key==='Escape'){
  // Close the Places menu without also dismissing the card beneath it.
  if(mobileMenuOpener?.matches?.('body[data-trip-view="places"][data-places40] [data-v121-dock] [data-mobile-menu]') && document.body.classList.contains('mobile-menu-open'))event.preventDefault();
  var weatherModal=document.getElementById('modal-weather-live');if(!(weatherModal&&weatherModal.classList.contains('open')))closeModal();closeMobileMenu(true)}});

var mobileMenuOpener = null;
function setMobileMenuButton(button, expanded) {
  button.setAttribute('aria-expanded',String(expanded));
  var action=expanded?'סגירת תפריט':'פתיחת תפריט';
  button.setAttribute('aria-label',button.matches?.('body[data-trip-view="places"][data-places40] [data-v121-dock] [data-mobile-menu]')?'עוד, '+action:action);
  var icon=button.querySelector('i');
  if(icon)icon.className=document.body.dataset.screenId==='06'?'fa-solid fa-ellipsis':expanded?'fa-solid fa-xmark':'fa-solid fa-bars';
}
function closeMobileMenu(restoreFocus) {
  var opener=mobileMenuOpener;
  mobileMenuOpener=null;
  if(!document.body.classList.contains('mobile-menu-open'))return;
  document.body.classList.remove('mobile-menu-open');
  if(opener?.isConnected)setMobileMenuButton(opener,false);
  if(restoreFocus===true && opener?.isConnected && opener.getClientRects().length)opener.focus({preventScroll:true});
}
document.addEventListener('travelmate:request-close-mobile-menu',closeMobileMenu);
document.addEventListener('click',function(event){
  var menuButton=event.target.closest('[data-mobile-menu]');
  if(menuButton){
    if(document.body.classList.contains('mobile-menu-open')){closeMobileMenu(true);return;}
    mobileMenuOpener=menuButton;
    document.body.classList.add('mobile-menu-open');
    setMobileMenuButton(menuButton,true);
    if(document.body.dataset.tripView==='plan'){
      document.querySelector('.workspace > .sidebar nav a[href]')?.focus({preventScroll:true});
    }
    return;
  }
  if(event.target.matches('.mobile-menu-shade')){closeMobileMenu(true);return;}
  if(event.target.closest('.sidebar nav a,.trip-sidebar-more-menu a,.trip-sidebar-more-menu button,.trip-sidebar-profile'))closeMobileMenu();
});
// document-vault.js owns picker activation and its authentication checks.
window.addEventListener('resize',function(){if(window.innerWidth>1000)closeMobileMenu()});
document.addEventListener('click',function(event){
  var skip=event.target.closest('.tm-skip-link[href="#main-content"]');
  var main=skip && document.getElementById('main-content');
  if (!main || event.defaultPrevented) return;
  if (document.body.dataset.tripView==='plan' && window.TravelMateHistory?.currentView?.()==='plan') {
    // Activating this link moves focus within the view; a fragment would traverse trip history.
    event.preventDefault();
    var plan=main.querySelector('#plan');
    var target=plan?.getClientRects().length?plan:main;
    target.tabIndex=-1;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
    return;
  }
  // A skip link moves focus and scroll without adding a fragment-history entry.
  event.preventDefault();
  main.focus({preventScroll:true});
  main.scrollIntoView({block:'start'});
});

document.addEventListener('DOMContentLoaded',function(){var header=document.querySelector('.mobile-header');if(header){var back=header.querySelector('a');if(back){back.classList.add('mobile-back','mobile-trip-back');back.setAttribute('aria-label','חזרה לכל הטיולים');back.innerHTML='<i class="fa-solid fa-arrow-right"></i>'}var looseIcon=header.querySelector(':scope > i.fa-bars');if(looseIcon)looseIcon.remove();if(!header.querySelector('[data-mobile-menu]')){var menu=document.createElement('button');menu.className='mobile-menu-button';menu.type='button';menu.dataset.mobileMenu='';menu.setAttribute('aria-label','פתיחת תפריט');menu.setAttribute('aria-expanded','false');menu.innerHTML='<i class="fa-solid fa-bars"></i>';header.appendChild(menu)}}if(document.querySelector('.sidebar')&&!document.querySelector('.mobile-menu-shade')){var shade=document.createElement('button');shade.type='button';shade.className='mobile-menu-shade';shade.setAttribute('aria-label','סגירת תפריט');document.body.appendChild(shade)}});

var placeWriteRevision=0;
['pagehide','popstate','travelmate:viewchange'].forEach(function(event){
  window.addEventListener(event,function(){placeWriteRevision++});
});

function placeWriteScope(store,trip){
  var cloud=window.TravelMateCloud,route=location.href,revision=placeWriteRevision;
  var id=String(trip.id||''),owner=String(trip.ownerId||'');
  function actor(){return String((cloud?.currentUserId?cloud.currentUserId():localStorage.getItem('travelmate-active-user'))||'');}
  var userId=actor(),generation=cloud?.currentIdentityGeneration?.();
  function owns(row){return row&&String(row.id)===id&&String(row.ownerId||'')===owner;}
  return {id:id,owner:owner,userId:userId,owns:owns,current:function(){
    return !!(userId&&owner&&id&&window.TravelMateTripStore===store&&window.TravelMateCloud===cloud&&
      route===location.href&&revision===placeWriteRevision&&actor()===userId&&
      cloud?.currentIdentityGeneration?.()===generation&&new URLSearchParams(location.search).get('id')===id);
  }};
}

function admitPlaces(store,scope,draft,baseline,fields,accepted){
  if(!scope.current()||!scope.owns(draft)||!scope.owns(baseline))throw Error('PLACES_CONTEXT_CHANGED');
  function finish(result){
    if(!scope.current())throw Error('PLACES_CONTEXT_CHANGED');
    var latest=store.getTrip(scope.id,scope.owner);
    if(!scope.owns(result)||result.saved===false||!scope.owns(latest)||!fields.every(function(field){
      return JSON.stringify(result[field])===JSON.stringify(latest[field]);
    }))throw Error('PLACES_NOT_SAVED');
    return accepted(latest);
  }
  var result=store.saveTripFields(draft,baseline,fields,{userId:scope.userId});
  return result&&typeof result.then==='function'?Promise.resolve(result).then(finish):finish(result);
}

function initTripPlacePlanner(){if(document.body.dataset.screenId==='06')return;var daysContainer=document.querySelector('[data-generated-days]');if(!daysContainer)return;var tripId=new URLSearchParams(location.search).get('id'),tripStore=window.TravelMateTripStore,trip=tripStore&&tripStore.getTrip(tripId);if(!trip)return;trip=JSON.parse(JSON.stringify(trip));var placesBaseline=JSON.parse(JSON.stringify(trip)),placesUserId=String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||'');trip.savedPlaces=trip.savedPlaces||[];var placesSection=document.getElementById('places');if(!placesSection||placesSection.querySelector('[data-nearby-places]'))return;
  var dateOptions=[],resultSchedulingDraft=Object.create(null);var startDate=new Date(trip.start+'T12:00:00');for(var dayIndex=0;dayIndex<trip.days;dayIndex++){var optionDate=new Date(startDate.getTime()+dayIndex*86400000),value=optionDate.toISOString().slice(0,10),weekday=new Intl.DateTimeFormat('he-IL',{weekday:'short'}).format(optionDate),calendarDate=new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'numeric',year:'numeric'}).format(optionDate),label=weekday+' · '+calendarDate,compactLabel=value.slice(8,10)+'/'+value.slice(5,7)+'/'+value.slice(0,4);dateOptions.push({value:value,label:label,compactLabel:compactLabel})}
  var panel=document.createElement('div');panel.className='nearby-panel place-planner';panel.dataset.nearbyPlaces='';/* Destination coordinates are absent until lookup resolves. */panel.dataset.destinationName=trip.city+', '+trip.country;panel.innerHTML='<div class="place-planner-intro"><div class="nearby-copy"><span>מקומות לטיול</span><h2>חיפוש ושמירת מקומות</h2><p>חפשו בעיר היעד, לידכם או במפה. שמירה ותזמון יופיעו רק כשתצטרכו אותם.</p></div><div class="place-planner-note"><i class="fa-solid fa-bookmark"></i> אפשר לשמור מקום גם בלי לתזמן אותו</div></div><section class="saved-places-shelf" data-saved-places-shelf hidden><button type="button" class="saved-places-shelf__toggle" data-saved-places-toggle aria-expanded="false" aria-controls="saved-places-list"><span class="saved-places-shelf__toggle-copy"><span>מקומות שמורים</span><strong data-saved-places-count>0 מקומות</strong></span><span class="saved-places-shelf__summary" aria-live="polite"><span><b data-saved-places-unscheduled>0</b> שמורים בלבד</span><span><b data-saved-places-scheduled>0</b> בתוכנית</span></span><i class="fa-solid fa-chevron-down" data-saved-places-chevron aria-hidden="true"></i></button><div id="saved-places-list" class="saved-places-shelf__list" data-saved-places-list hidden></div></section><form class="hotel-fix-form" data-hotel-fix-form><div class="hotel-fix-heading"><span><i class="fa-solid fa-hotel"></i></span><div><small>נקודת בסיס לטיול</small><h3>קיבוע מלון במפה</h3><p>הקלידו שם מלון או כתובת, ושמרו אותו ישירות ביום או בפעילות.</p></div><button type="button" class="hotel-fix-toggle" data-hotel-fix-toggle aria-expanded="true" aria-label="צמצום פרטי המלון"><i class="fa-solid fa-chevron-up" aria-hidden="true"></i><span>צמצום</span></button></div><div class="hotel-fix-fields"><label class="wide">שם המלון או כתובת<input name="hotelQuery" required maxlength="220" autocomplete="street-address" placeholder="לדוגמה: Hotel Artemide, Rome"></label><label>יום בטיול<select name="hotelDate"></select></label><label>שעה<input name="hotelTime" type="time" value="15:00" required></label><label class="wide">קישור לפעילות קיימת<select name="activityId"><option value="">ללא קישור — שמירה כפעילות לינה</option></select></label></div><div class="hotel-fix-actions"><a data-hotel-preview target="_blank" rel="noopener noreferrer" hidden><i class="fa-solid fa-map-location-dot"></i> תצוגה במפה</a><button type="submit"><i class="fa-solid fa-location-crosshairs"></i> איתור ושמירת המלון</button></div><p class="hotel-fix-status" data-hotel-fix-status>הכתובת תאותר ותישמר עם קישור ישיר למפה.</p></form><div class="nearby-controls"><label>מה מחפשים?<select data-nearby-category><option value="all">הכול</option><option value="food">מסעדות ובתי קפה</option><option value="attractions">אטרקציות ותרבות</option><option value="trips">טיולים וטבע</option><option value="shopping">קניות</option></select></label><label>רדיוס<select data-nearby-radius><option value="500">500 מטר</option><option value="1000" selected>קילומטר</option><option value="3000">3 ק״מ</option><option value="5000">5 ק״מ</option><option value="10000">10 ק״מ</option></select></label><button class="nearby-search" type="button" data-nearby-search><i class="fa-solid fa-location-crosshairs"></i> חיפוש לפי GPS</button><button class="nearby-map-button" type="button" data-nearby-map-button><i class="fa-solid fa-map-location-dot"></i> בחירת נקודה במפה</button></div><div class="nearby-map-shell" data-nearby-map-shell hidden><div class="nearby-map" data-nearby-map></div><div class="nearby-map-footer"><span data-nearby-map-hint>לחצי על נקודה במפה כדי לבחור אזור חיפוש.</span><button type="button" data-nearby-map-search disabled>חיפוש סביב הנקודה</button></div></div><div class="nearby-status" data-nearby-status></div><div class="nearby-results" data-nearby-results></div>';placesSection.appendChild(panel);
  var contextualNearby=document.createElement('section');contextualNearby.className='contextual-nearby';contextualNearby.dataset.contextualNearby='';contextualNearby.innerHTML='<div><strong>יש לי זמן פנוי עכשיו</strong><small>חיפוש מקומות קרובים בלחיצה אחת. הזמן הוא הכוונה בלבד; כל המקומות זמינים לבחירה.</small></div><label data-contextual-window-label hidden>חלון זמן (דקות)<input type="number" min="30" max="360" step="10" value="90" data-contextual-window></label><button type="button" data-contextual-nearby-open><i class="fa-solid fa-clock"></i> מצאו לי משהו קרוב</button><button type="button" class="contextual-nearby__route-toggle" data-contextual-mini-route aria-pressed="false"><i class="fa-solid fa-route"></i><span>מסלול קצר · 2–3 תחנות</span></button><div class="contextual-nearby__moods" role="group" aria-label="מה מתחשק עכשיו?"><button type="button" data-contextual-mood="food" aria-pressed="false"><i class="fa-solid fa-utensils"></i><span>אוכל</span></button><button type="button" data-contextual-mood="coffee" aria-pressed="false"><i class="fa-solid fa-mug-hot"></i><span>קפה</span></button><button type="button" data-contextual-mood="quiet" aria-pressed="false"><i class="fa-solid fa-leaf"></i><span>שקט</span></button><button type="button" data-contextual-mood="culture" aria-pressed="false"><i class="fa-solid fa-landmark"></i><span>תרבות</span></button><button type="button" data-contextual-mood="view" aria-pressed="false"><i class="fa-solid fa-binoculars"></i><span>נוף</span></button><button type="button" data-contextual-mood="shopping" aria-pressed="false"><i class="fa-solid fa-bag-shopping"></i><span>קניות</span></button></div>';panel.querySelector('.place-planner-intro').insertAdjacentElement('afterend',contextualNearby);
  var contextualMood='',contextualMiniRoute=false,contextualRouteStops=3;function setContextualMood(value){contextualMood=String(value||'');contextualNearby.querySelectorAll('[data-contextual-mood]').forEach(function(button){var active=button.dataset.contextualMood===contextualMood;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))})}function setContextualMiniRoute(value,stops){contextualMiniRoute=Boolean(value);if(contextualMiniRoute)contextualRouteStops=Math.min(3,Math.max(2,Math.round(Number(stops||contextualRouteStops||3))));else contextualRouteStops=3;var button=contextualNearby.querySelector('[data-contextual-mini-route]');if(button){button.classList.toggle('active',contextualMiniRoute);button.setAttribute('aria-pressed',String(contextualMiniRoute))}}contextualNearby.addEventListener('click',function(event){var mood=event.target.closest('[data-contextual-mood]');if(mood)setContextualMood(contextualMood===mood.dataset.contextualMood?'':mood.dataset.contextualMood);var route=event.target.closest('[data-contextual-mini-route]');if(route){setContextualMiniRoute(!contextualMiniRoute,3);updateContextualWindow()}});panel.addEventListener('travelmate:contextual-nearby',function(event){if(event.detail&&event.detail.mood!==undefined)setContextualMood(event.detail.mood||'');if(event.detail&&event.detail.miniRoute!==undefined)setContextualMiniRoute(Boolean(event.detail.miniRoute),event.detail.routeStops)});
  function updateContextualWindow(){var helper=window.TravelMateTripContext,available=helper&&helper.availableMinutesUntilNextFixed?helper.availableMinutesUntilNextFixed(trip,new Date(),30):null;contextualNearby.querySelector('[data-contextual-window-label]').hidden=!(contextualMiniRoute)||available!==null;}
  contextualNearby.querySelector('[data-contextual-nearby-open]').addEventListener('click',function(){ensureNearby().then(function(){var now=new Date(),helper=window.TravelMateTripContext,preset=helper&&helper.nearbyPreferencePreset?helper.nearbyPreferencePreset(contextualMood):null,available=helper&&helper.availableMinutesUntilNextFixed?helper.availableMinutesUntilNextFixed(trip,now,30):null,windowLabel=contextualNearby.querySelector('[data-contextual-window-label]'),windowInput=contextualNearby.querySelector('[data-contextual-window]');var timeFit=contextualMiniRoute||available!==null;windowLabel.hidden=!contextualMiniRoute||available!==null;if(contextualMiniRoute&&available===null)available=Number(windowInput.value);panel.dispatchEvent(new CustomEvent('travelmate:contextual-nearby',{detail:{trip:trip,now:now,availableMinutes:available,timeFit:timeFit,bufferMinutes:30,mood:preset?preset.key:'',categories:preset?preset.categories:[],miniRoute:contextualMiniRoute,routeStops:contextualMiniRoute?contextualRouteStops:0}}))}).catch(function(){panel.querySelector('[data-nearby-status]').textContent='לא הצלחנו לטעון את חיפוש המקומות כרגע. החיפוש הרגיל נשאר זמין.'})});
  var savedShelfStorageKey='travelmate-saved-shelf:'+String(trip.id),savedShelfExpanded=(function(){try{var stored=sessionStorage.getItem(savedShelfStorageKey);if(stored!==null)return stored==='1'}catch(error){}return !(window.matchMedia&&window.matchMedia('(max-width:760px)').matches)})();
  function setSavedShelfExpanded(expanded,remember){
    var shelf=panel.querySelector('[data-saved-places-shelf]'),list=panel.querySelector('[data-saved-places-list]'),toggle=panel.querySelector('[data-saved-places-toggle]'),chevron=panel.querySelector('[data-saved-places-chevron]');
    savedShelfExpanded=Boolean(expanded);
    if(shelf)shelf.classList.toggle('is-expanded',savedShelfExpanded);
    if(list)list.hidden=!savedShelfExpanded;
    if(toggle){toggle.setAttribute('aria-expanded',String(savedShelfExpanded));toggle.setAttribute('aria-label',savedShelfExpanded?'סגירת המקומות השמורים':'פתיחת המקומות השמורים')}
    if(chevron){chevron.classList.toggle('fa-chevron-up',savedShelfExpanded);chevron.classList.toggle('fa-chevron-down',!savedShelfExpanded)}
    if(remember)try{sessionStorage.setItem(savedShelfStorageKey,savedShelfExpanded?'1':'0')}catch(error){}
  }
  var hotelForm=panel.querySelector('[data-hotel-fix-form]'),hotelDate=hotelForm.elements.hotelDate,activitySelect=hotelForm.elements.activityId,hotelStatus=hotelForm.querySelector('[data-hotel-fix-status]'),hotelPreview=hotelForm.querySelector('[data-hotel-preview]'),hotelToggle=hotelForm.querySelector('[data-hotel-fix-toggle]');function setHotelCollapsed(collapsed){hotelForm.classList.toggle('is-collapsed',collapsed);if(!hotelToggle)return;hotelToggle.setAttribute('aria-expanded',String(!collapsed));hotelToggle.setAttribute('aria-label',collapsed?'פתיחת פרטי המלון':'צמצום פרטי המלון');var label=hotelToggle.querySelector('span'),icon=hotelToggle.querySelector('i');if(label)label.textContent=collapsed?'פרטי מלון':'צמצום';if(icon){icon.classList.toggle('fa-chevron-down',collapsed);icon.classList.toggle('fa-chevron-up',!collapsed)}}if(hotelToggle){setHotelCollapsed(Boolean(window.matchMedia&&window.matchMedia('(max-width:650px)').matches));hotelToggle.addEventListener('click',function(){setHotelCollapsed(!hotelForm.classList.contains('is-collapsed'))})}dateOptions.forEach(function(date){var option=document.createElement('option');option.value=date.value;option.textContent=date.label;hotelDate.appendChild(option)});(trip.activities||[]).slice().sort(function(a,b){return String(a.date||'').localeCompare(String(b.date||''))||String(a.time||'').localeCompare(String(b.time||''))}).forEach(function(activity){var option=document.createElement('option');option.value=activity.id;option.textContent=(activity.date||'')+' · '+(activity.time||'')+' · '+(activity.title||'פעילות');activitySelect.appendChild(option)});activitySelect.addEventListener('change',function(){var activity=(trip.activities||[]).find(function(item){return item.id===activitySelect.value});if(!activity)return;hotelDate.value=activity.date||hotelDate.value;hotelForm.elements.hotelTime.value=activity.time||hotelForm.elements.hotelTime.value});hotelForm.addEventListener('submit',function(event){event.preventDefault();var query=hotelForm.elements.hotelQuery.value.trim(),activity=(trip.activities||[]).find(function(item){return item.id===activitySelect.value}),search=[query,trip.city,trip.country].filter(Boolean).join(', '),button=hotelForm.querySelector('button[type="submit"]');if(!query||placesWritePending)return;button.disabled=true;var hotelScope=placeWriteScope(tripStore,placesBaseline);hotelStatus.textContent='מאתר את המלון והכתובת במפה…';var controller=new AbortController(),timer=setTimeout(function(){controller.abort()},7000);fetch('https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&q='+encodeURIComponent(search),{signal:controller.signal}).then(function(response){if(!response.ok)throw new Error('lookup-failed');return response.json()}).then(function(results){if(!hotelScope.current()||placesWritePending)return;var result=results&&results[0],lat=result&&result.lat||'',lon=result&&result.lon||'',address=result&&result.display_name||query,mapQuery=lat&&lon?lat+','+lon:search,maps='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(mapQuery),source=lat&&lon?'https://www.openstreetmap.org/?mlat='+encodeURIComponent(lat)+'&mlon='+encodeURIComponent(lon)+'#map=17/'+encodeURIComponent(lat)+'/'+encodeURIComponent(lon):'';var existing=trip.savedPlaces.find(function(place){return place.category==='מלון ולינה'&&String(place.name).toLowerCase()===query.toLowerCase()}),place={id:existing&&existing.id||'hotel-'+Date.now(),name:query,category:'מלון ולינה',description:address,date:activity&&activity.date||hotelDate.value,time:activity&&activity.time||hotelForm.elements.hotelTime.value||'15:00',duration:60,maps:maps,ratingsUrl:maps,sourceUrl:source,lat:lat,lon:lon,linkedActivityId:activity&&activity.id||''};if(existing)Object.assign(existing,place);else trip.savedPlaces.push(place);if(activity){activity.locationName=query;activity.address=address;activity.lat=lat;activity.lon=lon;activity.maps=maps;activity.linkedHotelId=place.id}return persist(function(){renderSaved();window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:trip.id,ownerId:trip.ownerId,source:'places-planner'});hotelPreview.href=maps;hotelPreview.hidden=false;hotelStatus.textContent=activity?'המלון נשמר במפה וקושר לפעילות „'+activity.title+'”.':'המלון נשמר במפה ונוסף לציר הזמן.';if(window.showDayToast)window.showDayToast('המלון נשמר וקובע במפה.')});} ).catch(function(){if(!hotelScope.current()||placesWritePending)return;var maps='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(search),existing=trip.savedPlaces.find(function(place){return place.category==='מלון ולינה'&&String(place.name).toLowerCase()===query.toLowerCase()}),place={id:existing&&existing.id||'hotel-'+Date.now(),name:query,category:'מלון ולינה',description:query,date:activity&&activity.date||hotelDate.value,time:activity&&activity.time||hotelForm.elements.hotelTime.value||'15:00',duration:60,maps:maps,ratingsUrl:maps,linkedActivityId:activity&&activity.id||''};if(existing)Object.assign(existing,place);else trip.savedPlaces.push(place);if(activity){activity.locationName=query;activity.address=query;activity.maps=maps;activity.linkedHotelId=place.id}return persist(function(){renderSaved();window.TravelMateEvents.emit(window.TravelMateEvents.names.activitiesUpdated,{tripId:trip.id,ownerId:trip.ownerId,source:'places-planner'});hotelPreview.href=maps;hotelPreview.hidden=false;hotelStatus.textContent='לא התקבל מיקום מדויק, לכן נשמר חיפוש מפה לפי השם או הכתובת שהוזנו.'});}).finally(function(){clearTimeout(timer);button.disabled=false})});
  var destinationButton=document.createElement('button');destinationButton.className='nearby-map-button';destinationButton.type='button';destinationButton.innerHTML='<i class="fa-solid fa-city"></i> חיפוש בעיר היעד';panel.querySelector('.nearby-controls').appendChild(destinationButton);var destinationCoords=null,destinationLookup=null,nearbyLoaded=false,nearbyReadyPromise=null;
  function ensureNearby(){
    if(window.TravelMateNearby&&window.TravelMateTripContext)return Promise.resolve(window.TravelMateNearby);
    if(nearbyReadyPromise)return nearbyReadyPromise;
    nearbyLoaded=true;
    var appUrl=new URL(appScript.src),assetVersion=appUrl.searchParams.get('v');
    function loadNearbyAsset(file){return new Promise(function(resolve,reject){if(file==='trip-context.js'&&window.TravelMateTripContext||file==='opening-hours.js'&&window.TravelMateOpeningHours||file==='live-routing.js'&&window.TravelMateRouting){resolve(true);return}var script=document.createElement('script');script.src=new URL(file,appUrl).href+(assetVersion?'?v='+encodeURIComponent(assetVersion):'');script.onload=function(){resolve(true)};script.onerror=function(){script.remove();reject(new Error('nearby-dependency-failed:'+file))};document.body.appendChild(script)})}
    function loadOptional(file){return loadNearbyAsset(file).catch(function(){return false})}
    nearbyReadyPromise=loadNearbyAsset('trip-context.js').then(function(){return loadOptional('opening-hours.js')}).then(function(){return loadOptional('live-routing.js')}).then(function(){return loadNearbyAsset('nearby.js')}).then(function(){return window.TravelMateNearby||true}).catch(function(error){nearbyReadyPromise=null;nearbyLoaded=false;throw error});
    return nearbyReadyPromise
  }
  function ensureDestination(){
    if(destinationCoords)return Promise.resolve(destinationCoords);
    if(destinationLookup)return destinationLookup;
    var cacheKey='travelmate-destination-coords:'+String(trip.city+'|'+trip.country).toLowerCase();
    function point(row){
      function numeric(value){return typeof value==='number'||(typeof value==='string'&&value.trim()!=='');}
      if(!row||!numeric(row.lat)||!numeric(row.lon))return null;
      var lat=Number(row.lat),lon=Number(row.lon);
      return Math.abs(lat)<=90&&Math.abs(lon)<=180?{lat:lat,lon:lon}:null;
    }
    function remember(coords){
      destinationCoords=coords;
      panel.dataset.destinationLat=String(coords.lat);
      panel.dataset.destinationLon=String(coords.lon);
      return coords;
    }
    try{
      var cached=JSON.parse(localStorage.getItem(cacheKey)||'null'),cachedPoint=point(cached);
      if(cachedPoint&&Date.now()-cached.savedAt<2592000000)return Promise.resolve(remember(cachedPoint));
    }catch(error){}
    var geocodeController=new AbortController(),geocodeTimer=setTimeout(function(){geocodeController.abort()},6000);
    destinationLookup=fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q='+encodeURIComponent(trip.city+', '+trip.country),{signal:geocodeController.signal})
      .then(function(response){return response.json()})
      .then(function(data){
        var coords=point(data&&data[0]);
        if(!coords)return null;
        try{localStorage.setItem(cacheKey,JSON.stringify({lat:coords.lat,lon:coords.lon,savedAt:Date.now()}))}catch(error){}
        return remember(coords);
      }).catch(function(){return null})
      .finally(function(){clearTimeout(geocodeTimer);destinationLookup=null});
    return destinationLookup;
  }
  destinationButton.addEventListener('click',function(){ensureNearby();ensureDestination().then(function(coords){if(coords)panel.dispatchEvent(new CustomEvent('nearby:search',{detail:coords}));else panel.querySelector('[data-nearby-status]').textContent='לא הצלחנו לאתר את מרכז העיר. אפשר לבחור נקודה במפה.'})});panel.addEventListener('nearby:destination-request',function(){ensureDestination().then(function(coords){panel.dispatchEvent(new CustomEvent('nearby:destination-ready',{detail:coords||null}))})});
  window.addEventListener('travelmate:canonical-trip-replaced',function(event){var detail=event.detail||{},fresh=tripStore.getTrip(trip.id,trip.ownerId);if(placesUserId!==String((window.TravelMateCloud && window.TravelMateCloud.currentUserId ? window.TravelMateCloud.currentUserId() : localStorage.getItem('travelmate-active-user'))||'')||detail.userId&&String(detail.userId)!==placesUserId||!fresh||String(fresh.ownerId||'')!==String(trip.ownerId||''))return;trip=JSON.parse(JSON.stringify(fresh));placesBaseline=JSON.parse(JSON.stringify(fresh));renderSaved()});
  var placesWritePending=false;
  function placesCopy(source){
    var copy=JSON.parse(JSON.stringify(source));
    copy.savedPlaces=copy.savedPlaces||[];
    return copy;
  }
  function persist(onSaved){
    if(placesWritePending)return;
    var baseline=placesBaseline,draft=placesCopy(trip),scope=placeWriteScope(tripStore,baseline);
    trip=placesCopy(baseline);
    function rejected(){
      if(scope.current()&&panel.isConnected)window.showDayToast?.('שמירת המקומות לא הושלמה. אפשר לנסות שוב.');
    }
    try{
      if(scope.userId!==placesUserId||!panel.isConnected)return;
      var admission=admitPlaces(tripStore,scope,draft,baseline,['savedPlaces','activities'],function(latest){
        if(!panel.isConnected)return;
        trip=placesCopy(latest);
        placesBaseline=JSON.parse(JSON.stringify(latest));
        window.TravelMateEvents.emit(window.TravelMateEvents.names.placesUpdated,
          {tripId:scope.id,ownerId:scope.owner,source:'places-planner'});
        if(onSaved)onSaved();
      });
      if(admission&&typeof admission.then==='function'){
        placesWritePending=true;
        return admission.catch(rejected).finally(function(){placesWritePending=false;});
      }
    }catch(error){rejected();}
  }
  var savedPlaceImageBackfillBusy=false;
  async function backfillSavedPlaceImages(){
    if(placesWritePending||savedPlaceImageBackfillBusy||!window.TravelMateNearby||!window.TravelMateNearby.resolveMedia)return false;
    var missing=(trip.savedPlaces||[]).filter(function(place){return place&&place.name&&!safePlannerUrl(place.image)&&place.imageResolutionVersion!==3}).slice(0,10);
    if(!missing.length)return false;
    savedPlaceImageBackfillBusy=true;var changed=false,mediaUpdates=[],baseBeforeLookup=placesBaseline,lookupScope=placeWriteScope(tripStore,placesBaseline);
    try{
      for(var imageIndex=0;imageIndex<missing.length;imageIndex++){
        var place=missing[imageIndex],media=null;
        try{media=await window.TravelMateNearby.resolveMedia({id:place.sourceId||place.id,name:place.name,lat:place.lat,lon:place.lon,category:place.category||'',type:place.type||'',source:place.source||'',wikidata:place.wikidata||'',wikipedia:place.wikipedia||place.wikipediaUrl||'',commons:place.commons||'',image:''})}catch(error){}
        if(placesWritePending||placesBaseline!==baseBeforeLookup||!lookupScope.current())return false;
        mediaUpdates.push({place:place,media:media});
      }
      mediaUpdates.forEach(function(update){
        var place=update.place,media=update.media;
        place.imageResolutionVersion=3;
        if(media&&safePlannerUrl(media.image)){place.image=media.image;place.imageSource=media.imageSource||place.imageSource||'';place.imageAttribution=media.imageAttribution||place.imageAttribution||'';changed=true;}
      });
      await persist(changed?renderSaved:null);
      return changed;
    }finally{savedPlaceImageBackfillBusy=false}
  }
  function insertByTime(list,row){var time=row.dataset.time||'10:00',next=[].slice.call(list.querySelectorAll('.planned-activity,.saved-place')).find(function(item){return(item.dataset.time||'23:59').localeCompare(time)>0});list.insertBefore(row,next||null)}
  function savedDayLabel(dateValue){
    var option=dateOptions.find(function(date){return date.value===dateValue});
    if(!option)return escapePlannerText(dateValue||'');
    var index=dateOptions.indexOf(option)+1;
    return 'יום '+index+' · '+escapePlannerText(option.compactLabel)
  }
  function revealSavedPlace(placeId){
    var shelf=panel.querySelector('[data-saved-places-shelf]'),list=panel.querySelector('[data-saved-places-list]');
    if(!shelf||!list)return;
    setSavedShelfExpanded(true,true);
    var item=list.querySelector('[data-saved-shelf-id="'+String(placeId||'').replace(/"/g,'\\\"')+'"]');
    if(!item)return;
    item.classList.add('is-just-saved');
    requestAnimationFrame(function(){
      var top=item.offsetTop,bottom=top+item.offsetHeight,viewTop=list.scrollTop,viewBottom=viewTop+list.clientHeight;
      if(top<viewTop||bottom>viewBottom)list.scrollTo({top:Math.max(0,top-8),behavior:'smooth'})
    });
    setTimeout(function(){item.classList.remove('is-just-saved')},1800)
  }
  function openSavedPlaceInPlan(place){
    if(!place||!place.date)return;
    var placeId=String(place.id||''),date=String(place.date),completed=false,focusPending=false,focusedOnce=false,focusedRow=null,queued=false,settleTimer=0,safetyTimer=0,highlightTimer=0;
    var observer=new MutationObserver(function(){scheduleReveal();if(focusedOnce)scheduleSettle()});
    var cleanup=function(){
      window.removeEventListener('travelmate:viewchange',handleViewChange);
      document.removeEventListener('travelmate:planner-ready',scheduleReveal);
      document.removeEventListener('travelmate:planner-rendered',scheduleReveal);
      document.removeEventListener('travelmate:places-updated',scheduleReveal);
      document.removeEventListener('focusin',handleFocusIn,true);
      observer.disconnect();
      clearTimeout(settleTimer);
      clearTimeout(safetyTimer)
    };
    var findRow=function(){
      return [].find.call(daysContainer.querySelectorAll('[data-saved-place-id]'),function(node){return node.dataset.savedPlaceId===placeId})
    };
    function scheduleSettle(){
      clearTimeout(settleTimer);
      settleTimer=setTimeout(function(){completed=true;cleanup()},300)
    }
    function handleFocusIn(event){
      if(!focusedOnce||completed)return;
      var current=findRow();
      if(event.target===current)return;
      if(event.target===document.body||event.target===document.documentElement){scheduleReveal();return}
      completed=true;cleanup()
    }
    function focusCurrent(current){
      var firstFocus=!focusedOnce;
      current.setAttribute('tabindex','-1');
      current.classList.add('is-plan-target');
      if(firstFocus){
        var reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        current.scrollIntoView({behavior:reduced?'auto':'smooth',block:'center'})
      }
      current.focus({preventScroll:true});
      focusedOnce=true;focusedRow=current;
      clearTimeout(highlightTimer);
      highlightTimer=setTimeout(function(){var latest=findRow();if(latest)latest.classList.remove('is-plan-target')},1800);
      scheduleSettle()
    }
    function reveal(){
      if(completed||document.body.dataset.tripView!=='plan')return;
      var planner=window.TravelMatePlanner;
      if(!planner||typeof planner.openDay!=='function'||!planner.openDay(date))return;
      var row=findRow(),day=row&&row.closest('.generated-day');
      if(!row||!day||day.dataset.dayDate!==date||day.classList.contains('day-collapsed')||focusPending)return;
      if(focusedOnce&&row===focusedRow&&document.activeElement===row){scheduleSettle();return}
      var active=document.activeElement;
      if(focusedOnce&&active&&active!==document.body&&active!==document.documentElement&&active!==focusedRow&&active!==row){completed=true;cleanup();return}
      focusPending=true;
      Promise.resolve().then(function(){
        focusPending=false;
        if(completed||document.body.dataset.tripView!=='plan')return;
        // Planner and Plan UX can recreate rows while collapsing sibling days.
        var current=findRow(),currentDay=current&&current.closest('.generated-day');
        if(!current||!currentDay||currentDay.dataset.dayDate!==date||currentDay.classList.contains('day-collapsed'))return;
        if(focusedOnce&&current===focusedRow&&document.activeElement===current){scheduleSettle();return}
        var currentActive=document.activeElement;
        if(focusedOnce&&currentActive&&currentActive!==document.body&&currentActive!==document.documentElement&&currentActive!==focusedRow&&currentActive!==current){completed=true;cleanup();return}
        focusCurrent(current)
      })
    }
    function requestPlan(){
      if(completed||document.body.dataset.tripView==='plan')return true;
      var navigation=window.TravelMateNavigation;
      if(!navigation||typeof navigation.open!=='function')return false;
      navigation.open('plan');
      return true
    }
    function handleViewChange(){
      if(document.body.dataset.tripView!=='plan')requestPlan();
      scheduleReveal()
    }
    function scheduleReveal(){
      if(queued||completed)return;
      queued=true;
      Promise.resolve().then(function(){queued=false;reveal()})
    }
    window.addEventListener('travelmate:viewchange',handleViewChange);
    document.addEventListener('travelmate:planner-ready',scheduleReveal);
    document.addEventListener('travelmate:planner-rendered',scheduleReveal);
    document.addEventListener('travelmate:places-updated',scheduleReveal);
    document.addEventListener('focusin',handleFocusIn,true);
    observer.observe(daysContainer,{childList:true,subtree:true});
    // Safety cleanup only; readiness and replacement recovery are event-driven.
    safetyTimer=setTimeout(function(){if(!completed)cleanup()},15000);
    requestPlan();
    scheduleReveal()
  }
  function renderSavedShelf(){
    var shelf=panel.querySelector('[data-saved-places-shelf]'),list=panel.querySelector('[data-saved-places-list]'),count=panel.querySelector('[data-saved-places-count]'),scheduledCount=panel.querySelector('[data-saved-places-scheduled]'),unscheduledCount=panel.querySelector('[data-saved-places-unscheduled]'),items=(trip.savedPlaces||[]).slice();
    if(!shelf||!list||!count)return;
    var scheduledTotal=items.filter(function(place){return Boolean(place.date)}).length;
    count.textContent=items.length===1?'מקום אחד':items.length+' מקומות';
    if(scheduledCount)scheduledCount.textContent=String(scheduledTotal);
    if(unscheduledCount)unscheduledCount.textContent=String(items.length-scheduledTotal);
    shelf.hidden=!items.length;
    setSavedShelfExpanded(items.length?savedShelfExpanded:false,false);
    list.innerHTML=items.map(function(place){
      var maps=safePlannerUrl(place.maps||place.ratingsUrl),scheduled=Boolean(place.date),when=scheduled?'בתוכנית · '+savedDayLabel(place.date)+(place.time?' · '+escapePlannerText(place.time):''):'נשמר כאן · עדיין לא תוזמן';
      var options='<option value="">ללא תאריך</option>'+dateOptions.map(function(date){return '<option value="'+date.value+'"'+(date.value===place.date?' selected':'')+'>'+escapePlannerText(date.compactLabel)+'</option>'}).join('');
      return '<article class="saved-places-shelf__item '+(scheduled?'is-scheduled':'is-unscheduled')+'" data-saved-shelf-id="'+escapePlannerText(place.id||'')+'"><span class="saved-places-shelf__icon"><i class="fa-solid fa-bookmark" aria-hidden="true"></i></span><div class="saved-places-shelf__copy"><strong>'+escapePlannerText(place.name||'מקום שמור')+'</strong><small>'+when+'</small></div><div class="saved-places-shelf__actions"><label><span>יום</span><select data-saved-shelf-date aria-label="יום לתזמון '+escapePlannerText(place.name||'המקום')+'">'+options+'</select></label><label><span>שעה</span><input data-saved-shelf-time type="time" value="'+escapePlannerText(place.time||'10:00')+'" aria-label="שעה לתזמון '+escapePlannerText(place.name||'המקום')+'"></label><button type="button" data-saved-shelf-schedule><i class="fa-solid fa-calendar-check" aria-hidden="true"></i><span>'+(scheduled?'עדכון תזמון':'הוספה לתוכנית')+'</span></button>'+(scheduled?'<button type="button" data-saved-shelf-open-plan><i class="fa-solid fa-list-check" aria-hidden="true"></i><span>הצג בתוכנית</span></button><button type="button" data-saved-shelf-unschedule><i class="fa-solid fa-calendar-xmark" aria-hidden="true"></i><span>הסר מהתוכנית</span></button>':'')+'<button type="button" class="saved-places-shelf__delete" data-saved-shelf-delete aria-label="הסרת '+escapePlannerText(place.name||'המקום')+' מהמקומות השמורים"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>הסר</span></button>'+(maps?'<a href="'+escapePlannerText(maps)+'" target="_blank" rel="noopener noreferrer" aria-label="פתיחת '+escapePlannerText(place.name||'המקום')+' במפה"><i class="fa-solid fa-map-location-dot" aria-hidden="true"></i><span>מפה</span></a>':'')+'</div></article>';
    }).join('')
  }
  function renderSaved(){renderSavedShelf();daysContainer.querySelectorAll('.saved-place').forEach(function(node){node.remove()});daysContainer.querySelectorAll('.generated-day').forEach(function(node){node.classList.remove('has-saved-places')});var changed=false;trip.savedPlaces.forEach(function(place,index){if(!place.id){place.id='place-'+Date.now()+'-'+index;changed=true}var dayNumber=Math.floor((new Date(place.date+'T12:00:00')-startDate)/86400000),cards=daysContainer.querySelectorAll('.generated-day'),card=cards[dayNumber];if(!card)return;card.classList.add('has-saved-places');var content=card.querySelector('div'),list=content.querySelector('.planned-activities');if(!list){list=document.createElement('div');list.className='planned-activities day-timeline';content.appendChild(list)}else list.classList.add('day-timeline');var row=document.createElement('article'),official=safePlannerUrl(place.officialUrl),ratings=safePlannerUrl(place.ratingsUrl||place.maps),source=safePlannerUrl(place.sourceUrl),image=safePlannerUrl(place.image),links='';row.className='saved-place'+(place.done?' done':'');row.dataset.savedPlaceId=place.id;row.dataset.placeLat=place.lat||'';row.dataset.placeLon=place.lon||'';row.dataset.time=place.time||'10:00';if(official)links+='<a href="'+escapePlannerText(official)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-globe"></i> אתר רשמי</a>';if(ratings)links+='<a class="google-rating-link" href="'+escapePlannerText(ratings)+'" target="_blank" rel="noopener noreferrer"><i class="fa-brands fa-google"></i> ציונים וביקורות</a>';if(source)links+='<a href="'+escapePlannerText(source)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-location-dot"></i> מיקום מדויק</a>';links+='<button type="button" class="saved-calendar-link" data-calendar-export-place><i class="fa-solid fa-calendar-plus"></i> הוסף ליומן</button>';row.innerHTML=(image?'<img class="saved-place-image" src="'+escapePlannerText(image)+'" alt="תמונה של '+escapePlannerText(place.name)+'" loading="lazy">':'<span class="saved-place-image image-unavailable" role="img" aria-label="אין תמונה זמינה עבור '+escapePlannerText(place.name)+'"><i class="fa-solid fa-location-dot" aria-hidden="true"></i></span>')+'<div class="saved-place-content"><span class="saved-place-type">'+escapePlannerText(window.TravelMatePlaceLabels.category(place.category,'מקום שנשמר'))+'</span><h3>'+escapePlannerText(place.name)+'</h3><div class="saved-place-schedule"><i class="fa-regular fa-clock"></i><strong>'+escapePlannerText(place.time||'10:00')+'</strong></div><div class="saved-place-editor" hidden><input type="time" value="'+escapePlannerText(place.time||'10:00')+'" data-saved-place-time aria-label="שעת הביקור ב'+escapePlannerText(place.name)+'"><button type="button" data-save-saved-time>שמירה</button></div>'+(place.description?'<p>'+escapePlannerText(place.description)+'</p>':'')+'</div><div class="nearby-links saved-place-links">'+links+'</div><span class="saved-place-actions"><button type="button" data-toggle-saved-done title="סימון כהושלם" aria-label="סימון המקום כהושלם"><i class="fa-solid fa-check"></i></button><button type="button" data-edit-saved-place title="עריכת שעה" aria-label="עריכת שעת המקום"><i class="fa-solid fa-pen"></i></button><button type="button" data-delete-saved-place title="מחיקת המקום" aria-label="מחיקת המקום"><i class="fa-solid fa-trash"></i></button></span>';var picture=row.querySelector('img.saved-place-image');if(picture)picture.addEventListener('error',function(){var failed=picture.src,fallback=document.createElement('span');fallback.className='saved-place-image image-unavailable';fallback.setAttribute('role','img');fallback.setAttribute('aria-label','אין תמונה זמינה עבור '+place.name);fallback.innerHTML='<i class="fa-solid fa-location-dot" aria-hidden="true"></i>';picture.replaceWith(fallback);if(window.TravelMateNearby&&window.TravelMateNearby.invalidateMedia)window.TravelMateNearby.invalidateMedia({id:place.sourceId||place.id,source:place.source||'',wikidata:place.wikidata,wikipedia:place.wikipedia||place.wikipediaUrl,name:place.name,lat:place.lat,lon:place.lon});if(!placesWritePending&&(place.image===failed||safePlannerUrl(place.image)===failed)){var retry=!place.imageFailureRetried;place.image='';place.imageResolutionVersion=retry?0:3;place.imageFailureRetried=true;persist();if(retry)setTimeout(backfillSavedPlaceImages,0)}});row.querySelector('[data-calendar-export-place]').addEventListener('click',function(event){var exporter=window.TravelMateCalendarExportUI;if(exporter)exporter.open(trip,place,event.currentTarget)});insertByTime(list,row)});if(changed)persist()}
  panel.addEventListener('click',function(event){
    if(event.target.closest('[data-saved-places-toggle]')){setSavedShelfExpanded(!savedShelfExpanded,true);return}
    var shelfItem=event.target.closest('[data-saved-shelf-id]');
    if(!shelfItem||placesWritePending)return;
    var place=trip.savedPlaces.find(function(item){return item.id===shelfItem.dataset.savedShelfId});
    if(!place)return;
    if(event.target.closest('[data-saved-shelf-schedule]')){
      var date=shelfItem.querySelector('[data-saved-shelf-date]').value,time=shelfItem.querySelector('[data-saved-shelf-time]').value||'10:00';
      if(!date){if(window.showDayToast)window.showDayToast('בחר יום לפני ההוספה לתוכנית.');shelfItem.querySelector('[data-saved-shelf-date]').focus();return}
      place.date=date;place.time=time;persist(function(){renderSaved();window.showDayToast?.('המקום תוזמן בתוכנית.');});return
    }
    if(event.target.closest('[data-saved-shelf-open-plan]')){
      openSavedPlaceInPlan(place);return
    }
    if(event.target.closest('[data-saved-shelf-unschedule]')){
      place.date='';place.time=place.time||'10:00';persist(function(){renderSaved();window.showDayToast?.('התזמון הוסר; המקום נשאר במקומות שמורים.');});return
    }
    if(event.target.closest('[data-saved-shelf-delete]')){
      if(window.confirm&& !window.confirm('למחוק את המקום מהמקומות השמורים?'))return;
      trip.savedPlaces=trip.savedPlaces.filter(function(item){return item.id!==place.id});persist(function(){renderSaved();window.showDayToast?.('המקום נמחק מהמקומות השמורים.');})
    }
  });
  function populateScheduleTimes(select){if(!select||select.dataset.timeOptionsReady==='true')return;var selected=select.value;select.replaceChildren();var blank=document.createElement('option');blank.value='';blank.textContent='—';select.appendChild(blank);for(var hour=0;hour<24;hour++){for(var minute=0;minute<60;minute+=15){var timeValue=String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0'),timeOption=document.createElement('option');timeOption.value=timeValue;timeOption.textContent=timeValue;select.appendChild(timeOption)}}if(/^\d{2}:\d{2}$/.test(selected)&&!select.querySelector('option[value="'+selected+'"]')){var customTime=document.createElement('option');customTime.value=selected;customTime.textContent=selected;select.appendChild(customTime)}select.value=selected;select.dataset.timeOptionsReady='true'}
  function normalizeSavedPlaceText(value){return String(value||'').toLocaleLowerCase().replace(/[\s\-_.,\'״׳()]+/g,' ').trim()}
  function savedPlaceDistanceMeters(first,second){var lat1=Number(first&&first.lat),lon1=Number(first&&first.lon),lat2=Number(second&&second.lat),lon2=Number(second&&second.lon);if(!Number.isFinite(lat1)||!Number.isFinite(lon1)||!Number.isFinite(lat2)||!Number.isFinite(lon2))return Infinity;var rad=Math.PI/180,dLat=(lat2-lat1)*rad,dLon=(lon2-lon1)*rad,a=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)*Math.sin(dLon/2);return 6371000*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a))}
  function savedPlaceMatchesCandidate(place,candidate){var firstId=String(place&&place.sourceId||''),secondId=String(candidate&&candidate.sourceId||'');if(firstId&&secondId&&firstId===secondId)return true;if(place&&candidate&&place.wikidata&&candidate.wikidata&&String(place.wikidata)===String(candidate.wikidata))return true;if(/^osm:/.test(firstId)&&/^osm:/.test(secondId))return false;if(firstId&&secondId&&place&&candidate&&place.source&&candidate.source&&String(place.source)===String(candidate.source))return false;var sameName=normalizeSavedPlaceText(place&&place.name)===normalizeSavedPlaceText(candidate&&candidate.name);if(!sameName)return false;var firstCategory=normalizeSavedPlaceText(place&&place.category),secondCategory=normalizeSavedPlaceText(candidate&&candidate.category);if(firstCategory&&secondCategory&&firstCategory!==secondCategory)return false;var sameAddress=place&&candidate&&place.address&&candidate.address&&normalizeSavedPlaceText(place.address)===normalizeSavedPlaceText(candidate.address);return Boolean(sameAddress)||savedPlaceDistanceMeters(place,candidate)<=30}
  function enhanceResults(root){var scope=root&&root.nodeType?root:panel,results=[];if(scope.matches&&scope.matches('.nearby-result'))results.push(scope);if(scope.querySelectorAll)results.push.apply(results,[].slice.call(scope.querySelectorAll('.nearby-result')));results.forEach(function(result){
    result.classList.add('tm-place-card');var resultContent=result.querySelector(':scope > div:not([data-nearby-result-media])');if(resultContent)resultContent.classList.add('tm-place-card__content');
    if(result.querySelector('.tm-place-card__schedule'))return;
    var heading=result.querySelector('h3'),renameInput=result.querySelector('[data-gps-place-name],[data-nearby-manual-name]'),category=result.dataset.placeCategory||(result.querySelector('.nearby-type')?result.querySelector('.nearby-type').textContent.trim():'מקום'),description=result.querySelector('p')?result.querySelector('p').textContent.trim():'',ratingsLink=result.querySelector('.google-rating-link'),officialLink=result.querySelector('.nearby-links a i.fa-globe'),sourceLink=result.querySelector('.nearby-links a[href*="openstreetmap.org"]'),scheduleFields=document.createElement('section'),primaryActions=document.createElement('div'),secondaryActions=document.createElement('div'),scheduleHeading=document.createElement('h4'),dateLabel=document.createElement('label'),timeLabel=document.createElement('label'),scheduleDate=document.createElement('select'),scheduleTime=document.createElement('select'),validation=document.createElement('small'),distance=result.querySelector(':scope > .nearby-distance'),resultId=result.dataset.placeId||[result.dataset.placeLat,result.dataset.placeLon,result.dataset.placeName||(heading&&heading.textContent.trim())].filter(Boolean).join('|');
    if(!resultId)resultId='result-'+Date.now()+'-'+Math.random().toString(36).slice(2);result.dataset.schedulingDraftId=resultId;var draft=resultSchedulingDraft[resultId]||(resultSchedulingDraft[resultId]={date:'',time:'10:00'}),contextualResult=result.dataset.contextualNearby==='true',contextualToday=panel.dataset.contextualNearbyToday||'',contextualTodayValid=contextualResult&&dateOptions.some(function(date){return date.value===contextualToday});if(contextualTodayValid){draft.date=contextualToday;if(result.dataset.contextualSuggestedTime)draft.time=result.dataset.contextualSuggestedTime}var linkGroup=resultContent&&resultContent.querySelector(':scope > .nearby-links');officialLink=officialLink&&officialLink.closest('a');scheduleFields.className='nearby-result-schedule tm-place-card__schedule';primaryActions.className='tm-place-card__primary-actions';secondaryActions.className='nearby-links tm-place-card__secondary-actions';scheduleHeading.textContent='מתי להוסיף לתוכנית?';dateLabel.className='nearby-schedule-date tm-place-card__date';dateLabel.innerHTML='<span>תאריך</span>';timeLabel.className='nearby-schedule-time tm-place-card__time';timeLabel.innerHTML='<span>שעה</span>';scheduleDate.dataset.nearbyScheduleDate='';scheduleDate.dir='ltr';scheduleDate.setAttribute('aria-label','תאריך לתזמון '+((heading&&heading.textContent.trim())||'המקום'));scheduleDate.innerHTML='<option value="">—</option>';dateOptions.forEach(function(date){var option=document.createElement('option');option.value=date.value;option.textContent=date.compactLabel;scheduleDate.appendChild(option)});scheduleDate.value=dateOptions.some(function(date){return date.value===draft.date})?draft.date:'';scheduleTime.dataset.nearbyScheduleTime='';scheduleTime.dataset.timeOptionsReady='false';scheduleTime.dir='ltr';scheduleTime.setAttribute('aria-label','שעה לתזמון '+((heading&&heading.textContent.trim())||'המקום'));var initialTime=document.createElement('option');initialTime.value=/^\d{2}:\d{2}$/.test(draft.time||'')?draft.time:'';initialTime.textContent=initialTime.value||'—';scheduleTime.appendChild(initialTime);scheduleTime.value=initialTime.value;validation.className='nearby-schedule-validation';validation.setAttribute('aria-live','polite');dateLabel.appendChild(scheduleDate);timeLabel.appendChild(scheduleTime);scheduleFields.append(scheduleHeading,dateLabel,timeLabel,validation);if(distance&&resultContent)resultContent.appendChild(distance);var keyLinks=document.createElement('div'),moreDetails=document.createElement('button');keyLinks.className='nearby-links tm-place-card__key-links';moreDetails.type='button';moreDetails.className='nearby-more-details';moreDetails.innerHTML='<i class="fa-solid fa-ellipsis"></i> עוד פרטים';if(linkGroup){linkGroup.classList.remove('nearby-links');[].slice.call(linkGroup.children).forEach(function(action){if(action.matches('a.google-rating-link')||action.querySelector('i.fa-globe'))keyLinks.appendChild(action);else secondaryActions.appendChild(action)});linkGroup.remove();if(resultContent&&keyLinks.children.length)resultContent.appendChild(keyLinks);secondaryActions.hidden=true;if(!secondaryActions.children.length)moreDetails.hidden=true}else{secondaryActions.hidden=true;moreDetails.hidden=true}
    var button=document.createElement('button'),scheduleButton=document.createElement('button');scheduleFields.hidden=true;button.type='button';button.className='nearby-save-primary';button.innerHTML='<i class="fa-solid fa-bookmark"></i> שמירה למקומות';scheduleButton.type='button';scheduleButton.className='nearby-save-schedule';scheduleButton.innerHTML=contextualTodayValid?'<i class="fa-solid fa-calendar-plus"></i> הוספה להיום':'<i class="fa-solid fa-calendar-plus"></i> הוספה לתוכנית';
    function savePlace(schedule){
      if(placesWritePending)return;
      var name=(renameInput&&renameInput.value.trim())||result.dataset.placeName||(heading?heading.textContent.trim():'מקום'),lat=Number(result.dataset.placeLat||0),lon=Number(result.dataset.placeLon||0),sourceId=result.dataset.placeId||'',address=result.dataset.placeAddress||description,identity={sourceId:sourceId,source:result.dataset.placeSource||'',wikidata:result.dataset.placeWikidata||'',name:name,address:address,category:category,lat:lat,lon:lon};
      if(!name){if(renameInput)renameInput.focus();return}
      if(schedule){validation.textContent='';scheduleDate.classList.remove('is-invalid');scheduleTime.classList.remove('is-invalid');if(!draft.date){validation.textContent='יש לבחור תאריך לפני ההוספה לתוכנית.';scheduleDate.classList.add('is-invalid');scheduleDate.focus();return}if(!draft.time){validation.textContent='יש לבחור שעה לפני ההוספה לתוכנית.';scheduleTime.classList.add('is-invalid');scheduleTime.focus();return}}
      var existing=trip.savedPlaces.find(function(place){return savedPlaceMatchesCandidate(place,identity)});
      var currentImage=result.querySelector('[data-nearby-result-media] img,:scope > img'),placeData={id:existing&&existing.id||'place-'+Date.now(),name:name,category:category,description:description,address:address,date:schedule?draft.date:(existing&&existing.date||''),time:schedule?draft.time:(existing&&existing.time||''),duration:60,maps:ratingsLink?ratingsLink.href:'#',ratingsUrl:ratingsLink?ratingsLink.href:'',officialUrl:officialLink?officialLink.href:'',sourceUrl:sourceLink?sourceLink.href:'',image:currentImage?currentImage.currentSrc||currentImage.src:(result.dataset.placeImage||''),imageSource:result.dataset.placeImageSource||'',imageAttribution:result.dataset.placeImageAttribution||'',lat:result.dataset.placeLat||'',lon:result.dataset.placeLon||'',source:result.dataset.placeSource||'',sourceId:sourceId,phone:result.dataset.placePhone||'',openingHours:result.dataset.placeOpeningHours||'',wikidata:result.dataset.placeWikidata||'',wikipediaUrl:result.dataset.placeWikipedia||'',wikipedia:result.dataset.placeWikipedia||'',commons:result.dataset.placeCommons||'',imageResolutionVersion:(currentImage||result.dataset.placeImage)?3:0,gpsAccuracy:Number(result.dataset.gpsAccuracy||0)||undefined};
      if(existing)Object.assign(existing,placeData);else trip.savedPlaces.push(placeData);
      var saved=false,admission=persist(function(){saved=true;renderSaved();if(existing)scheduleButton.innerHTML=schedule?'<i class="fa-solid fa-calendar-check"></i> התזמון עודכן':'<i class="fa-solid fa-calendar-plus"></i> הוספה ותזמון';button.classList.add('saved');button.innerHTML='<i class="fa-solid fa-check"></i> נשמר · הצג במקומות ששמרתי';result.dataset.duplicate=existing?'true':'false';revealSavedPlace(placeData.id);if(window.showDayToast)window.showDayToast(schedule?'המקום נשמר ונוסף לתוכנית.':'המקום נשמר ב״מקומות שמורים״ בכרטיסיית מקומות — באזור ״המקומות ששמרתי״.');});
      function refreshMedia(){if(saved)backfillSavedPlaceImages();}
      if(admission)admission.then(refreshMedia);else refreshMedia();
    }
    scheduleDate.addEventListener('change',function(){draft.date=scheduleDate.value;scheduleDate.classList.remove('is-invalid');validation.textContent=''});scheduleTime.addEventListener('change',function(){draft.time=scheduleTime.value;scheduleTime.classList.remove('is-invalid');validation.textContent=''});
    button.addEventListener('click',function(){savePlace(false)});scheduleButton.addEventListener('click',function(){if(contextualTodayValid){savePlace(true);return}if(scheduleFields.hidden){scheduleFields.hidden=false;scheduleButton.innerHTML='<i class="fa-solid fa-calendar-check"></i> שמירה בתוכנית';populateScheduleTimes(scheduleTime);scheduleDate.focus();return}savePlace(true)});moreDetails.addEventListener('click',function(){secondaryActions.hidden=!secondaryActions.hidden;moreDetails.setAttribute('aria-expanded',String(!secondaryActions.hidden));moreDetails.innerHTML=secondaryActions.hidden?'<i class="fa-solid fa-ellipsis"></i> עוד פרטים':'<i class="fa-solid fa-chevron-up"></i> פחות פרטים'});moreDetails.setAttribute('aria-expanded','false');
    primaryActions.append(button,scheduleButton);if(!moreDetails.hidden)primaryActions.appendChild(moreDetails);result.append(scheduleFields,primaryActions,secondaryActions)
  })}
  panel.addEventListener('travelmate:nearby-results-reset',function(){resultSchedulingDraft=Object.create(null)});window.addEventListener('travelmate:nearby-ready',backfillSavedPlaceImages);
  panel.addEventListener('pointerdown',function(event){if(event.target.matches('[data-nearby-schedule-time]'))populateScheduleTimes(event.target)},{capture:true});panel.addEventListener('focusin',function(event){if(event.target.matches('[data-nearby-schedule-time]'))populateScheduleTimes(event.target)});panel.addEventListener('travelmate:nearby-results-rendered',function(event){enhanceResults(event.target)});enhanceResults(panel);daysContainer.addEventListener('click',function(event){var row=event.target.closest('[data-saved-place-id]');if(!row||placesWritePending)return;var place=trip.savedPlaces.find(function(item){return item.id===row.dataset.savedPlaceId});if(!place)return;if(event.target.closest('[data-edit-saved-place]')){var editor=row.querySelector('.saved-place-editor');editor.hidden=!editor.hidden;if(!editor.hidden)editor.querySelector('input').focus();return}if(event.target.closest('[data-save-saved-time]')){place.time=row.querySelector('[data-saved-place-time]').value||'10:00';persist(renderSaved);return}if(event.target.closest('[data-toggle-saved-done]')){place.done=!place.done;persist(renderSaved);return}if(event.target.closest('[data-delete-saved-place]')&&window.confirm('למחוק את המקום מהתוכנית היומית?')){trip.savedPlaces=trip.savedPlaces.filter(function(item){return item.id!==place.id});persist(renderSaved)}});document.addEventListener('travelmate:planner-rendered',function(){renderSaved();backfillSavedPlaceImages()});document.addEventListener('travelmate:saved-place-date-updated',function(event){var detail=event.detail||{},scope=placeWriteScope(tripStore,placesBaseline);if(!scope.current()||scope.userId!==placesUserId||detail.tripId!==scope.id||detail.ownerId!==scope.owner)return;var latest=tripStore.getTrip(scope.id,scope.owner);if(!scope.owns(latest))return;trip=placesCopy(latest);placesBaseline=JSON.parse(JSON.stringify(latest));renderSaved()});renderSaved();backfillSavedPlaceImages();
  function activatePlaces(view) {
    if (view !== 'places') return;
    // V12.1 owns this route and renders local saved places without geocoding.
    if (document.body.dataset.screenId === '06' && window.TravelMatePlaces40) return;
    ensureNearby();
    ensureDestination();
  }
  activatePlaces(document.body.dataset.tripView||new URLSearchParams(location.search).get('view')||'overview');window.addEventListener('travelmate:viewchange',function(event){activatePlaces(event.detail&&event.detail.view)});
}
function escapePlannerText(value){return String(value||'').replace(/[&<>"']/g,function(character){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]})}
function safePlannerUrl(value){var raw=String(value||'').trim();if(!raw||raw==='#')return '';try{var url=new URL(raw,location.href);return /^https?:$/.test(url.protocol)?url.href:''}catch(error){return ''}}
function startTripPlacePlanner(){Promise.resolve(window.travelMateTripReady).then(initTripPlacePlanner).catch(function(error){console.error('TravelMate place planner startup failed',error)})}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startTripPlacePlanner);else startTripPlacePlanner();

(function installFullScheduleEditing(){
  if(!/\/trip\//.test(location.pathname.replace(/\\/g,'/')))return;
  var scheduled=false;
  function trips(){return window.TravelMateTripStore?window.TravelMateTripStore.getTrips():[]}
  function current(){var id=new URLSearchParams(location.search).get('id');return window.TravelMateTripStore?window.TravelMateTripStore.getTrip(id):null}
  function dateChoices(trip){var result=[],start=new Date(trip.start+'T12:00:00');for(var i=0;i<Number(trip.days||0);i++){var date=new Date(start.getTime()+i*86400000);result.push({value:date.toISOString().slice(0,10),label:'יום '+(i+1)+' · '+new Intl.DateTimeFormat('he-IL',{day:'numeric',month:'long'}).format(date)})}return result}
  function minutesValue(value){var parts=String(value||'00:00').split(':').map(Number);return(parts[0]||0)*60+(parts[1]||0)}
  function enhance(){
    scheduled=false;
    var trip=current(),days=document.querySelector('[data-generated-days]');if(!trip||!days)return;
    var choices=dateChoices(trip);
    days.querySelectorAll('[data-saved-place-id]').forEach(function(row){
      var place=(trip.savedPlaces||[]).find(function(item){return item.id===row.dataset.savedPlaceId}),editor=row.querySelector('.saved-place-editor');if(!place||!editor||editor.querySelector('[data-saved-place-date]'))return;
      var label=document.createElement('label');label.className='saved-place-day-field';label.innerHTML='<span>יום בטיול</span><select data-saved-place-date aria-label="בחירת יום לפעילות">'+choices.map(function(item){return'<option value="'+item.value+'"'+(item.value===place.date?' selected':'')+'>'+item.label+'</option>'}).join('')+'</select>';
      editor.insertBefore(label,editor.firstChild);
      var changing=false,select=label.querySelector('select'),store=window.TravelMateTripStore,scope=placeWriteScope(store,trip);
      select.addEventListener('change',async function(){
        if(changing||!scope.current())return;
        var editBaseline=store.getTrip(scope.id,scope.owner);
        if(!scope.owns(editBaseline))return;
        var draft=JSON.parse(JSON.stringify(editBaseline)),record=draft.savedPlaces?.find(function(item){return item.id===place.id;});
        if(!record)return;
        var previous=record.date;
        record.date=select.value;
        changing=true;
        try{
          await admitPlaces(store,scope,draft,editBaseline,['savedPlaces'],function(latest){
            if(!label.isConnected)return;
            var updated=latest.savedPlaces.find(function(item){return item.id===place.id;});
            if(!updated)return;
            document.dispatchEvent(new CustomEvent('travelmate:saved-place-date-updated',
              {detail:{id:updated.id,date:updated.date,tripId:scope.id,ownerId:scope.owner}}));
            window.TravelMateEvents.emit(window.TravelMateEvents.names.placesUpdated,
              {tripId:scope.id,ownerId:scope.owner,source:'places-planner'});
            window.showDayToast?.('הפעילות הועברה ליום שבחרת.');
          });
        }catch(error){
          if(scope.current()&&label.isConnected){
            select.value=previous;
            window.showDayToast?.('שמירת היום לא הושלמה. אפשר לנסות שוב.');
          }
        }finally{changing=false;}
      });
    });
    var conflictRows=new Set();
    days.querySelectorAll('.generated-day').forEach(function(day){
      var rows=[].slice.call(day.querySelectorAll('.planned-activity,.saved-place')).map(function(row){
        var record=row.matches('.saved-place')?(trip.savedPlaces||[]).find(function(item){return item.id===row.dataset.savedPlaceId}):(trip.activities||[]).find(function(item){return item.id===row.dataset.activityId});
        return{row:row,start:minutesValue(row.dataset.time||(record&&record.time)),duration:Number(record&&record.duration||90)};
      }).sort(function(a,b){return a.start-b.start});
      for(var i=0;i<rows.length;i++){for(var j=i+1;j<rows.length&&rows[j].start<rows[i].start+rows[i].duration;j++){conflictRows.add(rows[i].row);conflictRows.add(rows[j].row)}}
    });
    days.querySelectorAll('.planned-activity,.saved-place').forEach(function(row){var hasConflict=conflictRows.has(row),note=row.querySelector('.schedule-conflict-note');row.classList.toggle('soft-conflict',hasConflict);if(hasConflict&&!note){note=document.createElement('span');note.className='schedule-conflict-note';note.innerHTML='<i class="fa-regular fa-clock"></i> חפיפה אפשרית';var copy=row.querySelector('.activity-copy,.saved-place-content')||row;copy.appendChild(note)}else if(!hasConflict&&note)note.remove()});
  }
  function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(enhance)}
  function start(){var days=document.querySelector('[data-generated-days]');if(!days)return;new MutationObserver(schedule).observe(days,{childList:true,subtree:true});document.addEventListener('travelmate:planner-rendered',schedule);document.addEventListener('travelmate:places-updated',schedule);schedule()}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
