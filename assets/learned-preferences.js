(function(){
'use strict';

if(window.TravelMateLearnedPreferences)return;

var REVIEW_STATES=Object.freeze({
  SUGGESTED:'suggested',
  CONFIRMED:'confirmed',
  REJECTED:'rejected',
  DELETED:'deleted'
});

var SOURCE_SCOPES=Object.freeze({
  TRIP:'trip',
  CROSS_TRIP:'cross_trip'
});

var ALLOWED_EVENT_KINDS=Object.freeze([
  'completed_activity',
  'completed_place'
]);

var FORBIDDEN_EVENT_KINDS=Object.freeze([
  'document',
  'document_text',
  'receipt',
  'receipt_text',
  'vault',
  'credential',
  'medical_note',
  'private_note',
  'private_message',
  'raw_gps',
  'gps_history'
]);

var TRANSITIONS=Object.freeze({
  suggested:Object.freeze({confirmed:true,rejected:true,deleted:true}),
  confirmed:Object.freeze({rejected:true,deleted:true}),
  rejected:Object.freeze({deleted:true}),
  deleted:Object.freeze({})
});

function clean(value,max){
  var text=String(value==null?'':value).trim().replace(/\s+/g,' ');
  return max?text.slice(0,max):text;
}

function clamp(value){
  var number=Number(value);
  if(!Number.isFinite(number))return 0;
  return Math.round(Math.max(0,Math.min(1,number))*1000)/1000;
}

function iso(value){
  if(!value)return '';
  var date=value instanceof Date?value:new Date(value);
  return Number.isNaN(date.getTime())?'':date.toISOString();
}

function isAllowedEventKind(kind){
  return ALLOWED_EVENT_KINDS.indexOf(clean(kind,60))>=0;
}

function isForbiddenEventKind(kind){
  return FORBIDDEN_EVENT_KINDS.indexOf(clean(kind,60))>=0;
}

function createEvidence(input){
  input=input||{};
  var eventKind=clean(input.eventKind,60);
  if(!isAllowedEventKind(eventKind)||isForbiddenEventKind(eventKind))return null;
  return Object.freeze({
    id:clean(input.id,80),
    sourceTripId:clean(input.sourceTripId,120)||null,
    eventKind:eventKind,
    eventRef:clean(input.eventRef,160)||null,
    observedAt:iso(input.observedAt)||null,
    weight:clamp(input.weight==null?0.5:input.weight)
  });
}

function normalizeCandidate(input){
  input=input||{};
  var evidence=Array.isArray(input.evidence)?input.evidence.map(createEvidence).filter(Boolean):[];
  var state=Object.keys(REVIEW_STATES).map(function(key){return REVIEW_STATES[key]}).indexOf(input.reviewState)>=0
    ? input.reviewState
    : REVIEW_STATES.SUGGESTED;
  var scope=input.sourceScope===SOURCE_SCOPES.CROSS_TRIP?SOURCE_SCOPES.CROSS_TRIP:SOURCE_SCOPES.TRIP;
  return Object.freeze({
    id:clean(input.id,120),
    preferenceKey:clean(input.preferenceKey,120),
    value:input.value==null?'':input.value,
    confidence:clamp(input.confidence),
    reviewState:state,
    sourceScope:scope,
    createdAt:iso(input.createdAt)||new Date().toISOString(),
    updatedAt:iso(input.updatedAt)||new Date().toISOString(),
    reviewedAt:iso(input.reviewedAt)||null,
    lastEvidenceAt:iso(input.lastEvidenceAt)||null,
    evidence:evidence
  });
}

function transition(candidate,nextState,now){
  var current=normalizeCandidate(candidate);
  var next=clean(nextState,30);
  if(!TRANSITIONS[current.reviewState]||!TRANSITIONS[current.reviewState][next])return null;
  var timestamp=iso(now)||new Date().toISOString();
  return Object.freeze(Object.assign({},current,{
    reviewState:next,
    updatedAt:timestamp,
    reviewedAt:timestamp
  }));
}

function addEvidence(candidate,evidenceInput,confidenceDelta,now){
  var current=normalizeCandidate(candidate);
  var evidence=createEvidence(evidenceInput);
  if(!evidence)return null;
  if(current.reviewState===REVIEW_STATES.DELETED)return null;
  var duplicate=current.evidence.some(function(item){
    return item.eventKind===evidence.eventKind &&
      item.sourceTripId===evidence.sourceTripId &&
      item.eventRef===evidence.eventRef;
  });
  if(duplicate)return current;
  var timestamp=iso(now)||new Date().toISOString();
  var delta=Number(confidenceDelta);
  if(!Number.isFinite(delta))delta=0.05;
  return Object.freeze(Object.assign({},current,{
    confidence:clamp(current.confidence+delta*evidence.weight),
    updatedAt:timestamp,
    lastEvidenceAt:evidence.observedAt||timestamp,
    evidence:current.evidence.concat([evidence])
  }));
}

function removeEvidence(candidate,predicate){
  var current=normalizeCandidate(candidate);
  var keep=current.evidence.filter(function(item){return !predicate(item)});
  if(keep.length===current.evidence.length)return current;
  var confidence=clamp(current.confidence*(keep.length?0.8:0.5));
  return Object.freeze(Object.assign({},current,{
    confidence:confidence,
    updatedAt:new Date().toISOString(),
    evidence:keep
  }));
}

function canPersonalize(candidate,learningEnabled){
  var current=normalizeCandidate(candidate);
  return learningEnabled===true && current.reviewState===REVIEW_STATES.CONFIRMED;
}

function evidenceOwnedBy(evidence,authenticatedUserId){
  var userId=clean(authenticatedUserId,120);
  var ownerId=clean(evidence&&evidence.sourceOwnerId,120);
  return Boolean(userId&&ownerId&&userId===ownerId);
}

function createOwnedEvidence(input,authenticatedUserId){
  if(!evidenceOwnedBy(input,authenticatedUserId))return null;
  return createEvidence(input);
}


function categoryToInterests(value){
  var text=clean(value,100).toLowerCase();
  var map=[
    {key:'culture',words:['culture','תרבות','museum','מוזיאון','art','אמנות','gallery','גלריה']},
    {key:'history',words:['history','histor','היסטוריה','historic','old town','עיר עתיקה','castle','טירה']},
    {key:'food',words:['food','אוכל','restaurant','מסעדה','cafe','בית קפה','culinary','מטבח']},
    {key:'nature',words:['nature','טבע','park','פארק','garden','גן','hiking','הליכה','trail','שביל']},
    {key:'shopping',words:['shopping','קניות','mall','קניון','market','שוק','outlet']},
    {key:'nightlife',words:['nightlife','חיי לילה','bar','מועדון','club','pub']},
    {key:'photography',words:['photography','צילום','viewpoint','תצפית','scenic','נוף']},
    {key:'relaxation',words:['relaxation','מנוחה','spa','ספא','beach','חוף']}
  ];
  var result=[];
  map.forEach(function(item){
    if(item.words.some(function(word){return text.indexOf(word)>=0;}))result.push(item.key);
  });
  return result;
}

function ownedTripId(trip,authenticatedUserId){
  if(!trip||(typeof trip.id!=='string'&&!Number.isSafeInteger(trip.id))||typeof trip.ownerId!=='string'||typeof authenticatedUserId!=='string')return '';
  var id=clean(trip.id),owner=clean(trip.ownerId),actor=clean(authenticatedUserId);
  // Evidence stores at most 120 characters. Do not merge identities by truncating them.
  return id&&id.length<=120&&owner&&owner.length<=120&&owner===actor?id:'';
}

function retiredTrip(trip){
  return Boolean(trip.deleted===true||trip.deletedAt||trip.deleted_at||trip.deletePending);
}

function completedCategoryEvidence(trip,tripId,authenticatedUserId){
  var records=[];
  ['activities','savedPlaces','places'].forEach(function(key){
    (Array.isArray(trip[key])?trip[key]:[]).forEach(function(item){
      if(!item||item.done!==true||(typeof item.id!=='string'&&!Number.isSafeInteger(item.id)))return;
      var eventRef=clean(item.id);
      if(!eventRef||eventRef.length>160)return;
      var interests=categoryToInterests(item.category);
      interests.forEach(function(preferenceKey){
        var evidence=createOwnedEvidence({
          id:tripId+':'+eventRef.slice(0,120)+':'+preferenceKey,
          sourceOwnerId:authenticatedUserId,
          sourceTripId:tripId,
          eventKind:key==='activities'?'completed_activity':'completed_place',
          eventRef:eventRef
        },authenticatedUserId);
        if(evidence)records.push({preferenceKey:preferenceKey,evidence:evidence});
      });
    });
  });
  return records;
}

function buildCrossTripSuggestions(trips,authenticatedUserId){
  var list=Array.isArray(trips)?trips:[];
  var tripsById=new Map();
  list.forEach(function(trip){
    var id=ownedTripId(trip,authenticatedUserId);
    if(!id)return;
    var group=tripsById.get(id);
    if(!group){
      group={retired:false,conflict:false,signature:null,records:null};
      tripsById.set(id,group);
    }
    if(retiredTrip(trip)){group.retired=true;return;}
    var onePerInterest=new Map();
    completedCategoryEvidence(trip,id,authenticatedUserId).forEach(function(item){
      if(!onePerInterest.has(item.preferenceKey))onePerInterest.set(item.preferenceKey,item);
    });
    var signature=JSON.stringify(Array.from(onePerInterest.keys()).sort().map(function(key){
      var evidence=onePerInterest.get(key).evidence;
      return [key,evidence.eventKind,evidence.eventRef];
    }));
    if(group.signature===null){
      group.signature=signature;
      group.records=onePerInterest;
    }else if(group.signature!==signature){
      group.conflict=true;
    }
  });
  var byPreference=Object.create(null),totalTrips=0;
  tripsById.forEach(function(group,id){
    if(group.retired)return;
    totalTrips++;
    // Conflicting copies count once for coverage, with no evidence from that trip.
    if(group.conflict)return;
    group.records.forEach(function(item){
      var bucket=byPreference[item.preferenceKey]||
        (byPreference[item.preferenceKey]={tripIds:Object.create(null),evidence:[]});
      bucket.tripIds[id]=true;
      bucket.evidence.push(item.evidence);
    });
  });
  if(totalTrips<2)return [];
  return Object.keys(byPreference).map(function(preferenceKey){
    var bucket=byPreference[preferenceKey];
    var tripIds=Object.keys(bucket.tripIds);
    if(tripIds.length<2)return null;
    var coverage=tripIds.length/totalTrips;
    var confidence=Math.min(0.9,Math.round((0.5+(coverage*0.4))*1000)/1000);
    return normalizeCandidate({
      id:'cross-trip:'+preferenceKey,
      preferenceKey:'interests',
      value:preferenceKey,
      confidence:confidence,
      reviewState:REVIEW_STATES.SUGGESTED,
      sourceScope:SOURCE_SCOPES.CROSS_TRIP,
      evidence:bucket.evidence
    });
  }).filter(Boolean);
}

function exportForMate(candidate,learningEnabled){
  var current=normalizeCandidate(candidate);
  if(!canPersonalize(current,learningEnabled))return null;
  return Object.freeze({
    preferenceKey:current.preferenceKey,
    value:current.value,
    reviewState:current.reviewState,
    sourceScope:current.sourceScope
  });
}

window.TravelMateLearnedPreferences=Object.freeze({
  REVIEW_STATES:REVIEW_STATES,
  SOURCE_SCOPES:SOURCE_SCOPES,
  ALLOWED_EVENT_KINDS:ALLOWED_EVENT_KINDS,
  FORBIDDEN_EVENT_KINDS:FORBIDDEN_EVENT_KINDS,
  isAllowedEventKind:isAllowedEventKind,
  createEvidence:createEvidence,
  createOwnedEvidence:createOwnedEvidence,
  evidenceOwnedBy:evidenceOwnedBy,
  normalizeCandidate:normalizeCandidate,
  transition:transition,
  addEvidence:addEvidence,
  removeEvidence:removeEvidence,
  canPersonalize:canPersonalize,
  buildCrossTripSuggestions:buildCrossTripSuggestions,
  exportForMate:exportForMate
});
window.dispatchEvent(new CustomEvent('travelmate:learned-preferences-ready'));
})();
