package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"
)

func TestStatisticsProxyKeepsScopeIdentityAndPending(t *testing.T) {
	queries := 0
	backend := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		queries++
		q := r.URL.Query()
		if r.Method != "GET" || r.URL.Path != "/api/entry/statistics" || r.Header.Get("Authorization") != "Bearer entry-code" {
			t.Error("wrong query request", r.Method, r.URL.Path)
		}
		if q.Get("server_id") != "server-001" || q.Get("view") != "benefactors" || q.Get("player") != "2" ||
			!reflect.DeepEqual(q["competition"], []string{"13", "14"}) {
			t.Error(q)
		}
		sendJSON(w, 200, map[string]any{"ok": true, "server_id": "server-001", "rows": []any{}})
	}))
	defer backend.Close()
	app := newTestApp(t, t.TempDir())
	pending := &pendingSubmission{ServerURL: backend.URL, Payload: json.RawMessage(`{"request_key":"pending-one","rate":"2"}`)}
	app.url, app.code, app.catalog, app.pending = backend.URL, "entry-code", json.RawMessage(`{"server_id":"server-001"}`), pending
	status, _ := localRequest(t, app, "/api/statistics", map[string]any{"view": "benefactors", "competition_ids": []int{13, 14, 13}, "player_id": 2})
	if status != 200 || queries != 1 || app.pending != pending {
		t.Fatal(status, queries, app.pending)
	}
}

func TestStatisticsNeedsConnectionAndValidScope(t *testing.T) {
	app := newTestApp(t, t.TempDir())
	status, _ := localRequest(t, app, "/api/statistics", map[string]any{"view": "records"})
	if status != 401 {
		t.Fatal(status)
	}
	for _, payload := range []map[string]any{{"view": "unknown"}, {"view": "benefactors"}, {"view": "records", "competition_ids": []int{-1}}} {
		status, _ = localRequest(t, app, "/api/statistics", payload)
		if status != 400 {
			t.Fatal(status, payload)
		}
	}
	backend := testBackend(t, func(http.ResponseWriter, *http.Request) { t.Fatal("query wrote data") })
	connectApp(t, app, backend.URL)
	status, result := localRequest(t, app, "/api/statistics", map[string]any{"view": "records"})
	if status != 404 || result["error"] != "主机暂不支持查询, 请将主机程序更新至 1.3.1" {
		t.Fatal(status, result)
	}
}
