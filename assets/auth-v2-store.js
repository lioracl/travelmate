(function (root) {
  'use strict';
  var DB = 'travelmate-auth-v2', TABLE = 'authority', KEY = 'auth-v2/session';
  function error(code) { var e = new Error(code); e.code = code; return e; }
  function create(options) {
    var idb = options && options.indexedDB, connection, pendingOpen, generation = 0;
    function open() {
      if (connection) return Promise.resolve(connection);
      if (pendingOpen) return pendingOpen;
      var openingGeneration = generation;
      pendingOpen = new Promise(function (resolve, reject) {
        if (!idb) { reject(error('AUTH_V2_STORAGE_UNAVAILABLE')); return; }
        var request, finished = false;
        function fail() { if (!finished) { finished = true; reject(error('AUTH_V2_STORAGE_UNAVAILABLE')); } }
        try { request = idb.open(DB, 1); } catch (_) { fail(); return; }
        request.onerror = fail; request.onblocked = fail;
        request.onupgradeneeded = function () {
          if (!request.result.objectStoreNames.contains(TABLE)) request.result.createObjectStore(TABLE);
        };
        request.onsuccess = function () {
          if (finished || openingGeneration !== generation) { request.result.close(); fail(); return; }
          finished = true; connection = request.result;
          connection.onversionchange = function () { connection.close(); connection = null; pendingOpen = null; generation++; };
          resolve(connection);
        };
      }).catch(function (e) { pendingOpen = null; throw e; });
      return pendingOpen;
    }
    function transaction(mode, change, guard) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var tx, output, failure, settled = false;
          function valid() { return !guard || (!guard.signal || !guard.signal.aborted) && (!guard.isCurrent || guard.isCurrent()); }
          function finish(e) {
            if (settled) return; settled = true;
            if (guard && guard.signal) guard.signal.removeEventListener('abort', cancel);
            if (e) reject(e); else resolve(output);
          }
          function cancel() { failure = error('AUTH_CONTEXT_CHANGED'); try { tx.abort(); } catch (_) { finish(failure); } }
          try {
            tx = db.transaction([TABLE], mode);
            tx.onabort = function () { finish(failure || error('AUTH_V2_TRANSACTION_ABORTED')); };
            tx.onerror = function () { failure = failure || error('AUTH_V2_TRANSACTION_FAILED'); };
            // Request success is insufficient: expose a value only after durable commit.
            tx.oncomplete = function () { finish(); };
            if (guard && guard.signal) guard.signal.addEventListener('abort', cancel, { once: true });
            var request = tx.objectStore(TABLE).get(KEY);
            request.onsuccess = function () {
              try {
                if (!valid()) { cancel(); return; }
                var record = request.result || null;
                if (record && record.protocolVersion !== 2) throw error('AUTH_V2_RECORD_INVALID');
                if (!change) { output = record; return; }
                var result = change(record);
                if (!result || typeof result.then === 'function') throw error('AUTH_V2_ASYNC_TRANSACTION_FORBIDDEN');
                output = result.value;
                if (result.write === false) return;
                if (!result.record || result.record.protocolVersion !== 2) throw error('AUTH_V2_RECORD_INVALID');
                var write = tx.objectStore(TABLE).put(result.record, KEY);
                write.onsuccess = function () { if (!valid()) cancel(); };
              } catch (e) { failure = e; try { tx.abort(); } catch (_) { finish(e); } }
            };
          } catch (_) { finish(error('AUTH_V2_STORAGE_UNAVAILABLE')); }
        });
      });
    }
    return Object.freeze({
      read: function () { return transaction('readonly'); },
      transact: function (change, guard) { return transaction('readwrite', change, guard); },
      close: function () { generation++; if (connection) connection.close(); connection = null; pendingOpen = null; }
    });
  }
  var api = Object.freeze({ create: create, protocolVersion: 2, databaseName: DB, recordKey: KEY });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TravelMateAuthV2Store = api;
})(typeof window === 'undefined' ? globalThis : window);
