'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runtime,pause}=require('./runtime.cjs');
async function home(t,scenario){
  const c=await runtime(t);await c.switchTo(null,'SIGNED_OUT');
  const {win}=c,actions=[],timeouts=[],resets=[],found=new Map(),gate=pause();
  const address='qa@example.invalid';
  class Element{
    constructor(){
      this.classes=new Set();this.dataset={};this.style={};this.listeners={};
      this.hidden=false;this.disabled=false;this.textContent='';
      this.classList={add:n=>this.classes.add(n),remove:n=>this.classes.delete(n),contains:n=>this.classes.has(n),
        toggle:(n,on)=>on?this.classes.add(n):this.classes.delete(n)};
    }
    remove(){this.isConnected=false;this.parentElement=null;}
    getAttribute(k){return this[k]??null;}
    focus(){document.activeElement=this;}
    reset(){for(const f of Object.values(this.elements||{}))f.value='';}
    setAttribute(k,v){this[k]=v;}
    removeAttribute(k){delete this[k];}
    addEventListener(k,fn){(this.listeners[k]??=[]).push(fn);}
    append(...nodes){for(const n of nodes)n.parentElement=this;}
    appendChild(n){this.append(n);}
    closest(q){return q==='[data-cloud-account-backdrop]'?this.parentElement:null;}
    insertAdjacentHTML(where,value){this.innerHTML+=value;}
    querySelector(q){
      if(!found.has(q))found.set(q,new Element());
      const node=found.get(q);
      if(q==='[data-cloud-resend]'||q==='[data-cloud-auth-form]')assert.ok(this.innerHTML.includes(q.slice(1,-1)));
      if(q==='[data-cloud-auth-form]')node.elements={email:{reportValidity:()=>scenario!=='invalid',value:' '+address+' '}};
      if(q==='[data-cloud-resend]')assert.match(this.innerHTML,/data-cloud-resend/);
      return node;
    }
    querySelectorAll(){return [];}
    async press(){
      if(this.disabled)return;
      for(const fn of this.listeners.click||[])await fn({currentTarget:this,target:this,preventDefault(){}});
    }
  }
  const document=Object.assign(new Element(),{body:new Element(),documentElement:new Element(),querySelector:()=>null,
    createElement:()=>new Element(),getElementById:()=>null});
  const demo=/^(23|24)$/.test(scenario);
  Object.assign(win,{document,URLSearchParams,location:new URL('https://travelmate.invalid/index.html'+(demo?'?screen='+scenario:'')),
    matchMedia:media=>({matches:false,media,addEventListener(){},removeEventListener(){}}),
    TravelMateWave60PreviewEnabled:demo,TRAVELMATE_SUPABASE:{turnstileSiteKey:'synthetic'},
    TravelMateSecurity:{getCaptchaToken:()=>scenario==='missing'?null:'synthetic',resetCaptcha:()=>resets.push(1)},
    setInterval(fn,ms){const job=setInterval(fn,ms);t.after(()=>clearInterval(job));return job;},clearInterval,
    setTimeout:(fn,ms)=>{timeouts.push({fn,ms});return timeouts.length;}});
  c.sdk.auth.resend=async input=>{
    actions.push(input);await gate.wait();
    if(scenario==='reject')throw Error('unavailable');
    return {error:scenario==='error'?Error('denied'):null};
  };
  c.load('assets/home.js');
  await new Promise(r=>setImmediate(r));
  const button=found.get('[data-cloud-resend]'),msg=found.get('[data-cloud-message]');
  assert.equal(button.listeners.click.length,1);
  return {button,msg,gate,actions,timeouts,resets,address};
}
for(const outcome of ['reject','error','success'])test('H01 signed-out Home signup resend '+outcome+' protects in-flight submission and exact cooldown',async t=>{
  const f=await home(t,outcome),pending=f.button.press();
  await f.gate.started;
  assert.equal(f.button.disabled,true);await f.button.press();
  assert.equal(f.actions.length,1);assert.equal(f.actions[0].email,f.address);
  assert.equal(f.actions[0].type,'signup');assert.equal(f.actions[0].options.captchaToken,'synthetic');
  f.gate.resume();await pending;
  assert.equal(f.resets.length,1);assert.equal(f.button.disabled,outcome==='success');
  const cooldown=f.timeouts.filter(x=>x.ms===60000);
  assert.equal(cooldown.length,outcome==='success'?1:0);
  if(outcome==='success'){
    assert.match(f.msg.textContent,/מייל אימות נוסף נשלח/);
    await f.button.press();assert.equal(f.actions.length,1);
    cooldown[0].fn();assert.equal(f.button.disabled,false);assert.match(f.button.textContent,/שלח שוב/);
  }else assert.equal(f.msg.dataset.messageState,'error');
});
for(const mode of ['23','24','invalid','missing'])test('H02 '+mode+' blocks the real resend listener before any SDK dispatch',async t=>{
  const f=await home(t,mode);f.gate.resume();await f.button.press();
  assert.equal(f.actions.length,0);assert.equal(f.button.disabled,false);
  if(mode==='missing')assert.equal(f.msg.dataset.messageState,'error');
  if(['23','24'].includes(mode))assert.match(f.msg.textContent,/ההדגמה הסתיימה/);
});
