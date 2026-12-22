'use strict';

const {test:base,expect} = require('@playwright/test');
const {ORIGIN,ROOT,accountFixtureResponse,captureProduct,makeLocalHandler,safeChromiumCommand} = require('./tm98-ci-transport.cjs');

function syntheticOfflineTransport() {
  if(location.origin!=='http://127.0.0.1:47876')return;
  Object.defineProperty(navigator,'onLine',{get:()=>true});
  if(navigator.sendBeacon)navigator.sendBeacon=()=>false;
  if(!window.__travelMateSupabaseClient) {
    const empty={data:[],error:null};
    const query={
      select:()=>query,eq:()=>query,order:()=>query,limit:()=>query,
      then:(done,failed)=>Promise.resolve(empty).then(done,failed)
    };
    const getSession=()=>({data:{session:null},error:null});
    window.__travelMateSupabaseClient={
      auth:{
        getSession:async()=>getSession(),
        onAuthStateChange:fn=>{queueMicrotask(()=>fn('INITIAL_SESSION',null));return {data:{subscription:{unsubscribe(){}}}};}
      },
      from:()=>query,
      functions:{invoke:async()=>{throw Error('UNEXPECTED_SYNTHETIC_FUNCTION');}}
    };
  }
}

const ciUse = Object.freeze({
  baseURL:ORIGIN,
  locale:'he-IL',
  timezoneId:'Asia/Jerusalem',
  acceptDownloads:false,
  serviceWorkers:'block',
  screenshot:'off',
  trace:'off',
  video:'off'
});

async function protectContext(context, product) {
  await context.routeWebSocket('**/*',socket=>socket.close());
  await context.route('**/*',makeLocalHandler(product));
  await context.addInitScript(syntheticOfflineTransport);
}

const test = base.extend({
  tm98Product:[async ({},use)=>{ await use(captureProduct()); },{scope:'worker'}],
  browser:[async ({playwright},use)=>{
    const browser = await playwright.chromium.launch({
      chromiumSandbox:true,
      ...(process.env.TM98_HOSTED_CI === '1' ? {channel:'chrome'} : {})
    });
    try {
      const session = await browser.newBrowserCDPSession();
      try {
        const { arguments:args } = await session.send('Browser.getBrowserCommandLine');
        if (!safeChromiumCommand(args)) throw Error('TM98_CHROMIUM_PROTECTION');
      } finally {
        await session.detach();
      }
      await use(browser);
    } finally {
      await browser.close();
    }
  },{scope:'worker'}],
  context:async ({context,tm98Product},use)=>{
    await protectContext(context,tm98Product);
    await use(context);
  },
  case09Context:async ({browser,tm98Product,viewport},use)=>{
    await use(async ()=>{
      const context = await browser.newContext({
        baseURL:ciUse.baseURL, locale:ciUse.locale, timezoneId:ciUse.timezoneId,
        serviceWorkers:ciUse.serviceWorkers, acceptDownloads:ciUse.acceptDownloads, viewport
      });
      try {
        await protectContext(context,tm98Product);
        return context;
      } catch (error) {
        await context.close();
        throw error;
      }
    });
  }
});

module.exports = { test, expect, accountFixtureResponse, ciUse, productRoot:ROOT };
