(function(w){
 'use strict';
 function register(id,options){var ref=w.TravelMateWave60Reference.find(function(s){return s.id===id;});w.TravelMateWave60.register(id,Object.assign({},ref,options));}
 register('50',{title:'מצב לא מקוון וסנכרון',subtitle:'מה נשמר במכשיר ומה ממתין לסנכרון',render:function(u){
  var c=u.card(u.main,'סטטוס הנתונים');u.row(c,'50-trip','הטיול הנוכחי','נתוני הדגמה בלבד — זמינות במטמון לא אומתה','suitcase',function(){u.say('לא נקרא מטמון הטיול. אין הבטחה שהמידע זמין ללא רשת.');});u.row(c,'50-last','עדכון אחרון','זמן סנכרון לא אומת','arrows-rotate',function(){u.say('לא בוצע סנכרון ולא נבדק חיבור לשרת.');});
  var stats=u.el('div','w60-grid');[['לא אומת','בתור לסנכרון'],['לא אומת','מסמכים זמינים']].forEach(function(x){var s=u.el('div','w60-stat');s.append(u.el('strong','',x[0]),u.el('small','',x[1]));stats.append(s);});u.main.append(stats);u.note(u.main,'בטיול במצב לא מקוון יוצג רק מידע שנשמר מראש בלבד. הסקירה אינה שומרת מידע.');
  c=u.card(u.main);u.row(c,'50-data','חיסכון בנתונים','ניהול חיבור ושימוש ברשת','wifi',null,true);u.row(c,'50-cache','פתיחת טיול במטמון','לפי זהות הטיול והחשבון — לא אומת','lock',null,true);u.main.append(u.button('50-refresh','רענן סטטוס',function(){u.say('מצב הסקירה נבדק: נתונים סינתטיים בלבד. זמינות רשת, מטמון ותור סנכרון לא אומתו.');},'w60-primary'));
 }});
 register('51',{title:'עוד',subtitle:'כל כלי הטיול — בהקשר הטיול הנבחר',render:function(u){
  var ref=w.TravelMateWave60Reference.find(function(s){return s.id==='51';});ref.actions.forEach(function(a){var b=u.action(a.key,a.label,'w60-shortcut');b.append(u.el('span','w60-chevron','‹'));u.main.append(b);});u.note(u.main,'קונספטים עתידיים — אינם פעילים במוצר. כלים שאינם מחוברים בהקשר זה מסומנים כלא זמינים.');
 }});
 register('52',{destinationHeader:true,context:'קיוטו · מתוך הקשר יעד סינתטי',title:'מידע יעד וסקירת העיר',subtitle:'תרבות, מקומות ומידע שימושי · דוגמה',render:function(u){
  var c=u.card(u.main,'כדאי לדעת');u.row(c,'52-info','מידע כללי','תחבורה, תרבות ומנהגים','circle-info',function(){u.say('היעד שנבחר להדגמה: קיוטו, יפן. מידע מעשי עדכני אינו זמין ללא מקור מאומת.');});u.row(c,'52-weather','מזג אוויר','תחזית לפי תאריכי הטיול — לא זמינה ללא רשת','sun',null,true);u.row(c,'52-transport','תחבורה מקומית','אפשרויות כלליות, לא הזמנה','bus',function(){u.go('42');});
  u.main.append(u.el('h2','','אזורים מוכרים'));var gallery=u.el('div','w60-gallery');['temple','tower'].forEach(function(p,i){var b=u.button('52-area-'+i,'',function(){u.say('תמונת המחשה מנכסים מקומיים; אינה מזהה אזור מאומת או המלצה עדכנית.');});b.setAttribute('aria-label','אזור להמחשה '+(i+1));b.append(u.image(p,'תמונת המחשה בלבד'));gallery.append(b);});u.main.append(gallery);u.note(u.main,'תוכן סינתטי להמחשה בלבד; לא בוצע חיפוש מידע או קריאת מיקום.');u.main.append(u.action('52-01'),u.action('52-02'));
 }});
 register('53',{title:'מסלול והגעה למקום',subtitle:'בוחרים דרך שמתאימה למסלול',render:function(u){
  var c=u.card(u.main,'איך מגיעים?');u.row(c,'53-destination','מקדש קיומיזו','קיוטו, יפן · יעד לדוגמה, מיקום לא אומת','location-dot',function(){u.say('יעד סינתטי בלבד. אין קואורדינטות, נקודת מוצא או זמן הגעה מאומתים.');});var map=u.el('div','w60-map');map.setAttribute('role','img');map.setAttribute('aria-label','מציין מקום למפה — ללא GPS או מסלול מאומת');map.append(u.el('p','','מפה להמחשה בלבד · ללא מסלול מחושב'));u.main.append(map);
  c=u.card(u.main,'אפשרויות הגעה');[['walk','הליכה','משך תלוי במקור נתונים זמין','person-walking'],['transit','תחבורה ציבורית','לפתיחת שירות מפות חיצוני','bus'],['car','מונית / רכב','לפתיחת ניווט לפי בחירה','car']].forEach(function(x){u.row(c,'53-'+x[0],x[1],x[2]+' — לא זמין בסקירה',x[3],null,true);});u.main.append(u.button('53-navigate','פתח ניווט',null,'w60-primary',true));u.note(u.main,'לא התבקש GPS ולא נפתח שירות חיצוני. יעד ושעת הגעה אינם מאומתים.');
 }});
 register('54',{destinationHeader:true,context:'קיוטו · מתוך הקשר יעד סינתטי',title:'טיולי יום ואטרקציות',subtitle:'יוצאים לגלות מחוץ למסלול',render:function(u){
  u.main.append(u.el('h2','','רעיונות לסביבה'));[['ארשיאמה','טבע ונוף בקרבת קיוטו','tower'],['נארה','תרבות ומקדשים','temple']].forEach(function(x,i){var c=u.card(u.main),b=u.row(c,'54-option-'+i,x[0],x[1]+' · דוגמה','location-dot',function(){u.say(x[0]+' — רעיון סינתטי בלבד. זמני נסיעה, זמינות ומחירים לא נבדקו.');});b.prepend(u.image(x[2],'תמונת המחשה בלבד'));});u.main.append(u.button('54-save','שמור רעיון',null,'w60-primary',true));u.note(u.main,'הצעה אינה פעילות מתוזמנת עד שיבוץ ידני. אין שמירה או הזמנה בסקירה.');u.main.append(u.action('54-01'),u.action('54-02'));
 }});
})(window);
