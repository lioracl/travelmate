(function(w){
 'use strict';
 function register(id,options){var ref=w.TravelMateWave60Reference.find(function(s){return s.id===id;});w.TravelMateWave60.register(id,Object.assign({},ref,options));}
 register('45',{style:'compact',title:'ייצוא ליומן',handlers:{'45-02':function(u){
  if(typeof w.TravelMateCalendarExport?.buildIcs!=='function'){u.main.querySelector('[data-w60-ics]')?.remove();u.unavailable('בעל ייצוא ICS לא נטען');return;}
  // Reuse the canonical pure formatter with a literal synthetic record. Never
  // pass a trip/account record or call the network-capable export UI opener.
  var ics;try{ics=w.TravelMateCalendarExport.buildIcs([{uid:'wave60-synthetic-market@travelmate.invalid',title:'שוק מקומי — דוגמה',start:'20270418T100000',end:'20270418T113000',location:'טוקיו — דוגמה'}],'2026-11-09T00:00:00Z');if(typeof ics!=='string')throw new TypeError('Invalid local ICS');}catch(_){u.main.querySelector('[data-w60-ics]')?.remove();u.unavailable('תצוגת ICS לא נוצרה');return;}
  var existing=u.main.querySelector('[data-w60-ics]');if(existing)existing.remove();var pre=u.el('pre','',ics);pre.dataset.w60Ics='';pre.setAttribute('aria-label','תצוגת תוכן ICS סינתטי');u.main.append(pre);u.say('תצוגת ICS סינתטית בלבד, בשעה מקומית ללא אזור זמן. לא נשלח ולא הורד קובץ.');
 }},render:function(u){u.hero(u.main,'שתף את היום ביומן','ייצוא מידע מאושר בלבד','temple');
  var c=u.card(u.main,'מה ייצא?');u.row(c,'45-market','אטרקציה: שוק מקומי','18.4.2027 · 10:00–11:30','calendar-days',function(){u.say('נכללים רק כותרת, זמן ומיקום סינתטיים. אין הערות פרטיות או מסמכים.');});u.row(c,'45-flexible','ארוחת צהריים','18.4.2027 · שעה רכה · לא תיוצא','clock',function(){u.say('פעילות ללא שעה קבועה אינה נכללת בייצוא.');});
  var exportCard=u.card(u.main,'בחר דרך ייצוא'),buttons=u.el('div','w60-grid');buttons.append(u.action('45-01','Google Calendar','w60-primary'),u.action('45-02','קובץ ICS','w60-button'));exportCard.append(buttons);u.note(u.main,'Google אינו זמין בסקירה ללא רשת. ICS מוצג מקומית בלבד; יש לאמת זמן ואזור זמן לפני ייבוא.');
 }});
 register('46',{style:'compact',title:'זיכרונות ואלבום',render:function(u){
  u.hero(u.main,'הרגעים מהטיול','זיכרונות ותמונות לדוגמה','japan');var h=u.el('h2','','האלבום שלי');u.main.append(h);var gallery=u.el('div','w60-gallery');['temple','japan','tower'].forEach(function(p,i){var b=u.button('46-photo-'+i,'',function(){u.say('תמונה '+(i+1)+' מתוך נכסי ההדגמה המקומיים. אין גישה לגלריית המכשיר.');});b.setAttribute('aria-label','תמונת דוגמה '+(i+1));b.append(u.image(p,'תמונת דוגמה מהטיול'));gallery.append(b);});u.main.append(gallery);
  var c=u.card(u.main);u.row(c,'46-temple','ביקור במקדש','18.4 · הערה סינתטית','pen',function(){u.say('זיכרון לדוגמה: ביקור במקדש. עריכה ושמירה אינן זמינות בסקירה.');});u.row(c,'46-evening','ערב בעיר','תמונה מנכסי ההדגמה','image',function(){u.say('תמונת הדגמה מקומית; לא נקראה גלריה או תמונה פרטית.');});u.main.append(u.action('46-03','✚ הוסף זיכרון','w60-primary'));u.note(u.main,'זיכרונות אינם מועברים ל־MATE ללא הרשאה רלוונטית.');
 }});
 register('47',{style:'compact',title:'סיכום הטיול',render:function(u){
  u.hero(u.main,'הטיול במספרים','סיכום לפי מה שסימנת שהושלם · דוגמה','japan');var stats=u.el('div','w60-grid');[['6','ימים'],['8','פעילויות בוצעו'],['12','הוצאות מדווחות']].forEach(function(x){var s=u.el('div','w60-stat');s.append(u.el('strong','',x[0]),u.el('small','',x[1]));stats.append(s);});u.main.append(stats);
  var c=u.card(u.main,'מה עשיתי בפועל?');u.row(c,'47-completed','פעילויות שהושלמו','8 מתוך 15 מתוכננות · נתוני דוגמה','circle-check',function(){u.say('המספרים סינתטיים בלבד. לא הוסקה השלמת פעילות או הליכה מנתוני מיקום.');});var progress=u.el('progress');progress.max=15;progress.value=8;progress.setAttribute('aria-label','8 מתוך 15 פעילויות לדוגמה');c.append(progress);u.row(c,'47-budget','תקציב והוצאות','₪2,450 · סכומים בני המרה בלבד · דוגמה','money-bill',null,true);u.main.append(u.action('47-01','הצג Replay','w60-primary'));u.note(u.main,'מסלול מתוכנן אינו הוכחת ביקור. חוסרים מסומנים בנפרד.');
 }});
 register('48',{style:'compact',title:'Replay — המסלול שלי',render:function(u){
  u.main.append(u.el('h2','','Replay — מסלול הטיול'));var map=u.el('div','w60-map');map.setAttribute('role','group');map.setAttribute('aria-label','מפה להמחשה בלבד; לא מסלול GPS');['מקדש קיומיזו','שוק נישיקי','מוזיאון'].forEach(function(name,i){var b=u.button('48-point-'+i,String(i+1),function(){u.say(name+' — '+(i<2?'סימון הושלם לדוגמה':'תכנון שלא אומת')+'. ללא נתוני GPS.');});b.style.left=(28+i*15)+'%';b.style.top=(28+i*17)+'%';b.setAttribute('aria-label',name);map.append(b);});map.append(u.el('p','','מפה להמחשה · לא מסלול GPS · קונספט בלבד'));u.main.append(map);
  var c=u.card(u.main,'מה באמת בוצע?');[['מקדש קיומיזו','יום 1 · סימון הושלם'],['שוק נישיקי','יום 2 · סימון הושלם'],['מוזיאון','תכנון — לא אומת']].forEach(function(x,i){u.row(c,'48-event-'+i,x[0],x[1]+' · דוגמה',i<2?'circle-check':'clock',function(){u.say(x[1]+' — נתון דוגמה בלבד.');});});u.note(u.main,'אין נתוני GPS רציפים במסך זה, ולכן אין להציג מסלול הליכה אמיתי.');
 }});
 register('49',{title:'מרכז התראות ועדכונים',subtitle:'כל העדכונים וההמלצות במקום אחד',render:function(u){
  var c=u.card(u.main,'חשוב לדעת');u.actionRow(c,'49-01','פעילות מתקרבת','כניסה למוזיאון בעוד 45 דקות · דוגמה','bell');u.row(c,'49-changed','שינוי ביום הטיול','התוכנית עודכנה לפני שעה · דוגמה','calendar-days',function(){u.say('זו הודעת הדגמה; לא נקראו ולא שונו התראות החשבון.');});u.row(c,'49-sync','מצב סנכרון','לא אומת בסקירה המקומית','circle-info',function(){u.go('50');});u.note(u.main,'התראות קבועות תלויות בהרשאות המכשיר; לא התבקשה הרשאה.');var settings=u.card(u.main,'העדפות התראות');u.actionRow(settings,'49-02','תזכורות לפעילויות','מופעלות רק לפי בחירתך','gear');
 }});
})(window);
