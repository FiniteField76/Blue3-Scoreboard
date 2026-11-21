"use strict";
(() => {
  let view="entry", querying=false, epoch=0, serverID="", connected=false;
  const seasons=()=>Array.from(document.querySelectorAll("#query-seasons input"));
  const tabs=Array.from(document.querySelectorAll("[data-view]"));
  function invalidate(message="筛选条件已变更，请重新查询。") {
    epoch++; querying=false;
    $("query-result").classList.add("hidden");
    $("query-error").classList.add("hidden");
    $("query-body").replaceChildren();
    $("query-status").textContent=message;
    updateControls();
  }
  function updateControls() {
    const available=Boolean(catalog);
    if(connected&&!available) invalidateDisconnected();
    connected=available;
    $("query-fields").disabled=!available||busy||querying;
    $("query-run").textContent=querying?"正在查询…":view==="benefactors"?"查询恩人榜":"查询战绩";
    seasons().forEach((input)=>{input.disabled=$("query-all").checked;});
  }
  function invalidateDisconnected() {
    epoch++; querying=false;
    $("query-result").classList.add("hidden");
    $("query-error").classList.add("hidden");
    $("query-body").replaceChildren();
    $("query-status").textContent="请先连接服务器。";
  }
  function catalogChanged(value) {
    if(!value) {updateControls();return;}
    const same=serverID===value.server_id;
    const selected=new Set(seasons().filter((input)=>input.checked).map((input)=>input.value));
    const player=same?$("query-player").value:"";
    if(!same) $("query-all").checked=true;
    serverID=value.server_id;
    $("query-seasons").innerHTML=value.competitions.map((item)=>'<label class="check-label"><input type="checkbox" value="'+item.id+'"'+(same&&selected.has(String(item.id))?' checked':'')+'><span>'+esc(item.name)+'</span></label>').join("")||'<p class="helper">暂无赛季。</p>';
    const players=value.query_players||value.players;
    $("query-player").innerHTML='<option value="">请选择选手</option>'+players.map((item)=>'<option value="'+item.id+'">'+esc(item.name)+((item.active===false||item.active===0)?'（已停用）':'')+'</option>').join("");
    if(players.some((item)=>String(item.id)===player)) $("query-player").value=player;
    invalidate("选择查询范围，然后点击查询。");
  }
  function chooseView(next) {
    view=next;
    tabs.forEach((button)=>button.setAttribute("aria-pressed",String(button.dataset.view===view)));
    $("entry-panel").classList.toggle("hidden",view!=="entry");
    $("query-panel").classList.toggle("hidden",view==="entry");
    $("query-title").textContent=view==="benefactors"?"恩人榜":"战绩查询";
    $("query-player-label").classList.toggle("hidden",view!=="benefactors");
    $("benefactor-note").classList.toggle("hidden",view!=="benefactors");
    invalidate(catalog?"选择查询范围，然后点击查询。":"请先连接服务器。");
  }
  tabs.forEach((button)=>button.addEventListener("click",()=>chooseView(button.dataset.view)));
  $("query-all").addEventListener("change",()=>invalidate());
  $("query-seasons").addEventListener("change",()=>invalidate());
  $("query-player").addEventListener("change",()=>invalidate());
  $("query-form").addEventListener("submit",async(event)=>{
    event.preventDefault();
    if(querying||busy||!catalog||view==="entry") return;
    invalidate("");
    const competitionIDs=$("query-all").checked?[]:seasons().filter((input)=>input.checked).map((input)=>Number(input.value));
    const playerID=Number($("query-player").value);
    const showError=(message)=>{$("query-error").textContent=message;$("query-error").classList.remove("hidden");};
    if(!$("query-all").checked&&!competitionIDs.length) {showError("请至少选择一个赛季，或勾选全部赛季。");return;}
    if(view==="benefactors"&&!playerID) {showError("请选择一名查询选手。");return;}
    const requestEpoch=epoch, requestView=view;
    const scope=$("query-all").checked?"全部赛季":catalog.competitions.filter((item)=>competitionIDs.includes(item.id)).map((item)=>item.name).join("、");
    querying=true;updateControls();$("query-status").textContent="正在获取最新统计…";
    try {
      const result=await request("/api/statistics",{view:requestView,competition_ids:competitionIDs,...(requestView==="benefactors"?{player_id:playerID}:{})});
      if(requestEpoch!==epoch) return;
      if(!result.ok||result.view!==requestView||!Array.isArray(result.rows)||!(result.score_scale>0)) throw new Error("查询结果格式不正确，请重新连接后重试。");
      const isBenefactor=requestView==="benefactors";
      $("query-head").innerHTML=isBenefactor?'<tr><th>顺序</th><th>对手</th><th>同桌局数</th><th>胜 / 平 / 负</th><th class="number">净得分</th></tr>':'<tr><th>名次</th><th>选手</th><th>半庄数</th><th class="number">累计得分</th></tr>';
      $("query-body").innerHTML=result.rows.map((row,index)=>{
        const units=isBenefactor?row.difference_units:row.total_units;
        const score=EntryForm.format(units,result.score_scale);
        return '<tr><td>'+(isBenefactor?index+1:row.rank)+'</td><td>'+esc(row.name)+'</td><td>'+row.matches+'</td>'+(isBenefactor?'<td>'+row.wins+' / '+row.draws+' / '+row.losses+'</td>':'')+'<td class="number '+(units>0?'positive':units<0?'negative':'')+'">'+score+'</td></tr>';
      }).join("")||'<tr><td colspan="'+(isBenefactor?5:4)+'" class="query-empty">'+(isBenefactor?'所选范围内暂无交手记录。':'所选范围内暂无成绩记录。')+'</td></tr>';
      $("query-caption").textContent=(isBenefactor?result.player.name+' · ':'')+scope+' · '+result.match_count+' 条成绩记录';
      $("query-result").classList.remove("hidden");
      $("query-status").textContent="查询完成，按"+(isBenefactor?"净得分":"累计得分")+"从高到低排列。成绩变化后可再次查询。";
    } catch(error) {
      if(requestEpoch!==epoch) return;
      showError(error.message||"查询失败，请检查连接后重试。");$("query-status").textContent="本次查询未完成。";
    } finally {
      if(requestEpoch===epoch) {querying=false;updateControls();}
    }
  });
  window.ScoreQueries={update:updateControls,catalogChanged,invalidate};
  catalogChanged(catalog);
})();
