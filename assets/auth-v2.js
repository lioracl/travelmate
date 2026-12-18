(function (root) {
  'use strict';
  var AUTH_PROTOCOL_VERSION = 2;
  function fault(code, reason) { var e = new Error(code); e.code = code; if (reason) e.reason = reason; return e; }
  function copy(value) { return value == null ? value : JSON.parse(JSON.stringify(value)); }
  function sessionIdentity(session) {
    if (!session || !session.user || !session.access_token || !session.refresh_token) throw fault('AUTH_SESSION_INVALID');
    var payload;
    try {
      var encoded = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      payload = JSON.parse(typeof atob === 'function' ? atob(encoded) : Buffer.from(encoded, 'base64').toString('utf8'));
    } catch (_) { throw fault('AUTH_SESSION_INVALID'); }
    // This decodes SDK-returned claims; it is not a replacement for server JWT verification.
    if (!payload.session_id || String(payload.sub) !== String(session.user.id) || !Number.isFinite(payload.exp)) throw fault('AUTH_SESSION_INVALID');
    return { userId: String(payload.sub), sessionId: String(payload.session_id), expires: payload.exp };
  }
  function create(options) {
    if (!options || !options.store || !options.createClient) throw fault('AUTH_V2_CONFIGURATION_REQUIRED');
    var store = options.store, now = options.now || function () { return Date.now() / 1000; };
    var id = options.id || function () { return root.crypto.randomUUID(); };
    var tab = id(), closed = false, starting = null, projection = null, listeners = new Set();
    var dataCache = null, transport = null, subscriptions = new Set(), transportQueue = Promise.resolve(), notifications = Promise.resolve();
    var channel = options.BroadcastChannel ? new options.BroadcastChannel('travelmate-auth-v2') : null;
    var margin = options.refreshMarginSeconds == null ? 60 : options.refreshMarginSeconds;
    function empty() { return { protocolVersion: 2, revision: 0, intent: 0, generation: 0, userId: '', sessionId: '', session: null, pending: null, lease: null, flows: {}, event: 'INITIAL_SESSION', status: 'AUTH_REQUIRED' }; }
    function validate(r) {
      if (!r || r.protocolVersion !== 2 || !Number.isSafeInteger(r.revision) || !Number.isSafeInteger(r.intent) || !Number.isSafeInteger(r.generation) || r.revision < 0 || !r.flows) throw fault('AUTH_V2_RECORD_INVALID');
      if (r.session) { var ident = sessionIdentity(r.session); if (ident.userId !== r.userId || ident.sessionId !== r.sessionId) throw fault('AUTH_V2_RECORD_INVALID'); }
      else if (r.userId || r.sessionId) throw fault('AUTH_V2_RECORD_INVALID');
      if (r.completion && (!Number.isSafeInteger(r.completion.issued) || !Number.isSafeInteger(r.completion.through) ||
        r.completion.through < 0 || r.completion.issued < r.completion.through ||
        r.completion.legacyId !== null && typeof r.completion.legacyId !== 'string')) throw fault('AUTH_V2_RECORD_INVALID');
      return r;
    }
    function live(context) { return !closed && (!context || (!context.signal || !context.signal.aborted) && (!context.isCurrent || context.isCurrent())); }
    function ready() {
      if (!starting) starting = store.transact(function (r) {
        if (!r && options.allowInitialize !== true) throw fault('AUTH_V2_DISABLED');
        return { record: validate(r || empty()), value: r || empty() };
      }).then(function (r) { projection = r; return copy(r); });
      return starting;
    }
    async function read() { await ready(); if (closed) throw fault('AUTH_CONTEXT_CHANGED'); return validate(await store.read()); }
    function binding(r) { return { userId: r.userId, sessionId: r.sessionId, generation: r.generation }; }
    function same(r, b) { return r.userId === b.userId && r.sessionId === b.sessionId && r.generation === b.generation; }
    async function check(b) { var r = await read(); if (b && !same(r, b)) throw fault('AUTH_CONTEXT_CHANGED'); return r; }
    async function change(fn, context) {
      await ready();
      return store.transact(function (record) { var r = validate(record), value = fn(r); return { record: r, value: copy(value) }; },
        { signal: context && context.signal, isCurrent: function () { return live(context); } });
    }
    function retireTransport() {
      var old = transport; transport = null;
      if (!old) return;
      old.retired = true;
      try { old.client.realtime.disconnect(); } catch (_) {}
      try { Promise.resolve(old.client.removeAllChannels()).catch(function () {}); } catch (_) {}
    }
    function announce() {
      notifications = notifications.catch(function () {}).then(async function () {
        var r = await read(), previous = projection; projection = copy(r);
        if (previous && previous.revision === r.revision) return r;
        if (dataCache && !same(r, dataCache.binding)) dataCache = null;
        retireTransport();
        subscriptions.forEach(function (s) {
          if (!r.session || r.status !== 'CURRENT' || !same(r, s.binding)) { s.active = false; subscriptions.delete(s); }
          else s.api.ready = mount(s);
        });
        listeners.forEach(function (fn) { try { Promise.resolve(fn(r.event, r.status === 'CURRENT' ? copy(r.session) : null, { revision: r.revision, identityGeneration: r.generation, sessionId: r.sessionId, status: r.status })).catch(function () {}); } catch (_) {} });
        return r;
      });
      return notifications;
    }
    async function publish() { var r = await announce(); if (channel) { try { channel.postMessage({ protocolVersion: 2, revision: r.revision }); } catch (_) {} } }
    function reconcile(message) { if (message && message.protocolVersion !== 2) return Promise.resolve(); return announce(); }
    if (channel) channel.onmessage = function (e) { if (e.data && e.data.protocolVersion === 2) reconcile(e.data).catch(function () {}); };
    function operationClient(flowId, storage) {
      var auth = { persistSession: Boolean(storage), autoRefreshToken: false, detectSessionInUrl: false, skipAutoInitialize: true,
        storageKey: flowId ? 'travelmate-auth-v2-flow:' + flowId : 'travelmate-auth-v2-operation:' + id() };
      if (storage) { auth.storage = storage; auth.flowType = 'pkce'; }
      return options.createClient(options.url, options.key, { auth: auth });
    }
    async function dispose(client) { try { if (client && client.auth.dispose) await client.auth.dispose(); } catch (_) {} }
    async function admit(kind, context) {
      return change(function (r) {
        r.intent++;
        r.pending = { id: id(), tab: tab, kind: kind, intent: r.intent, revision: r.revision, userId: r.userId, sessionId: r.sessionId };
        if (r.lease) r.lease.uncertain = true;
        return r.pending;
      }, context);
    }
    function ticketMatches(r, t) { return r.pending && r.pending.id === t.id && r.intent === t.intent && r.revision === t.revision && r.userId === t.userId && r.sessionId === t.sessionId; }
    async function abandon(t) { return change(function (r) { if (r.pending && r.pending.id === t.id) { r.pending = null; r.intent++; } return r; }); }
    async function commit(t, session, event, context) {
      var ident = sessionIdentity(session);
      if (context && context.forbiddenSessionIds && context.forbiddenSessionIds.indexOf(ident.sessionId) !== -1) throw fault('AUTH_SESSION_LINEAGE');
      await change(function (r) {
        if (!ticketMatches(r, t)) throw fault('AUTH_CONTEXT_CHANGED');
        if (r.userId !== ident.userId || r.sessionId !== ident.sessionId) r.generation++;
        r.userId = ident.userId; r.sessionId = ident.sessionId; r.session = copy(session); r.session.expires_at = ident.expires;
        r.revision++; r.pending = null; r.lease = null; r.event = event; r.status = 'CURRENT';
      }, context);
      await publish();
    }
    async function cleanup(client, t, session) {
      if (!session) return;
      try {
        var sid = sessionIdentity(session).sessionId, r = await abandon(t);
        if (r.sessionId !== sid) await client.auth.signOut({ scope: 'local' });
      } catch (_) { /* Unknown transfer outcome: never revoke a possibly committed session. */ }
    }
    async function coordinate(kind, action, context) {
      if (kind === 'signup') return (await prepareFlow('signup', action, context)).result;
      if (kind !== 'signin') throw fault('AUTH_OPERATION_UNSUPPORTED');
      var t = await admit(kind, context), client = operationClient(), session, committed = false;
      try {
        var result = await action(client); session = result && result.data && result.data.session;
        if (!live(context)) throw fault('AUTH_CONTEXT_CHANGED');
        if (!result || result.error || !session) { await abandon(t); return result; }
        await commit(t, session, 'SIGNED_IN', context); committed = true; return result;
      } catch (e) { if (!committed) await cleanup(client, t, session); throw e; }
      finally { if (!committed && !session) { try { await abandon(t); } catch (_) {} } await dispose(client); }
    }
    function leaseMatches(r, t) { return r.lease && r.lease.id === t.id && r.revision === t.revision && r.intent === t.intent && r.userId === t.userId && r.sessionId === t.sessionId; }
    function completionState(r) {
      // Existing V2 records remain valid. At most one pre-sequence completion needs retention.
      if (!r.completion) r.completion = { issued: 0, through: 0, legacyId: typeof r.completed === 'string' ? r.completed : null };
      return r.completion;
    }
    function completed(r, t) {
      if (t.completionSequence === undefined) return r.completed === t.id || Boolean(r.completion && r.completion.legacyId === t.id);
      // Only internally issued tickets reach follow(); their ordinal is unique in this record.
      // An uncertain lease blocks later issuance in the same intent, so there are no uncertain
      // holes under this watermark. Context checks below reject holes from replaced intents.
      return Boolean(r.completion && Number.isSafeInteger(t.completionSequence) && t.completionSequence > 0 && t.completionSequence <= r.completion.through);
    }
    async function claim(kind, expected, context) {
      return change(function (r) {
        if (expected && !same(r, expected)) throw fault('AUTH_CONTEXT_CHANGED');
        if (!r.session || r.status !== 'CURRENT') throw fault('AUTH_REQUIRED');
        if (r.pending) throw fault('AUTH_OPERATION_PENDING');
        if (r.lease) { if (r.lease.until <= now()) r.lease.uncertain = true; return { owner: false, ticket: r.lease, record: r }; }
        var completion = completionState(r);
        if (completion.issued === Number.MAX_SAFE_INTEGER) throw fault('AUTH_V2_SEQUENCE_EXHAUSTED');
        r.lease = { id: id(), tab: tab, kind: kind, revision: r.revision, intent: r.intent, userId: r.userId, sessionId: r.sessionId, generation: r.generation, completionSequence: ++completion.issued, until: now() + 30, uncertain: false };
        return { owner: true, ticket: r.lease, record: r };
      }, context);
    }
    async function follow(t) {
      var limit = Date.now() + (options.waitMs || 30000);
      while (Date.now() < limit) {
        var r = await read();
        if (r.intent !== t.intent || r.userId !== t.userId || r.sessionId !== t.sessionId || t.generation !== undefined && r.generation !== t.generation) throw fault('AUTH_CONTEXT_CHANGED');
        if (!r.session || r.status !== 'CURRENT') throw fault('AUTH_REQUIRED');
        if (completed(r, t)) return copy(r.session);
        if (!r.lease || r.lease.uncertain || r.lease.until <= now()) throw fault(r.session && r.session.expires_at <= now() ? 'AUTH_REQUIRED' : 'AUTH_REFRESH_OUTCOME_UNKNOWN', 'UNCERTAIN_REFRESH');
        await new Promise(function (resolve) { setTimeout(resolve, options.pollMs || 50); });
      }
      throw fault('AUTH_OPERATION_PENDING');
    }
    function revoked(e) { return Boolean(e && /^(refresh_token_not_found|refresh_token_already_used|session_not_found|user_not_found|user_banned)$/.test(e.code || '')); }
    function tombstone(r, event) {
      r.intent++; r.revision++; if (r.userId) r.generation++;
      r.userId = ''; r.sessionId = ''; r.session = null; r.pending = null; r.lease = null; r.status = 'AUTH_REQUIRED'; r.event = event || 'SIGNED_OUT';
    }
    async function expireUncertain(expected) {
      await change(function (r) {
        if (!same(r, expected)) throw fault('AUTH_CONTEXT_CHANGED');
        if (r.session && r.session.expires_at <= now() && r.status === 'CURRENT') {
          // Retain uncertain credentials for diagnosis, but retire their UI/data authority.
          r.status = 'AUTH_REQUIRED'; r.event = 'SIGNED_OUT'; r.revision++; r.generation++;
          if (r.lease) r.lease.uncertain = true;
        }
      });
      await publish();
    }
    async function operationFailure(t, error) {
      var definitive = revoked(error);
      var outcome = await change(function (r) {
        if (!leaseMatches(r, t)) throw fault('AUTH_CONTEXT_CHANGED');
        if (definitive) { tombstone(r, 'SIGNED_OUT'); return 'SERVER_REVOKED'; }
        r.lease.uncertain = true;
        // Decide expiry only for the record matching this operation's original ticket.
        if (!r.session || r.session.expires_at <= now()) {
          if (r.status === 'CURRENT') {
            r.status = 'AUTH_REQUIRED'; r.event = 'SIGNED_OUT'; r.revision++; r.generation++;
          }
          return 'UNCERTAIN_REFRESH';
        }
        return null;
      });
      if (outcome) { await publish(); throw fault('AUTH_REQUIRED', outcome); }
      throw fault('AUTH_REFRESH_OUTCOME_UNKNOWN');
    }
    async function sessionOperation(kind, action, context, expected) {
      var lane = await claim(kind, expected, context);
      if (!lane.owner) {
        var followed = await follow(lane.ticket);
        if (kind === 'refresh') return { data: { session: followed }, error: null };
        return sessionOperation(kind, action, context, expected || binding(lane.record));
      }
      var client = operationClient(), result, committed = false;
      try {
        if (kind === 'refresh') result = await client.auth.refreshSession({ refresh_token: lane.record.session.refresh_token });
        else {
          var attached = await client.auth.setSession({ access_token: lane.record.session.access_token, refresh_token: lane.record.session.refresh_token });
          if (attached.error) throw attached.error;
          result = await action(client);
        }
        if (result && result.error && revoked(result.error)) throw result.error;
        // Includes implicit setSession/getSession refresh in the single leased operation.
        var state = await client.auth.getSession(); if (state.error) throw state.error;
        var latest = state.data && state.data.session;
        if (latest && result && !result.error && result.data && result.data.user) latest = Object.assign({}, latest, { user: result.data.user });
        var ident = sessionIdentity(latest);
        if (ident.userId !== lane.ticket.userId || ident.sessionId !== lane.ticket.sessionId) throw fault('AUTH_SESSION_LINEAGE');
        await change(function (r) {
          if (!leaseMatches(r, lane.ticket)) throw fault('AUTH_CONTEXT_CHANGED');
          latest = copy(latest); latest.expires_at = ident.expires;
          if (JSON.stringify(r.session) !== JSON.stringify(latest)) { r.revision++; r.event = kind === 'refresh' ? 'TOKEN_REFRESHED' : kind === 'mfa' || kind === 'mfa-verify' ? 'MFA_CHALLENGE_VERIFIED' : 'USER_UPDATED'; }
          var completion = completionState(r);
          if (lane.ticket.completionSequence === undefined) completion.legacyId = lane.ticket.id;
          else {
            if (lane.ticket.completionSequence !== completion.issued) throw fault('AUTH_CONTEXT_CHANGED');
            completion.through = lane.ticket.completionSequence;
          }
          r.session = latest; r.lease = null; r.completed = lane.ticket.id; r.status = 'CURRENT';
        }, context);
        committed = true; await publish();
        if (kind === 'refresh') return { data: { session: copy(latest) }, error: null };
        return result;
      } catch (e) {
        if (committed) throw e;
        if (e.code === 'AUTH_CONTEXT_CHANGED') {
          try { await change(function (r) { if (leaseMatches(r, lane.ticket)) r.lease.uncertain = true; }); } catch (_) {}
          throw e;
        }
        return operationFailure(lane.ticket, e);
      } finally { await dispose(client); }
    }
    async function refresh() { return (await sessionOperation('refresh')).data.session; }
    async function getSession() {
      await announce(); var r = await read();
      if (r.pending) throw fault('AUTH_OPERATION_PENDING');
      if (!r.session) return null;
      if (r.status !== 'CURRENT') throw fault('AUTH_REQUIRED');
      if (r.session.expires_at - now() > margin) return copy(r.session);
      try { return await refresh(); }
      catch (e) {
        var after = await read();
        if (!same(after, binding(r))) {
          if (e.code === 'AUTH_REQUIRED' && (!after.session || after.status === 'AUTH_REQUIRED' && after.userId === r.userId && after.sessionId === r.sessionId)) throw e;
          throw fault('AUTH_CONTEXT_CHANGED');
        }
        if (after.session && after.session.expires_at > now() && e.code !== 'AUTH_CONTEXT_CHANGED') return copy(after.session);
        if (after.session && after.session.expires_at <= now()) await expireUncertain(binding(after));
        throw fault('AUTH_REQUIRED', e.reason || 'CREDENTIALS_EXPIRED');
      }
    }
    async function getValidAccessToken(expected) {
      var before = await check(expected), b = expected || binding(before), session = await getSession(), after = await check(b);
      if (!session || !after.session || session.access_token !== after.session.access_token || session.expires_at <= now()) throw fault('AUTH_REQUIRED');
      return session.access_token;
    }
    async function signOut(scope) {
      if (scope !== 'local' && scope !== 'global') throw fault('AUTH_SIGNOUT_SCOPE_REQUIRED');
      var captured = await change(function (r) { var value = { session: copy(r.session), lease: Boolean(r.lease) }; tombstone(r); return value; });
      var old = captured.session;
      await publish(); if (!old) return { error: null };
      // Never reattach expired or leased credentials: setSession could refresh them.
      if (captured.lease || old.expires_at - now() <= margin) return { error: fault('AUTH_REMOTE_SIGNOUT_UNCONFIRMED') };
      // A captured operation client cannot accidentally sign out a newer account.
      var client = operationClient();
      try {
        var result = await client.auth.setSession({ access_token: old.access_token, refresh_token: old.refresh_token });
        if (result.error || sessionIdentity(result.data.session).sessionId !== sessionIdentity(old).sessionId) throw fault('AUTH_REMOTE_SIGNOUT_UNCONFIRMED');
        return await client.auth.signOut({ scope: scope });
      } catch (_) { return { error: fault('AUTH_REMOTE_SIGNOUT_UNCONFIRMED') }; }
      finally { await dispose(client); }
    }
    function flowStorage(flowId) {
      var prefix = 'travelmate-auth-v2-flow:' + flowId;
      function allowed(key) { if ([prefix, prefix + '-code-verifier', prefix + '-user'].indexOf(key) < 0) throw fault('AUTH_FLOW_STORAGE_KEY'); }
      return {
        getItem: async function (key) { allowed(key); var r = await read(), f = r.flows[flowId]; return f && f.values[key] || null; },
        setItem: function (key, value) { allowed(key); return change(function (r) { var f = r.flows[flowId]; if (!f || f.state === 'complete') throw fault('AUTH_FLOW_INVALID'); f.values[key] = String(value); }); },
        removeItem: function (key) { allowed(key); return change(function (r) { if (r.flows[flowId]) delete r.flows[flowId].values[key]; }); }
      };
    }
    async function prepareFlow(kind, action, context) {
      if (kind !== 'signup' && kind !== 'recovery') throw fault('AUTH_FLOW_KIND');
      var t = await admit(kind, context), flowId = id();
      await change(function (r) { if (!ticketMatches(r, t)) throw fault('AUTH_CONTEXT_CHANGED'); r.flows[flowId] = { ticket: t, kind: kind, state: 'prepared', values: {} }; }, context);
      var client = operationClient(flowId, flowStorage(flowId)), session;
      try {
        var result = await action(client, flowId); if (result.error) throw result.error;
        session = result.data && result.data.session;
        if (session) { await commit(t, session, 'SIGNED_IN', context); await change(function (r) { r.flows[flowId] = { state: 'complete', values: {} }; }); }
        else await change(function (r) { if (!ticketMatches(r, t)) throw fault('AUTH_CONTEXT_CHANGED'); r.pending = null; }, context);
        return { flowId: flowId, result: result };
      } catch (e) { await cleanup(client, t, session); try { await abandon(t); await change(function (r) { if (r.flows[flowId]) r.flows[flowId].state = 'failed'; }); } catch (_) {} throw e; }
      finally { await dispose(client); }
    }
    async function completeFlow(flowId, code, context) {
      var f = await change(function (r) {
        var flow = r.flows[flowId]; if (!flow || flow.state !== 'prepared') throw fault('AUTH_FLOW_INVALID');
        var old = flow.ticket;
        if (r.pending || r.intent !== old.intent || r.userId !== old.userId || r.sessionId !== old.sessionId) throw fault('AUTH_CONTEXT_CHANGED');
        r.intent++; flow.ticket = { id: id(), tab: tab, kind: flow.kind, revision: r.revision, intent: r.intent, userId: r.userId, sessionId: r.sessionId };
        r.pending = copy(flow.ticket); if (r.lease) r.lease.uncertain = true; flow.state = 'exchanging'; return flow;
      }, context);
      var client = operationClient(flowId, flowStorage(flowId)), session;
      try {
        var result = await client.auth.exchangeCodeForSession(code); if (result.error || !result.data.session) throw fault('AUTH_FLOW_EXCHANGE_FAILED');
        session = result.data.session; await commit(f.ticket, session, f.kind === 'recovery' ? 'PASSWORD_RECOVERY' : 'SIGNED_IN', context);
        await change(function (r) { r.flows[flowId] = { state: 'complete', values: {} }; }); return result;
      } catch (e) { await cleanup(client, f.ticket, session); try { await abandon(f.ticket); } catch (_) {} throw e; }
      finally { await dispose(client); }
    }
    function mount(s) {
      transportQueue = transportQueue.catch(function () {}).then(async function () {
        var r = await check(s.binding); if (!s.active || !r.session) return;
        if (!transport || transport.revision !== r.revision) {
          retireTransport();
          var epoch = { retired: false, binding: binding(r), revision: r.revision, client: null };
          epoch.client = options.createClient(options.url, options.key, { accessToken: async function () {
            var token = await getValidAccessToken(epoch.binding), latest = await check(epoch.binding);
            if (epoch.retired || latest.revision !== epoch.revision) throw fault('AUTH_CONTEXT_CHANGED'); return token;
          } });
          transport = epoch;
          // Complete the public token handoff before subscribing this credential epoch.
          var token = await getValidAccessToken(epoch.binding), current = await check(epoch.binding);
          if (epoch.retired || current.revision !== epoch.revision) throw fault('AUTH_CONTEXT_CHANGED');
          await epoch.client.realtime.setAuth(token);
        }
        var active = transport, latest = await check(s.binding);
        if (!s.active || active.retired || latest.revision !== active.revision) return;
        if (s.epoch === active && s.actual) return;
        s.epoch = active; s.actual = active.client.channel(s.name, s.settings);
        s.handlers.forEach(function (h) { s.actual.on(h.type, h.filter, async function (value) {
          try { var current = await check(s.binding); if (s.active && !active.retired && current.revision === active.revision && current.session && current.session.expires_at > now()) h.callback(value); } catch (_) {}
        }); });
        s.actual.subscribe(async function (status, e) { try { var current = await check(s.binding); if (s.active && !active.retired && current.revision === active.revision && s.callback) s.callback(status, e); } catch (_) {} });
      });
      transportQueue.catch(function () {}); return transportQueue;
    }
    function subscription(name, settings, b) {
      var s = { name: name, settings: settings, binding: b, handlers: [], active: true, actual: null, epoch: null };
      s.api = {
        on: function (type, filter, callback) { s.handlers.push({ type: type, filter: filter, callback: callback }); return s.api; },
        subscribe: function (callback) { s.callback = callback; subscriptions.add(s); s.api.ready = mount(s); return s.api; },
        send: async function (payload) { await getValidAccessToken(b); await s.api.ready; var r = await check(b); if (!s.active || !s.actual || s.epoch.retired || r.revision !== s.epoch.revision) throw fault('AUTH_CONTEXT_CHANGED'); return s.actual.send(payload); },
        unsubscribe: async function () { s.active = false; subscriptions.delete(s); if (s.actual) await s.actual.unsubscribe(); return 'ok'; }
      };
      return s.api;
    }
    function checkHeaders(headers) {
      if (!headers) return;
      if (typeof headers.has === 'function' && headers.has('authorization')) throw fault('AUTH_MANUAL_HEADER_FORBIDDEN');
      if (Array.isArray(headers)) { headers.forEach(function (pair) { if (Array.isArray(pair) && String(pair[0]).toLowerCase() === 'authorization') throw fault('AUTH_MANUAL_HEADER_FORBIDDEN'); }); return; }
      Object.keys(headers).forEach(function (key) { if (key.toLowerCase() === 'authorization') throw fault('AUTH_MANUAL_HEADER_FORBIDDEN'); });
    }
    async function getDataClient(expected) {
      var r = await check(expected), b = expected || binding(r);
      if (dataCache && same(r, dataCache.binding)) return dataCache.api;
      var client = options.createClient(options.url, options.key, { accessToken: function () { return getValidAccessToken(b); } }), memo = new WeakMap();
      function wrap(object) {
        if (!object || typeof object !== 'object') return object;
        if (memo.has(object)) return memo.get(object);
        var proxy = new Proxy(Object.create(null), { get: function (_, key) {
          if (['auth','headers','fetch','client','realtime','setAuth','constructor','__proto__','prototype'].indexOf(key) !== -1) throw fault('AUTH_DATA_INTERNAL_FORBIDDEN');
          if (['then','catch','finally'].indexOf(key) !== -1) return typeof object[key] === 'function' ? object[key].bind(object) : undefined;
          var member = object[key];
          if (typeof member !== 'function') return wrap(member);
          return function () {
            var args = Array.from(arguments); args.forEach(function (a) { if (a && a.headers) checkHeaders(a.headers); });
            if (key === 'setHeaders') checkHeaders(args[0]);
            if (key === 'setHeader' && String(args[0]).toLowerCase() === 'authorization') throw fault('AUTH_MANUAL_HEADER_FORBIDDEN');
            return wrap(member.apply(object, args));
          };
        }, set: function () { throw fault('AUTH_DATA_INTERNAL_FORBIDDEN'); } });
        memo.set(object, proxy); return proxy;
      }
      var api = {
        from: function () { return wrap(client.from.apply(client, arguments)); },
        rpc: function () { Array.from(arguments).forEach(function (a) { if (a && a.headers) checkHeaders(a.headers); }); return wrap(client.rpc.apply(client, arguments)); },
        storage: wrap(client.storage), functions: wrap(client.functions),
        channel: function (name, settings) { return subscription(name, settings, b); },
        removeChannel: function (c) { return c.unsubscribe(); },
        removeAllChannels: function () { return Promise.all(Array.from(subscriptions).filter(function (s) { return same({ userId: s.binding.userId, sessionId: s.binding.sessionId, generation: s.binding.generation }, b); }).map(function (s) { return s.api.unsubscribe(); })); }
      };
      Object.defineProperty(api, 'auth', { get: function () { throw fault('AUTH_DATA_CLIENT_HAS_NO_AUTH'); } });
      await check(b); dataCache = { binding: b, api: Object.freeze(api) }; return dataCache.api;
    }
    async function getOwnerClient(owner, capturedSession) {
      var r = await read(), b = binding(r); if (!r.session || r.status !== 'CURRENT' || r.userId !== String(owner)) throw fault('AUTH_CONTEXT_CHANGED');
      if (capturedSession) {
        var captured = sessionIdentity(capturedSession);
        if (captured.userId !== b.userId || captured.sessionId !== b.sessionId) throw fault('AUTH_CONTEXT_CHANGED');
      }
      var data = await getDataClient(b); await check(b);
      async function invoke(fn) { await check(b); return sessionOperation('profile', fn, null, b); }
      return Object.freeze({ from: data.from, rpc: data.rpc, storage: data.storage, functions: data.functions, auth: Object.freeze({
        getSession: async function () { await check(b); var session = await getSession(); await check(b); return { data: { session: session }, error: null }; },
        getUser: function () { return invoke(function (c) { return c.auth.getUser(); }); },
        updateUser: function (patch) { return invoke(function (c) { return c.auth.updateUser(patch); }); }
      }) });
    }
    async function getPrivateSession() {
      var before = await read(), b = binding(before), session = await getSession(); await check(b);
      if (!session) throw fault('STORAGE_SIGN_IN_REQUIRED');
      var assurance = await sessionOperation('assurance', function (c) { return c.auth.mfa.getAuthenticatorAssuranceLevel(); }, null, b);
      if (assurance.error) throw fault('AUTH_ASSURANCE_FAILED');
      if (assurance.data.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2') throw fault('MFA_REQUIRED');
      var client = await getDataClient(b), latest = await check(b);
      if (!latest.session) throw fault('AUTH_REQUIRED');
      return { client: client, session: copy(latest.session), assurance: assurance.data };
    }
    async function credentialOperation(action) { var client = operationClient(); try { return await action(client); } finally { await dispose(client); } }
    return Object.freeze({
      ready: ready, getSession: getSession, getValidAccessToken: getValidAccessToken, refresh: refresh, sessionOperation: sessionOperation,
      signIn: function (credentials, context) { return coordinate('signin', function (c) { return c.auth.signInWithPassword(credentials); }, context); },
      signUp: function (credentials, context) { return prepareFlow('signup', function (c, flowId) { var args = copy(credentials); if (args.options && args.options.emailRedirectTo) { var url = new URL(args.options.emailRedirectTo); url.searchParams.set('authV2Flow', flowId); args.options.emailRedirectTo = url.href; } return c.auth.signUp(args); }, context).then(function (x) { return x.result; }); },
      signOut: signOut, coordinate: coordinate, credentialOperation: credentialOperation, prepareFlow: prepareFlow, completeFlow: completeFlow,
      getDataClient: getDataClient, getOwnerClient: getOwnerClient, getPrivateSession: getPrivateSession,
      getAssuranceLevel: function () { return sessionOperation('assurance', function (c) { return c.auth.mfa.getAuthenticatorAssuranceLevel(); }); },
      subscribe: function (fn) { listeners.add(fn); return function () { listeners.delete(fn); }; }, reconcile: reconcile,
      currentUserId: function () { return projection && projection.status === 'CURRENT' && projection.userId || ''; },
      close: function () { closed = true; if (channel) channel.close(); retireTransport(); subscriptions.clear(); listeners.clear(); store.close(); },
      protocolVersion: AUTH_PROTOCOL_VERSION
    });
  }
  var api = Object.freeze({ create: create, protocolVersion: AUTH_PROTOCOL_VERSION, defaultEnabled: false, rollbackToV1Safe: false });
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TravelMateAuthV2 = api;
})(typeof window === 'undefined' ? globalThis : window);
