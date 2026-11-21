"use strict";
// npm install, then npm test. jsdom is a development dependency only.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const {JSDOM}=require("jsdom");
const Form=require("./web/form.js");
const catalog={ok:true,api_version:1,server_id:"server-001",server_name:"Blue3 Scoreboard",server_time:"2026-11-13T20:00",rate:"1",
  capabilities:{create_players:true,create_competitions:true},
  competitions:[{id:13,name:"Season 13",note:"2026 4th quarter"},{id:14,name:"Season 14",note:""}],
  players:[{id:1,name:"蓝白碗"},{id:2,name:"admin"},{id:3,name:"fox"},{id:4,name:"8g"}]};
const plain=(value)=>JSON.parse(JSON.stringify(value));
const flush=async()=>{for(let i=0;i<5;i++)await new Promise(setImmediate);};
const baseDraft={competition_id:13,played_at:"2026-11-13T20:00",rate:"1",
  entries:[{player_id:1,base:"0.1",battle_count:"8"},{player_id:2,base:"0.2",battle_count:"8"},{player_id:3,base:"-0.3",battle_count:"6"}]};
assert.equal(Form.validate(baseDraft).valid,true);
for(const value of ["1.5","-1","","1000001","NaN"]) assert.equal(Form.count(value),null);
for(const value of ["1.001","NaN","Infinity","1e2","1000000.01",""]) assert.equal(Form.cents(value),null);
assert.equal(Form.validate({...baseDraft,rate:"1.25"}).totals[0],1250);
assert.equal(Form.validate({...baseDraft,entries:[...baseDraft.entries.slice(0,2),{player_id:3,base:"-0.29",battle_count:"1"}]}).balance,1);
assert.equal(Form.validate({...baseDraft,entries:[baseDraft.entries[0],baseDraft.entries[0]]}).valid,false);

async function setup(initial={}) {
  const dom=new JSDOM(fs.readFileSync(path.join(__dirname,"web/index.html"),"utf8"),{url:"http://127.0.0.1:18976",runScripts:"outside-only"});
  const {window}=dom, calls=[];
  const state={pending:null,connected:false,failConnect:false,loseReply:false,catalog:plain(catalog),...initial};
  window.confirm=()=>true;
  window.fetch=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):null;
    calls.push({url,body});
    let status=200,result;
    if(url==="/api/config") result={token:"local-token",server_url:"http://server:8766",connected:state.connected,catalog:state.connected?state.catalog:null,pending:state.pending};
    else if(url==="/api/connect") {
      if(state.failConnect){status=502;result={error:"连接失败",pending:Boolean(state.pending)};}
      else {state.connected=true;result=state.catalog;}
    } else if(url==="/api/statistics") {
      if(state.queryGate) await state.queryGate;
      if(state.queryError){status=502;result={error:"服务器暂时无法连接"};}
      else result={ok:true,view:body.view,score_scale:10000,match_count:2,
        player:{id:1,name:"蓝白碗"},rows:state.queryEmpty?[]:body.view==="records"?
        [{id:1,name:"蓝白碗",rank:1,matches:16,total_units:100000},{id:2,name:"<img src=x>",rank:2,matches:8,total_units:-100000}]:
        [{id:2,name:"admin",matches:8,wins:1,draws:0,losses:0,difference_units:400000},
         {id:4,name:"8g",matches:6,wins:0,draws:1,losses:0,difference_units:0},
         {id:3,name:"fox",matches:6,wins:0,draws:0,losses:1,difference_units:-300000}]};
    } else if(url==="/api/submit") {
      if(state.loseReply){status=502;state.pending={server_url:"http://server:8766",payload:body};result={error:"响应中断",pending:true};}
      else {status=201;state.pending=null;result={ok:true,id:42,participants:body.entries.length};}
    } else result={ok:true};
    return {ok:status>=200&&status<300,status,json:async()=>plain(result)};
  };
  for(const file of ["form.js","app.js","query.js"])vm.runInContext(fs.readFileSync(path.join(__dirname,"web",file),"utf8"),dom.getInternalVMContext(),{filename:file});
  const get=(id)=>window.document.getElementById(id);
  const fill=(id,value)=>{get(id).value=value;get(id).dispatchEvent(new window.Event("input",{bubbles:true}));};
  const submit=(id)=>get(id).dispatchEvent(new window.Event("submit",{bubbles:true,cancelable:true}));
  await flush();
  return {dom,get,fill,submit,calls,state};
}
async function connect(ui) {ui.fill("access-code","entry-code");ui.submit("connection-form");await flush();}
function scores(ui) {
  ui.fill("season","13");
  if(!ui.get("base-3"))ui.get("add-player").click();
  ["100","-50","-30","-20"].forEach((value,i)=>ui.fill("base-"+i,value));
  ["8","8","6","6"].forEach((value,i)=>ui.fill("count-"+i,value));
}
(async()=>{
  const ui=await setup();
  assert.equal(ui.get("entry-fields").disabled,true);
  await connect(ui);
  assert.equal(ui.get("entry-fields").disabled,false);
  assert.equal(ui.get("rate"),null);
  scores(ui);
  assert.equal(ui.get("submit").disabled,false);
  ui.fill("base-0","99.99");
  assert.equal(ui.get("submit").disabled,true);
  assert.equal(ui.get("balance-value").textContent,"-0.01");
  ui.fill("base-0","100");
  ui.submit("entry-form");await flush();
  const payload=ui.calls.find((call)=>call.url==="/api/submit").body;
  assert.equal(payload.competition_id,13);assert.equal(payload.rate,"1");
  assert.deepEqual(payload.entries.map((entry)=>entry.battle_count),["8","8","6","6"]);
  assert(ui.get("receipt").textContent.includes("#42"));
  assert.equal(ui.get("entry-fields").disabled,true);
  ui.submit("entry-form");await flush();
  assert.equal(ui.calls.filter((call)=>call.url==="/api/submit").length,1);
  ui.get("new-round").click();
  assert.equal(ui.get("count-0").value,"1");assert.equal(ui.get("base-0").value,"");assert.equal(ui.get("rate"),null);
  scores(ui);ui.state.loseReply=true;ui.submit("entry-form");await flush();
  assert.equal(ui.get("entry-fields").disabled,true);
  assert.equal(ui.get("submit").textContent,"重试上次提交");
  assert.equal(ui.get("submit").disabled,false);
  const pending=plain(ui.state.pending);
  ui.state.loseReply=false;ui.submit("entry-form");await flush();
  const attempts=ui.calls.filter((call)=>call.url==="/api/submit");
  assert.deepEqual(attempts.at(-1).body,attempts.at(-2).body);
  const restored=await setup({pending});
  assert.equal(restored.get("server-url").disabled,true);
  await connect(restored);
  assert.equal(restored.get("base-0").value,"100");assert.equal(restored.get("count-0").value,"8");
  assert.equal(restored.get("season").value,"13");assert.equal(restored.get("submit").textContent,"重试上次提交");
  restored.submit("entry-form");await flush();
  assert.deepEqual(restored.calls.find((call)=>call.url==="/api/submit").body,pending.payload);
  ui.get("new-round").click();scores(ui);
  ui.state.failConnect=true;ui.fill("server-url","http://other-server:8766");ui.submit("connection-form");await flush();
  assert.equal(ui.get("entry-fields").disabled,true);assert.equal(ui.get("submit").disabled,true);
  assert.equal(ui.get("connection-badge").textContent,"连接失败");
  for(const id of ["catalog-title","create-season-form","create-player-form","new-season-name","new-player-name"])assert.equal(ui.get(id),null);
  assert(ui.get("client-version").textContent.includes("1.3.1"));
  const oldPending=plain(pending);oldPending.payload.rate="2";
  const legacy=await setup({pending:oldPending});await connect(legacy);
  assert.equal(legacy.get("rate"),null);assert.equal(legacy.get("total-0").textContent,"+200");
  legacy.submit("entry-form");await flush();
  assert.deepEqual(legacy.calls.find((call)=>call.url==="/api/submit").body,oldPending.payload);
  legacy.get("new-round").click();scores(legacy);legacy.submit("entry-form");await flush();
  assert.equal(legacy.calls.filter((call)=>call.url==="/api/submit").at(-1).body.rate,"1");
  const changedDefault=await setup({catalog:{...plain(catalog),rate:"10"}});await connect(changedDefault);scores(changedDefault);
  changedDefault.submit("entry-form");await flush();assert.equal(changedDefault.calls.find((call)=>call.url==="/api/submit").body.rate,"1");
  const query=await setup();await connect(query);scores(query);
  const tab=(name)=>query.dom.window.document.querySelector('[data-view="'+name+'"]').click();
  const change=(id)=>query.get(id).dispatchEvent(new query.dom.window.Event("change",{bubbles:true}));
  const queryCalls=()=>query.calls.filter((call)=>call.url==="/api/statistics");
  tab("records");
  assert(query.get("entry-panel").classList.contains("hidden"));
  assert(!query.get("query-panel").classList.contains("hidden"));
  query.submit("query-form");await flush();
  assert.deepEqual(queryCalls().at(-1).body,{view:"records",competition_ids:[]});
  assert(query.get("query-body").textContent.includes("+10"));
  assert.equal(query.get("query-body").querySelector("img"),null);
  query.get("query-all").checked=false;change("query-all");
  assert(query.get("query-result").classList.contains("hidden"));
  const initialQueries=queryCalls().length;
  query.submit("query-form");await flush();
  assert.equal(queryCalls().length,initialQueries);
  assert(query.get("query-error").textContent.includes("至少选择"));
  for(const item of query.get("query-seasons").querySelectorAll("input"))item.checked=true;
  change("query-seasons");query.submit("query-form");await flush();
  assert.deepEqual(queryCalls().at(-1).body.competition_ids,[13,14]);
  tab("benefactors");query.submit("query-form");await flush();
  assert(query.get("query-error").textContent.includes("选手"));
  query.fill("query-player","1");change("query-player");query.submit("query-form");await flush();
  assert.deepEqual(queryCalls().at(-1).body,{view:"benefactors",competition_ids:[13,14],player_id:1});
  assert.deepEqual(Array.from(query.get("query-body").querySelectorAll("tr"),(r)=>r.children[4].textContent),["+40","0","-30"]);
  tab("entry");assert.equal(query.get("base-0").value,"100");assert.equal(query.get("count-0").value,"8");
  query.submit("entry-form");await flush();
  assert.equal(query.calls.filter((call)=>call.url==="/api/submit").length,1);
  assert.equal(query.calls.filter((call)=>call.url==="/api/submit")[0].body.rate,"1");
  tab("records");query.state.queryEmpty=true;query.submit("query-form");await flush();
  assert(query.get("query-body").textContent.includes("暂无成绩"));
  query.state.queryEmpty=false;query.state.queryError=true;query.submit("query-form");await flush();
  assert(query.get("query-result").classList.contains("hidden"));
  assert(query.get("query-error").textContent.includes("无法连接"));
  query.state.queryError=false;
  let release;query.state.queryGate=new Promise((resolve)=>{release=resolve;});
  query.submit("query-form");await flush();tab("benefactors");release();await flush();
  assert(query.get("query-result").classList.contains("hidden"));
  assert.equal(query.get("query-title").textContent,"恩人榜");
  query.state.queryGate=null;
  query.state.failConnect=true;query.submit("connection-form");await flush();
  assert.equal(query.get("query-fields").disabled,true);
  const historical=await setup({catalog:{...plain(catalog),query_players:[...plain(catalog.players),{id:5,name:"旧选手",active:0}]}});
  await connect(historical);
  assert(historical.get("query-player").textContent.includes("旧选手（已停用）"));
  assert(!historical.get("player-0").textContent.includes("旧选手"));
  for(const item of [query,historical])item.dom.window.close();
  for(const item of [ui,restored,legacy,changedDefault]) {
    assert(!item.calls.some((call)=>call.url.startsWith("/api/catalog/")));item.dom.window.close();
  }
  console.log("Passed records/benefactors, multi-season/all-season scope, retained draft, stale-query handling, historical players, fixed-rate submission, removed creation controls, legacy retry preservation, real-DOM entry, restart recovery and connection checks.");
})().catch((error)=>{console.error(error);process.exitCode=1;});
