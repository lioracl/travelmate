/* Screen 15 presentation. BudgetRead owns the authorized data projection. */
(function (global) {
  'use strict';
  var read = global.TravelMateBudgetRead;
  if (!read) return;
  var money = read.money, convert = read.convert, categoryIndex = read.categoryIndex;
  function element(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function icon(name) {
    var node = element('i', 'fa-solid ' + name); node.setAttribute('aria-hidden', 'true'); return node;
  }
  function disabled(text, label) {
    var node = element('button', '', text); node.type = 'button'; node.disabled = true;
    node.title = label || 'הפעולה עדיין אינה מחוברת למנוע הקיים'; return node;
  }
  function mount(host, services) {
    function snapshot() {
      try { return services && services.snapshot && services.snapshot(); }
      catch (error) { return null; }
    }
    services = services || {};
    var initial = snapshot();
    if (!initial || initial.ownerId == null || initial.tripId == null || initial.epoch == null) return null;
    var identity = [initial.ownerId, initial.tripId, initial.epoch];
    var controller = new AbortController(), disposed = false;
    var root = element('section', 'v121-budget15'); root.dataset.screenId = '15'; root.dir = 'rtl';
    root.setAttribute('aria-label', 'תקציב');
    var hero = element('header', 'b15-hero'), tools = element('div', 'b15-tools');
    var status = element('p', 'b15-status'); status.id = 'b15-status'; status.setAttribute('role','status'); status.setAttribute('aria-live','polite');
    function action(text, command, arg, cls) {
      var b = element('button',cls || '',text); b.type = 'button'; b.setAttribute('aria-describedby','b15-status');
      b.dataset.b15Action=command;
      b.addEventListener('click',function(){
        if (disposed) return;
        var latest=snapshot();
        if(!latest || [latest.ownerId,latest.tripId,latest.epoch].some(function(v,i){return v!==identity[i];})){dispose(false);return;}
        if (typeof services[command] === 'function') services[command](b,arg); else status.textContent='הפעולה אינה זמינה כעת. לא נשמר שינוי.';
      },{signal:controller.signal}); return b;
    }
    var more = action('','options'), back = element('button', '', ''); back.type = 'button';
    more.setAttribute('aria-label', 'אפשרויות תקציב'); more.append(icon('fa-ellipsis'));
    back.setAttribute('aria-label', 'חזרה'); back.append(icon('fa-arrow-right'));
    var avatar = element('span', 'b15-avatar');
    avatar.dataset.b15Avatar = '';
    avatar.hidden = true;
    avatar.setAttribute('role', 'img');
    avatar.setAttribute('aria-label', 'תמונת פרופיל');
    var avatarRequest = 0;
    function clearAvatar() {
      avatar.hidden = true;
      var previous = avatar.querySelector('img');
      if (previous) previous.removeAttribute('src');
      avatar.replaceChildren();
    }
    async function refreshAvatar() {
      var request = ++avatarRequest;
      clearAvatar();
      var cloud = global.TravelMateCloud, profileOwner = global.TravelMateUserProfile;
      if (!cloud?.getSession || !profileOwner?.fromUser || !initial.userId) return;
      var generation = cloud.currentIdentityGeneration?.();
      function current() {
        if (disposed || request !== avatarRequest || cloud.currentUserId?.() !== initial.userId ||
            cloud.currentIdentityGeneration?.() !== generation) return false;
        var latest = snapshot();
        return latest && latest.userId === initial.userId &&
          [latest.ownerId, latest.tripId, latest.epoch].every(function (value, index) { return value === identity[index]; });
      }
      if (!current()) return;
      var session;
      try { session = await cloud.getSession(); } catch (error) { return; }
      if (!current() || session?.user?.id !== initial.userId) return;
      var profile = profileOwner.fromUser(session.user);
      function showInitials() {
        if (!current()) return;
        clearAvatar();
        avatar.textContent = profile.initials;
        avatar.hidden = !profile.initials;
      }
      if (!profile.avatarUrl) { showInitials(); return; }
      var img = element('img');
      img.alt = '';
      img.hidden = true;
      img.addEventListener('load', function () {
        if (current()) { img.hidden = false; avatar.hidden = false; }
      }, {once:true, signal:controller.signal});
      img.addEventListener('error', showInitials, {once:true, signal:controller.signal});
      avatar.append(img);
      img.src = profile.avatarUrl;
    }
    var heroCopy = element('p');
    tools.append(more, back, avatar); hero.append(tools, element('h1', '', 'תקציב'), heroCopy);
    hero.querySelector('h1').tabIndex=-1;
    var main = element('div', 'b15-main'), summary = element('section', 'b15-summary');
    var remaining = element('strong'), limit = element('small'), spent = element('strong'), ring = element('span', 'b15-ring');
    remaining.dataset.b15Remaining = ''; limit.dataset.b15Limit = ''; spent.dataset.b15Spent = '';
    var rest = element('div', 'b15-remaining'), remainingLabel = element('span', '', 'נותר בתקציב');
    rest.append(remainingLabel, remaining, limit);
    var used = element('div', 'b15-spent'), secondarySpent=element('small');
    secondarySpent.dataset.b15SecondarySpent='';secondarySpent.hidden=true;
    used.append(element('span', '', 'סך הוצאות'), spent, secondarySpent);
    var top = element('div', 'b15-summary-top'); top.append(ring, used, rest);
    var progress = element('progress'); progress.max = 100; progress.setAttribute('aria-label', 'ניצול התקציב');
    var meta = element('div', 'b15-meta'), daily = element('span'), days = element('span'); meta.append(daily, days);
    summary.append(top, progress, meta);
    function metricRow(first, second) {
      var row = element('div', 'b15-meta');
      var left = element('span'), right = element('span');
      left.dataset.b15Metric = first; right.dataset.b15Metric = second;
      row.append(left, right); summary.append(row);
      return [left, right];
    }
    var [todaySpent, leading] = metricRow('today', 'leading-category');
    var [preTripSpent, allowance] = metricRow('pre-trip', 'allowance');
    var [forecast, variance] = metricRow('forecast', 'variance');
    function updateSummary(model) {
      var smart = model.smartSummary;
      var unavailable = model.fxPending ? 'ממתין לשער' : 'לא זמין';
      function amount(value) { return Number.isFinite(value) ? money(value, model.currency) : unavailable; }
      function show(node, label, value) {
        node.textContent = label ? label + ': ' + value : '';
        node.hidden = !label;
        node.parentElement.hidden = Array.from(node.parentElement.children).every(function (child) { return child.hidden; });
      }
      daily.textContent = !smart || smart.phase === 'active' || smart.phase === 'after' ?
        'יום ממוצע: ' + amount(model.dailyAverage) : '';
      days.textContent = Number.isFinite(model.daysRemaining) ? model.daysRemaining + ' ימים נותרו בטיול' : '';
      show(todaySpent, smart && 'הוצאות היום', amount(smart?.todaySpent));
      show(leading, smart && 'קטגוריה מובילה', smart?.leadingCategory ?
        smart.leadingCategory.name + ' · ' + amount(smart.leadingCategory.amount) :
        Number.isFinite(model.spent) ? 'אין עדיין' : unavailable);
      show(preTripSpent, smart && 'הוצאות לפני הטיול', amount(smart?.preTripSpent));
      show(allowance, Number.isFinite(smart?.dailyAllowance) && 'אפשר להוציא ליום', amount(smart?.dailyAllowance));
      show(forecast, smart?.phase === 'after' ? 'הוצאה סופית' :
        smart?.phase === 'active' ? 'הוצאה צפויה בסיום' : '', amount(smart?.forecast));
      var difference = smart?.variance;
      show(variance, Number.isFinite(difference) && (difference < 0 ? 'חריגה מהמסגרת' : 'יתרה מהמסגרת'), amount(Math.abs(difference)));
    }
    function heading(text) {
      var head = element('div', 'b15-heading'); head.append(element('h2', '', text), action('הצגת הכל ‹',text === 'הוצאות אחרונות' ? 'list' : 'categories')); return head;
    }
    var categories = element('div', 'b15-categories');
    var converter = element('section', 'b15-converter');
    var convertTitle=action('ממיר מטבעות','convert','', 'b15-converter-open');convertTitle.prepend(icon('fa-coins'));
    converter.append(convertTitle);
    var fields = element('div', 'b15-currency-fields');
    var from=element('select'),to=element('select'),miniAmount=element('input'),miniResult=element('output');
    from.setAttribute('aria-label','מטבע מקור');to.setAttribute('aria-label','מטבע יעד');
    miniAmount.type='number';miniAmount.min='0';miniAmount.step='any';miniAmount.inputMode='decimal';miniAmount.placeholder='0.00';miniAmount.setAttribute('aria-label','סכום להמרה');
    miniResult.setAttribute('aria-live','polite');miniResult.setAttribute('aria-label','תוצאת המרה');
    var fromField=element('label','b15-mini-field'),toField=element('label','b15-mini-field');fromField.append(from,miniAmount);toField.append(to,miniResult);
    var fromCountry=element('span','b15-currency-country'),toCountry=element('span','b15-currency-country');
    [fromCountry,toCountry].forEach(function(n){n.setAttribute('aria-hidden','true');n.hidden=true;});fromField.prepend(fromCountry);toField.prepend(toCountry);
    function currencyLabel(code){try{var part=new Intl.NumberFormat('he-IL',{style:'currency',currency:code}).formatToParts(0).find(function(p){return p.type==='currency';});return code+' · '+(part?part.value:code);}catch(_){return code;}}
    function currencyCountry(node,code,model){
      var admitted=read.context(),country='';
      if(admitted?.trip && [admitted.ownerId,admitted.tripId,admitted.epoch].every(function(v,i){return v===identity[i];}) && code===model.localCurrency)country=String(admitted.trip.country||'');
      if(!country && code==='ILS')country='ישראל';
      var api=global.TravelMateDestinationImages,flagCode=country && api?.flagCode?.(country);
      node.textContent=flagCode && api?.flag ? api.flag(country) : '';node.dataset.country=flagCode || '';node.hidden=!node.textContent;
    }
    var swap=element('button');swap.append(icon('fa-arrow-right-arrow-left'));swap.type='button';swap.setAttribute('aria-label','החלפת מטבע מקור ויעד');
    fields.append(toField,swap,fromField);
    var rateNote = element('small'); converter.append(fields, rateNote);
    const quickFx=services.quickFx;
    function miniConvert() {
      if(disposed)return;
      var m=snapshot();
      if(!m || [m.ownerId,m.tripId,m.epoch].some(function(v,i){return v!==identity[i];})){dispose(false);return;}
      currencyCountry(fromCountry,from.value,m);currencyCountry(toCountry,to.value,m);
      var rate = m.quote || m.fxEstimate;
      var raw = miniAmount.value.trim(), amount = raw === '' ? null : Number(raw);
      var invalid = miniAmount.validity.badInput || (amount !== null && (!Number.isFinite(amount) || amount < 0));
      if (invalid) miniAmount.setAttribute('aria-invalid', 'true');
      else miniAmount.removeAttribute('aria-invalid');
      if(quickFx)quickFx.input=!invalid && amount!==null && from.value && to.value &&
        m.mode!=='verifying' && m.mode!=='unavailable' ? {amount:raw,from:from.value,to:to.value} : null;
      var result = !invalid && amount !== null ? convert(amount, from.value, to.value, rate) : null;
      miniResult.textContent = invalid ? 'סכום לא תקין' : raw === '' ? '—' :
        result == null ? 'ממתין לשער' : money(result, to.value);
      var estimate = m.fxQuoteStatus === 'stale' ? 'אומדן משער ישן מ־7 ימים · ' : 'אומדן משער שמור · ';
      var same = from.value && from.value === to.value;
      rateNote.dir = same ? 'ltr' : 'rtl';
      rateNote.textContent = same ? '1 '+from.value+' = 1 '+to.value : rate ? (m.quote ? '' : estimate) + rate.source + ' · ' + rate.date :
        'ממתין לשער מאומת · פתיחת הממיר';
    }
    [from,to].forEach(function(n){n.addEventListener('change',miniConvert,{signal:controller.signal});});
    miniAmount.addEventListener('input',miniConvert,{signal:controller.signal});
    swap.addEventListener('click',function(){var previous=from.value;from.value=to.value;to.value=previous;miniConvert();},{signal:controller.signal});
    var expenses = element('div', 'b15-expenses');
    var add = action('הוסף הוצאה מהירה','add'); add.dataset.b15Add = ''; add.className = 'b15-add'; add.prepend(icon('fa-circle-plus'));
    main.append(summary, heading('פירוט לפי קטגוריות'), categories, converter, heading('הוצאות אחרונות'), expenses, add);
    root.append(hero, main, status); host.append(root);
    function dispose(restore) {
      if (disposed) return;
      disposed = true; controller.abort(); clearAvatar(); root.remove();
      if (restore !== false && services.trigger && services.trigger.isConnected) services.trigger.focus();
    }
    function update() {
      if (disposed) return false;
      var model = snapshot();
      if (!model || [model.ownerId, model.tripId, model.epoch].some(function (value, index) { return value !== identity[index]; })) { dispose(false); return false; }
      var previousMode = root.dataset.budgetMode;
      root.dataset.budgetMode = model.mode;
      var awaitingAuthority = model.mode === 'verifying' || model.mode === 'unavailable';
      var restoreFocus = awaitingAuthority && (main.contains(document.activeElement) || document.activeElement === more);
      main.hidden = more.disabled = awaitingAuthority;
      if (awaitingAuthority) {
        if(quickFx)quickFx.input=null;
        miniAmount.value='';miniResult.textContent='';rateNote.textContent='';
        [remaining, limit, spent, secondarySpent, ring, daily, days, todaySpent, leading, preTripSpent,
          allowance, forecast, variance, categories, expenses].forEach(function(node){node.replaceChildren();});
        progress.value = 0;
        ring.style.removeProperty('--b15-ratio');
        ring.removeAttribute('aria-label');
        heroCopy.textContent = '';
        if (restoreFocus) hero.querySelector('h1').focus();
        status.textContent = model.mode === 'verifying' ? 'ממתינים לאימות התקציב המעודכן.' : 'נתוני התקציב אינם זמינים כעת.';
        return true;
      }
      if (previousMode === 'verifying' || previousMode === 'unavailable') status.textContent = '';
      var pending = model.fxPending === true, unlimited = model.mode === 'unlimited';
      heroCopy.textContent = unlimited ? 'עקבו אחר ההוצאות שלכם' : 'עקבו אחר ההוצאות שלכם ועמדו בתקציב';
      remainingLabel.hidden = unlimited;
      remaining.textContent = unlimited ? 'ללא הגבלה' : model.mode === 'unset' ? 'לא הוגדר' : pending ? 'ממתין לשער' : money(model.remaining, model.currency);
      limit.hidden = unlimited;
      limit.textContent = unlimited ? '' : model.mode === 'unset' ? 'לא הוגדרה מסגרת' :
        Number.isFinite(model.limit) ? 'מתוך ' + money(model.limit, model.currency) : 'מסגרת התקציב אינה זמינה';
      spent.textContent = pending ? 'ממתין לשער' : money(model.spent, model.currency);
      secondarySpent.hidden=!Number.isFinite(model.secondarySpent);
      secondarySpent.textContent=secondarySpent.hidden?'':'המרה: '+money(model.secondarySpent,model.secondaryCurrency);
      var hasRatio = !pending && (model.mode === 'amount' || model.mode === 'zero') && Number.isFinite(model.percent);
      var percent = hasRatio ? Math.max(0, Math.min(100, model.percent)) : 0;
      progress.hidden = !hasRatio; progress.value = percent;
      ring.hidden = unlimited;
      ring.textContent = hasRatio ? Math.round(model.percent) + '%' : '—';
      ring.style.setProperty('--b15-ratio', percent + '%');
      ring.setAttribute('aria-label', hasRatio ? 'ניצול התקציב ' + Math.round(model.percent) + '%' : 'אחוז ניצול אינו זמין');
      updateSummary(model);
      var codes=Array.from(new Set([model.currency,model.localCurrency,model.secondaryCurrency,'EUR','ILS','USD'].filter(Boolean)));
      const prior=quickFx?.input;
      const restore=prior && codes.includes(prior.from) && codes.includes(prior.to);
      if(prior && !restore)miniAmount.value='';
      [from,to].forEach(function(select,index){
        var before=select.value,signature=codes.join(':');
        if(select.dataset.codes===signature)return;
        select.replaceChildren();var empty=element('option','','בחירה');empty.value='';select.append(empty);
        codes.forEach(function(code){var opt=element('option','',currencyLabel(code));opt.value=code;select.append(opt);});
        select.value=restore ? (index===0?prior.from:prior.to) : codes.includes(before)?before:index===0?model.currency || '':model.localCurrency || '';
        select.dataset.codes=signature;
      });
      if(restore && !miniAmount.value)miniAmount.value=prior.amount;
      miniConvert();
      categories.replaceChildren();
      (model.categories || []).forEach(function (category, index) {
        var card = element('article', 'b15-category'); card.dataset.tone = String(index % 5);
        var allowedIcons = ['fa-bed','fa-utensils','fa-bus','fa-star','fa-bag-shopping'];
        card.append(icon(allowedIcons.includes(category.icon) ? category.icon : 'fa-wallet'), element('span', '', category.name), element('strong', '', pending ? 'ממתין לשער' : money(category.amount, model.currency)));
        var ratio = !pending && Number.isFinite(category.percent) ? category.percent : null;
        card.append(element('small', '', ratio == null ? '—' : Math.round(ratio) + '%'));
        var bar = element('progress'); bar.max = 100; bar.value = ratio == null ? 0 : Math.max(0, Math.min(100, ratio)); bar.hidden = ratio == null; bar.setAttribute('aria-label', category.name); card.append(bar); categories.append(card);
      });
      if (!categories.childElementCount) categories.append(element('p', 'b15-empty', 'אין קטגוריות להצגה'));
      var focusedExpense=document.activeElement && document.activeElement.dataset.b15ExpenseId;
      expenses.replaceChildren();
      (model.expenses || []).slice(0, 4).forEach(function (expense) {
        var row = action('', 'detail', expense.id, 'b15-expense'), copy = element('span', 'b15-expense-copy'); row.dataset.b15ExpenseId = String(expense.id == null ? '' : expense.id);
        copy.append(element('strong', '', expense.note || expense.category || 'הוצאה'), element('small', '', [expense.date, expense.category].filter(Boolean).join(' · ')));
        var idx = categoryIndex(expense.category); row.dataset.tone = String(idx);
        row.append(icon(model.categories[idx]?.icon || 'fa-receipt'), copy, element('bdi', '', money(expense.amount, expense.currency)), icon('fa-chevron-left')); expenses.append(row);
      });
      if (!expenses.childElementCount) expenses.append(element('p', 'b15-empty', model.expensesReady === false ? 'נתוני ההוצאות אינם זמינים כעת' : 'עדיין לא נשמרו הוצאות'));
      if(focusedExpense!=null){var replacement=Array.from(expenses.querySelectorAll('[data-b15-expense-id]')).find(function(n){return n.dataset.b15ExpenseId===focusedExpense;});(replacement || hero.querySelector('h1')).focus();}
      return true;
    }
    function close() { if (typeof services.close === 'function') services.close(); else dispose(); }
    back.addEventListener('click', close, {signal:controller.signal});
    root.addEventListener('keydown', function (event) { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }, {signal:controller.signal});
    window.addEventListener('travelmate:account-context-changed', function () { dispose(false); }, {signal:controller.signal});
    window.addEventListener('pagehide', function () { dispose(false); }, {signal:controller.signal});
    window.addEventListener('travelmate:profile-change', refreshAvatar, {signal:controller.signal});
    window.addEventListener('travelmate:user-profile-ready', refreshAvatar, {signal:controller.signal});
    update(); back.focus(); refreshAvatar();
    return Object.freeze({update:update, dispose:dispose, root:root});
  }
  global.TravelMateBudget15 = Object.freeze({mount:mount, money:read.money, context:read.context, same:read.same, model:read.model, convert:read.convert});
})(window);
