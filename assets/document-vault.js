(function () {
  'use strict';

  var MAX_FILE_SIZE = 25 * 1024 * 1024;
  var PBKDF2_ITERATIONS = 310000;
  var PDF_JS_VERSION = '5.7.284';
  var PDF_LIBRARY_SHA256 = 'b0fc97331dc1fc03c4a381ebdd88f751a4d12de4ec97fa1faf18bb37721a4b5b';
  var PDF_WORKER_SHA256 = '52fadd5b81b6abd1eb665bab0c3749a8ad6a293fcb6ee9d9e0309f29d4f82619';
  var initialized = false;

  function vaultAssetUrl(relativePath) {
    var script = Array.from(document.scripts).find(function (item) { return /\/document-vault\.js(?:\?|$)/.test(item.src || ''); });
    var scriptUrl = new URL(script ? script.src : 'assets/document-vault.js', document.baseURI);
    var assetUrl = new URL(relativePath, scriptUrl);
    var version = scriptUrl.searchParams.get('v');
    if (version) assetUrl.searchParams.set('v', version);
    if (assetUrl.origin !== location.origin) throw new Error('PDF_ASSET_ORIGIN');
    return assetUrl.href;
  }

  async function verifiedPdfAsset(path, expected, signal) {
    var url = vaultAssetUrl(path);
    var response = await fetch(url, { mode: 'same-origin', redirect: 'error', credentials: 'omit', signal: signal });
    if (!response.ok || response.redirected || response.url !== url) throw new Error('PDF_ASSET_UNAVAILABLE');
    var bytes = await response.arrayBuffer();
    var digest = await crypto.subtle.digest('SHA-256', bytes);
    var hash = Array.from(new Uint8Array(digest), function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
    if (hash !== expected) throw new Error('PDF_ASSET_INTEGRITY');
    signal.throwIfAborted();
    return bytes;
  }

  async function loadPdfJs(signal) {
    var assets = await Promise.all([
      verifiedPdfAsset('vendor/pdfjs/pdf.min.js', PDF_LIBRARY_SHA256, signal),
      verifiedPdfAsset('vendor/pdfjs/pdf.worker.min.js', PDF_WORKER_SHA256, signal)
    ]);
    var url = URL.createObjectURL(new Blob([assets[0]], { type: 'text/javascript' }));
    try {
      var library = await import(url);
      signal.throwIfAborted();
      if (library.version !== PDF_JS_VERSION) throw new Error('PDF_VERSION_MISMATCH');
      return { library: library, workerBytes: assets[1] };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function waitForPdfWorker(worker, signal) {
    return new Promise(function (resolve, reject) {
      var listeners = new AbortController();
      var timer = setTimeout(function () { fail(new Error('PDF_WORKER_TIMEOUT')); }, 5000);
      function clear() {
        clearTimeout(timer);
        listeners.abort();
        signal.removeEventListener('abort', abort);
      }
      function fail(error) { clear(); reject(error); }
      function abort() { fail(signal.reason); }
      signal.addEventListener('abort', abort, { once: true });
      worker.addEventListener('message', function (event) {
        var message = event.data;
        if (message?.sourceName !== 'worker' || message.targetName !== 'main' || message.action !== 'ready') return;
        clear();
        resolve();
      }, { signal: listeners.signal });
      worker.addEventListener('error', function () { fail(new Error('PDF_WORKER_UNAVAILABLE')); }, { signal: listeners.signal });
      if (signal.aborted) abort();
    });
  }

  var DOCUMENT_GROUPS = ['flights', 'lodging', 'tickets', 'insurance', 'personal', 'mate'];

  function groupForCategory(value) {
    var category = String(value || '').trim();
    if (/טיסה|טיסות|flight|boarding/i.test(category)) return 'flights';
    if (/לינה|מלון|hotel|lodg/i.test(category)) return 'lodging';
    if (/ביטוח|insurance/i.test(category)) return 'insurance';
    if (/תחבורה|כרטיס|רכבת|אוטובוס|ticket|transport|train|bus/i.test(category)) return 'tickets';
    if (/mate|navo/i.test(category)) return 'mate';
    return 'personal';
  }

  function storedCategoryForGroup(group) {
    return ({ flights: 'טיסות', lodging: 'לינה', tickets: 'כרטיסים ותחבורה', insurance: 'ביטוח', personal: 'אישי' })[group] || 'אישי';
  }

  function createVaultMarkup() {
    return '<section class="vault-intro" aria-labelledby="vault-title"><div class="vault-head"><div><span class="vault-badge"><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> ענן פרטי ומוצפן</span><h2 id="vault-title">כספת המסמכים של הטיול</h2><p>תוכן הקבצים מוצפן במכשיר לפני ההעלאה ונפתח רק לאחר הזנת סיסמת הכספת. שם הקובץ, הקטגוריה וההערה נשמרים כפרטי רשימה בחשבון המוגן — לכן אין להזין בהם מידע רגיש.</p></div></div></section>' +
      '<section class="vault-access" aria-labelledby="vault-access-title"><h3 id="vault-access-title">גישה מאובטחת</h3><div class="vault-auth" data-vault-auth><div class="vault-auth-copy"><i class="fa-solid fa-user-lock"></i><div><strong>התחברות לכספת</strong><span>החשבון מגן על המסמכים ומאפשר גישה גם מהטלפון.</span></div></div><form data-vault-auth-form><input name="email" type="email" autocomplete="email" aria-label="כתובת דוא״ל" placeholder="כתובת דוא״ל" required><input name="password" type="password" autocomplete="current-password" minlength="8" aria-label="סיסמת חשבון" placeholder="סיסמת חשבון · לפחות 8 תווים" required><button type="submit" data-auth-signin>כניסה</button><button type="button" class="secondary" data-auth-signup>יצירת חשבון</button><button type="button" class="secondary" data-auth-resend>לא קיבלתי מייל · שלח שוב</button></form></div>' +
      '<div class="vault-session" data-vault-session hidden><div><i class="fa-solid fa-circle-check"></i><span>מחובר/ת בתור <strong data-vault-email></strong></span></div><button type="button" data-vault-signout>יציאה</button></div>' +
      '<div class="vault-unlock" data-vault-unlock hidden><label><span>סיסמת הצפנת הכספת</span><span class="vault-passphrase-control"><input data-vault-passphrase type="password" autocomplete="off" minlength="10" placeholder="אותה סיסמה שבה הצפנת את הקבצים"><button type="button" data-vault-toggle-passphrase aria-label="הצגת סיסמת הכספת"><i class="fa-solid fa-eye"></i></button></span></label><small><i class="fa-solid fa-triangle-exclamation"></i> לפתיחת מסמך יש להזין את אותה סיסמת כספת ששימשה בהעלאה. היא נפרדת מסיסמת החשבון ואינה נשמרת.</small></div><p class="vault-status" data-vault-status aria-live="polite"></p></section>' +
      '<section class="vault-upload-section" data-vault-upload-section aria-labelledby="vault-upload-title" hidden><header><div><small>העלאה מוצפנת</small><h3 id="vault-upload-title">הוספת מסמך</h3></div><i class="fa-solid fa-cloud-arrow-up" aria-hidden="true"></i></header><form class="vault-upload" data-vault-form hidden><select name="category" aria-label="קטגוריה"><option>טיסות</option><option>לינה</option><option>כרטיסים ותחבורה</option><option>ביטוח</option><option>אישי</option></select><input name="note" type="text" maxlength="180" aria-label="הערה למסמך" placeholder="הערה אופציונלית — ללא מספרי דרכון"><button class="vault-upload-button" type="submit"><i class="fa-solid fa-lock" aria-hidden="true"></i> הצפנה ושמירה</button><label class="vault-drop" data-vault-drop role="button" tabindex="0" aria-describedby="vault-drop-help"><input name="files" type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt"><span><i class="fa-solid fa-file-shield" aria-hidden="true"></i><strong>גרור קבצים לכאן או לחץ לבחירה</strong><small id="vault-drop-help">PDF, תמונות וקובצי Office · עד 25MB לקובץ</small></span></label></form></section>';
  }

  async function init() {
    // Screen 06 has its own admitted vault UI. Keep the synchronous picker/search
    // facades exported below, but never mount or authenticate a second legacy UI.
    if (initialized || (document.body?.dataset.screenId === '06' && window.TravelMateVault40)) return;
    var section = document.getElementById('documents');
    var tripId = new URLSearchParams(location.search).get('id') || document.body.dataset.tripId;
    var config = window.TRAVELMATE_SUPABASE;
    if (!section || !tripId || section.querySelector('[data-document-vault]')) return;
    initialized = true;

    var vault = document.createElement('div');
    vault.className = 'document-vault';
    vault.dataset.documentVault = '';
    vault.innerHTML = createVaultMarkup();
    var categoryNavigation = section.querySelector('[data-documents-category-nav]');
    var library = section.querySelector('[data-documents-library]');
    (library || categoryNavigation || section.querySelector('.section-head')).insertAdjacentElement('beforebegin', vault);

    var vaultLibrary = document.createElement('section');
    vaultLibrary.className = 'vault-library';
    vaultLibrary.setAttribute('aria-labelledby', 'vault-library-title');
    vaultLibrary.innerHTML = '<h3 id="vault-library-title">המסמכים שלי</h3><div class="vault-summary" data-vault-summary hidden><strong data-vault-count>0 מסמכים</strong><div><small data-vault-size>0 MB</small><div class="vault-storage"><i data-vault-storage style="width:0%"></i></div></div></div>';
    vault.insertAdjacentElement('afterend', vaultLibrary);
    if (categoryNavigation) vaultLibrary.appendChild(categoryNavigation);
    var existingCategoryList = section.querySelector('[data-document-category-list]');
    var fallbackFiles = null;
    if (existingCategoryList) vaultLibrary.appendChild(existingCategoryList);
    else {
      fallbackFiles = document.createElement('div');
      fallbackFiles.className = 'doc-category-files';
      vaultLibrary.appendChild(fallbackFiles);
    }
    var existingArchive = section.querySelector('[data-ai-notes-archive]');
    if (existingArchive) vaultLibrary.insertAdjacentElement('afterend', existingArchive);

    var status = vault.querySelector('[data-vault-status]');
    function setStatus(message, error) {
      status.textContent = message || '';
      status.classList.toggle('error', Boolean(error));
    }

    var authPanel = vault.querySelector('[data-vault-auth]');
    var authForm = vault.querySelector('[data-vault-auth-form]');
    var sessionPanel = vault.querySelector('[data-vault-session]');
    var unlockPanel = vault.querySelector('[data-vault-unlock]');
    var uploadSection = vault.querySelector('[data-vault-upload-section]');
    var passphraseInput = vault.querySelector('[data-vault-passphrase]');
    var form = vault.querySelector('[data-vault-form]');
    var input = form.elements.files;
    var drop = vault.querySelector('[data-vault-drop]');
    var uploadButton = form.querySelector('.vault-upload-button');
    var summary = section.querySelector('[data-vault-summary]');
    var vaultPickButtons = [].slice.call(section.querySelectorAll('[data-vault-pick]'));
    var categoryList = section.querySelector('[data-document-category-list]');
    var currentUser = null;
    var documentSessionEpoch = 0;
    var documentReadSequence = 0;
    var hasDocumentSession = false;
    var uploadInProgress = false;
    var pendingChoice = null, selectedAuthority = null, openingChoice = false;
    var categoryTargets = {};
    var activeDocumentFilter = 'all';

    section.querySelectorAll('[data-document-category-list] > .doc-row').forEach(function (categoryRow) {
      var title = categoryRow.querySelector('strong');
      var categoryButton = categoryRow.querySelector(':scope > button');
      if (!title || !categoryButton) return;
      var group = categoryRow.dataset.documentGroup || groupForCategory(title.textContent.trim());
      var categoryName = storedCategoryForGroup(group);
      var filesContainer = document.createElement('div');
      filesContainer.className = 'doc-category-files';
      filesContainer.dataset.categoryFiles = group;
      categoryRow.dataset.documentGroup = group;
      categoryRow.dataset.documentCategory = categoryName;
      categoryRow.appendChild(filesContainer);
      categoryTargets[group] = { row: categoryRow, button: categoryButton, files: filesContainer };
    });

    function mateArchive() { return section.querySelector('[data-ai-notes-archive]'); }

    function updateDocumentFilterCounts() {
      var totals = { flights: 0, lodging: 0, tickets: 0, insurance: 0, personal: 0, mate: 0 };
      Object.keys(categoryTargets).forEach(function (group) {
        totals[group] = categoryTargets[group].files.children.length;
      });
      var archive = mateArchive();
      if (archive) totals.mate = archive.querySelectorAll('[data-ai-note-id]').length;
      var all = totals.flights + totals.lodging + totals.tickets + totals.insurance + totals.personal + totals.mate;
      section.querySelectorAll('[data-document-filter-count]').forEach(function (node) {
        var group = node.dataset.documentFilterCount;
        node.textContent = group === 'all' ? String(all) : String(totals[group] || 0);
      });
    }

    function applyDocumentFilter() {
      var archive = mateArchive();
      section.querySelectorAll('[data-document-filter]').forEach(function (button) {
        var selected = button.dataset.documentFilter === activeDocumentFilter;
        button.classList.toggle('active', selected);
        button.setAttribute('aria-pressed', String(selected));
      });
      Object.keys(categoryTargets).forEach(function (group) {
        categoryTargets[group].row.hidden = activeDocumentFilter !== 'all' && activeDocumentFilter !== group;
      });
      if (categoryList) categoryList.hidden = activeDocumentFilter === 'mate';
      vault.hidden = activeDocumentFilter === 'mate';
      if (archive) archive.hidden = activeDocumentFilter !== 'all' && activeDocumentFilter !== 'mate';
      updateDocumentFilterCounts();
    }

    if (categoryNavigation) {
      categoryNavigation.addEventListener('click', function (event) {
        var button = event.target.closest('[data-document-filter]');
        if (!button) return;
        var next = button.dataset.documentFilter || 'all';
        activeDocumentFilter = next === 'all' || DOCUMENT_GROUPS.indexOf(next) >= 0 ? next : 'all';
        applyDocumentFilter();
      });
    }

    window.TravelMateDocuments = Object.freeze({
      refresh: function () { applyDocumentFilter(); },
      filter: function (group) {
        activeDocumentFilter = group === 'all' || DOCUMENT_GROUPS.indexOf(group) >= 0 ? group : 'all';
        applyDocumentFilter();
      },
      groupForCategory: groupForCategory
    });
    applyDocumentFilter();

    // Approved V12.1 synthetic presenter reuses categories, never private storage.
    // Must precede getClient, auth subscriptions and pending-cleanup processing.
    if (section.dataset.v121Synthetic === 'true') return;

    if (!config || !config.url || !config.publishableKey) {
      setStatus('חיבור האחסון טרם הוגדר. קטגוריות ו־Mate עדיין זמינים במכשיר.', true);
      return;
    }

    if (!window.TravelMateCloud || typeof window.TravelMateCloud.getClient !== 'function') {
      setStatus('שירות הענן אינו זמין כרגע. קטגוריות ו־Mate עדיין זמינים במכשיר.', true);
      return;
    }

    var client;
    var cloud = window.TravelMateCloud;
    var authV2 = Boolean(cloud && cloud.isAuthV2 && cloud.isAuthV2());
    var vaultAuthAttempt = null, vaultAuthGeneration = 0, vaultIdentityGeneration = -1;
    function cancelVaultAuth() { vaultAuthGeneration += 1; if (vaultAuthAttempt) vaultAuthAttempt.abort(); vaultAuthAttempt = null; }
    async function vaultAuthAction(action) {
      cancelVaultAuth();
      var controller = new AbortController(), generation = vaultAuthGeneration;
      vaultAuthAttempt = controller;
      try { return await action({ signal: controller.signal, isCurrent: function () { return generation === vaultAuthGeneration && document.contains(vault); } }); }
      catch (error) { if (controller.signal.aborted || generation !== vaultAuthGeneration) error = { code: 'AUTH_CONTEXT_CHANGED' }; return { data: {}, error: error }; }
      finally { if (vaultAuthAttempt === controller) vaultAuthAttempt = null; }
    }
    if (authV2) window.addEventListener('pagehide', cancelVaultAuth);
    try {
      client = await window.TravelMateCloud.getClient();
    } catch (error) {
      setStatus('לא ניתן לטעון כרגע את הכספת. קטגוריות ו־Mate עדיין זמינים במכשיר.', true);
      return;
    }
    var bucket = config.documentBucket || 'travel-documents';

    function pendingCleanupKey(userId) {
      return 'travelmate-document-cleanup:' + String(userId || '');
    }

    var pendingUploadAttempts = new Map();
    var documentDeletes = new Map();
    var activeCleanup = new Set();
    var rememberedUploadPaths = new Set();
    var uploadIntentPrefix = 'travelmate-document-upload:v1:';

    function uploadIntent(userId, path) {
      var raw = localStorage.getItem(uploadIntentPrefix + path);
      if (!raw) return null;
      var record = JSON.parse(raw);
      if (!ownsStoragePath(userId, path) || record.owner !== userId || record.path !== path ||
          path.split('/').length !== 3 || path.split('/')[1] !== encodeURIComponent(record.trip) ||
          !['pending', 'committed', 'aborted'].includes(record.state)) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
      return record;
    }

    function uploadIntents(userId) {
      var prefix = uploadIntentPrefix + userId + '/';
      var paths = new Set(rememberedUploadPaths);
      for (var index = 0; index < localStorage.length; index += 1) {
        var key = localStorage.key(index);
        if (key && key.indexOf(prefix) === 0) paths.add(key.slice(uploadIntentPrefix.length));
      }
      return Array.from(paths).filter(function (path) { return ownsStoragePath(userId, path); }).map(function (path) {
        return uploadIntent(userId, path);
      }).filter(Boolean);
    }

    function writeUploadIntent(intent, state) {
      var next = Object.assign({}, intent, { state: state });
      var key = uploadIntentPrefix + intent.path;
      var previous = uploadIntent(intent.owner, intent.path);
      if (previous && JSON.stringify(previous) !== JSON.stringify(intent)) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
      var raw = JSON.stringify(next);
      localStorage.setItem(key, raw);
      if (localStorage.getItem(key) !== raw) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
      rememberedUploadPaths.add(intent.path);
      return next;
    }

    async function inspectUploadObject(storage, intent) {
      var result = await storage.download(intent.path);
      var error = result.error;
      if (error && Number(error.statusCode || error.status) === 404) return false;
      if (error || !result.data || !intent.cipherDigest || await encryptedUploadDigest(result.data) !== intent.cipherDigest)
        throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
      return true;
    }

    async function saveWithUploadIntent(uploadClient, uploadUserId, uploadSessionEpoch, file, bytes, passphrase, category, note, current) {
      function assertSession() {
        if (!current()) throw new Error('DOCUMENT_SESSION_CHANGED');
      }
      async function authorizedClient() {
        assertSession();
        var access = await requireDocumentAccess(uploadUserId, uploadSessionEpoch);
        assertSession();
        if (!access.client) throw new Error('DOCUMENT_SESSION_CHANGED');
        return access.client;
      }
      function metadataFor(intent) {
        return {
          user_id: uploadUserId, trip_id: tripId, file_name: file.name, storage_path: intent.path,
          mime_type: file.type || 'application/octet-stream', file_size: file.size, category: category,
          note: note, encrypted: true, encryption_salt: intent.salt, encryption_iv: intent.iv
        };
      }
      var key = await uploadAttemptKey(uploadUserId, file, bytes);
      if (typeof key !== 'string') throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
      var fileDigest = JSON.parse(key)[4];
      var identityBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
      var operationIdentity = bytesToBase64(new Uint8Array(identityBytes));
      var fileSuffix = '-' + sanitizeFileName(file.name) + '.vault';
      var lockName = uploadIntentPrefix + uploadUserId + '/' + encodeURIComponent(tripId);
      var locks = typeof navigator !== 'undefined' && navigator.locks;
      async function save() {
        assertSession();
        var candidates = uploadIntents(uploadUserId).filter(function (intent) {
          return intent.trip === tripId && intent.fileDigest === fileDigest &&
            intent.mime === file.type && intent.path.endsWith(fileSuffix) && intent.state !== 'aborted';
        });
        var matches = candidates.filter(function (intent) {
          return intent.operationIdentity === operationIdentity;
        });
        for (var prior of candidates) {
          if (prior.operationIdentity) continue;
          var row = await readUploadMetadata(uploadClient, {
            user_id: uploadUserId, trip_id: tripId, storage_path: prior.path
          }, uploadSessionEpoch);
          assertSession();
          if (row === false && prior.state === 'committed') continue;
          if (!row || typeof row.file_name !== 'string') throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
          if (row.file_name === file.name) matches.push(prior);
        }
        if (matches.length > 1) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
        var intent = matches[0], encrypted;
        var storage;
        var recovered = Boolean(intent);
        if (intent) {
          uploadClient = await authorizedClient();
          assertSession();
          var existing = await confirmUploadMetadata(uploadClient, metadataFor(intent), uploadSessionEpoch);
          assertSession();
          if (existing === false && intent.state === 'committed') {
            // Explicit reselection after removal starts a new upload, possibly with a new key.
            writeUploadIntent(intent, 'aborted');
            intent = null;
            recovered = false;
          } else {
            if (existing !== true && existing !== false) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
            encrypted = await encryptBytes(bytes, passphrase, base64ToBytes(intent.salt), base64ToBytes(intent.iv));
            if (!intent.cipherDigest || await encryptedUploadDigest(encrypted.blob) !== intent.cipherDigest)
              throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
            assertSession();
            if (existing === true) {
              if (!await inspectUploadObject(uploadClient.storage.from(bucket), intent)) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
              assertSession();
              writeUploadIntent(intent, 'committed');
              finishUploadAttempt(key, { user_id: uploadUserId, storage_path: intent.path });
              return;
            }
          }
        }
        var objectName;
        if (intent) {
          objectName = intent.path;
        } else {
          encrypted = await encryptBytes(bytes, passphrase);
          assertSession();
          objectName = uploadUserId + '/' + encodeURIComponent(tripId) + '/' + secureObjectId() + fileSuffix;
          var cipherDigest = await encryptedUploadDigest(encrypted.blob);
          assertSession();
          intent = writeUploadIntent({
            owner: uploadUserId, trip: tripId, path: objectName, fileDigest: fileDigest,
            mime: file.type, operationIdentity: operationIdentity, cipherDigest: cipherDigest,
            salt: bytesToBase64(encrypted.salt),
            iv: bytesToBase64(encrypted.iv)
          }, 'pending');
        }
        var record = metadataFor(intent);
        pendingUploadAttempts.set(key, { record: record });
        try {
          uploadClient = await authorizedClient();
          assertSession();
          storage = uploadClient.storage.from(bucket);
          var stored = recovered && await inspectUploadObject(storage, intent);
          assertSession();
          if (!stored) {
            if (recovered) {
              uploadClient = await authorizedClient();
              assertSession();
              storage = uploadClient.storage.from(bucket);
            }
            var uploadResult = await storage.upload(objectName, encrypted.blob, {
              contentType: 'application/octet-stream', cacheControl: '0', upsert: false
            });
            assertSession();
            if (uploadResult?.data && uploadResult.data.path !== objectName) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
            if (uploadResult?.error && !recovered) throw uploadResult.error;
            // The path in a successful reply alone cannot confirm the encrypted bytes.
            uploadClient = await authorizedClient();
            assertSession();
            if (!await inspectUploadObject(uploadClient.storage.from(bucket), intent))
              throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
            assertSession();
          }
          uploadClient = await authorizedClient();
          assertSession();
          var metadataResult;
          try {
            metadataResult = await uploadClient.from('travel_documents').insert(record);
          } catch (error) {
            metadataResult = { error: error, status: 0 };
          }
          assertSession();
          // A successful transport does not prove a matching row was persisted.
          var confirmed = await confirmUploadMetadata(uploadClient, record, uploadSessionEpoch);
          assertSession();
          if (!metadataResult || (!metadataResult.error && confirmed !== true)) throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
          if (metadataResult.error) {
            if (confirmed !== true) {
              if (confirmed !== false || recovered || uploadReplyUncertain(metadataResult))
                throw new Error('DOCUMENT_UPLOAD_UNCONFIRMED');
              // The fresh operation is the only holder of this UUID. A definitive first INSERT
              // rejection plus an exact reference read permits the existing compensating cleanup.
              writeUploadIntent(intent, 'aborted');
              pendingUploadAttempts.delete(key);
              queuePendingCleanup(uploadUserId, objectName);
              if (isDocumentSession(uploadUserId, uploadSessionEpoch)) await flushPendingCleanup();
              throw metadataResult.error;
            }
          }
          writeUploadIntent(intent, 'committed');
          finishUploadAttempt(key, record);
        } finally {
          pendingUploadAttempts.delete(key);
        }
      }
      return locks ? locks.request(lockName, { mode: 'exclusive' }, save) : save();
    }

    async function uploadAttemptKey(userId, file, bytes) {
      if (typeof crypto === 'undefined' || !crypto.subtle?.digest) return file;
      var digest = await crypto.subtle.digest('SHA-256', bytes);
      return JSON.stringify([userId, tripId, file.name, file.type, bytesToBase64(new Uint8Array(digest))]);
    }

    async function confirmUploadMetadata(uploadClient, record, epoch) {
      var row = await readUploadMetadata(uploadClient, record, epoch);
      if (!row) return row;
      var fields = ['file_name', 'file_size', 'mime_type', 'category', 'note', 'encrypted', 'encryption_salt', 'encryption_iv'];
      return fields.every(function (field) { return row[field] === record[field]; }) ? true : null;
    }

    async function readUploadMetadata(uploadClient, record, epoch) {
      var response;
      try {
        response = await uploadClient.from('travel_documents').select('id,user_id,trip_id,storage_path,file_name,file_size,mime_type,category,note,encrypted,encryption_salt,encryption_iv')
          .eq('user_id', record.user_id).eq('trip_id', record.trip_id).eq('storage_path', record.storage_path).limit(2);
      } catch (error) { /* A transport rejection leaves the outcome unknown. */ }
      if (!isDocumentSession(record.user_id, epoch)) throw new Error('DOCUMENT_SESSION_CHANGED');
      if (!response || response.error || !Array.isArray(response.data)) return null;
      if (!response.data.length) return false;
      if (response.data.length !== 1) return null;
      var row = response.data[0];
      return row && row.id && row.user_id === record.user_id && row.trip_id === record.trip_id &&
        row.storage_path === record.storage_path ? row : null;
    }

    function uploadReplyUncertain(result) {
      if (typeof result.status === 'number') {
        return result.status < 400 || result.status >= 500 || [408, 409, 425, 429].includes(result.status);
      }
      return /network|fetch|timeout|abort/i.test(String(result.error?.message || result.error?.name || ''));
    }

    function finishUploadAttempt(key, record) {
      pendingUploadAttempts.delete(key);
      var pending = readPendingCleanup(record.user_id);
      if (pending.includes(record.storage_path)) {
        writePendingCleanup(record.user_id, pending.filter(function (path) { return path !== record.storage_path; }));
      }
    }

    function ownsStoragePath(userId, path) {
      if (typeof path !== 'string' || path.indexOf(String(userId) + '/') !== 0 || /\\/.test(path)) return false;
      return path.split('/').every(function (part) { return part && part !== '.' && part !== '..'; });
    }

    function isDocumentSession(userId, epoch) {
      return epoch === documentSessionEpoch && currentUser && String(currentUser.id) === String(userId);
    }

    async function requireDocumentAccess(userId, epoch) {
      if (!isDocumentSession(userId, epoch)) throw new Error('DOCUMENT_SESSION_CHANGED');
      var access = await requirePrivateStorageAccess();
      if (!isDocumentSession(userId, epoch) || !access.session || String(access.session.user.id) !== String(userId)) {
        throw new Error('DOCUMENT_SESSION_CHANGED');
      }
      return access;
    }

    function readPendingCleanup(userId, strict) {
      try {
        var parsed = JSON.parse(localStorage.getItem(pendingCleanupKey(userId)) || '[]');
        if (!Array.isArray(parsed) || parsed.some(function (path) { return !ownsStoragePath(userId, path); })) {
          throw new Error('DOCUMENT_CLEANUP_UNCONFIRMED');
        }
        var legacy = parsed;
        var pending = uploadIntents(userId).filter(function (intent) { return intent.state === 'pending'; });
        return Array.from(new Set(legacy.concat(pending.map(function (intent) { return intent.path; }))));
      } catch (error) {
        if (strict) throw error;
        return [];
      }
    }

    function writePendingCleanup(userId, paths) {
      var unique = Array.from(new Set((paths || []).filter(function (path) {
        if (!ownsStoragePath(userId, path)) return false;
        var intent = uploadIntent(userId, path);
        return !intent || intent.state !== 'pending';
      })));
      var key = pendingCleanupKey(userId);
      var raw = unique.length ? JSON.stringify(unique) : null;
      if (raw !== null) localStorage.setItem(key, raw);
      else localStorage.removeItem(key);
      if (localStorage.getItem(key) !== raw) throw new Error('DOCUMENT_CLEANUP_UNCONFIRMED');
    }

    function queuePendingCleanup(userId, storagePath) {
      if (!ownsStoragePath(userId, storagePath)) return;
      var pending = readPendingCleanup(userId, true);
      if (pending.indexOf(storagePath) < 0) pending.push(storagePath);
      writePendingCleanup(userId, pending);
    }

    function uploadAuthority() {
      var authorized = currentUser && documentAuthority(currentUser.id, documentSessionEpoch);
      return function () {
        return !!authorized && authorized() &&
          (new URLSearchParams(location.search).get('id') || document.body.dataset.tripId) === tripId;
      };
    }

    function documentAuthority(userId, epoch) {
      var event, generation;
      try {
        event = authEventVersion;
        generation = cloud?.currentIdentityGeneration?.();
      } catch (error) { return function () { return false; }; }
      return function () {
        try {
          return isDocumentSession(userId, epoch) && event === authEventVersion &&
            generation === cloud?.currentIdentityGeneration?.();
        } catch (error) { return false; }
      };
    }

    async function flushPendingCleanup(interruptedDeletes) {
      if (!currentUser) return;
      var cleanupUserId = String(currentUser.id);
      var cleanupEpoch = documentSessionEpoch;
      var current = documentAuthority(cleanupUserId, cleanupEpoch);
      var pending = readPendingCleanup(cleanupUserId);
      if (!pending.length || !current()) return;
      var client;
      var removed = new Set();
      try { client = (await requireDocumentAccess(cleanupUserId, cleanupEpoch)).client; } catch (error) { return; }
      if (!client) return;
      for (var index = 0; index < pending.length; index += 1) {
        var path = pending[index];
        if (!current()) return;
        if (Array.from(pendingUploadAttempts.values()).some(function (attempt) { return attempt.record.storage_path === path; })) continue;
        if (interruptedDeletes?.has(path) || activeCleanup.has(path) || documentDeletes.get(path)?.verifying) continue;
        activeCleanup.add(path);
        try {
          if (uploadIntent(cleanupUserId, path)?.state === 'pending' || !readPendingCleanup(cleanupUserId, true).includes(path)) continue;
          // A lost metadata response may still have committed. Never remove a
          // blob that has a surviving metadata reference.
          // A previous DELETE may have committed even when its response was lost.
          // An absent or inaccessible object is never a positive removal receipt.
          if (!documentDeletes.has(path)) {
            var store = client.storage.from(bucket);
            var canCheck = typeof store.exists === 'function';
            var visible = canCheck ? await store.exists(path) : await store.download(path);
            if (!current()) return;
            if (visible?.error || !(canCheck ? visible?.data === true : visible?.data instanceof Blob)) {
              setStatus('ניקוי מסמך ממתין לבירור. לא ניתן לאמת את מצב הקובץ באחסון.', true);
              continue;
            }
          }
          var references = await client.from('travel_documents').select('id').eq('user_id', cleanupUserId).eq('storage_path', path).limit(1);
          if (!current()) return;
          if (references.error || !Array.isArray(references.data)) continue;
          if (!references.data.length) {
            client = (await requireDocumentAccess(cleanupUserId, cleanupEpoch)).client;
            if (!client || !current()) return;
            if (!readPendingCleanup(cleanupUserId, true).includes(path) || uploadIntent(cleanupUserId, path)?.state === 'pending') continue;
            var result = await client.storage.from(bucket).remove([path]);
            if (!current()) return;
            var ack = Array.isArray(result?.data) && result.data.length === 1 && result.data[0];
            if (result?.error || !ack || ack.name !== path || ('bucket_id' in ack && ack.bucket_id !== bucket)) continue;
            removed.add(path);
          }
          // Merge against the latest queue, preserving new failures queued while
          // the network request was in flight.
          writePendingCleanup(cleanupUserId, readPendingCleanup(cleanupUserId, true).filter(function (item) { return item !== path; }));
        } catch (error) { /* Retain the owner-scoped retry after transport failure. */ }
        finally { activeCleanup.delete(path); }
      }
      return removed;
    }

    function clearRemoteDocumentMetadata() {
      fallbackFiles?.replaceChildren();
      Object.keys(categoryTargets).forEach(function (group) {
        var target = categoryTargets[group];
        target.files.innerHTML = '';
        target.row.classList.remove('has-documents');
        target.button.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> העלאה';
      });
      section.querySelector('[data-vault-count]').textContent = '0 מסמכים';
      section.querySelector('[data-vault-size]').textContent = '0 MB';
      section.querySelector('[data-vault-storage]').style.width = '0%';
      applyDocumentFilter();
    }

    async function applySession(session) {
      var nextUser = session && session.user ? session.user : null;
      if (hasDocumentSession && String(currentUser && currentUser.id || '') === String(nextUser && nextUser.id || '') && (!authV2 || vaultIdentityGeneration === cloud.currentIdentityGeneration())) return;
      if (authV2) vaultIdentityGeneration = cloud.currentIdentityGeneration();
      hasDocumentSession = true;
      var sessionEpoch = ++documentSessionEpoch;
      currentUser = session && session.user ? session.user : null;
      authPanel.hidden = Boolean(currentUser);
      sessionPanel.hidden = !currentUser;
      unlockPanel.hidden = !currentUser;
      uploadSection.hidden = !currentUser;
      form.hidden = !currentUser;
      summary.hidden = !currentUser;
      vaultPickButtons.forEach(function (button) {
        button.disabled = false;
        button.toggleAttribute('data-auth-required', !currentUser);
      });
      vault.querySelector('[data-vault-email]').textContent = currentUser ? currentUser.email : '';
      passphraseInput.value = '';
      form.reset();
      uploadInProgress = false;
      uploadButton.disabled = false;
      clearRemoteDocumentMetadata();
      if (window.TravelMateDocumentHealth && String(window.TravelMateDocumentHealth.tripId || '') === String(tripId)) delete window.TravelMateDocumentHealth;
      var preview = document.querySelector('[data-vault-preview]');
      if (preview && preview._closePreview) preview._closePreview(false);
      if (!currentUser) {
        passphraseInput.value = '';
        clearRemoteDocumentMetadata();
        setStatus('יש להתחבר כדי לראות או להעלות מסמכים.');
        return;
      }
      setStatus('הכספת מחוברת. הזן את סיסמת ההצפנה כדי להעלות או לפתוח מסמך.');
      var sessionUserId = currentUser.id;
      // An auth transition must leave in-flight deletes for a later reconnect.
      var interruptedDeletes = new Set(documentDeletes.keys());
      // Supabase auth callbacks must not await another auth call under its lock.
      setTimeout(async function () {
        if (!isDocumentSession(sessionUserId, sessionEpoch)) return;
        try {
          await flushPendingCleanup(interruptedDeletes);
          if (isDocumentSession(sessionUserId, sessionEpoch)) await renderDocuments(sessionEpoch, sessionUserId);
        } catch (error) {
          if (isDocumentSession(sessionUserId, sessionEpoch)) setStatus(storageErrorMessage(error), true);
        }
      }, 0);
    }

    authForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      setAuthButtons(true);
      setStatus('מתחבר/ת לכספת…');
      var result = authV2 ? await vaultAuthAction(function (context) {
        return cloud.signIn(authForm.elements.email.value.trim(), authForm.elements.password.value, context);
      }) : await client.auth.signInWithPassword({
        email: authForm.elements.email.value.trim(),
        password: authForm.elements.password.value
      });
      if (authV2 && result.error && result.error.code === 'AUTH_CONTEXT_CHANGED') return;
      setAuthButtons(false);
      if (result.error) setStatus(authErrorMessage(result.error), true);
    });

    vault.querySelector('[data-auth-signup]').addEventListener('click', async function () {
      if (!authForm.reportValidity()) return;
      setAuthButtons(true);
      setStatus('יוצר/ת חשבון מאובטח…');
      var result = authV2 ? await vaultAuthAction(function (context) {
        return cloud.signUp(authForm.elements.email.value.trim(), authForm.elements.password.value, authRedirectUrl('#documents'), context);
      }) : await client.auth.signUp({
        email: authForm.elements.email.value.trim(),
        password: authForm.elements.password.value,
        options: { emailRedirectTo: authRedirectUrl('#documents') }
      });
      if (authV2 && result.error && result.error.code === 'AUTH_CONTEXT_CHANGED') return;
      setAuthButtons(false);
      if (result.error) {
        setStatus(authErrorMessage(result.error), true);
      } else if (!result.data.session) {
        setStatus(result.data.user && Array.isArray(result.data.user.identities) && !result.data.user.identities.length ? 'כבר קיים חשבון עם כתובת זו. אפשר לשלוח שוב את מייל האימות או לנסות להתחבר.' : 'בקשת ההרשמה התקבלה. בדוק גם בספאם; אם המייל לא הגיע, לחץ על „שלח שוב”.');
      } else {
        setStatus('החשבון נוצר והכספת מוכנה.');
      }
    });

    vault.querySelector('[data-auth-resend]').addEventListener('click', async function (event) {
      if (!authForm.elements.email.reportValidity()) return;
      var button = event.currentTarget; button.disabled = true; setStatus('שולח שוב את מייל האימות…');
      var result = authV2 ? await vaultAuthAction(function () { return cloud.resendSignup(authForm.elements.email.value.trim(), authRedirectUrl('#documents')); })
        : await client.auth.resend({ type: 'signup', email: authForm.elements.email.value.trim(), options: { emailRedirectTo: authRedirectUrl('#documents') } });
      if (result.error) { setStatus(authErrorMessage(result.error), true); button.disabled = false; return; }
      setStatus('מייל אימות נוסף נשלח. בדוק גם בספאם ובקידומי מכירות.');
      button.textContent = 'נשלח · אפשר שוב בעוד דקה';
      setTimeout(function () { button.disabled = false; button.textContent = 'לא קיבלתי מייל · שלח שוב'; }, 60000);
    });

    vault.querySelector('[data-vault-signout]').addEventListener('click', async function () {
      if (authV2) cancelVaultAuth();
      var signingOutUser = currentUser;
      documentSessionEpoch += 1;
      clearRemoteDocumentMetadata();
      await applySession(null);
      var signoutEpoch = documentSessionEpoch;
      try {
        var result = authV2 ? await cloud.signOut('global') : await client.auth.signOut();
        if (result && result.error) throw result.error;
      } catch (error) {
        if (documentSessionEpoch !== signoutEpoch || currentUser) return;
        if (!authV2 && signingOutUser) await applySession({ user: signingOutUser });
        setStatus(authErrorMessage(error), true);
      }
    });

    vault.querySelector('[data-vault-toggle-passphrase]').addEventListener('click', function (event) {
      var showing = passphraseInput.type === 'text';
      passphraseInput.type = showing ? 'password' : 'text';
      event.currentTarget.setAttribute('aria-label', showing ? 'הצגת סיסמת הכספת' : 'הסתרת סיסמת הכספת');
      event.currentTarget.querySelector('i').className = showing ? 'fa-solid fa-eye' : 'fa-solid fa-eye-slash';
    });

    function setAuthButtons(disabled) {
      authForm.querySelectorAll('button').forEach(function (button) { button.disabled = disabled; });
    }

    async function renderDocuments(expectedEpoch, expectedUserId) {
      if (!currentUser) return;
      var requestEpoch = typeof expectedEpoch === 'number' ? expectedEpoch : documentSessionEpoch;
      var requestUserId = expectedUserId || currentUser.id;
      var generation;
      try { generation = cloud?.currentIdentityGeneration?.(); }
      catch (error) { return; }
      function inView() {
        if (requestEpoch !== documentSessionEpoch || !currentUser || currentUser.id !== requestUserId) return false;
        try {
          return generation === cloud?.currentIdentityGeneration?.() &&
            (new URLSearchParams(location.search).get('id') || document.body.dataset.tripId) === tripId;
        } catch (error) { return false; }
      }
      if (!inView()) return;
      var request = ++documentReadSequence, result;
      function currentRead() { return request === documentReadSequence && inView(); }
      if (window.TravelMateDocumentHealth && String(window.TravelMateDocumentHealth.tripId || '') === String(tripId)) delete window.TravelMateDocumentHealth;
      try {
        var readClient = authV2 ? (await requireDocumentAccess(requestUserId, requestEpoch)).client : client;
        if (!currentRead()) return;
        result = await readClient.from('travel_documents').select('*').eq('user_id', requestUserId).eq('trip_id', tripId).order('created_at', { ascending: false });
      } catch (error) {
        if (currentRead()) { clearRemoteDocumentMetadata(); setStatus(storageErrorMessage(error), true); }
        return;
      }
      if (!currentRead()) return;
      if (result?.error || !Array.isArray(result?.data)) {
        clearRemoteDocumentMetadata();
        setStatus(result?.error ? databaseErrorMessage(result.error) : 'לא ניתן לאמת את רשימת המסמכים. נסה לרענן.', true);
        return;
      }
      var documents = result.data.filter(function (record) {
        return record && String(record.user_id) === String(requestUserId) &&
          String(record.trip_id) === String(tripId) && ownsStoragePath(requestUserId, record.storage_path) &&
          record.storage_path.split('/')[1] === encodeURIComponent(String(tripId));
      });
      window.TravelMateDocumentHealth = Object.freeze({ tripId: String(tripId), count: documents.length, loaded: true });
      var total = documents.reduce(function (sum, item) { return sum + Number(item.file_size || 0); }, 0);
      section.querySelector('[data-vault-count]').textContent = documents.length + ' מסמכים';
      section.querySelector('[data-vault-size]').textContent = formatSize(total) + ' בענן';
      section.querySelector('[data-vault-storage]').style.width = Math.min(100, Math.max(documents.length ? 2 : 0, total / (1024 * 1024 * 1024) * 100)) + '%';
      Object.keys(categoryTargets).forEach(function (group) {
        var target = categoryTargets[group];
        target.files.innerHTML = '';
        target.row.classList.remove('has-documents');
        target.button.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> העלאה';
      });
      fallbackFiles?.replaceChildren();
      documents.forEach(function (documentRecord) {
        var group = groupForCategory(documentRecord.category);
        var categoryTarget = categoryTargets[group] || categoryTargets.personal;
        if (!categoryTarget) {
          fallbackFiles?.appendChild(createCategoryDocument(documentRecord));
          return;
        }
        categoryTarget.files.appendChild(createCategoryDocument(documentRecord));
        categoryTarget.row.classList.add('has-documents');
        var categoryCount = categoryTarget.files.children.length;
        categoryTarget.button.innerHTML = '<i class="fa-solid fa-plus"></i> העלאה נוספת (' + categoryCount + ')';
      });
      applyDocumentFilter();
    }

    function createCategoryDocument(documentRecord) {
      var item = document.createElement('div');
      item.className = 'doc-category-file';
      item.dataset.documentId = documentRecord.id;
      item.dataset.documentGroup = groupForCategory(documentRecord.category);
      var createdAt = typeof documentRecord.created_at === 'string' || typeof documentRecord.created_at === 'number' ?
        new Date(documentRecord.created_at) : null;
      var dateLabel = createdAt && Number.isFinite(createdAt.getTime()) ?
        new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', year: 'numeric' }).format(createdAt) : 'תאריך לא זמין';
      item.innerHTML = '<span class="doc-category-file-icon"><i class="fa-solid ' + iconFor(documentRecord.mime_type) + '"></i></span><span class="doc-category-file-copy"><strong>' + escapeHtml(documentRecord.file_name) + '</strong><small>' + formatSize(documentRecord.file_size) + ' · ' + dateLabel + (documentRecord.note ? ' · ' + escapeHtml(documentRecord.note) : '') + '</small></span><span class="doc-category-file-actions"><button type="button" data-open-document><i class="fa-solid fa-eye"></i><span>פתיחה</span></button><button type="button" data-download-document><i class="fa-solid fa-download"></i><span>הורדה</span></button><button type="button" class="danger" data-delete-document><i class="fa-solid fa-trash"></i><span>מחיקה</span></button></span>';
      item._documentRecord = documentRecord;
      return item;
    }

    async function saveFiles(files) {
      if (uploadInProgress) return;
      if (!currentUser) return setStatus('יש להתחבר לפני העלאת מסמך.', true);
      var uploadUserId = String(currentUser.id);
      var uploadSessionEpoch = documentSessionEpoch;
      var current = uploadAuthority();
      if (!current()) return;
      var selectedCategory = form.elements.category.value;
      var selectedNote = form.elements.note.value.trim();
      if (!files.length) return setStatus('בחר לפחות קובץ אחד.', true);
      // AES-GCM adds a 16-byte authentication tag to the stored ciphertext.
      var tooLarge = files.find(function (file) { return file.size > MAX_FILE_SIZE - 16; });
      if (tooLarge) return setStatus('הקובץ ' + tooLarge.name + ' חורג ממגבלת 25MB לאחר ההצפנה. בחר קובץ קטן יותר ונסה שוב.', true);
      var passphrase = passphraseInput.value;
      if (passphrase.length < 10) return setStatus('בחר סיסמת הצפנה באורך 10 תווים לפחות.', true);

      uploadButton.disabled = true;
      uploadInProgress = true;
      var uploadedCount = 0;
      try {
        // Android document providers can revoke a temporary File handle while an
        // authentication request is in flight. Copy every selected file into
        // memory immediately, before waiting for Supabase or MFA.
        setStatus('מכין/ה את הקבצים להצפנה…');
        var preparedFiles = [];
        for (var prepareIndex = 0; prepareIndex < files.length; prepareIndex += 1) {
          preparedFiles.push({ file: files[prepareIndex], bytes: await readSelectedFile(files[prepareIndex]) });
          if (!current()) throw new Error('DOCUMENT_SESSION_CHANGED');
        }
        if (!current()) throw new Error('DOCUMENT_SESSION_CHANGED');
        var uploadAccess = await requireDocumentAccess(uploadUserId, uploadSessionEpoch), uploadClient = uploadAccess.client;
        if (!uploadClient || !current()) throw new Error('DOCUMENT_SESSION_CHANGED');
        for (var index = 0; index < preparedFiles.length; index += 1) {
          if (documentSessionEpoch !== uploadSessionEpoch || !currentUser || String(currentUser.id) !== uploadUserId) {
            throw new Error('DOCUMENT_SESSION_CHANGED');
          }
          var file = preparedFiles[index].file;
          setStatus('מצפין/ה ומעלה ' + (index + 1) + ' מתוך ' + preparedFiles.length + '…');
          await saveWithUploadIntent(uploadClient, uploadUserId, uploadSessionEpoch, file, preparedFiles[index].bytes,
            passphrase, selectedCategory, selectedNote, current);
          if (!current()) return;
          uploadedCount += 1;
        }
        form.reset();
        // The passphrase is outside this form; preserve the user's current lock/key.
        setStatus(uploadedCount + ' קבצים הוצפנו ונשמרו בהצלחה בענן הפרטי.');
        await renderDocuments();
      } catch (error) {
        if (!current()) return;
        if (error && error.message === 'DOCUMENT_UPLOAD_UNCONFIRMED') {
          if (uploadedCount > 0) {
            input.value = '';
            await renderDocuments();
            if (!isDocumentSession(uploadUserId, uploadSessionEpoch)) return;
          }
          var prefix = uploadedCount > 0 ? uploadedCount + ' קבצים נשמרו בהצלחה. ' : '';
          setStatus(prefix + 'לא ניתן לאמת את שמירת הקובץ האחרון. נסה שוב עם אותו קובץ כדי לבדוק את ההעלאה המקורית.', true);
          return;
        }
        console.error('TravelMate vault upload failed', error);
        if (uploadedCount > 0) {
          input.value = '';
          await renderDocuments();
          if (!isDocumentSession(uploadUserId, uploadSessionEpoch)) return;
          var remainingCount = Math.max(1, preparedFiles.length - uploadedCount);
          setStatus(uploadedCount + ' קבצים נשמרו בהצלחה, אבל ' + remainingCount + ' לא נשמרו. בחר מחדש רק את הקבצים שלא נשמרו כדי למנוע כפילויות.', true);
        } else {
          setStatus(storageErrorMessage(error), true);
        }
      } finally {
        if (isDocumentSession(uploadUserId, uploadSessionEpoch)) {
          uploadInProgress = false;
          uploadButton.disabled = false;
        }
      }
    }

    async function openDocument(record, download) {
      if (!currentUser || String(record.user_id) !== String(currentUser.id) || !ownsStoragePath(currentUser.id, record.storage_path) ||
          String(record.trip_id ?? tripId) !== String(tripId) ||
          record.storage_path.split('/')[1] !== encodeURIComponent(String(tripId))) return;
      var openUserId = String(currentUser.id);
      var openEpoch = documentSessionEpoch;
      var previewRequest = download ? null : Symbol();
      if (previewRequest) openDocument.latestPreviewRequest = previewRequest;
      var documentRoute = globalThis.location;
      var previewRoute = documentRoute && documentRoute.pathname + documentRoute.search;
      function mayOpen() {
        return isDocumentSession(openUserId, openEpoch) && (download ||
          documentRoute && previewRequest === openDocument.latestPreviewRequest &&
          documentRoute.pathname + documentRoute.search === previewRoute);
      }
      var passphrase = passphraseInput.value;
      if (passphrase.length < 10) return setStatus('הזן את סיסמת הצפנת הכספת לפני פתיחת המסמך.', true);
      setStatus('מוריד/ה ומפענח/ת את המסמך…');
      try {
        var openAccess = await requireDocumentAccess(openUserId, openEpoch);
        var result = await (authV2 ? openAccess.client : client).storage.from(bucket).download(record.storage_path);
        if (!mayOpen()) return;
        if (result.error) return setStatus(storageErrorMessage(result.error), true);
        var decrypted = await decryptBlob(result.data, passphrase, base64ToBytes(record.encryption_salt), base64ToBytes(record.encryption_iv), record.mime_type);
        if (!mayOpen()) return;
        if (download) {
          downloadBlob(decrypted, record.file_name);
          setStatus('המסמך פוענח והורד למכשיר.');
        } else {
          var previewOpened = await showDocumentPreview(decrypted, record, openUserId, openEpoch, openAccess.session);
          if (!mayOpen()) return;
          if (previewOpened === true) setStatus('המסמך פוענח ונפתח בתצוגה המאובטחת.');
          if (previewOpened === false) setStatus('תצוגת המסמך אינה זמינה כרגע. אפשר להוריד אותו למכשיר.');
        }
      } catch (error) {
        if (!mayOpen()) return;
        console.error('TravelMate vault decrypt failed', error);
        setStatus('סיסמת ההצפנה שגויה או שהקובץ פגום.', true);
      }
    }

    function downloadBlob(blob, fileName) {
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = fileName || 'document';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }

    async function showDocumentPreview(blob, record, userId, sessionEpoch, session) {
      var previous = document.querySelector('[data-vault-preview]');
      if (previous && previous._closePreview) previous._closePreview();

      var preview = document.createElement('div');
      var type = String(record.mime_type || blob.type || 'application/octet-stream').toLowerCase();
      var isPdf = type === 'application/pdf';
      var objectUrl = type.indexOf('image/') === 0 ? URL.createObjectURL(blob) : null;
      var lifetime = new AbortController(), route = location.pathname + location.search, expiry;
      var deadline = Number(session?.expires_at) * 1000;
      if (isPdf && !(deadline > Date.now())) {
        setStatus('פג תוקף החיבור לכספת. יש להתחבר מחדש.', true);
        return null;
      }
      function samePreviewScope() {
        return isDocumentSession(userId, sessionEpoch) && location.pathname + location.search === route &&
          (!authV2 || cloud.currentIdentityGeneration() === vaultIdentityGeneration) && (!isPdf || deadline > Date.now());
      }
      function isCurrentPreview() {
        if (lifetime.signal.aborted || !preview.isConnected) return false;
        if (!samePreviewScope()) { closePreview(false); return false; }
        return true;
      }
      preview.className = 'vault-preview-backdrop open';
      preview.dataset.vaultPreview = '';
      if (isPdf) preview.tabIndex = -1;
      preview.setAttribute('role', 'dialog');
      preview.setAttribute('aria-modal', 'true');
      preview.setAttribute('aria-labelledby', 'vault-preview-title');
      preview.innerHTML = '<article class="vault-preview"><header><div><span>תצוגה מאובטחת</span><h2 id="vault-preview-title">' + escapeHtml(record.file_name) + '</h2><p>' + escapeHtml(storedCategoryForGroup(groupForCategory(record.category))) + ' · ' + formatSize(record.file_size) + '</p></div><button type="button" data-vault-preview-close aria-label="סגירת המסמך"><i class="fa-solid fa-xmark"></i></button></header><div class="vault-preview-body" data-vault-preview-body></div><footer><small><i class="fa-solid fa-shield-halved"></i> הקובץ פוענח רק בזיכרון המכשיר ולא נשלח לשירות חיצוני.</small><button type="button" data-vault-preview-download><i class="fa-solid fa-download"></i> הורדה למכשיר</button></footer></article>';
      var body = preview.querySelector('[data-vault-preview-body]');
      var closeButton = preview.querySelector('[data-vault-preview-close]');
      var previouslyFocused = document.activeElement;

      function closePreview(restoreFocus) {
        if (lifetime.signal.aborted) return;
        preview.dataset.closed = 'true';
        lifetime.abort();
        clearTimeout(expiry);
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        blob = null;
        document.body.classList.remove('vault-preview-open');
        preview.remove();
        if (restoreFocus !== false && samePreviewScope() && previouslyFocused?.isConnected &&
            !previouslyFocused.closest('[inert],[hidden]')) previouslyFocused.focus();
      }
      preview._closePreview = closePreview;
      closeButton.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        closePreview();
      });
      preview.querySelector('[data-vault-preview-download]').addEventListener('click', function () {
        if (isCurrentPreview()) downloadBlob(blob, record.file_name);
      }, { signal: lifetime.signal });
      if (isPdf) {
        function retire() { closePreview(false); }
        function checkExpiry() {
          if (!isCurrentPreview()) return;
          expiry = setTimeout(checkExpiry, Math.min(deadline - Date.now(), 2147483647));
        }
        expiry = setTimeout(checkExpiry, Math.min(deadline - Date.now(), 2147483647));
        window.addEventListener('pagehide', retire, { signal: lifetime.signal });
        window.addEventListener('travelmate:account-context-changed', retire, { signal: lifetime.signal });
        window.addEventListener('travelmate:viewchange', function () {
          if (!section.getClientRects().length || location.pathname + location.search !== route) retire();
        }, { signal: lifetime.signal });
      }
      preview.addEventListener('click', function (event) { if (event.target === preview) closePreview(); });
      preview.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') { event.preventDefault(); closePreview(); return; }
        if (event.key !== 'Tab') return;
        var focusable = [].slice.call(preview.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function (node) { return !node.hidden; });
        if (!focusable.length) { event.preventDefault(); preview.focus(); return; }
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      });
      document.body.classList.add('vault-preview-open');
      document.body.appendChild(preview);
      closeButton.focus();

      if (type.indexOf('image/') === 0) {
        var image = document.createElement('img');
        image.src = objectUrl;
        image.alt = record.file_name;
        body.appendChild(image);
      } else if (type === 'application/pdf') {
        var rendered = await renderPdfPreview(blob, body, lifetime.signal, isCurrentPreview);
        return isCurrentPreview() ? rendered : null;
      } else if (type.indexOf('text/') === 0 || type === 'application/json') {
        var text = document.createElement('pre');
        text.textContent = await blob.text();
        body.appendChild(text);
      } else {
        body.innerHTML = '<div class="vault-preview-unavailable"><i class="fa-solid fa-file-arrow-down"></i><strong>הקובץ פוענח בהצלחה</strong><p>הדפדפן אינו מציג קובץ מסוג זה בתוך האפליקציה. לחץ על „הורדה למכשיר” כדי לפתוח אותו באפליקציה המתאימה.</p></div>';
      }

      if (isCurrentPreview()) { closeButton.focus(); return true; }
      return null;
    }

    async function renderPdfPreview(blob, body, lifetime, isCurrent) {
      var controller = new AbortController();
      var workerUrl, nativeWorker, worker, task, painting;
      function dispose() {
        if (controller.signal.aborted) return;
        controller.abort();
        painting?.cancel();
        if (workerUrl) URL.revokeObjectURL(workerUrl);
        workerUrl = null;
        function terminate() {
          clearTimeout(deadline);
          worker?.destroy();
          nativeWorker?.terminate();
          worker = nativeWorker = null;
        }
        var deadline;
        if (task) {
          deadline = setTimeout(terminate, 750);
          Promise.resolve().then(function () { return task.destroy(); }).catch(function () {}).finally(terminate);
        } else terminate();
      }
      lifetime.addEventListener('abort', dispose, { once: true });
      body.innerHTML = '<div class="vault-pdf-loading"><i class="fa-solid fa-spinner fa-spin"></i><strong>מכין תצוגה מקדימה…</strong><span>המסמך נשאר במכשיר</span></div>';
      function showUnavailable() {
        if (!isCurrent()) return;
        dispose();
        body.innerHTML = '<div class="vault-preview-unavailable"><i class="fa-solid fa-file-pdf"></i><strong>לא הצלחנו להציג את ה־PDF בתוך האפליקציה</strong><p>אפשר להשתמש ב„הורדה למכשיר” כדי לפתוח אותו באפליקציה מתאימה.</p></div>';
      }
      try {
        var parser = await loadPdfJs(controller.signal);
        if (!isCurrent()) return false;
        workerUrl = URL.createObjectURL(new Blob([parser.workerBytes], { type: 'text/javascript' }));
        nativeWorker = new Worker(workerUrl, { type: 'module' });
        await waitForPdfWorker(nativeWorker, controller.signal);
        if (!isCurrent()) return false;
        URL.revokeObjectURL(workerUrl);
        workerUrl = null;
        worker = new parser.library.PDFWorker({ port: nativeWorker });
        var bytes = new Uint8Array(await blob.arrayBuffer());
        if (!isCurrent()) return false;
        task = parser.library.getDocument({ data: bytes, worker: worker, isEvalSupported: false, useWorkerFetch: false, useWasm: false });
        var pdf = await task.promise;
        if (!isCurrent()) return false;
        body.innerHTML = '<div class="vault-pdf-viewer"><div class="vault-pdf-toolbar"><button type="button" data-pdf-previous><i class="fa-solid fa-arrow-right"></i> הקודם</button><strong data-pdf-status role="status"></strong><button type="button" data-pdf-next>הבא <i class="fa-solid fa-arrow-left"></i></button></div><div class="vault-pdf-page"><canvas aria-label="עמוד PDF"></canvas></div></div>';
        var canvas = body.querySelector('canvas');
        var status = body.querySelector('[data-pdf-status]');
        var previousButton = body.querySelector('[data-pdf-previous]');
        var nextButton = body.querySelector('[data-pdf-next]');
        var currentPage = 1, rendering = false;

        async function renderPage(pageNumber) {
          if (rendering || !isCurrent()) return;
          rendering = true;
          previousButton.setAttribute('aria-disabled', 'true');
          nextButton.setAttribute('aria-disabled', 'true');
          status.textContent = 'טוען עמוד ' + pageNumber + ' מתוך ' + pdf.numPages + '…';
          try {
            var page = await pdf.getPage(pageNumber);
            if (!isCurrent()) return;
            var naturalViewport = page.getViewport({ scale: 1 });
            var availableWidth = Math.max(260, Math.min(body.clientWidth - 28, 1000));
            var viewport = page.getViewport({ scale: availableWidth / naturalViewport.width });
            var outputScale = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.floor(viewport.width * outputScale);
            canvas.height = Math.floor(viewport.height * outputScale);
            canvas.style.width = Math.floor(viewport.width) + 'px';
            canvas.style.height = Math.floor(viewport.height) + 'px';
            painting = page.render({
              canvas: canvas,
              canvasContext: canvas.getContext('2d', { alpha: false }),
              transform: outputScale === 1 ? null : [outputScale, 0, 0, outputScale, 0, 0],
              viewport: viewport
            });
            await painting.promise;
            if (!isCurrent()) return;
            currentPage = pageNumber;
            status.textContent = 'עמוד ' + currentPage + ' מתוך ' + pdf.numPages;
          } finally {
            painting = null;
            rendering = false;
            if (isCurrent()) {
              previousButton.setAttribute('aria-disabled', String(currentPage <= 1));
              nextButton.setAttribute('aria-disabled', String(currentPage >= pdf.numPages));
            }
          }
        }

        previousButton.addEventListener('click', function () { if (currentPage > 1) renderPage(currentPage - 1).catch(showUnavailable); }, { signal: controller.signal });
        nextButton.addEventListener('click', function () { if (currentPage < pdf.numPages) renderPage(currentPage + 1).catch(showUnavailable); }, { signal: controller.signal });
        await renderPage(1);
        return isCurrent();
      } catch (error) {
        showUnavailable();
        return false;
      } finally {
        if (!isCurrent()) dispose();
      }
    }

    async function deleteDocument(record) {
      record = Object.assign({}, record);
      if (!currentUser || !record.id || documentDeletes.has(record.storage_path) || activeCleanup.has(record.storage_path) ||
          String(record.user_id) !== String(currentUser.id) || !ownsStoragePath(currentUser.id, record.storage_path) ||
          String(record.trip_id ?? tripId) !== String(tripId) ||
          record.storage_path.split('/')[1] !== encodeURIComponent(String(tripId))) return;
      var deleteUserId = String(currentUser.id);
      var deleteEpoch = documentSessionEpoch;
      var current = documentAuthority(deleteUserId, deleteEpoch);
      if (!current() || !confirm('למחוק לצמיתות את המסמך מהענן? לא ניתן לבטל פעולה זו.')) return;
      documentDeletes.set(record.storage_path, { verifying: true });
      try {
        setStatus('מוחק/ת את המסמך…');
        var client = (await requireDocumentAccess(deleteUserId, deleteEpoch)).client;
        if (!client || !current() || uploadIntent(deleteUserId, record.storage_path)?.state === 'pending') {
          throw new Error('DOCUMENT_CLEANUP_UNCONFIRMED');
        }
        // Record intent before metadata removal so a lost response remains retryable.
        queuePendingCleanup(currentUser.id, record.storage_path);
        var metadataResult = await client.from('travel_documents').delete().eq('id', record.id).eq('user_id', deleteUserId).eq('storage_path', record.storage_path).eq('trip_id', tripId);
        if (!current()) return;
        if (metadataResult.error) return setStatus(databaseErrorMessage(metadataResult.error), true);

        // A successful DELETE can affect zero rows. Confirm this exact record is absent.
        var readback;
        try {
          readback = await client.from('travel_documents').select('id').eq('id', record.id).eq('user_id', deleteUserId).eq('storage_path', record.storage_path).eq('trip_id', tripId).limit(1);
        } catch (error) { /* Treat a failed read as unconfirmed and retain pending cleanup. */ }
        if (!current()) return;
        if (!readback || readback.error || !Array.isArray(readback.data) || readback.data.length) {
          setStatus('לא ניתן לאמת את מחיקת המסמך. בדוק את החיבור ונסה שוב.', true);
          return;
        }

        documentDeletes.get(record.storage_path).verifying = false;
        var removed = await flushPendingCleanup();
        if (!current()) return;
        if (readPendingCleanup(deleteUserId, true).indexOf(record.storage_path) >= 0) {
          setStatus('המסמך הוסר מהרשימה. ניקוי הקובץ המוצפן עדיין לא אומת.');
          await renderDocuments();
          return;
        }
        setStatus(removed?.has(record.storage_path) ? 'המסמך נמחק לצמיתות.' : 'המסמך הוסר מהרשימה.');
        await renderDocuments();
      } catch (error) {
        if (current()) setStatus(storageErrorMessage(error), true);
      } finally {
        documentDeletes.delete(record.storage_path);
      }
    }

    function requestDocumentUpload(categoryName) {
      if (uploadInProgress) return;
      if (!currentUser) {
        setStatus('יש להתחבר לפני העלאת מסמך.');
        authPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        var email = authForm.elements.email;
        if (email) email.focus({ preventScroll: true });
        return;
      }
      // Keep the current FileList and category until the user actually replaces them.
      pendingChoice = { current: uploadAuthority(), category: categoryName };
      openingChoice = true;
      try { input.click(); } finally { openingChoice = false; }
    }

    input.addEventListener('click', function (event) {
      if (!currentUser || uploadInProgress) { event.preventDefault(); return; }
      if (!openingChoice) pendingChoice = { current: uploadAuthority() };
    });
    input.addEventListener('cancel', function () { pendingChoice = null; });
    function selectionAllowed() {
      if (!selectedAuthority || selectedAuthority()) return true;
      input.value = '';
      setStatus('ההקשר השתנה. יש לבחור את המסמך מחדש.', true);
      return false;
    }

    vaultPickButtons.forEach(function (button) {
      button.addEventListener('click', function () { requestDocumentUpload(''); });
    });
    input.addEventListener('change', function () {
      var choice = pendingChoice;
      pendingChoice = null;
      var selectedFiles = [].slice.call(input.files || []);
      if (!selectedFiles.length) return;
      selectedAuthority = choice ? choice.current : uploadAuthority();
      if (!selectionAllowed()) return;
      if (choice && choice.category && [].slice.call(form.elements.category.options).some(function (option) {
        return option.value === choice.category;
      })) form.elements.category.value = choice.category;
      saveFiles(selectedFiles);
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (selectionAllowed()) saveFiles([].slice.call(input.files || []));
    });
    ['dragenter', 'dragover'].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.add('dragging'); });
    });
    ['dragleave', 'drop'].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.remove('dragging'); });
    });
    // A label activates its file input natively. Never open a second chooser here.
    drop.addEventListener('click', function (event) {
      if (!currentUser || uploadInProgress) event.preventDefault();
    });
    drop.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) requestDocumentUpload(null);
    });
    drop.addEventListener('drop', function (event) { saveFiles([].slice.call(event.dataTransfer.files || [])); });
    section.addEventListener('click', function (event) {
      var row = event.target.closest('[data-document-id]');
      if (!row || !row._documentRecord) return;
      if (event.target.closest('[data-open-document]')) openDocument(row._documentRecord, false);
      if (event.target.closest('[data-download-document]')) openDocument(row._documentRecord, true);
      if (event.target.closest('[data-delete-document]')) deleteDocument(row._documentRecord);
    });
    section.querySelectorAll('.doc-row button').forEach(function (templateButton) {
      templateButton.addEventListener('click', function () {
        var categoryName = templateButton.closest('.doc-row').dataset.documentCategory;
        requestDocumentUpload(categoryName);
      });
    });

    var authEventVersion = 0;
    if (authV2) await cloud.onAuthChange(function (_event, session) { authEventVersion += 1; applySession(session); });
    else client.auth.onAuthStateChange(function (_event, session) { authEventVersion += 1; applySession(session); });
    window.addEventListener('online', function () { if (currentUser) flushPendingCleanup(); });
    var initialAuthVersion = authEventVersion;
    var sessionResult = authV2 ? { data: { session: await cloud.getSession() } } : await client.auth.getSession();
    if (initialAuthVersion === authEventVersion) await applySession(sessionResult.data.session);
  }

  async function deriveKey(passphrase, salt, usage) {
    var material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, [usage]);
  }

  async function readSelectedFile(file) {
    try {
      return await file.arrayBuffer();
    } catch (error) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(reader.error || error); };
        reader.onabort = function () { reject(new Error('FILE_SELECTION_ABORTED')); };
        try { reader.readAsArrayBuffer(file); } catch (fallbackError) { reject(fallbackError); }
      });
    }
  }

  async function encryptedUploadDigest(blob) {
    if (!blob.arrayBuffer || typeof crypto === 'undefined' || !crypto.subtle?.digest) return '';
    var digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return bytesToBase64(new Uint8Array(digest));
  }

  async function encryptBytes(bytes, passphrase, salt, iv, additionalData) {
    salt = salt || crypto.getRandomValues(new Uint8Array(16));
    iv = iv || crypto.getRandomValues(new Uint8Array(12));
    var key = await deriveKey(passphrase, salt, 'encrypt');
    var encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv, ...(additionalData ? {additionalData:additionalData} : {}) }, key, bytes);
    return { blob: new Blob([encrypted], { type: 'application/octet-stream' }), salt: salt, iv: iv };
  }

  async function decryptBlob(blob, passphrase, salt, iv, mimeType, additionalData) {
    var key = await deriveKey(passphrase, salt, 'decrypt');
    var decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv, ...(additionalData ? {additionalData:additionalData} : {}) }, key, await blob.arrayBuffer());
    return new Blob([decrypted], { type: mimeType || 'application/octet-stream' });
  }

  function bytesToBase64(bytes) {
    var binary = '';
    bytes.forEach(function (byte) { binary += String.fromCharCode(byte); });
    return btoa(binary);
  }
  function base64ToBytes(value) {
    var binary = atob(value || '');
    return Uint8Array.from(binary, function (character) { return character.charCodeAt(0); });
  }
  function sanitizeFileName(value) { return String(value || 'document').normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'document'; }
  function categoryForTitle(value) { return storedCategoryForGroup(groupForCategory(value)); }
  function formatSize(bytes) { bytes = Number(bytes || 0); if (bytes < 1024) return bytes + ' B'; if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'; return (bytes / 1048576).toFixed(1) + ' MB'; }
  function iconFor(type) { type = type || ''; if (type.includes('pdf')) return 'fa-file-pdf'; if (type.includes('image')) return 'fa-file-image'; if (type.includes('word')) return 'fa-file-word'; if (type.includes('sheet') || type.includes('excel')) return 'fa-file-excel'; return 'fa-file-lines'; }
  function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; }); }
  function authRedirectUrl(hash) { var local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname); var base = local ? new URL(location.pathname.replace(/^\//, ''), 'https://lioracl.github.io/travelmate/') : new URL(location.pathname, location.origin); base.search = location.search; base.hash = hash || ''; return base.href; }
  function authErrorMessage(error) { var message = String(error && (error.message || error.code) || ''); if (/email not confirmed/i.test(message)) return 'החשבון עדיין לא אומת. לחץ על „לא קיבלתי מייל” כדי לשלוח שוב.'; if (/email address not authorized/i.test(message)) return 'Supabase אינו מורשה לשלוח לכתובת הזו. יש להגדיר SMTP פרטי או להשתמש בכתובת של חבר צוות הפרויקט.'; if (/rate limit|too many requests|over_email_send_rate_limit/i.test(message)) return 'הגעת למגבלת השליחה של Supabase. המתן כשעה ונסה שוב.'; if (/invalid login/i.test(message)) return 'כתובת הדוא״ל או סיסמת החשבון אינן נכונות.'; if (/already registered/i.test(message)) return 'כבר קיים חשבון עם כתובת זו. נסה להתחבר או שלח שוב את מייל האימות.'; if (/password/i.test(message)) return 'הסיסמה חייבת להכיל לפחות 8 תווים.'; return 'הפעולה נכשלה: ' + (message || 'נסה שוב בעוד רגע.'); }
  function databaseErrorMessage(error) { var message = String(error && error.message || ''); if (/travel_documents|schema cache|does not exist/i.test(message)) return 'הכספת עדיין לא הופעלה ב־Supabase. יש להריץ את קובץ ההגדרה ב־SQL Editor.'; return 'לא ניתן לקרוא כרגע את רשימת המסמכים.'; }
  async function requirePrivateStorageAccess() {
    if (window.TravelMateCloud && window.TravelMateCloud.getPrivateStorageSession) return window.TravelMateCloud.getPrivateStorageSession();
    if (window.TravelMateCloud && window.TravelMateCloud.isAuthV2 && window.TravelMateCloud.isAuthV2()) throw new Error('STORAGE_CLOUD_UNAVAILABLE');
    if (!window.TravelMateCloud || !window.TravelMateCloud.getClient) { var unavailable = new Error('STORAGE_CLOUD_UNAVAILABLE'); unavailable.code = 'STORAGE_CLOUD_UNAVAILABLE'; throw unavailable; }
    var storageClient = await window.TravelMateCloud.getClient();
    var result = await storageClient.auth.getSession();
    if (result.error) throw result.error;
    if (!result.data.session || !result.data.session.user) { var error = new Error('STORAGE_SIGN_IN_REQUIRED'); error.code = 'STORAGE_SIGN_IN_REQUIRED'; throw error; }
    return { client: storageClient, session: result.data.session };
  }
  function secureObjectId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    var bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    return Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
  }
  function storageErrorMessage(error) { var quota = String(error && (error.code || error.error || error.message) || ''); if (/EntityTooLarge|exceed.*(?:size|limit)|(?:size|limit).*exceed|413/i.test(quota)) return 'הקובץ המוצפן חורג ממגבלת האחסון. בחר קובץ קטן יותר ונסה שוב.'; if (/quota|capacity|storage.*full|insufficient.*storage/i.test(quota)) return 'אין כרגע מספיק מקום באחסון הענן. הקובץ לא נשמר; אפשר לנסות שוב כשהאחסון יהיה זמין.'; var message = String(error && (error.message || error.code || error.name) || ''); if (/requested file|directory could not be found|NotFoundError|FILE_SELECTION_ABORTED/i.test(message)) return 'הקובץ שבחרת לא היה זמין לקריאה. בחר אותו שוב מתוך „קבצים” או „הורדות” במכשיר.'; if (/MFA_REQUIRED/i.test(message)) return 'כדי לגשת למסמכים אישיים יש להשלים אימות דו־שלבי. פתח את ההגדרות, השלם אימות ונסה שוב.'; if (/STORAGE_SIGN_IN_REQUIRED|JWT|session/i.test(message)) return 'ההתחברות פגה. התחבר מחדש ולאחר מכן נסה להעלות שוב.'; if (/STORAGE_CLOUD_UNAVAILABLE/i.test(message)) return 'שירות הענן עדיין לא נטען. רענן את האפליקציה ונסה שוב.'; if (/bucket|not found/i.test(message)) return 'תיקיית המסמכים הפרטית עדיין לא הוגדרה ב־Supabase.'; if (/mime|content.?type/i.test(message)) return 'סוג הקובץ אינו מורשה עדיין באחסון. הפעל את עדכון ההעלאות ב־Supabase ונסה שוב.'; if (/row-level security|unauthorized|permission|403/i.test(message)) return 'האחסון דחה את ההרשאה. השלם אימות דו־שלבי או התחבר מחדש ונסה שוב.'; if (/network|fetch|timeout/i.test(message)) return 'החיבור לענן נכשל. בדוק את הרשת ונסה שוב.'; return 'הפעולה מול האחסון נכשלה: ' + (message || 'נסה שוב.'); }


  var INDEX_VERSION = 1;
  var INDEX_ITERATIONS = 600000;
  var INDEX_LEASE_MS = 5 * 60 * 1000;
  var INDEX_MARKER = 'travelmate:vault-index-proof-v1!';

  function indexError(code) {
    return Object.assign(new Error(code), { code: code });
  }

  function indexAvailable() {
    // The isolated candidate is enabled only for a deliberately selected local
    // backend. A production connection requires a separate activation review.
    try {
      var endpoint = new URL(window.TRAVELMATE_SUPABASE?.url);
      return endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1' && !endpoint.username && !endpoint.password;
    } catch (_) { return false; }
  }

  function parseIndexStatus(value) {
    if (!value || !['EMPTY', 'LEGACY_PENDING_ENROLLMENT', 'UNKNOWN', 'READY'].includes(value.state)) throw indexError('UNAVAILABLE');
    if (value.state === 'READY' && !validIndexRevision(value.revision)) throw indexError('UNAVAILABLE');
    return value;
  }

  function validIndexRevision(value) {
    return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
  }

  function indexSession(session, owner) {
    var claims;
    try {
      var base64 = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      claims = JSON.parse(atob(base64));
    } catch (_) { throw indexError('CONTEXT_CHANGED'); }
    // This is lineage of the broker-validated session. The JWT payload is not
    // an independent authorization decision.
    if (session.user?.id !== owner || claims.sub !== owner ||
        typeof claims.session_id !== 'string' || !claims.session_id || !Number.isFinite(claims.exp) ||
        claims.exp * 1000 <= Date.now()) throw indexError('CONTEXT_CHANGED');
    return { id: claims.session_id, until: claims.exp * 1000, aal: claims.aal };
  }

  function indexPassword(passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length < 15 || passphrase.length > 128 || !passphrase.trim()) {
      throw indexError('PASSWORD_INVALID');
    }
  }

  async function indexKey(passphrase, salt, usage) {
    indexPassword(passphrase);
    var bytes = new TextEncoder().encode(passphrase), material;
    try { material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']); }
    finally { bytes.fill(0); }
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: INDEX_ITERATIONS, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, [usage]
    );
  }

  function indexCipherParams(iv, identity) {
    return {
      name: 'AES-GCM',
      iv: iv,
      additionalData: new TextEncoder().encode(JSON.stringify(['travelmate-vault-index', INDEX_VERSION, identity.ownerId, identity.tripId]))
    };
  }

  async function sealIndex(passphrase, identity) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    var key = await indexKey(passphrase, salt, 'encrypt');
    var proof = new TextEncoder().encode(INDEX_MARKER);
    try {
      var cipher = await crypto.subtle.encrypt(indexCipherParams(iv, identity), key, proof);
      return { version: INDEX_VERSION, salt: bytesToBase64(salt), iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(cipher)) };
    } finally { proof.fill(0); }
  }

  async function proveIndex(verifier, passphrase, identity) {
    if (!verifier || verifier.version !== INDEX_VERSION ||
        typeof verifier.salt !== 'string' || verifier.salt.length !== 24 ||
        typeof verifier.iv !== 'string' || verifier.iv.length !== 16 ||
        typeof verifier.data !== 'string' || verifier.data.length !== 64) throw indexError('UNAVAILABLE');
    var salt, iv, cipher;
    try {
      salt = base64ToBytes(verifier.salt);
      iv = base64ToBytes(verifier.iv);
      cipher = base64ToBytes(verifier.data);
    } catch (_) { throw indexError('UNAVAILABLE'); }
    if (salt.length !== 16 || iv.length !== 12 || cipher.length !== 48) throw indexError('UNAVAILABLE');
    var key = await indexKey(passphrase, salt, 'decrypt'), proof;
    try { proof = new Uint8Array(await crypto.subtle.decrypt(indexCipherParams(iv, identity), key, cipher)); }
    catch (_) { throw indexError('PASSWORD_INVALID'); }
    var expected = new TextEncoder().encode(INDEX_MARKER), valid = proof.length === expected.length;
    valid = proof.every(function (value, i) { return value === expected[i]; }) && valid;
    proof.fill(0);
    if (!valid) throw indexError('UNAVAILABLE');
  }

  function createIndexAccess(identity, signal) {
    var scope = { userId: identity.userId, ownerId: identity.ownerId, tripId: identity.tripId, epoch: identity.epoch };
    var cloud = window.TravelMateCloud, generation = cloud?.currentIdentityGeneration?.();
    var backend = window.TRAVELMATE_SUPABASE?.url;
    var disposed = false, operation = null, lease = null, leaseWatch = null;

    function lock() {
      operation?.abort(); operation = null; lease = null;
      leaseWatch?.unsubscribe(); leaseWatch = null;
    }
    function dispose() { disposed = true; lock(); }
    if (signal?.aborted) dispose();
    else signal?.addEventListener('abort', dispose, { once: true });

    function check() {
      var admitted = window.TravelMateNext25Source?.snapshot();
      var trip = window.TravelMateTripStore?.getTrip(scope.tripId, scope.ownerId);
      if (disposed || !indexAvailable() || window.TRAVELMATE_SUPABASE?.url !== backend || window.TravelMateCloud !== cloud || !Number.isSafeInteger(generation) ||
          scope.userId !== scope.ownerId || cloud?.currentUserId?.() !== scope.userId ||
          cloud?.currentIdentityGeneration?.() !== generation || !admitted ||
          !['userId', 'ownerId', 'tripId', 'epoch'].every(function (key) { return admitted[key] === scope[key]; }) ||
          new URLSearchParams(location.search).get('id') !== scope.tripId ||
          !trip || String(trip.id) !== scope.tripId || String(trip.ownerId) !== scope.ownerId ||
          trip.deletedAt || trip.deleted_at) throw indexError('CONTEXT_CHANGED');
    }

    function checkOperation(op) {
      check();
      if (operation !== op || op.signal.aborted) throw indexError('STALE');
    }

    async function privateSession(op, expected) {
      checkOperation(op);
      if (typeof cloud?.getPrivateStorageSession !== 'function') throw indexError('UNAVAILABLE');
      var access = await cloud.getPrivateStorageSession();
      checkOperation(op);
      if (!access?.client || typeof access.client.rpc !== 'function') throw indexError('UNAVAILABLE');
      var token = indexSession(access.session, scope.ownerId);
      if (expected && (token.id !== expected.id || token.aal !== expected.aal)) throw indexError('CONTEXT_CHANGED');
      return { client: access.client, token: token };
    }

    async function query(request, op) {
      checkOperation(op);
      var response = await (typeof request.abortSignal === 'function' ? request.abortSignal(op.signal) : request);
      checkOperation(op);
      if (!response || response.error) throw indexError('UNAVAILABLE');
      return response.data;
    }

    function rpc(access, op, action, verifier) {
      checkOperation(op);
      var args = { p_trip_id: scope.tripId };
      if (verifier) args.p_verifier = verifier;
      return query(access.client.rpc(action, args), op);
    }

    async function run(action) {
      operation?.abort();
      var op = operation = new AbortController();
      try { return await action(op); }
      catch (error) {
        if (operation === op) lock();
        throw error;
      } finally {
        if (operation === op) operation = null;
      }
    }

    function getStatus(access, op) { return rpc(access, op, 'tm069_status').then(parseIndexStatus); }

    function status() {
      return run(async function (op) {
        var access = await privateSession(op);
        var result = await getStatus(access, op);
        await privateSession(op, access.token);
        return result.state;
      });
    }

    function initialize(passphrase, confirmation) {
      lock();
      return run(async function (op) {
        indexPassword(passphrase);
        if (passphrase !== confirmation) throw indexError('PASSWORD_INVALID');
        confirmation = '';
        var access = await privateSession(op);
        if ((await getStatus(access, op)).state !== 'EMPTY') throw indexError('NOT_EMPTY');
        var verifier = await sealIndex(passphrase, scope);
        access = await privateSession(op, access.token);
        var result;
        try { result = parseIndexStatus(await rpc(access, op, 'tm069_initialize', verifier)); }
        catch (error) {
          access = await privateSession(op, access.token);
          result = await getStatus(access, op);
          if (result.state !== 'READY') throw error;
        }
        if (result.state !== 'READY') throw indexError('NOT_EMPTY');
        var saved = await rpc(access, op, 'tm069_verifier');
        if (saved?.revision !== result.revision) throw indexError('UNAVAILABLE');
        await proveIndex(saved, passphrase, scope);
        passphrase = '';
        await privateSession(op, access.token);
        return 'READY';
      });
    }

    function unlock(passphrase) {
      lock();
      return run(async function (op) {
        var access = await privateSession(op);
        var result = await getStatus(access, op);
        if (result.state !== 'READY') throw indexError('LOCKED');
        var verifier = await rpc(access, op, 'tm069_verifier');
        if (verifier?.revision !== result.revision) throw indexError('UNAVAILABLE');
        await proveIndex(verifier, passphrase, scope);
        passphrase = '';
        var latest = await privateSession(op, access.token);
        var confirmed = await getStatus(latest, op);
        if (confirmed.state !== 'READY' || confirmed.revision !== result.revision) throw indexError('LOCKED');
        latest = await privateSession(op, access.token);
        lease = { revision: result.revision, token: latest.token, until: Math.min(latest.token.until, Date.now() + INDEX_LEASE_MS) };
      });
    }

    function watch(onRevoked) {
      var grant = lease;
      function inspect(event, session) {
        if (lease !== grant || !grant) return;
        var token;
        try { check(); token = indexSession(session, scope.ownerId); }
        catch (_) { lock(); onRevoked(); return; }
        if (event === 'SIGNED_OUT' || (token.id !== grant.token.id || token.aal !== grant.token.aal)) { lock(); onRevoked(); }
      }
      if (typeof cloud.onAuthChange !== 'function') return;
      Promise.resolve().then(function () { if (lease === grant) return cloud.onAuthChange(inspect); }).then(function (result) {
        var subscription = result?.data?.subscription;
        if (lease !== grant) subscription?.unsubscribe();
        else if (result?.error || !subscription?.unsubscribe) { lock(); onRevoked(); }
        else leaseWatch = subscription;
      }, function () { if (lease === grant) { lock(); onRevoked(); } });
    }

    function expiresAt() {
      if (!lease || Date.now() >= lease.until) return 0;
      try { check(); return lease.until; }
      catch (_) { return 0; }
    }

    function read() {
      return run(async function (op) {
        if (!expiresAt()) throw indexError('LOCKED');
        var grant = lease, rows = [], size = 100;
        async function authorized() {
          if (lease !== grant || !expiresAt()) throw indexError('LOCKED');
          var access = await privateSession(op, grant.token);
          var status = await getStatus(access, op);
          if (lease !== grant || !expiresAt() || status.state !== 'READY' || status.revision !== grant.revision) throw indexError('LOCKED');
          return privateSession(op, grant.token);
        }
        var access = await authorized();
        for (var start = 0; ; start += size) {
          checkOperation(op);
          var page = await query(access.client.from('travel_documents').select('file_name,category,user_id,trip_id')
            .eq('user_id', scope.ownerId).eq('trip_id', scope.tripId).order('id').range(start, start + size - 1), op);
          access = await authorized();
          if (!Array.isArray(page) || page.length > size) throw indexError('UNAVAILABLE');
          page.forEach(function (row) {
            if (row.user_id !== scope.ownerId || row.trip_id !== scope.tripId) throw indexError('FOREIGN_ROW');
            if (typeof row.file_name !== 'string' || typeof row.category !== 'string') throw indexError('UNAVAILABLE');
            rows.push({ name: row.file_name, category: row.category });
          });
          if (page.length < size) return rows;
        }
      });
    }

    return Object.freeze({ status: status, initialize: initialize, unlock: unlock, read: read, lock: lock, watch: watch,
      isOpen: function () { return Boolean(expiresAt()); }, expiresAt: expiresAt });
  }

  var LOCAL_DOCUMENTS_DB = 'travelmate-private-document-ciphertext';
  var LOCAL_DOCUMENTS_STORE = 'documents';
  var LOCAL_DOCUMENT_FILES = /\.(?:pdf|png|jpe?g|webp|heic|heif|docx?|xlsx?|pptx?|csv|txt)$/i;
  var LOCAL_DOCUMENT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

  function localDocumentDatabase(create) {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open(LOCAL_DOCUMENTS_DB, 1), missing = false, blocked = false;
      request.onupgradeneeded = function () {
        if (!create) { missing = true; request.transaction.abort(); return; }
        request.result.createObjectStore(LOCAL_DOCUMENTS_STORE);
      };
      request.onblocked = function () { blocked = true; reject(indexError('UNAVAILABLE')); };
      request.onerror = function () { if (missing) resolve(null); else reject(indexError('UNAVAILABLE')); };
      request.onsuccess = function () {
        var database = request.result;
        if (blocked) { database.close(); return; }
        database.onversionchange = function () { database.close(); };
        resolve(database);
      };
    });
  }

  function localDocumentTransaction(database, mode, signal, start) {
    return new Promise(function (resolve, reject) {
      if (signal.aborted) { reject(indexError('STALE')); return; }
      var transaction = mode === 'readwrite'
        ? database.transaction(LOCAL_DOCUMENTS_STORE, mode, { durability: 'strict' })
        : database.transaction(LOCAL_DOCUMENTS_STORE, mode);
      var value, failure;
      function abort() { try { transaction.abort(); } catch (_) {} }
      function clear() { signal.removeEventListener('abort', abort); }
      signal.addEventListener('abort', abort, { once: true });
      transaction.oncomplete = function () { clear(); resolve(value); };
      transaction.onabort = function () { clear(); reject(failure || indexError(signal.aborted ? 'STALE' : 'UNAVAILABLE')); };
      try { start(transaction.objectStore(LOCAL_DOCUMENTS_STORE), function (result) { value = result; }); }
      catch (error) { failure = error; abort(); }
    });
  }

  function localDocumentFrame(file, metadata) {
    var name = typeof metadata?.name === 'string' ? metadata.name.trim() : '';
    var category = metadata?.category, note = metadata?.note;
    if (!(file instanceof File) || !LOCAL_DOCUMENT_FILES.test(file.name) || !file.size ||
        !name || name.length > 120 || typeof note !== 'string' || note.length > 180 ||
        !DOCUMENT_GROUPS.slice(0, -1).includes(category)) throw indexError('DOCUMENT_INVALID');
    var suffix = file.name.match(LOCAL_DOCUMENT_FILES)[0].toLowerCase();
    var filename = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/,'');
    if (!filename) throw indexError('DOCUMENT_INVALID');
    if (!filename.toLowerCase().endsWith(suffix)) filename += suffix;
    var fields = { name: name, category: category, note: note, filename: filename };
    var header = new TextEncoder().encode(JSON.stringify(fields));
    var size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, header.length);
    if (file.size + header.length + 20 > MAX_FILE_SIZE) throw indexError('DOCUMENT_INVALID');
    return new Blob([size, header, file]);
  }

  async function openLocalFiles(scope, current) {
    if (!window.isSecureContext || !window.indexedDB || !crypto.subtle || !scope?.signal ||
        typeof scope.passphrase !== 'function' || typeof current !== 'function') throw indexError('UNAVAILABLE');
    var owner = scope.ownerId, tripId = scope.tripId, cloud = window.TravelMateCloud, store = window.TravelMateTripStore;
    var related=scope.relation && Object.freeze({kind:scope.relation.kind,itemId:scope.relation.itemId});
    var generation = cloud?.currentIdentityGeneration?.(), ended = new AbortController(), subscription, timer, token;
    var allowedOrigins = ['travelmate:account-context-changed','travelmate:canonical-trip-replaced','travelmate:trip-write-forbidden','pagehide'];
    function dispose() {
      ended.abort();clearTimeout(timer);subscription?.unsubscribe();subscription=null;
      scope.signal.removeEventListener('abort', dispose);
    }
    function check(signal) {
      try { checkAccess(signal); }
      catch (error) { dispose();throw error; }
    }
    function checkAccess(signal) {
      var admitted = window.TravelMateNext25Source?.snapshot(), trip = store?.getTrip(tripId, owner);
      const route = new URLSearchParams(location.search);
      const matchesTrip = id => ['number','string'].includes(typeof id) && String(id) === tripId;
      if (ended.signal.aborted || scope.signal.aborted || signal?.aborted || !current() ||
          !owner || owner !== scope.userId || !tripId || cloud !== window.TravelMateCloud || store !== window.TravelMateTripStore ||
          !Number.isSafeInteger(generation) || generation !== cloud.currentIdentityGeneration() ||
          cloud.currentUserId?.() !== owner || !admitted || admitted.epoch !== scope.epoch ||
          admitted.ownerId !== owner || admitted.userId !== owner || !matchesTrip(admitted.tripId) ||
          typeof tripId !== 'string' || tripId.trim() !== tripId || route.getAll('id').length !== 1 || route.get('id') !== tripId ||
          (route.has('owner') && (route.getAll('owner').length !== 1 || route.get('owner') !== owner)) || !trip ||
          trip.ownerId !== owner || !matchesTrip(trip.id) || trip.deleted || trip.deletedAt || trip.deleted_at || trip.deletePending ||
          (token && token.until <= Date.now())) throw indexError('CONTEXT_CHANGED');
    }
    async function authorize(signal) {
      check(signal);
      try {
        var access = await cloud.getPrivateStorageSession();
        check(signal);
        var verified = indexSession(access?.session, owner);
        if (token && (verified.id !== token.id || verified.aal !== token.aal)) throw indexError('CONTEXT_CHANGED');
        if (token && verified.until < token.until) limitSession(verified);
        return verified;
      } catch (error) {
        // Stop using this file picker and retire its private UI as soon as proof is lost.
        dispose();throw error;
      }
    }
    function limitSession(next) {
      if (token && next.until > token.until) return;
      token = next;
      clearTimeout(timer);
      timer = setTimeout(dispose,Math.max(0,Math.min(token.until-Date.now(),2147483647)));
    }
    function aad(id) {
      return new TextEncoder().encode(JSON.stringify(['travelmate-local-document-v1',owner,tripId,id]));
    }
    function key(id) { return [owner,tripId,id]; }
    function operation(signal) { return signal ? AbortSignal.any([signal,ended.signal]) : ended.signal; }
    function password() { var value = scope.passphrase();indexPassword(value);return value; }
    function pick(signal) {
      check(signal);
      signal = operation(signal);
      return new Promise(function (resolve, reject) {
        var input = document.createElement('input');
        input.type = 'file';input.hidden = true;
        input.accept = '.pdf,.png,.jpg,.jpeg,.webp,.heic,.heif,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt';
        function finish(file, error) {
          signal.removeEventListener('abort', abort);
          input.value = '';input.remove();
          if (error) reject(error);else resolve(file);
        }
        function abort() { finish(null, indexError('STALE')); }
        signal.addEventListener('abort', abort, { once: true });
        input.addEventListener('cancel', function () { finish(null); }, { once: true });
        input.addEventListener('change', function () {
          try { check(signal);finish(input.files?.[0] || null); }
          catch (error) { finish(null,error); }
        }, { once: true });
        document.body.append(input);
        try { input.click(); } catch (error) { finish(null,error); }
      });
    }
    async function readRow(database, id, signal) {
      return localDocumentTransaction(database,'readonly',signal,function (records, settle) {
        var get = records.get(key(id));
        get.onsuccess = function () { settle(get.result); };
      });
    }
    async function verifyRow(row, id) {
      if (!row || row.version !== 1 || row.id !== id ||
          !(row.blob instanceof Blob) || !row.salt || !row.iv ||
          row.digest !== await encryptedUploadDigest(row.blob)) throw indexError('DOCUMENT_UNAVAILABLE');
      return row;
    }
    async function commit(file, metadata, attemptId, signal) {
      if (!LOCAL_DOCUMENT_ID.test(attemptId)) throw indexError('DOCUMENT_INVALID');
      signal = operation(signal);
      await authorize(signal);
      var frame = localDocumentFrame(file, metadata), secret = password();
      var data = await frame.arrayBuffer(), contentHash, encrypted;
      try {
        contentHash = await crypto.subtle.digest('SHA-256', data);
        encrypted = await encryptBytes(data, secret, undefined, undefined, aad(attemptId));
      } finally { new Uint8Array(data).fill(0); }
      var row = { id: attemptId, version: 1, blob: encrypted.blob, salt: encrypted.salt, iv: encrypted.iv,
        digest: await encryptedUploadDigest(encrypted.blob) };
      await authorize(signal);
      var database = await localDocumentDatabase(true);
      try {
        check(signal);
        var inserted = await localDocumentTransaction(database,'readwrite',signal,function (records, settle) {
          var get = records.get(key(attemptId));
          get.onsuccess = function () {
            if (get.result) { settle(false); return; }
            try { check(signal); }
            catch (_) { get.transaction.abort();return; }
            var add = records.add(row,key(attemptId));
            add.onsuccess = function () { settle(true); };
          };
        });
        await authorize(signal);
        var saved = await verifyRow(await readRow(database,attemptId,signal),attemptId);
        if (inserted && saved.digest !== row.digest) throw indexError('DOCUMENT_UNAVAILABLE');
        var plain = await decryptBlob(saved.blob,secret,saved.salt,saved.iv,undefined,aad(attemptId));
        var verifiedHash = await crypto.subtle.digest('SHA-256', await plain.arrayBuffer());
        if (bytesToBase64(new Uint8Array(contentHash)) !== bytesToBase64(new Uint8Array(verifiedHash)))
          throw indexError('DOCUMENT_CONFLICT');
        await authorize(signal);
        return Object.freeze({ id: attemptId, version: 1, status: 'COMMITTED', replay: !inserted });
      } finally { secret='';database.close(); }
    }
    async function readLocalDocument(database,id,secret,signal,supplied) {
      var row = await verifyRow(supplied || await readRow(database,id,signal),id);
      await authorize(signal);
      var plain = await decryptBlob(row.blob,secret,row.salt,row.iv,undefined,aad(id));
      var length = new DataView(await plain.slice(0,4).arrayBuffer()).getUint32(0);
      if (length > 4096 || plain.size <= length+4) throw indexError('DOCUMENT_UNAVAILABLE');
      var metadata = JSON.parse(await plain.slice(4,length+4).text());
      await authorize(signal);
      var bytes = plain.slice(length+4,plain.size,'application/octet-stream');
      function download() {
        check(signal);
        var url = URL.createObjectURL(bytes), link = document.createElement('a');
        function revoke(){ URL.revokeObjectURL(url);signal.removeEventListener('abort',revoke); }
        signal.addEventListener('abort',revoke,{once:true});
        try { link.href=url;link.download=metadata.filename;document.body.append(link);link.click(); }
        finally { link.remove();setTimeout(revoke,0); }
      }
      return Object.freeze({ id:id, filename:metadata.filename, blob:bytes, download:download });
    }
    async function retrieve(id,signal) {
      if (!LOCAL_DOCUMENT_ID.test(id)) throw indexError('DOCUMENT_INVALID');
      signal = operation(signal);
      await authorize(signal);
      var secret=password(), database=await localDocumentDatabase(false);
      if(!database)throw indexError('DOCUMENT_UNAVAILABLE');
      try{return await readLocalDocument(database,id,secret,signal);}
      finally{secret='';database.close();}
    }
    function relationTarget(signal) {
      check(signal);
      var relation=related;
      if(!relation || typeof relation.itemId!=='string' || !relation.itemId || relation.itemId.length>200)
        throw indexError('RELATION_UNAVAILABLE');
      var trip=store.getTrip(tripId,owner);
      if(relation.kind==='transportActivity'){
        if(!window.TravelMateTransportSegments?.contains(trip,relation.itemId))throw indexError('RELATION_UNAVAILABLE');
      }else{
        var lodging=window.TravelMateLodging41Source?.snapshot();
        if(!['activity','savedPlace'].includes(relation.kind) || !lodging || lodging.ownerId!==owner ||
           lodging.tripId!==tripId || lodging.epoch!==scope.epoch ||
           lodging.places.filter(item=>item.kind===relation.kind && item.id===relation.itemId).length!==1)
          throw indexError('RELATION_UNAVAILABLE');
      }
      return relation;
    }
    async function relationLocation(signal) {
      var item=relationTarget(signal);
      var data=new TextEncoder().encode(JSON.stringify(['item-document-v1',owner,tripId,item.kind,item.itemId]));
      var digest=bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
      relationTarget(signal);
      return { data, digest, key:[['item-document-v1'],owner,tripId,digest] };
    }
    function readLink(database,link,signal) {
      return localDocumentTransaction(database,'readonly',signal,function(records,settle){
        var result=records.get(link.key);
        result.onsuccess=function(){settle(result.result);};
      });
    }
    async function linkDocumentId(row,link,secret,signal) {
      var verified=await verifyRow(row,link.digest);
      relationTarget(signal);
      var plain=await decryptBlob(verified.blob,secret,verified.salt,verified.iv,undefined,link.data);
      var id=await plain.text();
      if(!LOCAL_DOCUMENT_ID.test(id))throw indexError('RELATION_UNAVAILABLE');
      return id;
    }
    async function relationStatus(signal) {
      signal=operation(signal);
      await authorize(signal);
      var link=await relationLocation(signal), database=await localDocumentDatabase(false);
      if(!database)return 'UNLINKED';
      try {
        var row=await readLink(database,link,signal);
        await authorize(signal);relationTarget(signal);
        return row?'LINK_RECORDED':'UNLINKED';
      }finally{database.close();}
    }
    async function linkDocument(id,signal) {
      if(!LOCAL_DOCUMENT_ID.test(id))throw indexError('DOCUMENT_INVALID');
      signal=operation(signal);
      await authorize(signal);
      var link=await relationLocation(signal), secret=password();
      var database=await localDocumentDatabase(false);
      if(!database)throw indexError('DOCUMENT_UNAVAILABLE');
      try {
        var target=await verifyRow(await readRow(database,id,signal),id);
        // Establish only links whose target is already durably decryptable.
        await readLocalDocument(database,id,secret,signal,target);
        var encrypted=await encryptBytes(new TextEncoder().encode(id),secret,undefined,undefined,link.data);
        var row={id:link.digest,version:1,blob:encrypted.blob,salt:encrypted.salt,iv:encrypted.iv,
          digest:await encryptedUploadDigest(encrypted.blob)};
        await authorize(signal);relationTarget(signal);
        await localDocumentTransaction(database,'readwrite',signal,function(records,settle){
          var document=records.get(key(id));
          document.onsuccess=function(){
            try{relationTarget(signal);}catch(_){document.transaction.abort();return;}
            if(document.result?.digest!==target.digest){document.transaction.abort();return;}
            var existing=records.get(link.key);
            existing.onsuccess=function(){
              try{relationTarget(signal);}catch(_){existing.transaction.abort();return;}
              if(existing.result){settle(false);return;}
              var add=records.add(row,link.key);
              add.onsuccess=function(){settle(true);};
            };
          };
        });
        await authorize(signal);
        var saved=await readLink(database,link,signal);
        if(await linkDocumentId(saved,link,secret,signal)!==id)throw indexError('RELATION_CONFLICT');
        await authorize(signal);relationTarget(signal);
        return 'LINKED';
      }finally{secret='';database.close();}
    }
    async function retrieveRelated(signal) {
      signal=operation(signal);
      await authorize(signal);
      var link=await relationLocation(signal), secret=password(), database=await localDocumentDatabase(false);
      if(!database)throw indexError('RELATION_UNLINKED');
      try {
        var row=await readLink(database,link,signal);
        if(!row)throw indexError('RELATION_UNLINKED');
        var id=await linkDocumentId(row,link,secret,signal), target=await readRow(database,id,signal);
        if(!target)throw indexError('RELATION_DOCUMENT_MISSING');
        var result=await readLocalDocument(database,id,secret,signal,target);
        relationTarget(signal);
        return Object.freeze({download:function(){relationTarget(signal);result.download();}});
      }finally{secret='';database.close();}
    }
    async function list(signal) {
      signal = operation(signal);
      await authorize(signal);
      var database = await localDocumentDatabase(false);
      if (!database) return [];
      try {
        var ids = await localDocumentTransaction(database,'readonly',signal,function (records,settle) {
          var range = IDBKeyRange.bound(key(''),key('\uffff')), request = records.getAllKeys(range);
          request.onsuccess = function () { settle(request.result.map(function (value) { return value[2]; })); };
        });
        await authorize(signal);
        return ids;
      } finally {database.close();}
    }
    scope.signal.addEventListener('abort', dispose, { once: true });
    allowedOrigins.forEach(function (name) {window.addEventListener(name,dispose,{signal:ended.signal});});
    function recheckProjection() {
      try { check(); } catch (_) { /* check already retired this access */ }
    }
    for (const name of ['travelmate:trip-synced','travelmate:local-trips-updated']) {
      window.addEventListener(name,recheckProjection,{signal:ended.signal});
    }
    window.addEventListener('storage',function (event) {
      if (!event.isTrusted || ended.signal.aborted) return;
      try {
        if (event.storageArea!==window.localStorage) return;
        // Cross-tab notifications invalidate the view. Never deserialize a peer's event value.
        if (event.key===null || cloud.cacheChangeType(event.key)) recheckProjection();
      } catch (_) { dispose(); }
    },{signal:ended.signal});
    try {
      token = await authorize();
      function observe(event, session) {
        try {
          var next = indexSession(session,owner);check();
          if (event === 'SIGNED_OUT' || token.id !== next.id || token.aal !== next.aal) dispose();
          else if (next.until < token.until) limitSession(next);
        } catch (_) { dispose(); }
      }
      var watching = await cloud.onAuthChange(observe,observe);
      subscription = watching?.data?.subscription;
      if (!subscription?.unsubscribe) throw indexError('UNAVAILABLE');
      check();
      limitSession(token);
      return Object.freeze({pick:pick,commit:commit,retrieve:retrieve,list:list,dispose:dispose,signal:ended.signal,
        relationStatus:relationStatus,linkDocument:linkDocument,retrieveRelated:retrieveRelated});
    } catch (error) { dispose();throw error; }
  }

  window.TravelMateVaultLocal = Object.freeze({openLocalFiles:openLocalFiles,groupForCategory:groupForCategory});
  window.TravelMateVaultSearch = Object.freeze({ isAvailable: indexAvailable, create: createIndexAccess });


  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
