/* Shared pure currency metadata extracted from the existing trip-experience owner.
 * No rates, storage, account state, DOM or network. Unknown countries return null.
 * Legacy EUR fallback remains in the legacy caller, not in this lookup. */
(function(root,factory){'use strict';var api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.TravelMateCurrencyMetadata=api;})(typeof window==='undefined'?null:window,function(){'use strict';
  function clean(value) { return String(value || '').replace(/[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1FAFF}]/gu, '').trim(); }
  function lookup(country, legacySubstring) {
    var value = clean(country).toLowerCase();
    // Euro-area membership verified 2026-11-13: https://economy-finance.ec.europa.eu/euro/eu-countries-and-euro_en
    var euroCountries = ['austria','אוסטריה','belgium','בלגיה','bulgaria','בולגריה','croatia','קרואטיה','cyprus','קפריסין','estonia','אסטוניה','finland','פינלנד','france','צרפת','germany','גרמניה','greece','יוון','ireland','אירלנד','italy','איטליה','latvia','לטביה','lithuania','ליטא','luxembourg','לוקסמבורג','malta','מלטה','netherlands','the netherlands','הולנד','portugal','פורטוגל','slovakia','סלובקיה','slovenia','סלובניה','spain','ספרד'];
    if (!legacySubstring && euroCountries.indexOf(value) >= 0) return 'EUR';
    var groups = {
      ILS: ['ישראל', 'israel'],
      CZK: ['צכיה', "צ'כיה", 'הרפובליקה הצכית', 'czechia', 'czech republic'],
      JPY: ['יפן', 'japan'],
      GBP: ['בריטניה', 'אנגליה', 'סקוטלנד', 'וויילס', 'united kingdom', 'uk', 'england', 'scotland', 'wales'],
      CHF: ['שווייץ', 'שוויץ', 'switzerland'],
      PLN: ['פולין', 'poland'],
      HUF: ['הונגריה', 'hungary'],
      TRY: ['טורקיה', 'turkey', 'türkiye'],
      USD: ['ארצות הברית', 'ארה"ב', 'usa', 'united states'],
      CAD: ['קנדה', 'canada'],
      DKK: ['דנמרק', 'denmark'],
      SEK: ['שוודיה', 'sweden'],
      NOK: ['נורווגיה', 'norway'],
      RON: ['רומניה', 'romania'],
      ISK: ['איסלנד', 'iceland'],
      AUD: ['אוסטרליה', 'australia'],
      NZD: ['ניו זילנד', 'new zealand'],
      CNY: ['סין', 'china'],
      KRW: ['קוריאה הדרומית', 'דרום קוריאה', 'south korea'],
      INR: ['הודו', 'india'],
      THB: ['תאילנד', 'thailand'],
      MXN: ['מקסיקו', 'mexico'],
      BRL: ['ברזיל', 'brazil'],
      ZAR: ['דרום אפריקה', 'south africa']
    };
    var code = Object.keys(groups).find(function (currency) { return groups[currency].some(function (name) { return value === name || legacySubstring === true && value.indexOf(name) >= 0; }); });
    return code || null;
  }
return Object.freeze({lookup:function(country){return lookup(country,false);},legacyLookup:function(country){return lookup(country,true);}});
});
