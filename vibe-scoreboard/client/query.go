package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strconv"
)

// Queries use the existing connection and never alter a pending score entry.
func (app *application) statistics(w http.ResponseWriter, r *http.Request) {
	var input struct {
		View           string  `json:"view"`
		CompetitionIDs []int64 `json:"competition_ids"`
		PlayerID       int64   `json:"player_id"`
	}
	if err := decode(w, r, &input); err != nil {
		failure(w, 400, "查询条件格式不正确", false)
		return
	}
	if (input.View != "records" && input.View != "benefactors") || len(input.CompetitionIDs) > 1000 ||
		(input.View == "benefactors" && input.PlayerID <= 0) {
		failure(w, 400, "请选择查询类型、赛季和选手", false)
		return
	}
	query := url.Values{"view": {input.View}}
	seen := make(map[int64]bool)
	for _, id := range input.CompetitionIDs {
		if id <= 0 {
			failure(w, 400, "赛季选择不正确", false)
			return
		}
		if !seen[id] {
			query.Add("competition", strconv.FormatInt(id, 10))
			seen[id] = true
		}
	}
	if input.View == "benefactors" {
		query.Set("player", strconv.FormatInt(input.PlayerID, 10))
	}
	app.action.Lock()
	defer app.action.Unlock()
	app.mu.RLock()
	serverURL, code, pending := app.url, app.code, app.pending != nil
	var catalog struct {
		ServerID string `json:"server_id"`
	}
	_ = json.Unmarshal(app.catalog, &catalog)
	app.mu.RUnlock()
	if code == "" || catalog.ServerID == "" {
		failure(w, 401, "请先连接录分服务器", pending)
		return
	}
	query.Set("server_id", catalog.ServerID)
	status, raw, err := app.request(r.Context(), serverURL, code, "GET", "/api/entry/statistics?"+query.Encode(), nil)
	if err != nil {
		failure(w, 502, err.Error(), pending)
		return
	}
	if status == 404 {
		failure(w, 404, "主机暂不支持查询, 请将主机程序更新至 1.3.1", pending)
		return
	}
	var result struct {
		OK       bool   `json:"ok"`
		ServerID string `json:"server_id"`
		Error    string `json:"error"`
	}
	if err := json.Unmarshal(raw, &result); err != nil ||
		(status == 200 && (!result.OK || result.ServerID != catalog.ServerID)) || status < 200 || status >= 600 {
		failure(w, 502, "服务器返回的查询结果无效, 请重新连接后重试", pending)
		return
	}
	sendJSON(w, status, json.RawMessage(raw))
}
