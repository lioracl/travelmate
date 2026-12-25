(function () {
  'use strict';
  // This page receives no account data, password or session. Tokens stay in memory.
  var allowedParents = ['https://localhost', 'https://travelmate-qa-a.localhost'];
  var parentOrigin = '';
  var nonce = new URLSearchParams(location.hash.slice(1)).get('nonce');
  if (window.parent === window || !/^[a-f0-9]{32}$/.test(nonce || '')) return;
  function send(type, value, targetOrigin) {
    window.parent.postMessage({ channel: 'travelmate-captcha', nonce: nonce, type: type, value: value || '' }, targetOrigin || parentOrigin);
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (parentOrigin || event.source !== window.parent || !allowedParents.includes(event.origin) || !data || data.channel !== 'travelmate-captcha' || data.nonce !== nonce || data.type !== 'init') return;
    parentOrigin = event.origin;
    var script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.onerror = function () { send('error', 'script'); };
    script.onload = function () {
      try {
        window.turnstile.render('#challenge', {
          sitekey: '0x4AAAAAAEPl5T3VCWJgnHPE',
          theme: data.theme === 'dark' ? 'dark' : 'light',
          callback: function (token) { send('token', token); },
          'expired-callback': function () { send('expired'); },
          'error-callback': function (code) { send('error', String(code || 'challenge')); }
        });
      } catch (error) { send('error', 'render'); }
    };
    document.head.appendChild(script);
  });
  // The readiness notice carries no token. All subsequent messages use the verified parent.
  allowedParents.forEach(function (origin) { send('ready', '', origin); });
})();
