(function(w){
 'use strict';
 function register(id,options){var ref=w.TravelMateWave60Reference.find(function(s){return s.id===id;});w.TravelMateWave60.register(id,Object.assign({},ref,options));}
 register('40',{outside:true,render:function(u){
  var c=u.card(u.main,'פרטיות ואבטחה');
  [['verify','אימות חשבון','מצב החשבון הנוכחי בלבד','lock'],['devices','מכשירים מחוברים','לפי Cloud/Auth ובכפוף להרשאה','user'],['data','נתונים במכשיר','ניקוי נפרד מיציאה מחשבון','file-lines'],['learning','הגדרות למידה','שליטה בהסכמה ובהיסטוריה','star']].forEach(function(x){u.row(c,'40-'+x[0],x[1],x[2],x[3],null,true);});
  u.note(u.main,'ניקוי מידע מכשיר הוא פעולה רגישה ונפרדת מ־Logout. אין להפעילו מתוך סקירה זו.','warning');
 }});
 register('41',{subtitle:'הזמנה לדוגמה בטוקיו · דרכי הגעה למלון דורשות את מיקומו',render:function(u){
  var c=u.card(u.main,'מקומות לינה');u.actionRow(c,'41-01','מקום לינה לדוגמה','ללא מספר הזמנה או פרטים פרטיים','house');
  u.row(c,'41-dates','צ׳ק־אין / צ׳ק־אאוט','18–24 באפריל 2027 · דוגמה בלבד','calendar-days',function(){u.say('צ׳ק־אין: 18.4.2027; צ׳ק־אאוט: 24.4.2027. תאריכי הדגמה בלבד, ללא שינוי הזמנה.');});
  u.actionRow(c,'41-02','נווט למקום','אין קואורדינטות מאומתות למלון הסינתטי','location-dot');
  u.main.append(u.button('41-add','✚ הוסף מקום לינה',null,'w60-primary',true));
 }});
 register('42',{render:function(u){
  u.tabs(u.main,['טיסות','רכבות','תחבורה מקומית'],'transport');var type=['טיסה','רכבת','תחבורה מקומית'][u.view.transport||0],c=u.card(u.main,'מקטעי הדרך');
  u.row(c,'42-segment','מקטע '+type+' לדוגמה','תאריך ושעה בהתאם לנתונים','plane',function(){u.say('מקטע '+type+' סינתטי בלבד. אין הזמנה או סטטוס ספק מאומת.');});
  u.actionRow(c,'42-02','פרטי הזמנה','לא מוצג מספר הזמנה אמיתי','file-lines');u.row(c,'42-provider','קישור לספק','רק כתובת מאומתת','share-nodes',null,true);
  u.main.append(u.button('42-add','✚ הוסף מקטע נסיעה',null,'w60-primary',true));u.note(u.main,'סטטוס עיכוב או זמן אמת יוצג רק אם ספק אמין תומך בכך.');
 }});
 register('43',{style:'compact',title:'שיתוף ומשתתפים',render:function(u){
  u.hero(u.main,'נוסעים ביחד','טיול יפן · דוגמה','temple');var stats=u.el('div','w60-grid');[['3','משתתפים'],['1','ממתינים']].forEach(function(x){var s=u.el('div','w60-stat');s.append(u.el('strong','',x[0]),u.el('small','',x[1]));stats.append(s);});u.main.append(stats);
  var c=u.card(u.main,'מי משתתף?');[['בעל הטיול','הרשאת ניהול מלאה','user'],['נועה','יכולה להציע פעילויות','users'],['איתי','יכול לצפות בתוכנית','user']].forEach(function(x,i){u.row(c,'43-person-'+i,x[0],x[1]+' · דוגמה',x[2],null,true);});
  u.note(u.main,'הזמנה חדשה ממתינה לאישור הנמען — דוגמה בלבד');u.main.append(u.action('43-01','♟ הזמן משתתף','w60-primary'));
 }});
 register('44',{title:'לוח השנה של הטיול',subtitle:'טוקיו · תכנון הימים והפעילויות',render:function(u){
  var month=u.view.month==null?3:u.view.month,year=2027,selected=u.view.day||18,c=u.card(u.main,new Intl.DateTimeFormat('he-IL',{month:'long',year:'numeric'}).format(new Date(year,month,1)));
  var controls=u.el('div','w60-tabs');controls.append(u.button('44-prev','חודש קודם',function(){u.view.month=month-1;u.view.day=1;u.render();}),u.button('44-next','חודש הבא',function(){u.view.month=month+1;u.view.day=1;u.render();}));c.append(controls);
  var grid=u.el('div','w60-calendar');grid.setAttribute('aria-label','בחירת יום ביומן ההדגמה');['א','ב','ג','ד','ה','ו','ש'].forEach(function(x){grid.append(u.el('span','',x));});
  for(var gap=0;gap<new Date(year,month,1).getDay();gap++)grid.append(u.el('span'));
  for(var day=1;day<=new Date(year,month+1,0).getDate();day++)(function(n){var b=u.button('44-day-'+n,String(n),function(){u.view.day=n;u.render();});b.setAttribute('aria-pressed',String(n===selected));grid.append(b);})(day);c.append(grid);
  var list=u.card(u.main,'יום '+selected+' · דוגמה');if(month===3&&selected===18){u.actionRow(list,'44-01','שוק מקומי','10:00–11:30','location-dot');u.row(list,'44-museum','מוזיאון','15:00–16:30','calendar-days',null,true);}else u.note(list,'אין פעילויות לדוגמה ביום שנבחר.');
  u.main.append(u.action('44-02','✚ הוסף פעילות','w60-primary'));u.note(u.main,'זהו יומן פנימי לעריכת התוכנית; ייצוא ליומן חיצוני נפרד. עריכה ושמירה אינן זמינות בסקירה.');
 }});
})(window);
