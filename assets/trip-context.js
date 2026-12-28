(function(){
'use strict';
// Capture the existing route resolver and identity once. Async consumers recheck this same context.
var membershipWatches=new Map();
function watchRouteMembership(cloud,key,owner,id,retire){
  var group=membershipWatches.get(key);
  if(!group||group.cloud!==cloud){
    group={cloud:cloud,listeners:new Map(),unsubscribe:null};
    membershipWatches.set(key,group);
    group.ready=Promise.resolve().then(function(){
      return cloud.subscribeToSharedTrip(owner,id,{membershipOnly:true,onMembersChange:function(){
        Array.from(group.listeners.keys()).forEach(function(listener){listener()})
      }})
    }).then(function(unsubscribe){
      if(typeof unsubscribe!=='function')throw new Error('Membership observation unavailable');
      if(group.listeners.size)group.unsubscribe=unsubscribe;else unsubscribe()
    })
  }
  group.listeners.set(retire,(group.listeners.get(retire)||0)+1);
  return {ready:group.ready,close:function(){
    var remaining=group.listeners.get(retire)-1;
    if(remaining)group.listeners.set(retire,remaining);else group.listeners.delete(retire);
    if(!group.listeners.size){
      if(membershipWatches.get(key)===group)membershipWatches.delete(key);
      if(group.unsubscribe){group.unsubscribe();group.unsubscribe=null}
    }
  }}
}
function captureRouteRead(win,onRetire){
  try{return routeRead(win,onRetire)}catch(error){return null}
}
function routeRead(win,onRetire){
  var cloud=win.TravelMateCloud,store=win.TravelMateTripStore,location=win.location;
  if(!location||!cloud?.currentUserId||!store?.getRouteTrip)return null;
  var route=location.pathname+location.search,params=new URLSearchParams(location.search);
  var id=params.get('id'),requested=params.get('owner'),actor=String(cloud.currentUserId()||'');
  if(!id||params.getAll('id').length!==1||params.getAll('owner').length>1||params.has('invite'))return null;
  var owner=requested===null?actor:requested,generation=cloud.currentIdentityGeneration?.();
  if(Boolean(actor)!==Boolean(owner)||actor&&!Number.isSafeInteger(generation))return null;
  var page=win.TravelMateNext25Source,epoch=page?.snapshot()?.epoch,expires=actor?0:Infinity;
  var key=JSON.stringify([actor,generation,owner,id,epoch,route]),watch=null,closed=false,pendingProof=null;
  function lookup(){
    if(closed||win.location.pathname+win.location.search!==route||win.TravelMateCloud!==cloud||win.TravelMateTripStore!==store||
       String(cloud.currentUserId()||'')!==actor||cloud.currentIdentityGeneration?.()!==generation||win.TravelMateNext25Source!==page)return null;
    var storage=cloud.localStorageStatus?.();
    if(storage?.state!=='READY'||String(storage.userId||'')!==actor||owner!==actor&&win.navigator.onLine===false)return null;
    if(page){
      var current=page.snapshot();
      if(!current||current.epoch!==epoch||String(current.tripId)!==id||String(current.ownerId||'')!==owner||String(current.userId||'')!==actor)return null;
    }
    var trip=store.getRouteTrip(id,requested);
    return trip&&String(trip.id)===id&&String(trip.ownerId||'')===owner&&!trip.deleted&&!trip.deletedAt&&!trip.deleted_at&&!trip.deletePending?trip:null;
  }
  function current(){try{return Date.now()<expires?lookup():null}catch(error){return null}}
  async function verifyCurrent(){
    try{
      if(!lookup())return null;
      if(actor){
        var session=await cloud.getSession();
        var validUntil=Number(session?.expires_at)*1000;
        if(session?.user?.id!==actor||!Number.isFinite(validUntil)||validUntil<=Date.now()||!lookup()){expires=0;return null}
        if(owner!==actor){
          if(!watch)watch=watchRouteMembership(cloud,key,owner,id,onRetire);
          await watch.ready;
          if(!lookup()||Date.now()>=validUntil)return null;
          var rows=await cloud.listTripMembers(owner,id);
          var matches=Array.isArray(rows)?rows.filter(function(row){return row?.user_id===actor}):[];
          if(matches.length!==1||!['viewer','editor'].includes(matches[0].role)){expires=0;return null}
        }
        expires=validUntil;
      }
      return current()
    }catch(error){expires=0;return null}
  }
  return {
    key:key,
    close:function(){closed=true;if(watch){watch.close();watch=null}},
    expiresAt:function(){return expires},
    current:current,
    verify:function(){
      // Join only a pending proof. The next settled read must verify again.
      if(!pendingProof)pendingProof=verifyCurrent().finally(function(){pendingProof=null});
      return pendingProof;
    }
  }
}
function localDateKey(value){
  var date=value instanceof Date?value:new Date(value||Date.now());
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}
function minutes(value){
  var match=/^(\d{1,2}):(\d{2})$/.exec(typeof value==='string'?value:'');
  if(!match)return null;
  var hour=Number(match[1]),minute=Number(match[2]);
  return hour<24&&minute<60?hour*60+minute:null
}
function scheduleMode(item){
  var raw=String(item&&(item.scheduleMode||item.timingMode||item.flexibility)||'').toLowerCase();
  if(raw==='fixed'||raw==='booked'||raw==='reservation')return'fixed';
  if(raw==='window'||raw==='time-window'||raw==='time_window')return'window';
  if(raw==='flexible'||raw==='free')return'flexible';
  return'planned'
}
function validScheduleId(value){return typeof value==='string'?value.trim()!=='':Number.isSafeInteger(value)}
function scheduleRows(trip,kind){var rows=kind==='activity'?trip?.activities:trip?.savedPlaces;return Array.isArray(rows)?rows:[]}
function currentScheduleRow(trip,item){
  return trip && item && !item.deleted && !item.deletedAt && !item.deleted_at && !item.deletePending &&
    (item.ownerId==null || (validScheduleId(item.ownerId)&&String(item.ownerId)===String(trip.ownerId))) &&
    (item.tripId==null || (validScheduleId(item.tripId)&&String(item.tripId)===String(trip.id)));
}
function recordsForDate(trip,date){
  return scheduleRows(trip,'activity').map(function(item){return{kind:'activity',record:item}})
    .concat(scheduleRows(trip,'place').map(function(item){return{kind:'place',record:item}}))
    .filter(function(entry){return currentScheduleRow(trip,entry.record)&&String(entry.record.date||'')===String(date||'')})
}
function explicitDayMode(trip,date){
  var value=String(trip&&trip.dayModes&&trip.dayModes[date]||'').toLowerCase();
  return value==='flexible'||value==='balanced'||value==='scheduled'?value:''
}
function dayMode(trip,date){
  var override=explicitDayMode(trip,date);
  if(override)return override;
  var records=recordsForDate(trip,date),explicit=records.filter(function(entry){return scheduleMode(entry.record)!=='planned'});
  if(!explicit.length)return'unclassified';
  var fixed=explicit.filter(function(entry){return scheduleMode(entry.record)==='fixed'}).length;
  var flexible=explicit.filter(function(entry){return scheduleMode(entry.record)==='flexible'}).length;
  if(fixed>=3||fixed/explicit.length>=.6)return'scheduled';
  if(!fixed&&flexible===explicit.length)return'flexible';
  return'balanced'
}
function coordinates(record){
  var rawLat=record&&(record.lat!==undefined?record.lat:record.latitude),rawLon=record&&(record.lon!==undefined?record.lon:record.lng!==undefined?record.lng:record.longitude);
  if(![rawLat,rawLon].every(function(value){
    return typeof value==='number'||(typeof value==='string'&&value.trim()!=='')
  }))return null;
  var lat=Number(rawLat),lon=Number(rawLon);
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return null;
  return{lat:lat,lon:lon}
}
function distanceKm(first,second){
  var a=coordinates(first),b=coordinates(second);
  if(!a||!b)return null;
  var toRad=Math.PI/180,dLat=(b.lat-a.lat)*toRad,dLon=(b.lon-a.lon)*toRad;
  var lat1=a.lat*toRad,lat2=b.lat*toRad;
  var hav=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(lat1)*Math.cos(lat2)*Math.sin(dLon/2)*Math.sin(dLon/2);
  return 6371*2*Math.atan2(Math.sqrt(hav),Math.sqrt(Math.max(0,1-hav)))
}
var TRAVEL_MODE_ALIASES={walk:'walk',walking:'walk',foot:'walk',bike:'bike',bicycle:'bike',cycling:'bike',drive:'drive',driving:'drive',car:'drive',rental_car:'drive',taxi:'taxi',cab:'taxi',uber:'taxi',ride_hailing:'taxi',rideshare:'taxi',transit:'transit',public:'transit',public_transport:'transit',bus:'transit',tram:'transit',metro:'metro',subway:'metro',underground:'metro',rail:'rail',train:'rail',railway:'rail'};
var TRAVEL_MODE_LABELS={walk:'\u05d4\u05dc\u05d9\u05db\u05d4',bike:'\u05d0\u05d5\u05e4\u05e0\u05d9\u05d9\u05dd',drive:'\u05e8\u05db\u05d1',taxi:'\u05de\u05d5\u05e0\u05d9\u05ea',transit:'\u05ea\u05d7\u05d1\u05d5\u05e8\u05d4 \u05e6\u05d9\u05d1\u05d5\u05e8\u05d9\u05ea',metro:'\u05de\u05d8\u05e8\u05d5',rail:'\u05e8\u05db\u05d1\u05ea'};
function normalizeTravelMode(value){return TRAVEL_MODE_ALIASES[String(value||'').toLowerCase()]||''}
function travelModeInfo(record,distance){
  var explicit=normalizeTravelMode(record&&(record.travelMode||record.transportMode));
  if(explicit)return Object.freeze({mode:explicit,source:'explicit'});
  var knownDistance=distance!==null&&distance!==undefined&&Number.isFinite(Number(distance));
  return Object.freeze({mode:knownDistance&&Number(distance)<=1.4?'walk':'transit',source:'inferred'})
}
function travelMode(record,distance){return travelModeInfo(record,distance).mode}
function travelModeLabel(value){var mode=normalizeTravelMode(value)||String(value||'');return TRAVEL_MODE_LABELS[mode]||'\u05ea\u05d7\u05d1\u05d5\u05e8\u05d4 \u05e6\u05d9\u05d1\u05d5\u05e8\u05d9\u05ea'}
function travelProfile(mode){return mode==='walk'?{speed:4.5,overhead:2}:mode==='bike'?{speed:14,overhead:3}:mode==='drive'?{speed:24,overhead:5}:mode==='taxi'?{speed:22,overhead:7}:mode==='metro'?{speed:28,overhead:7}:mode==='rail'?{speed:45,overhead:10}:{speed:16,overhead:8}}
function nonnegativeMinutes(value){
  if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return null;
  var n=Number(value);
  return Number.isFinite(n)&&n>=0?n:null;
}
function arrivalBuffer(record,options){
  return nonnegativeMinutes(record?.arrivalBufferMinutes)??nonnegativeMinutes(options?.bufferMinutes)??10;
}
function estimateTravelMinutes(previous,next){
  var explicit=nonnegativeMinutes(next?.travelMinutesBefore)??nonnegativeMinutes(next?.transitionMinutes)??nonnegativeMinutes(next?.travelMinutes);
  var distance=distanceKm(previous,next),modeInfo=travelModeInfo(next,distance),mode=modeInfo.mode;
  if(explicit!==null){
    return Object.freeze({minutes:Math.round(explicit),mode:mode,modeSource:modeInfo.source,source:'manual',distanceKm:distance})
  }
  if(distance===null)return null;
  var profile=travelProfile(mode),routeDistance=Math.max(.05,distance*1.25),estimated=Math.max(3,Math.ceil(routeDistance/profile.speed*60+profile.overhead));
  return Object.freeze({minutes:estimated,mode:mode,modeSource:modeInfo.source,source:'estimate',distanceKm:distance})
}
function clockTime(totalMinutes){
  if(!Number.isFinite(Number(totalMinutes))||Number(totalMinutes)<0)return'';
  var total=Math.round(Number(totalMinutes)),hours=Math.floor(total/60)%24,mins=total%60;
  return String(hours).padStart(2,'0')+':'+String(mins).padStart(2,'0')
}
function civilDay(value){
  var stamp=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value?stamp:NaN;
}
// Older planner rows without a duration occupy the standard one-hour slot.
function scheduledDuration(record){return record.duration==null?60:nonnegativeMinutes(record.duration)}
function transitionAssessment(previous,next,options){
  options=options||{};
  var previousStart=minutes(previous&&previous.time),nextStart=minutes(next&&next.time);
  if(previousStart===null||nextStart===null)return null;
  if(previous.date || next.date){
    var offset=(civilDay(next.date)-civilDay(previous.date))/60000;
    if(!Number.isFinite(offset) || offset<0)return null;
    nextStart+=offset;
  }
  var duration=scheduledDuration(previous);
  if(duration===null)return null;
  var gap=nextStart-(previousStart+duration);
  var fallback=estimateTravelMinutes(previous,next),supplied=options.travelEstimate,estimate=null;
  if(supplied&&nonnegativeMinutes(supplied.minutes)!==null){
    var suppliedDistance=nonnegativeMinutes(supplied.distanceKm);
    estimate=Object.freeze({minutes:Math.round(Number(supplied.minutes)),mode:normalizeTravelMode(supplied.mode)||(fallback&&fallback.mode)||'transit',modeSource:String(supplied.modeSource||(fallback&&fallback.modeSource)||'inferred'),source:String(supplied.source||'live'),distanceKm:suppliedDistance??fallback?.distanceKm??null,provider:String(supplied.provider||'')})
  }else estimate=fallback;
  if(!estimate)return null;
  var buffer=arrivalBuffer(next,options);
  var required=estimate.minutes+buffer,shortfall=Math.max(0,required-gap),leaveBy=nextStart-required;
  return Object.freeze({
    gapMinutes:gap,
    travelMinutes:estimate.minutes,
    bufferMinutes:buffer,
    requiredMinutes:required,
    shortfallMinutes:shortfall,
    latestDepartureTime:clockTime(leaveBy),
    risk:gap>=0&&shortfall>0,
    overlap:gap<0,
    mode:estimate.mode,
    modeSource:estimate.modeSource,
    source:estimate.source,
    distanceKm:estimate.distanceKm,
    provider:estimate.provider||''
  })
}
function transitionPairsForDate(trip,date){
  var frontier=null,pairs=[],counts={activity:new Map(),place:new Map()};
  ['activity','place'].forEach(function(kind){
    scheduleRows(trip,kind).forEach(function(row){
      if(row&&row.id!=null){var key=String(row.id);counts[kind].set(key,(counts[kind].get(key)||0)+1)}
    })
  });
  function routeIdentity(entry){return validScheduleId(entry.record.id)&&counts[entry.kind].get(String(entry.record.id))===1}
  // Ambiguous commitments still occupy time, but cannot identify a route endpoint.
  for(var next of scheduledEntries(trip,civilDay(date))){
    if(next.start>=1440)break;
    if(frontier && frontier.duration!==null && next.start>=frontier.end && next.start>=0 && frontier.end>=0&&routeIdentity(frontier)&&routeIdentity(next)){
      pairs.push({from:frontier,to:next});
    }
    if(!frontier || next.end>=frontier.end)frontier=next;
  }
  return pairs;
}
function transitionAssessmentsForDate(trip,date,options){
  options=options||{};
  var map=Object.create(null);
  for(var pair of transitionPairsForDate(trip,date)){
    var previous=pair.from,next=pair.to,live=typeof options.travelLookup==='function'?options.travelLookup(previous.record,next.record,previous.kind,next.kind):null,assessment=transitionAssessment(previous.record,next.record,live?Object.assign({},options,{travelEstimate:live}):options);
    if(!assessment||assessment.overlap)continue;
    map[next.kind+':'+String(next.record.id)]=Object.freeze({
      date:String(date),
      fromKind:previous.kind,
      fromId:String(previous.record.id),
      fromTitle:String(previous.record.title||previous.record.name||'הפעילות הקודמת'),
      toKind:next.kind,
      toId:String(next.record.id),
      gapMinutes:assessment.gapMinutes,
      travelMinutes:assessment.travelMinutes,
      bufferMinutes:assessment.bufferMinutes,
      requiredMinutes:assessment.requiredMinutes,
      shortfallMinutes:assessment.shortfallMinutes,
      latestDepartureTime:assessment.latestDepartureTime,
      risk:assessment.risk,
      mode:assessment.mode,
      modeSource:assessment.modeSource,
      source:assessment.source,
      provider:assessment.provider||'',
      distanceKm:assessment.distanceKm
    })
  }
  return map
}
// Project legacy clocks into occupied whole minutes only. Leave route targets,
// calendar eligibility, original data and editable values untouched.
function occupancyTime(record){
  var raw=record.time;
  var match=typeof raw==='string' && /^([01]?\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(raw);
  return match ? {minute:Number(match[1])*60+Number(match[2]),spill:Number(match[3])>0?1:0} :
    {minute:minutes(raw),spill:0};
}
function hasBookingSignal(record){
  return [record.scheduleMode,record.timingMode,record.flexibility].some(function(token){
    return typeof token==='string'&&['fixed','booked','reservation'].includes(token.trim().toLowerCase());
  });
}
function scheduledEntries(trip,dayStamp,budgetOnly){

  var entries=[];
  function include(record,kind){
    if(!currentScheduleRow(trip,record)||record.done===true)return;
    var mode=scheduleMode(record),clock=budgetOnly?occupancyTime(record):null;
    var time=clock?clock.minute:minutes(record.time);
    if(time===null || ((mode==='flexible'||mode==='window')&&!(budgetOnly&&hasBookingSignal(record))))return;
    var offset=(civilDay(record.date)-dayStamp)/60000;
    if(!Number.isFinite(offset)||offset>1440)return;
    var start=offset+time;
    var duration=scheduledDuration(record);
    var end=duration===null?offset+1440:start+duration;
    if(clock && duration>0)end+=clock.spill;
    if(offset < -1440 && end < 0)return;
    entries.push({record:record,kind:kind,start:start,end:end,duration:duration});
  }
  scheduleRows(trip,'activity').forEach(function(record){include(record,'activity')});
  scheduleRows(trip,'place').forEach(function(record){include(record,'place')});
  return entries.sort(function(a,b){return a.start-b.start;});
}
function freeTimeWindowsForDate(trip,date,options){
  options=options||{};
  var dayStart=minutes(options.startTime||'09:00'),dayEnd=minutes(options.endTime||'22:00');
  var minimum=Math.max(15,nonnegativeMinutes(options.minimumMinutes)??45);
  var dayStamp=civilDay(date);
  if(dayStart===null||dayEnd===null||dayEnd<=dayStart||!Number.isFinite(dayStamp))return [];
  var entries=scheduledEntries(trip,dayStamp,true);
  var windows=[],previous=null,priorDayOrigin=null;
  function append(end,next,origin){
    var start=Math.max(dayStart,previous?previous.end:dayStart);
    if(end-start<minimum)return;
    windows.push(Object.freeze({date:date,startTime:clockTime(start),endTime:clockTime(end),
      durationMinutes:Math.round(end-start),beforeId:origin?String(origin.record.id||''):'',
      afterId:next?String(next.record.id||''):''}));
  }
  // An overlapping commitment may require arriving before the first one's start.
  var deadline=Infinity;
  for(var i=entries.length-1;i>=0;i--){
    var row=entries[i];
    deadline=Math.min(deadline,row.start-(nonnegativeMinutes(row.record.arrivalBufferMinutes)??0));
    row.arrivalDeadline=deadline;
  }
  // Keep all possible origins tied at the latest finish. IDs stabilize display
  // only and never choose a shorter approach or turn unknown travel into free time.
  var finishes=new Map();
  for(var occupied of entries){
    if(!finishes.has(occupied.end))finishes.set(occupied.end,[]);
    finishes.get(occupied.end).push(occupied);
  }
  function precedes(a,b){return a.kind+':'+String(a.record.id??'')<b.kind+':'+String(b.record.id??'')}
  for(var first=0,last;first<entries.length;first=last){
    var entry=entries[first],latest=entry;
    for(last=first+1;last<entries.length&&entries[last].start===entry.start;last++){
      var peer=entries[last];
      if(peer.end>latest.end || (peer.end===latest.end && precedes(peer,latest)))latest=peer;
    }
    if(entry.start<0&&latest.end<=0){
      // This entry does not occupy today's schedule, but a known route from it may still matter.
      if(!priorDayOrigin||latest.end>priorDayOrigin.end)priorDayOrigin=latest;
      continue;
    }
    if(!previous||entry.start>=previous.end){
      var origin=previous||(entry.start<1440?priorDayOrigin:null);
      // Tied starts share the incoming leg. Do not carry a later stop's travel across other stops.
      var reserve=-1,limiting=entry,from=previous,known=true;
      var sources=origin?finishes.get(origin.end):[null];
      for(var k=first;k<last;k++){
        var next=entries[k];
        for(var source of sources){
          // A zero-duration row that starts now is not a preceding leg.
          if(source && source.start>=entry.start)continue;
          var travel=estimateTravelMinutes(source&&source.record,next.record);
          if(!travel && previous)known=false;
          var needed=travel?travel.minutes+arrivalBuffer(next.record,options):nonnegativeMinutes(next.record.arrivalBufferMinutes)??0;
          var departs=travel?source:previous;
          if(needed>reserve || (needed===reserve && (precedes(next,limiting) ||
             (next===limiting && departs && from && precedes(departs,from))))){
            reserve=needed;limiting=next;from=departs;
          }
        }
      }
      var cutoff=Math.min(entry.start-reserve,entry.arrivalDeadline);
      if(entry.start>=dayEnd&&cutoff>=dayEnd)break;
      // Unknown travel still prevents promising a gap between applicable commitments.
      if(known)append(cutoff,limiting,from);
    }
    if(entry.start>=dayEnd)return windows;
    if(!previous||latest.end>previous.end)previous=latest;
  }
  append(dayEnd,null,previous);
  return windows;
}
function upcomingFixed(trip,now,budgetOnly){
  var moment=now instanceof Date?now:new Date(now||Date.now()),today=localDateKey(moment),current=moment.getHours()*60+moment.getMinutes();
  return recordsForDate(trip,today).map(function(entry){
    var start=budgetOnly?occupancyTime(entry.record).minute:minutes(entry.record.time);
    return{kind:entry.kind,record:entry.record,start:start}
  }).filter(function(entry){
    return entry.record.done!==true&&(scheduleMode(entry.record)==='fixed'||(budgetOnly&&hasBookingSignal(entry.record)))&&entry.start!==null&&entry.start>=current
  }).sort(function(a,b){return a.start-b.start})
}
function nextFixedActivity(trip,now){
  return upcomingFixed(trip,now,false)[0]||null
}
function availableMinutesUntilNextFixed(trip,now,bufferMinutes){
  var moment=now instanceof Date?now:new Date(now||Date.now()),upcoming=upcomingFixed(trip,moment,true);
  if(!upcoming.length)return null;
  var current=moment.getHours()*60+moment.getMinutes();
  return Math.max(0,upcoming.reduce(function(limit,next){
    var reserve=Math.max(nonnegativeMinutes(bufferMinutes)??30,nonnegativeMinutes(next.record.arrivalBufferMinutes)??0);
    return Math.min(limit,next.start-current-reserve);
  },Infinity))
}
function availableMinutesForNearby(trip,now,windows){
  var moment=now instanceof Date?now:new Date(now||Date.now());
  if(!Number.isFinite(moment.getTime()))return null;
  var start=clockTime(moment.getHours()*60+moment.getMinutes());
  var gaps=windows||freeTimeWindowsForDate(trip,localDateKey(moment),{
    startTime:start,endTime:'22:00',minimumMinutes:15,bufferMinutes:10
  });
  var current=gaps.find(function(gap){return gap.startTime===start});
  var available=nonnegativeMinutes(current?.durationMinutes)??0;
  var beforeFixed=availableMinutesUntilNextFixed(trip,moment);
  return beforeFixed===null?available:Math.min(available,beforeFixed)
}
function clampNearbyDuration(value){
  var duration=Number(value);
  if(!Number.isFinite(duration))return null;
  return Math.min(360,Math.max(0,Math.round(duration)))
}
function durationNumber(value){
  var numbers={one:1,two:2,three:3,four:4,five:5,six:6,'אחת':1,'אחד':1,'שתי':2,'שני':2,'שלוש':3,'שלושה':3,'ארבע':4,'ארבעה':4,'חמש':5,'חמישה':5,'שש':6,'שישה':6};
  var normalized=String(value||'').toLowerCase();
  return Object.prototype.hasOwnProperty.call(numbers,normalized)?numbers[normalized]:Number(normalized)
}
var nearbyPreferencePresets=Object.freeze({
  food:Object.freeze({key:'food',label:'אוכל',categories:Object.freeze(['restaurants'])}),
  coffee:Object.freeze({key:'coffee',label:'קפה',categories:Object.freeze(['cafes'])}),
  quiet:Object.freeze({key:'quiet',label:'שקט',categories:Object.freeze(['parks','museums'])}),
  culture:Object.freeze({key:'culture',label:'תרבות',categories:Object.freeze(['museums','historic'])}),
  view:Object.freeze({key:'view',label:'נוף ותצפית',categories:Object.freeze(['viewpoints'])}),
  shopping:Object.freeze({key:'shopping',label:'קניות',categories:Object.freeze(['malls','markets','clothing'])})
});
function nearbyPreferencePreset(value){
  var text=String(value||'').toLowerCase().replace(/[׳״]/g,"'").replace(/\s+/g,' ').trim(),key=nearbyPreferencePresets[text]?text:'';
  if(!key&&/(?:\b(?:coffee|cafe|café)\b|קפה)/i.test(text))key='coffee';
  else if(!key&&/(?:\b(?:food|restaurant|meal|eat|dinner|lunch|breakfast)\b|אוכל|מסעד)/i.test(text))key='food';
  else if(!key&&/(?:\b(?:quiet|calm|peaceful|relax|relaxing)\b|שקט|רגוע|רגועה|להירגע)/i.test(text))key='quiet';
  else if(!key&&/(?:\b(?:culture|cultural|museum|gallery|historic|history)\b|תרבות|מוזיא|גלרי|היסטור)/i.test(text))key='culture';
  else if(!key&&/(?:\b(?:view|viewpoint|scenic|panorama|lookout)\b|תצפית|נוף|נופי|פנורמ)/i.test(text))key='view';
  else if(!key&&/(?:\b(?:shopping|shop|mall|market)\b|קניות|קניון|שוק)/i.test(text))key='shopping';
  var preset=nearbyPreferencePresets[key];return preset?Object.freeze({key:preset.key,label:preset.label,categories:preset.categories.slice()}):null
}
function parseNearbyDuration(value){
  var text=String(value||'').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim(),match,amount;
  if(!text)return null;
  if(/(?:half\s+(?:an?\s+)?hour|חצי\s+שעה)/.test(text))return 30;
  if(/(?:an?|one)\s+hour\s+and\s+(?:a\s+)?half/.test(text)||/שעה\s+וחצי/.test(text))return 90;
  if(/שעתיים\s+וחצי/.test(text))return 150;
  if(/שעה\s+ורבע/.test(text))return 75;
  match=text.match(/(\d+(?:[.,]\d+)?|one|two|three|four|five|six)\s*(?:and\s+(?:a\s+)?half\s*)?(?:hours?|hrs?|h)\b/);
  if(match){amount=durationNumber(match[1].replace(',','.'))+(/and\s+(?:a\s+)?half/.test(match[0])?.5:0);return clampNearbyDuration(amount*60)}
  match=text.match(/(\d+(?:[.,]\d+)?|one|two|three|four|five|six)\s*(?:minutes?|mins?|min|m)\b/);
  if(match)return clampNearbyDuration(durationNumber(match[1].replace(',','.')));
  if(/(?:^|\s)(?:(?:an?|one)\s+hour|(?:the\s+)?next\s+hour)(?:\s|$)/.test(text)||/(?:^|\s)שעה(?:\s|$)|בשעה\s+הקרובה/.test(text))return 60;
  if(/שעתיים/.test(text))return 120;
  match=text.match(/(\d+(?:[.,]\d+)?|אחת|אחד|שתי|שני|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה|שש|שישה)\s*(?:שעה|שעות)(?:\s+וחצי)?/);
  if(match){amount=durationNumber(match[1].replace(',','.'))+(/וחצי/.test(match[0])?.5:0);return clampNearbyDuration(amount*60)}
  match=text.match(/(\d+(?:[.,]\d+)?|אחת|אחד|שתי|שני|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה|שש|שישה)\s*(?:דקה|דקות)/);
  if(match)return clampNearbyDuration(durationNumber(match[1].replace(',','.')));
  return null
}
function parseMateNearbyIntent(value){
  var text=String(value||'').toLowerCase().replace(/[׳״]/g,"'").replace(/\s+/g,' ').trim();
  if(!text)return null;
  var metaOrNegated=/(?:\b(?:do\s+not|don't|dont|never)\s+(?:find|show|suggest|recommend)\b|\b(?:do\s+not|don't|dont)\s+(?:want|need|build|make)\b|\b(?:would\s+rather|rather)\s+not\b|\bnot\s+looking\s+for\b|\bno\s+(?:coffee|cafe|food|restaurant|shopping|museum|view|quiet)\b|\bavoid\s+(?:finding|showing|suggesting|recommending)?\b|\b(?:translate|rewrite|summari[sz]e|explain|define)\b|\b(?:wording|phrasing|phrase|prompt)\b|\bwrite\s+(?:(?:a|an|the)\s+)?(?:poem|story|sentence|prompt|message)\b|\bfind\s+the\s+(?:word|phrase)\b|אל\s+(?:תציע|תמליץ|תמצא|תמצאי|תראה|תציג)|בלי\s+(?:להציע|להמליץ|למצוא)|לא\s+(?:רוצה|רוצים|רוצות|מחפש|מחפשת|מחפשים|מחפשות|בא\s+לי)|אין\s+לי\s+חשק|תרג(?:ם|מי)|תסביר|הסבר|נסח|נסחי|ניסוח|כתוב\s+(?:שיר|סיפור|משפט|פרומפט)|כתבי\s+(?:שיר|סיפור|משפט|פרומפט)|מצא\s+את\s+(?:המילה|הביטוי))/i.test(text);
  if(metaOrNegated)return null;
  var preference=nearbyPreferencePreset(text);
  var negativePreference=/(?:\b(?:(?:do|does|did)\s+not|don't|doesn't|didn't|dont|doesnt|didnt|would\s+rather\s+not|rather\s+not|not)\s+(?:really\s+)?(?:want|need|feel\s+like|look(?:ing)?\s+for|get|grab)\b|\b(?:no|without)\s+(?:coffee|cafe|food|restaurant|shopping|museum|view|quiet)\b|(?:לא|אל)\s+(?:בא\s+לי|מתחשק\s+לי|רוצה|רוצים|רוצות|מחפש|מחפשת|מחפשים|מחפשות)|אין\s+לי\s+חשק)/i.test(text);
  if(preference&&negativePreference)return null;
  var nearby=/(?:\bnearby\b|\bnear\s+(?:me|us)\b|\bclose\s+by\b|\baround\s+(?:me|here)\b|\bin\s+(?:my|the)\s+area\b|לידי|לידינו|בסביבה|בסביבתי|סביבי|קרוב\s+אלי|קרוב\s+אליי|קרוב\s+אלינו|באזור\s+שלי|מקומות?\s+קרוב(?:ים|ות)?)/i.test(text);
  var discovery=/(?:\b(?:something|anything|things?)\s+to\s+do\b|\bwhat\s+(?:can|could|should)\s+(?:i|we)\s+do\b|\bwhere\s+(?:can|could|should)\s+(?:i|we)\s+go\b|\b(?:free|spare)\s+time\b|\b(?:find|suggest|recommend)\s+(?:(?:me|us)\s+)?(?:a\s+|some\s+)?(?:nearby\s+)?(?:place|activity|restaurant|cafe|coffee|food|museum|attraction|thing|something|anything)\b|\b(?:places?|activities|restaurants?|cafes?|coffee|food|museums?|attractions?)\s+(?:nearby|near\s+(?:me|us)|around\s+(?:me|here)|in\s+(?:my|the)\s+area)\b|מה\s+(?:(?:אפשר|כדאי|יש)\s+)?לעשות|מה\s+יש\s+בסביבה|משהו\s+לעשות|לאן\s+(?:אפשר|כדאי|נלך|ללכת)|זמן\s+פנוי|(?:מצא|מצאי|תמצא|תמצאי|הצע|הציעי|תציע|המלץ|המלצי|תמליץ)\s+(?:לי\s+|לנו\s+)?(?:מקום|פעילות|מסעדה|בית\s+קפה|קפה|אוכל|מוזיאון|אטרקציה|בילוי)|(?:מקומות?|פעילויות?|מסעדות?|(?:בית|בתי)\s+קפה|אוכל|מוזיאונים?|אטרקציות?|בילוי)\s+(?:לידי|לידינו|בסביבה|בסביבתי|סביבי|קרוב\s+אלי|קרוב\s+אליי|קרוב\s+אלינו|באזור\s+שלי))/i.test(text);
  var preferenceRequest=/(?:\b(?:want|wanna|need|looking\s+for|find|show|suggest|recommend|get|grab|feel\s+like)\b|רוצה|רוצים|רוצות|מחפש|מחפשת|מחפשים|מחפשות|בא\s+לי|מתחשק|יש\s+לי\s+חשק|תמצא|תמצאי|תציע|תמליץ|המלץ|המלצי)/i.test(text);
  var routeStops=requestedMiniRouteStops(text),routeRequest=routeStops>0&&/(?:\b(?:find|show|suggest|recommend|give|build|make|want|need|looking\s+for)\b|(?:תן|תני|מצא|מצאי|תמצא|תמצאי|הצע|הציעי|תציע|בנה|בני|רוצה|מחפש|מחפשת)\s*(?:לי|לנו)?)/i.test(text);
  if(routeStops&&!routeRequest)routeStops=0;
  discovery=discovery||Boolean(preference&&preferenceRequest)||routeRequest;
  if(!nearby||!discovery)return null;
  return Object.freeze({userInvoked:true,availableMinutes:parseNearbyDuration(text),mood:preference?preference.key:'',categories:preference?preference.categories.slice():[],miniRoute:routeStops>0,routeStops:routeStops,source:'mate'})
}
function requestedMiniRouteStops(value){
  var text=String(value||'').toLowerCase().replace(/[–—]/g,'-').replace(/\s+/g,' ').trim();
  var route=/(?:\bmini[- ]?route\b|\bshort\s+(?:walking\s+)?route\b|\b(?:2|3|two|three)\s*(?:-|or|to)?\s*(?:3|three)?\s+(?:nearby\s+)?(?:places?|stops?)\b|\b(?:places?|stops?)\s+(?:in\s+)?(?:a\s+)?(?:row|sequence)\b|מסלול\s+קצר|(?:2|3)\s*-\s*3\s+מקומות?|שני(?:ים)?\s*-\s*שלושה\s+מקומות?|(?:2|3|שני(?:ים)?|שתי|שלוש(?:ה)?)\s+(?:מקומות?|תחנות?)|מקומות?\s+ברצף)/i.test(text);
  if(!route)return 0;
  var twoOnly=/(?:\b(?:2|two)\s+(?:nearby\s+)?(?:places?|stops?)\b|(?:שני(?:ים)?|שתי)\s+(?:מקומות?|תחנות?))/i.test(text)&&!/(?:\b(?:3|three)\b|שלוש(?:ה)?)/i.test(text);
  return twoOnly?2:3
}
// A duration stored on a scheduled stop belongs to its original approach, not to an arbitrary POI.
function nearbyDestination(point){
  if(!point)return null;
  var {travelMinutesBefore,transitionMinutes,travelMinutes,...destination}=point;
  return destination;
}
function buildMiniRoute(places,request,travelLookup){
  request=request||{};var available=Number(request.availableMinutes),target=Math.min(3,Math.max(2,Math.round(Number(request.routeStops||3)))),origin=coordinates(request);
  if(!Number.isFinite(available)||available<60||!origin)return null;
  var seen=new Set(), next=request.nextFixedActivity&&request.nextFixedActivity.record;
  var pool=(Array.isArray(places)?places:[]).filter(function(place){
    var point=coordinates(place);
    if(!point)return false;
    var validId=typeof place.id==='string' ? place.id.trim()!=='' : Number.isSafeInteger(place.id);
    var provider=typeof place.source==='string' ? place.source.trim().toLowerCase() : '';
    var key=validId ? JSON.stringify(['id',provider,String(place.id)]) : JSON.stringify(['point',point.lat,point.lon]);
    if(seen.has(key))return false;
    seen.add(key);
    return true;
  }).slice(0,6);
  function travelLeg(from,to){
    var supplied=typeof travelLookup==='function' && travelLookup(from,to);
    var minutes=supplied ? nonnegativeMinutes(supplied.minutes) : null;
    return minutes===null ? estimateTravelMinutes(from,nearbyDestination(to)) : {minutes:minutes,source:supplied.source};
  }
  function evaluate(sequence){
    var previous=origin,legs=[],travel=0,live=true;
    for(var i=0;i<sequence.length;i+=1){
      var leg=travelLeg(previous,sequence[i]);
      if(!leg)return null;if(leg.source!=='live')live=false;legs.push(leg.minutes);travel+=leg.minutes;previous=sequence[i]
    }
    var onward=next?travelLeg(previous,next):null;
    if(next&&!onward)return null;
    if(onward&&onward.source!=='live')live=false;
    var onwardMinutes=onward?onward.minutes:0,visitBudget=available-travel-onwardMinutes,visit=Math.min(45,Math.floor((visitBudget/sequence.length)/5)*5);
    if(visit<30)return null;
    var total=travel+onwardMinutes+visit*sequence.length;
    return{sequence:sequence.slice(),legs:legs,onwardMinutes:onwardMinutes,visitMinutes:visit,totalTravelMinutes:travel+onwardMinutes,totalEstimatedMinutes:total,score:travel+onwardMinutes,live:live}
  }
  function bestFor(count){var best=null,used=new Array(pool.length).fill(false),sequence=[];function walk(){if(sequence.length===count){var candidate=evaluate(sequence);if(candidate&&(!best||candidate.score<best.score||candidate.score===best.score&&candidate.totalEstimatedMinutes<best.totalEstimatedMinutes))best=candidate;return}for(var i=0;i<pool.length;i+=1){if(used[i])continue;used[i]=true;sequence.push(pool[i]);walk();sequence.pop();used[i]=false}}walk();return best}
  for(var count=target;count>=2;count-=1){var best=bestFor(count);if(!best)continue;return Object.freeze({stops:Object.freeze(best.sequence.map(function(place,index){return Object.freeze({place:place,travelMinutes:best.legs[index],visitMinutes:best.visitMinutes})})),onwardMinutes:best.onwardMinutes,totalTravelMinutes:best.totalTravelMinutes,totalVisitMinutes:best.visitMinutes*count,totalEstimatedMinutes:best.totalEstimatedMinutes,availableMinutes:available,requestedStops:target,source:best.live?'live':'estimate'})}
  return null
}

function classifyNearbyTimeFit(options){
  options=options||{};
  var available=options.availableMinutes==null?null:Number(options.availableMinutes);
  var outbound=nonnegativeMinutes(options.outboundMinutes);
  var onward=options.onwardMinutes===undefined?0:nonnegativeMinutes(options.onwardMinutes);
  var known=options.travelKnown!==false && outbound!==null && onward!==null;
  var usable=available!==null&&Number.isFinite(available)&&known?Math.max(0,available-outbound-onward):null;
  var status=options.openingState==='closed'?'red':known&&usable!==null&&usable<30?'red':!known||options.openingState==='unknown'?'yellow':usable===null?'green':usable<45?'yellow':'green';
  return Object.freeze({status:status,usableMinutes:usable,constrained:available!==null&&Number.isFinite(available),travelKnown:known})
}
function buildNearbyRequest(options){
  options=options||{};
  var origin=coordinates(options.position);
  if(!origin)return null;
  var now=options.now instanceof Date?options.now:new Date(options.now||Date.now()),trip=options.trip||null,miniRoute=Boolean(options.miniRoute),routeStops=miniRoute?Math.min(3,Math.max(2,Math.round(Number(options.routeStops||3)))):0;
  var untilFixed=availableMinutesUntilNextFixed(trip,now,options.bufferMinutes),available=options.availableMinutes!==null&&options.availableMinutes!==undefined&&options.availableMinutes!==''&&Number.isFinite(Number(options.availableMinutes))?Number(options.availableMinutes):untilFixed;
  if(untilFixed!==null&&Number.isFinite(Number(untilFixed))&&Number.isFinite(Number(available)))available=Math.min(Number(available),Number(untilFixed));
  return Object.freeze({
    userInvoked:true,
    lat:origin.lat,
    lon:origin.lon,
    requestedAt:now.toISOString(),
    timeFit:miniRoute||options.timeFit!==false,
    availableMinutes:available,
    mood:String(options.mood||'').trim(),
    categories:Array.isArray(options.categories)?options.categories.slice():[],
    miniRoute:miniRoute,
    routeStops:routeStops,
    nextFixedActivity:nextFixedActivity(trip,now),
    note:'Context only. This helper never requests geolocation, starts timers, or sends notifications.'
  })
}
window.TravelMateTripContext=Object.freeze({
  captureRouteRead:captureRouteRead,
  localDateKey:localDateKey,
  scheduleMode:scheduleMode,
  recordsForDate:recordsForDate,
  explicitDayMode:explicitDayMode,
  dayMode:dayMode,
  coordinates:coordinates,
  distanceKm:distanceKm,
  normalizeTravelMode:normalizeTravelMode,
  travelMode:travelMode,
  travelModeInfo:travelModeInfo,
  travelModeLabel:travelModeLabel,
  estimateTravelMinutes:estimateTravelMinutes,
  clockTime:clockTime,
  transitionAssessment:transitionAssessment,
  transitionAssessmentsForDate:transitionAssessmentsForDate,
  transitionPairsForDate:transitionPairsForDate,
  freeTimeWindowsForDate:freeTimeWindowsForDate,
  nextFixedActivity:nextFixedActivity,
  availableMinutesUntilNextFixed:availableMinutesUntilNextFixed,
  availableMinutesForNearby:availableMinutesForNearby,
  clampNearbyDuration:clampNearbyDuration,
  parseNearbyDuration:parseNearbyDuration,
  nearbyPreferencePreset:nearbyPreferencePreset,
  requestedMiniRouteStops:requestedMiniRouteStops,
  parseMateNearbyIntent:parseMateNearbyIntent,
  classifyNearbyTimeFit:classifyNearbyTimeFit,
  buildNearbyRequest:buildNearbyRequest,
  nearbyDestination:nearbyDestination,
  buildMiniRoute:buildMiniRoute
})
})();
