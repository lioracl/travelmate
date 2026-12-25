'use strict';
const assert=require('node:assert/strict');
const {runtime,trip,ledger,copy}=require('./runtime.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const fixed=Date.parse('2026-12-17T14:00:00.000Z');
const quote={base:'EUR',source:'Synthetic',sourceUrl:'https://fixture.invalid/fx',date:'2026-12-17',savedAt:fixed-1000,rates:{ILS:4,USD:2,CZK:25,JPY:160}};
const values={amount:12,currency:'EUR',category:'אוכל',date:'2028-02-29',note:'בדיקה'};
function dom(){
  const document={activeElement:null,dispatchEvent(){}};
  class Element {
    constructor(tag){
      this.tagName=tag.toUpperCase();this.dataset={};this.style={setProperty(){},removeProperty(){}};
      this._text='';this.value='';this.listeners={};this.attrs={};this.children=[];this.isConnected=true;
      this.classList={contains:n=>this.className?.split(' ').includes(n),toggle(){},add(){},remove(){}};
    }
    get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
    set textContent(v){this._text=String(v);this.children=[];}
    get validity(){return {badInput:this.type==='number'&&this.value!==''&&!Number.isFinite(Number(this.value))};}
    get valueAsNumber(){return this.value===''?NaN:Number(this.value);}
    get options(){return this.children.filter(n=>n.tagName==='OPTION');}
    get selectedOptions(){return this.options.filter(n=>n.value===this.value);}
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k]??null;}
    removeAttribute(k){delete this.attrs[k];}
    append(...nodes){for(let n of nodes){if(typeof n==='string'){const v=n;n=new Element('span');n.textContent=v;}n.parentElement=this;this.children.push(n);}}
    prepend(n){n.parentElement=this;this.children.unshift(n);}
    replaceChildren(...nodes){this.children.forEach(n=>n.isConnected=false);this.textContent='';this.append(...nodes);}
    remove(){this.isConnected=false;if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
    contains(n){return n===this||this.children.some(c=>c.contains(n));}
    closest(query){return this.matches(query)?this:this.parentElement?.closest(query);}
    matches(query){return query.split(',').some(q=>{
      if(q.endsWith(':enabled'))return !this.disabled&&this.matches(q.slice(0,-8));
      if(q==='[hidden]'||q==='[inert]')return !!this[q.slice(1,-1)];
      if(q.startsWith('.'))return !!this.classList.contains(q.slice(1));
      const m=q.match(/^\[data-([\w-]+)(?:="([^"]+)")?\]$/);
      if(m){const k=m[1].replace(/-([a-z])/g,(_,l)=>l.toUpperCase());return k in this.dataset&&(m[2]===undefined||this.dataset[k]===m[2]);}
      return q.toUpperCase()===this.tagName;
    });}
    querySelector(q){return this.querySelectorAll(q)[0]||null;}
    querySelectorAll(q){return this.children.flatMap(n=>[...(n.matches(q)?[n]:[]),...n.querySelectorAll(q)]);}
    focus(){document.activeElement=this;}
    getClientRects(){return this.hidden?[]:[{}];}
    scrollIntoView(){}
    addEventListener(k,fn,opt){(this.listeners[k]??=[]).push({fn,opt});}
    async emit(k,init={}){for(const {fn,opt}of this.listeners[k]||[])if(!opt?.signal?.aborted)await fn({type:k,target:this,currentTarget:this,preventDefault(){},...init});}
  }
  const body=new Element('body'),slot=new Element('section');
  body.dataset.screenId='06';body.dataset.tripView='budget';body.append(slot);
  Object.assign(document,{body,head:new Element('head'),createElement:t=>new Element(t),getElementById:id=>null,
    querySelector:q=>q==='#budget[data-v121-budget-route]'?slot:body.querySelector(q),querySelectorAll:q=>body.querySelectorAll(q)});
  return {document,slot};
}
async function openBudget(t,options={}){
  const {document,slot}=dom();
  const c=await runtime(t,ledger([trip('one','A',{country:'CZ',budgetCurrency:'CZK',budgetSpecified:true,...options.row})]));
  const first=await c.cloud.getTrip('one','A');
  const {win}=c;let clock=fixed,ready=true;
  const setQuote=q=>{for(const currency of ['CZK','USD','JPY','ILS'])c.storage.set('travelmate-eur-rates:'+currency,JSON.stringify(q));};
  setQuote('quote'in options?options.quote:quote);
  const location={search:'?id=one&owner=A',pathname:'/trip/custom/index.html',href:'http://127.0.0.1/trip/custom/index.html?id=one&owner=A'};
  class Clock extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  Object.assign(win,{document,URLSearchParams,location,URL,Event,AbortController,Date:Clock,File,Blob,queueMicrotask,structuredClone,
    TravelMateNext25Source:{snapshot:()=>({ownerId:'A',userId:'A',tripId:'one',epoch:1}),ownerBudgetCurrent:()=>ready&&c.cloud.currentUserId()==='A'},
    TravelMateFeatures:{ensureExpenseService:async()=>win.TravelMateExpenseService}});
  for(const name of ['currency-metadata','budget-expense-service','v121-budget-read-service','v121-screen-15','v121-budget-31-33'])c.load('assets/'+name+'.js');
  c.nav.onLine=!options.offline;
  const ui=win.TravelMateBudget40,reader=win.TravelMateBudgetRead;
  assert.ok(ui?.isAvailable());
  assert.equal(reader.snapshot()?.ownerId,'A');
  ui.mount(slot);await settle();
  const at=q=>slot.querySelector(q), field=k=>at('[data-b40-field="'+k+'"]'), fill=obj=>{for(const [k,v] of Object.entries(obj)){const n=field(k);assert.ok(n,k);n.value=String(v);}};
  const submit=()=>{const f=at('form');assert.ok(f?.listeners.submit?.length);return f.emit('submit');};
  const show=id=>{ui.show(id);return field;};
  function service(){
    const context={userId:'A',trip:first,binding:{userId:'A',generation:c.cloud.currentIdentityGeneration()}};
    const source=reader.context();
    const instance=win.TravelMateExpenseService.create({cloud:c.cloud,owned:true,shared:false,state:{trip:first,expenses:first.expenses},
      experienceContext:()=>context,experienceIsCurrent:x=>x===context&&ready&&reader.same(source,reader.context()),
      tripId:()=>first.id,activeOwnerId:()=>first.ownerId});
    return {instance,context,save:(attempt,input=values,old,file)=>instance.saveExpense(context,attempt,input,old,file)};
  }
  return {...c,ui,first,reader,field,slot,at,show,submit,fill,service,setQuote,setNow:v=>clock=v,retire:()=>{ready=false;},
    status:()=>at('.b40-status')?.textContent,configure(amount=2500){show('settings');fill({budgetMode:'amount',budgetAmount:amount});},
    entry(fields={}){show('31');fill({...values,...fields});}};
}
module.exports={openBudget,values,quote,fixed,settle,copy};
