// Offline only. No environment files, network clients, or provider calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const url = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const preferenceUrl = url(compile(fs.readFileSync('supabase/functions/_shared/preferences.ts', 'utf8')));
const providerAccessUrl = url(compile(fs.readFileSync('supabase/functions/_shared/providerAccess.ts', 'utf8')));
const P = await import(preferenceUrl);
const engineSource = fs.readFileSync('supabase/functions/recommendations/personalization.ts', 'utf8');
const E = await import(url(compile(engineSource).replace('../_shared/preferences.ts', preferenceUrl)));
let checks = 0;
const check = (name, fn) => { fn(); checks++; console.log(`PASS ${name}`); };
const movies = Array.from({ length: 1600 }, (_, i) => ({ id: i + 1, title: `Film ${i}`, genres: [i % 2 ? 'Comedy' : 'Drama'], release_year: 1950 + i % 75, metadata: { movielens_weighted_rating: 3 + i % 5 / 4, movielens_rating_count: 100 + i } }));
const ratings = movies.slice(0, 1200).map(m => ({ movie_id: m.id, rating: 4 }));
const profile = P.calculatePreferenceProfile(ratings, movies);
const genericProfile = P.toGenericTasteProfile(profile);
check('provider profile excludes personal statistics', () => {
  assert.equal(Object.hasOwn(genericProfile, 'rating_snapshot'), false);
  assert.equal(Object.hasOwn(genericProfile, 'rated_movie_count'), false);
  assert.equal(Object.hasOwn(genericProfile, 'average_rating'), false);
});
check('all 1200 ratings and exact statistics', () => { assert.equal(profile.rated_movie_count, 1200); assert.equal(profile.average_rating, 4); assert.equal(profile.genre_signals[0].sample_count, 600); });
check('empty/invalid/half-step ratings do not invent preferences', () => { assert.deepEqual(P.calculatePreferenceProfile([{movie_id: 1, rating: 3.7}], movies).preferred_genres, []); assert.equal(P.calculatePreferenceProfile([], movies).average_rating, null); });
check('five distinct changes, not a single rating, invalidate profile', () => { assert.equal(P.materiallyChanged(profile, P.calculatePreferenceProfile([{...ratings[0], rating: 4.5}, ...ratings.slice(1)], movies)), false); assert.equal(P.materiallyChanged(profile, P.calculatePreferenceProfile(ratings.slice(5), movies)), true); });
const days = E.dates(new Date('2026-12-07T22:00:00Z'));
check('generic provider prompt contains no user-linked fields', () => {
  const prompt = E.buildPoolPrompt(genericProfile, movies.slice(0, 100), days).prompt.userContent;
  assert.match(prompt, /archetype/);
  assert.doesNotMatch(prompt, /rating_snapshot|rated_movie_count|average_rating|user_id|token/i);
});
check('Istanbul date rollover and seven dates', () => { assert.equal(days[0], '2026-12-08'); assert.equal(days.length, 7); });
check('model migration invalidates previous prompt-version cache rows', () => {
  const current = { result: {}, schema_version: 2, prompt_version: 3, expires_at: new Date(Date.now() + 60000).toISOString(), profile };
  const previous = { ...current, prompt_version: 2 };
  assert.equal(E.cacheFresh(current, profile), true);
  assert.equal(E.cacheFresh(previous, profile), false);
});
const prepared = E.buildPoolPrompt(profile, E.selectCandidates(movies, profile, new Set(ratings.map(r => r.movie_id))), days);
const output = { pool: Array.from({length: 50}, (_,i)=>i+1), daily: days.map((date,i)=>({date,candidate_id:i+1})) };
check('50 distinct IDs and 7 valid dates', () => assert.ok(E.validatePool(output, prepared.candidates.map((_,i)=>i+1), 50, days)));
check('duplicates, out-of-catalog IDs, wrong dates and incomplete results rejected', () => {
  for (const mutate of [v=>v.pool[1]=v.pool[0], v=>v.pool[0]=9999, v=>v.daily[0].date='2020-01-01', v=>v.daily.pop(), v=>v.extra=true]) { const v=structuredClone(output); mutate(v); assert.equal(E.validatePool(v, Array.from({length:100},(_,i)=>i+1), 50, days), null); }
});
check('insufficient candidates reuse only after all daily IDs used', () => { assert.ok(E.validatePool({pool:[1,2], daily:days.map((date,i)=>({date,candidate_id:i%2+1}))},[1,2],2,days)); assert.ok(E.validatePool({pool:[],daily:[]},[],0,days)); });
check('dynamic prompt budget and catalog-wide selection', () => { const p=E.buildPoolPrompt(profile,movies.slice(0,100).map(m=>({...m,title:'x'.repeat(200),genres:Array(10).fill('g'.repeat(50))})),days); assert.ok(p.prompt.systemInstruction.length+p.prompt.userContent.length<=16000); assert.ok(p.candidates.length<100); assert.equal(prepared.candidates.length,100); assert.ok(prepared.candidates.every(m=>m.id>1200)); });
const now = new Date('2026-12-08T12:00:00Z');
const row = { cache_key:'pool', result:output, profile, schema_version:2,prompt_version:3,created_at:now.toISOString(),expires_at:new Date(+now+86400000).toISOString(),generation_version:0 };
check('cache TTL and schema', () => { assert.equal(E.cacheFresh(row,profile,+now),true); assert.equal(E.cacheFresh(row,profile,+now+2*86400000),false); assert.equal(E.cacheFresh({...row,schema_version:1},profile,+now),false); });
const store = new Map(); let clock = +now; let calls = 0; let fail = false; let hold; let release;
const admin = { rpc: async (name,a) => {
  const key=`${a.p_user_id}:${a.p_cache_key}`; const r=store.get(key);
  if(name==='read_ai_cache') return {data:[...store].filter(([k])=>k.startsWith(`${a.p_user_id}:`)).map(([,v])=>structuredClone(v))};
  if(name==='claim_ai_cache') {
    if([...store].some(([k,v])=>k.startsWith(`${a.p_user_id}:`) && v.lock_until>clock) || (r?.generation_version??0)!==a.p_expected_version) return {data:null};
    const next={...r,cache_key:a.p_cache_key,generation_version:(r?.generation_version??0)+1,lock_until:clock+60000};store.set(key,next);return {data:next.generation_version};
  }
  if(name==='publish_ai_cache') { if(!r || r.generation_version!==a.p_generation || r.lock_until<=clock)return {data:false};Object.assign(r,{result:a.p_result,profile:a.p_profile,profile_fingerprint:a.p_fingerprint,schema_version:2,prompt_version:3,created_at:new Date(clock).toISOString(),expires_at:new Date(clock+7*86400000).toISOString(),lock_until:null});return {data:true}; }
  if(name==='release_ai_cache'){if(r?.generation_version===a.p_generation)r.lock_until=null;return {data:null};}
  throw Error('unexpected RPC');
}};
const client = { from(table) { let cursor=0;let limit=500; const q={select(){return q},order(){return q},gt(_,v){cursor=v;return q},limit(v){limit=v;return q},eq(){return q},then(resolve){const data=(table==='movies'?movies:table==='ratings'?ratings:[]).filter(r=>(r.id??r.movie_id)>cursor).slice(0,limit);return Promise.resolve({data,error:null}).then(resolve)}};return q;} };
const deps={client,admin,userId:'A',enabled:true,syntheticProfile:profile,syntheticRatings:[],syntheticLists:[],now:()=>new Date(clock),dnaPrompt:()=>({}),dnaSchema:{},validateDna:v=>v,generate:async(prompt,schema,validate)=>{calls++;if(hold)await hold;if(fail)throw Error('quota_denied_or_timeout');const count=schema.properties.pool.minItems;const ds=schema.properties.daily.items.properties.date.enum;return validate({pool:Array.from({length:count},(_,i)=>i+1),daily:count?ds.filter(d=>d!=='unused').map((date,i)=>({date,candidate_id:i%count+1})):[]});}};
const first=await E.runPersonalization({version:2,operation:'pool'},deps);
check('integrated keyset reads, Gemini mapping, cache publish and reserved daily IDs',()=>{assert.equal(first.source,'gemini');assert.equal(first.result.pool.length,50);assert.equal(new Set(first.result.pool).size,50);assert.ok(first.available_ids.every(id=>!first.result.daily.some(d=>d.candidate_id===id)));});
const syntheticProfileResult=await E.runPersonalization({version:2,operation:'pool'},{...deps,userId:'synthetic',syntheticProfile:profile,syntheticRatings:[],syntheticLists:[]});
check('fixed synthetic profile keeps the pre/post fingerprint stable',()=>{assert.equal(syntheticProfileResult.source,'gemini');assert.notEqual(syntheticProfileResult.reason_code,'preferences_changed');});
const callsAfterSynthetic= calls;
await E.runPersonalization({version:2,operation:'pool'},deps);
check('cache hit avoids provider call',()=>assert.equal(calls,callsAfterSynthetic));
fail=true;
const failed=await E.runPersonalization({version:2,operation:'pool'}, {...deps,userId:'B'});
check('quota/timeout failure releases lock and never overwrites cache',()=>{assert.equal(failed.source,'fallback');assert.equal(store.get('B:pool').lock_until,null);assert.equal(store.get('B:pool').result,undefined);assert.ok(store.get('A:pool').result);});
fail=false;hold=new Promise(r=>release=r);
const pending=E.runPersonalization({version:2,operation:'pool'}, {...deps,userId:'C'});
await new Promise(r=>setTimeout(r,10));
const duplicate=await E.runPersonalization({version:2,operation:'pool'}, {...deps,userId:'C'});
check('concurrent duplicate request does not generate again',()=>assert.equal(duplicate.reason_code,'generation_in_progress'));
clock+=61000;hold=null;
const replacement=await E.runPersonalization({version:2,operation:'pool'}, {...deps,userId:'C'});
release();await pending;
check('expired lease and stale response cannot overwrite newer generation',()=>{assert.equal(replacement.source,'gemini');assert.equal(store.get('C:pool').generation_version,2);});
hold=new Promise(r=>release=r);
const deleting=E.runPersonalization({version:2,operation:'pool'},{...deps,userId:'deleted'});
await new Promise(r=>setTimeout(r,10));
store.delete('deleted:pool'); // Mock auth.users ON DELETE CASCADE while generation is in flight.
release();hold=null;await deleting;
check('deleted cache is not recreated by a late response; other users retained',()=>{assert.equal(store.has('deleted:pool'),false);assert.ok(store.get('A:pool').result);});
const dna=await E.runPersonalization({version:2,operation:'cinedna'},{...deps,userId:'DNA',generate:async()=>({identity_name:'Sinema Kaşifi',identity_description:'Film tercihleri',taste_tags:['Komedi'],analysis_tr:'Tercih özeti.'})});
check('CineDNA uses independent cache record',()=>{assert.equal(dna.source,'gemini');assert.equal(store.get('DNA:cinedna').result.taste_tags.length,1);assert.equal(store.has('DNA:pool'),false);});
const sql=fs.readFileSync('supabase/migrations/20261208120000_add_private_ai_cache.sql','utf8');
check('migration isolation, deletion cascade and compare-and-swap guards (static)',()=>{assert.match(sql,/references auth.users\(id\) on delete cascade/);assert.match(sql,/revoke all on private.ai_cache from public, anon, authenticated/);assert.match(sql,/grant select, insert, update on private.ai_cache to service_role/);assert.match(sql,/generation_version = p_generation/);assert.match(sql,/lock_until > pg_catalog.clock_timestamp\(\)/);});
check('claim uses the cache FK without auth.users reads',()=>{assert.match(sql,/returns integer language plpgsql security invoker/);assert.match(sql,/exception when foreign_key_violation then/);assert.doesNotMatch(sql,/select 1 from auth\.users/);assert.doesNotMatch(sql,/grant select .*auth\.users/);});
check('provider completion validation and limits retained (static)',()=>{const s=fs.readFileSync('supabase/functions/recommendations/index.ts','utf8');for(const text of ["finishReason !== 'STOP'",'JSON.parse(normalized)','maxOutputTokens: 1024','15_000','REAL_USER_DATA_TRANSFER_ENABLED = false','integrationReady = true'])assert.ok(s.includes(text));});
check('Gemini 3.5 model and structured-output config are guarded (static)',()=>{const security=fs.readFileSync('supabase/functions/recommendations/security.ts','utf8');const s=fs.readFileSync('supabase/functions/recommendations/index.ts','utf8');assert.match(security,/gemini-3\.5-flash-lite/);for(const text of ['responseMimeType: \'application/json\'','responseJsonSchema: responseSchema','thinkingConfig: { thinkingLevel: \'MINIMAL\' }'])assert.ok(s.includes(text));});
check('synthetic v2 uses real catalog rows and never client consumed_ids',()=>{const s=fs.readFileSync('supabase/functions/recommendations/index.ts','utf8');assert.match(s,/v2-catalog-120/);assert.match(s,/from\('movies'\)/);assert.match(s,/loadSyntheticDemoCatalog/);assert.doesNotMatch(s,/970001 \+ index|Katalog film ID/);});
check('synthetic metrics are usage-only and allowlisted',()=>{const s=fs.readFileSync('supabase/functions/recommendations/index.ts','utf8');assert.match(s,/isSyntheticTestEnabled\(user\.id\)/);assert.match(s,/prompt_token_count/);assert.match(s,/quota_reserved/);assert.doesNotMatch(s,/responseBody.*console\.log/);});
check('authenticated users remain quota-gated and provider access is server-side',()=>{const s=fs.readFileSync('supabase/functions/recommendations/index.ts','utf8');const access=fs.readFileSync('supabase/functions/_shared/providerAccess.ts','utf8');const quota=fs.readFileSync('supabase/migrations/20261209100000_remove_ai_allowlist_gate.sql','utf8');assert.match(s,/supabase\.auth\.getUser\(token\)/);assert.match(s,/isProviderAllowed/);assert.match(access,/return false/);assert.match(quota,/create or replace function public\.reserve_ai_daily_quota/);for(const marker of ['user_rate_limit_reached','global_rate_limit_reached','user_concurrency_limit_reached','global_concurrency_limit_reached','pg_advisory_xact_lock','ai_request_reservations'])assert.ok(quota.includes(marker),`missing quota marker: ${marker}`);});
console.log(`${checks} offline checks passed`);

// Exercise the real provider parser/timeout/quota wrapper with in-memory flags and mocked fetch.
// Production files and real transfer flags are never changed.
const securityUrl = url(compile(fs.readFileSync('supabase/functions/recommendations/security.ts', 'utf8')));
const engineUrl = url(compile(engineSource).replace('../_shared/preferences.ts', preferenceUrl));
const providerStubUrl = url('export const isProviderAllowed = async () => true;');
let indexSource = fs.readFileSync('supabase/functions/recommendations/index.ts', 'utf8')
  .replace("import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';", 'const createClient = () => ({});')
  .replace('../_shared/preferences.ts', preferenceUrl).replace('../_shared/providerAccess.ts', providerStubUrl).replace('./personalization.ts', engineUrl).replace('./security.ts', securityUrl)
  .replace('const REAL_USER_DATA_TRANSFER_ENABLED = false;', 'const REAL_USER_DATA_TRANSFER_ENABLED = true;');
indexSource += '\nexport { askGeminiStructured, extractCompleteGeminiText, readSyntheticTestRequest, readSyntheticV2Request };';
const originalDeno = globalThis.Deno;
globalThis.Deno = {env:{get:key=>key==='GEMINI_API_KEY'?'offline-placeholder':undefined},serve:()=>{}};
const transport = await import(url(compile(indexSource)));
const v1Request = await transport.readSyntheticTestRequest(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ operation: 'cinedna', profile: 'sci-fi-thriller' }) }));
const v2Request = await transport.readSyntheticV2Request(new Request('https://example.test', { method: 'POST', body: JSON.stringify({ version: 2, operation: 'pool' }) }));
check('V1 and V2 synthetic request contracts pass their real validators', () => { assert.deepEqual(v1Request, { operation: 'cinedna', profile: 'sci-fi-thriller' }); assert.deepEqual(v2Request, { version: 2, operation: 'pool' }); });
const originalFetch=globalThis.fetch;
let reservations=0;let finishes=0;
const quota={rpc:async name=>name==='check_provider_access'?{data:{allowed:true},error:null}:name==='finish_ai_request'?(finishes++,{data:true}):(reservations++,{data:[{allowed:true,request_id:1,reservation_expires_at:new Date(Date.now()+60000).toISOString()}]})};
const offlineUserId='00000000-0000-4000-8000-000000000001';
const invoke=admin=>transport.askGeminiStructured(admin,offlineUserId,{systemInstruction:'test',userContent:'test'},{},v=>E.validatePool(v,[1],1,[]),false);
const invokeWithMetrics=(admin,metrics)=>transport.askGeminiStructured(admin,offlineUserId,{systemInstruction:'test',userContent:'test'},{},v=>E.validatePool(v,[1],1,[]),true,metrics);
try {
  globalThis.fetch=async()=>new Response('{');
  await assert.rejects(()=>invoke(quota));
  globalThis.fetch=async()=>new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'{}'}]}}]}));
  await assert.rejects(()=>invoke(quota));
  globalThis.fetch=async()=>{throw new DOMException('offline timeout','AbortError');};
  await assert.rejects(()=>invoke(quota),e=>e.kind==='timeout');
  globalThis.fetch=async()=>{throw Error('quota denial must not fetch');};
  await assert.rejects(()=>invoke({rpc:async()=>({data:[{allowed:false,reason_code:'user_daily_limit_reached'}]})}),e=>e.kind==='quota_denied');
  const metrics={};
  globalThis.fetch=async()=>new Response(JSON.stringify({error:{code:503,status:'UNAVAILABLE',message:'redacted'}}),{status:503});
  await assert.rejects(()=>invokeWithMetrics(quota,metrics),e=>e.kind==='server');
  assert.equal(metrics.provider_http_status,503);assert.equal(metrics.provider_error_status,'UNAVAILABLE');assert.equal(metrics.provider_error_code,503);assert.equal(metrics.error_kind,'server');
  assert.equal(reservations,4);assert.equal(finishes,3);
  console.log('PASS real transport rejects invalid JSON, provider HTTP status, timeout and quota denial without retry');
} finally { globalThis.fetch=originalFetch;globalThis.Deno=originalDeno; }
