'use strict';
// Derived from the TM21 vault-picker synthetic DOM. App and vault evaluated as complete files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');
const sourceRoot = path.resolve(__dirname, '../..');
const sources = Object.fromEntries(['app', 'document-vault'].map(n => [n, fs.readFileSync(path.join(sourceRoot, 'assets', n + '.js'), 'utf8')]));
const pause = () => new Promise(resolve => setImmediate(resolve));
async function until(predicate) { for (let i = 0; i < 2000; i++) { if (predicate()) return; await new Promise(r => setTimeout(r, 1)); } assert.fail('Synthetic operation did not reach expected stage'); }
function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }
async function fixture({disk,options,history}) {
  const signedOut=false,app=true;
  const all = {}, events = {}, calls = { picks: 0, reads: 0, uploads: [], inserts: [], encrypted: 0, resets: 0, navigation: [], errors: [] };
  class Element {
    constructor(name = '') { this.name = name; this.dataset = {}; this.style = {}; this.attributes = {}; this.children = []; this.listeners = {}; this.value = ''; this.hidden = false; this.disabled = false; this.textContent = ''; this.innerHTML = ''; this.classList = { add() {}, remove() {}, contains: () => false, toggle() {} }; }
    addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
    async emit(name, extra = {}) { const e = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...extra }; for (const fn of this.listeners[name] || []) await fn(e); }
    setAttribute(k, v) { this.attributes[k] = v; }
    getAttribute(k) { return this.attributes[k] || null; }
    removeAttribute(k) { delete this.attributes[k]; }
    toggleAttribute(k, v) { if (v) this.attributes[k] = ''; else delete this.attributes[k]; }
    appendChild(n) { this.children.push(n); n.parentNode = this; return n; }
    insertAdjacentElement(_, n) { if (n.dataset.documentVault !== undefined) all.vault = n; return n; }
    querySelector(s) { return all[s] || null; }
    querySelectorAll() { return []; }
    closest(s) { if (this === header && s === '[data-vault-pick]') return this; if (this === category && s === '.doc-row') return row; return null; }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    contains() { return false; }
    matches() { return false; }
    click() { if (this === input) calls.picks++; }
    reset() { calls.resets++; input.value = ''; input.files = []; note.value = ''; }
  }
  const node = s => all[s] = new Element(s);
  const section = new Element('documents'), header = new Element('header'), row = new Element('category-row'), category = new Element('category');
  row.dataset.documentGroup = 'personal';
  const title = new Element('strong'); title.textContent = 'personal';
  row.querySelector = s => s === 'strong' ? title : s === ':scope > button' ? category : null;
  const auth = node('[data-vault-auth]'), authForm = node('[data-vault-auth-form]'), form = node('[data-vault-form]'), input = new Element('files'), note = new Element('note');
  const pass = node('[data-vault-passphrase]'), button = node('.vault-upload-button'), email = new Element('email');
  input.files = []; authForm.elements = { email, password: new Element('password') }; form.elements = { files: input, note, category: { value: 'personal', options: [{ value: 'personal' }] } };
  ['[data-vault-status]', '[data-vault-session]', '[data-vault-unlock]', '[data-vault-upload-section]', '[data-vault-drop]', '[data-vault-summary]', '[data-vault-count]', '[data-vault-size]', '[data-vault-storage]', '[data-vault-email]', '[data-auth-signup]', '[data-auth-resend]', '[data-vault-signout]', '[data-vault-toggle-passphrase]', '[data-document-category-list]', '.section-head'].forEach(node);
  section.querySelector = s => s === '[data-document-vault]' ? all.vault || null : all[s] || null;
  section.querySelectorAll = s => s === '[data-vault-pick]' ? [header] : s === '[data-document-category-list] > .doc-row' ? [row] : s === '.doc-row button' ? [category] : [];
  const document = { readyState: 'loading', baseURI: 'http://127.0.0.1:4173/trip/custom/index.html?id=synthetic', scripts: [], currentScript: { src: 'http://127.0.0.1:4173/assets/app.js' }, body: new Element('body'), head: new Element('head'), documentElement: new Element('html'), activeElement: null,
    getElementById: id => id === 'documents' ? section : null, createElement: name => new Element(name),
    querySelector: s => s === '[data-vault-form] input[type="file"]' ? input : null,
    querySelectorAll: () => [], addEventListener: (n, fn) => (events[n] ||= []).push(fn) };
  document.body.dataset.tripId = 'synthetic';
  const store=disk.local, localStorage={
    get length(){return store.size;},key:n=>[...store.keys()][n]??null,
    getItem:k=>store.get(k)??null,removeItem:k=>store.delete(k),
    setItem:(k,v)=>{if(!options.dropWrite?.(k))store.set(k,String(v));}
  };
  const gates = {}, q = { user: signedOut ? null : { id: 'A', email: 'a@example.invalid' }, rows: [], auth: null, accessDenied: false };
  async function gate(name) { if (gates[name]) { gates[name].entered = true; await gates[name].promise; } }
  const client = { auth: { getSession: async () => ({ data: { session: q.user ? { user: q.user } : null } }), onAuthStateChange: fn => { q.auth = fn; }, signOut: async () => { q.switch(null); return {}; } },
    ...transport(q,disk,options,history,'initial')};
  const accessClient=options.rotate?transport(q,disk,options,history,'verified'):client;
  const subtle = { digest:(...a)=>crypto.webcrypto.subtle.digest(...a), importKey: (...a) => crypto.webcrypto.subtle.importKey(...a), deriveKey: (...a) => crypto.webcrypto.subtle.deriveKey(...a), encrypt: async (...a) => { calls.encrypted++; await gate('encrypt'); return crypto.webcrypto.subtle.encrypt(...a); } };
  const windowEvents = {};
  const ctx = { document, location: { pathname: '/trip/custom/index.html', search: '?id=synthetic', href: document.baseURI, protocol: 'http:', origin: 'http://127.0.0.1:4173', hostname: '127.0.0.1', reload: () => calls.navigation.push('reload'), replace: u => calls.navigation.push(u) }, localStorage, sessionStorage: localStorage, navigator: { onLine: true }, crypto: { subtle, getRandomValues: a => crypto.webcrypto.getRandomValues(a), randomUUID: crypto.randomUUID }, URL, URLSearchParams, TextEncoder, Uint8Array, ArrayBuffer, Blob, File, Intl, Date, console: { log() {}, warn() {}, error: (...a) => calls.errors.push(a.map(String).join(' ')) },
    setTimeout: (fn, ms) => ms === 0 ? setTimeout(fn, 0) : 0, clearTimeout, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({}),
    addEventListener: (n, fn) => (windowEvents[n] ||= []).push(fn), dispatchEvent: e => { for (const fn of windowEvents[e.type] || []) fn(e); }, btoa: s => Buffer.from(s, 'binary').toString('base64'), atob: s => Buffer.from(s, 'base64').toString('binary'), CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } } };
  ctx.window = ctx; ctx.TRAVELMATE_SUPABASE = { url: 'https://example.invalid', publishableKey: 'synthetic-only' };
  ctx.TravelMateCloud = {getClient:async()=>client,getPrivateStorageSession:async()=>{
    const active=q.user;
    await gate('access');
    if(q.accessDenied || !active || active!==q.user) throw Error('MFA_REQUIRED');
    return {client:accessClient,session:{user:active}};
  }};
  q.switch = id => { q.user = id ? { id, email: id.toLowerCase() + '@example.invalid' } : null; q.auth(id ? 'SIGNED_IN' : 'SIGNED_OUT', q.user ? { user: q.user } : null); };
  vm.createContext(ctx);
  if (app) vm.runInContext(sources.app, ctx, { filename: 'assets/app.js' });
  const before = (events.DOMContentLoaded || []).length;
  vm.runInContext(sources['document-vault'], ctx, { filename: 'assets/document-vault.js' });
  // Run the full vault's own registered initializer. Other app lifecycle is covered in browser tests.
  await events.DOMContentLoaded[before]();
  pass.value = signedOut ? '' : 'synthetic-original-passphrase';
  await pause();
  return { ctx, q, calls, row, pass, input, form, button, header, category, all, hold: name => gates[name] = deferred(), gate: name => gates[name], async click(target) { await target.emit('click'); for (const fn of events.click || []) fn({ target, preventDefault() {}, stopPropagation() {} }); },
    async select() { input.files = [{ name: 'synthetic.txt', size: 3, type: 'text/plain', async arrayBuffer() { calls.reads++; await gate('read'); return new Uint8Array([1, 2, 3]).buffer; } }]; input.value = 'selected'; await input.emit('change'); },
    async done() { await until(() => !button.disabled); await pause(); } };
}

// Metadata and encrypted object storage stay independent. A true delete changes the store first.
const samplePath = 'A/synthetic/0001-ticket.pdf.vault';
function record(path=samplePath) {
  return {id:'doc-1',user_id:'A',trip_id:'synthetic',storage_path:path,encrypted:true,
    file_name:'ticket.pdf',file_size:7,mime_type:'application/pdf',category:'personal',created_at:'2026-07-01T12:00:00Z'};
}
function vaultDisk(records=[record()]) {
  return {local:new Map(),metadata:records,objects:new Map(records.map(r=>[r.storage_path,new Blob(['fixture'])]))};
}
function transport(q,disk,options,history,source) {
  function owned(path){return q.user && path.startsWith(q.user.id+'/') && !path.includes('..');}
  function event(action,detail) {history.push({action,source,actor:q.user?.id,...detail});}
  const storage={from(bucket) {
    assert.equal(bucket,'travel-documents');
    return {
      async upload(path,bytes,config) {
        event('upload',{path,bytes:bytes.size});
        if(!owned(path)||disk.objects.has(path)||config.upsert!==false) return {error:{message:'denied'}};
        disk.objects.set(path,bytes);
        if(options.upload) return options.upload(path,bytes);
        return {data:{path}};
      },
      ...(options.exists?{async exists(path){
        event('exists',{path});
        if(!owned(path))return {error:{status:403}};
        return options.exists(path,disk);
      }}:{}),
      async download(path) {
        event('download',{path});
        if(!owned(path)||!disk.objects.has(path)) return {error:{statusCode:404}};
        return {data:disk.objects.get(path)};
      },
      async remove(paths) {
        const [path]=paths;
        event('remove',{path});
        if(paths.length!==1||!owned(path))return {error:{message:'denied'}};
        if(options.remove) return options.remove(path,disk);
        if (!disk.objects.delete(path)) return {data:[]};
        return {data:[{name:path,bucket_id:bucket}]};
      }
    };
  }};
  function from(table) {
    assert.equal(table,'travel_documents');
    const filters={}; let deleting=false,selecting='',cap=Infinity;
    return {
      delete(){deleting=true;return this;},select(value){selecting=value;return this;},
      eq(k,v){filters[k]=v;return this;},order(){return this;},limit(n){cap=n;return this;},
      async insert(row) {
        event('insert',{record:row});
        if(q.user?.id!==row.user_id||!owned(row.storage_path)||!disk.objects.has(row.storage_path))return {error:{message:'denied'},status:403};
        if(options.insert)return options.insert(row,disk);
        disk.metadata.push({...row,id:'new-'+disk.metadata.length,created_at:'2026-07-02T12:00:00Z'});
        return {error:null,status:201};
      },
      async then(resolve,reject) {
        try {
          const action=deleting?'delete':selecting==='*'?'list':filters.id?'verify':'refs';
          event(action,{filters:{...filters}});
          if(!q.user||q.user.id!==filters.user_id)return resolve({error:{message:'denied'}});
          const matches=disk.metadata.filter(row=>Object.entries(filters).every(([k,v])=>row[k]===v)).slice(0,cap);
          if(options[action])return resolve(await options[action](matches,disk));
          if(deleting) disk.metadata=disk.metadata.filter(row=>!matches.includes(row));
          resolve({data:deleting?null:matches.map(r=>({...r}))});
        }catch(error){reject(error);}
      }
    };
  }
  return {storage,from};
}
async function vault(disk=vaultDisk(),options={}) {
  const history=[];
  const f=await fixture({disk,options,history});
  const {ctx}=f;
  const section=ctx.document.getElementById('documents');
  const ready=()=>history.some(h=>h.action==='list');
  if(!options.skipInitial) await until(ready);
  const status=()=>f.all['[data-vault-status]'].textContent;
  async function erase(row,confirm=true) {
    ctx.confirm=()=>confirm;
    const current=row?{_documentRecord:row}:f.row.children.find(e=>e.className==='doc-category-files')?.children.at(-1);
    assert.ok(current?._documentRecord,'an actual file must be selected');
    await section.emit('click',{target:{closest:q=>q==='[data-document-id]'?current:q==='[data-delete-document]'?{}:null}});
    await pause();
  }
  const pending=(user='A')=>JSON.parse(disk.local.get('travelmate-document-cleanup:'+user)||'[]');
  const actions=name=>history.filter(h=>h.action===name);
  const online=async()=>{ctx.dispatchEvent({type:'online'});await pause();};
  return {...f,history,status,disk,erase,actions,online,pending};
}
module.exports={record,samplePath,vaultDisk,vault,pause,until,deferred};
