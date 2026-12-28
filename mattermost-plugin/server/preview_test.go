package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin/plugintest"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	"github.com/unstaticlabs/mattermost-odoo/mattermost-plugin/server/odoo"
)

// previewOdoo answers with `answer` and keeps the last request.
func previewOdoo(t *testing.T, status int, answer string) (server *httptest.Server, asked map[string]any) {
	asked = map[string]any{}
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		assert.Equal(t, "", odoo.Verify([]string{pluginKey}, r.Header.Get(odoo.HeaderTimestamp), r.Header.Get(odoo.HeaderSignature), r.Method, r.URL.Path, body, time.Now()))
		assert.NoError(t, json.Unmarshal(body, &asked))
		asked["path"] = r.URL.Path
		w.WriteHeader(status)
		_, _ = io.WriteString(w, answer)
	}))
	t.Cleanup(server.Close)
	return server, asked
}

// newPreview is a plugin that logs each request, as the server runs it.
func newPreview(t *testing.T, odooURL string) (*Plugin, *plugintest.API) {
	p, api := newPlugin(t, odooURL)
	fields := make([]any, 11)
	for i := range fields {
		fields[i] = mock.Anything
	}
	api.On("LogDebug", fields...).Maybe()
	return p, api
}

func ask(p *Plugin, userID, method, path, body string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, path, strings.NewReader(body))
	if userID != "" {
		request.Header.Set("Mattermost-User-ID", userID)
	}
	recorder := httptest.NewRecorder()
	p.ServeHTTP(nil, recorder, request)
	return recorder
}

func TestRecordsAreReadAsThePersonWhoLooks(t *testing.T) {
	server, asked := previewOdoo(t, http.StatusOK, `{"v":1,"ok":true,"records":[{"type":"task","id":7},null]}`)
	p, api := newPreview(t, server.URL)
	api.On("GetUser", "reader").Return(pocketIDUser("reader"), nil)

	answer := ask(p, "reader", http.MethodPost, "/api/v1/records", `{"urls":["https://odoo.test/odoo/project.task/7","https://odoo.test/odoo/5/note"]}`)
	require.Equal(t, http.StatusOK, answer.Code)
	assert.JSONEq(t, `{"records":[{"type":"task","id":7},null]}`, answer.Body.String())
	assert.Equal(t, "no-store", answer.Header().Get("Cache-Control"))
	assert.Equal(t, "/usl/mattermost/records/read", asked["path"])
	assert.Equal(t, "subject-reader", asked["user"])
	assert.Len(t, asked["urls"], 2)
}

func TestANoteIsReadAsThePersonWhoLooks(t *testing.T) {
	server, asked := previewOdoo(t, http.StatusOK, `{"v":1,"ok":true,"note":{"id":5,"text":"Hello"}}`)
	p, api := newPreview(t, server.URL)
	api.On("GetUser", "reader").Return(pocketIDUser("reader"), nil)

	answer := ask(p, "reader", http.MethodGet, "/api/v1/notes/5", "")
	require.Equal(t, http.StatusOK, answer.Code)
	assert.JSONEq(t, `{"note":{"id":5,"text":"Hello"}}`, answer.Body.String())
	assert.Equal(t, "/usl/mattermost/note/read", asked["path"])
	assert.Equal(t, "subject-reader", asked["user"])
	assert.EqualValues(t, 5, asked["id"])
	assert.Equal(t, http.StatusNotFound, ask(p, "reader", http.MethodGet, "/api/v1/notes/x", "").Code)
}

func TestNobodyElseReadsAPreview(t *testing.T) {
	server, asked := previewOdoo(t, http.StatusOK, `{}`)
	p, api := newPreview(t, server.URL)
	api.On("GetUser", "guest").Return(&model.User{Id: "guest"}, nil)

	const urls = `{"urls":["https://odoo.test/odoo/5/note"]}`
	assert.Equal(t, http.StatusUnauthorized, ask(p, "", http.MethodPost, "/api/v1/records", urls).Code)
	assert.Equal(t, http.StatusUnauthorized, ask(p, "", http.MethodGet, "/api/v1/notes/5", "").Code)
	assert.JSONEq(t, `{"records":[null]}`, ask(p, "guest", http.MethodPost, "/api/v1/records", urls).Body.String())
	assert.JSONEq(t, `{"note":null}`, ask(p, "guest", http.MethodGet, "/api/v1/notes/5", "").Body.String())
	assert.Empty(t, asked)
}

func TestABadQuestionAndASilentOdoo(t *testing.T) {
	server, _ := previewOdoo(t, http.StatusServiceUnavailable, "")
	p, api := newPreview(t, server.URL)
	api.On("GetUser", "reader").Return(pocketIDUser("reader"), nil)

	many := `{"urls":["a"` + strings.Repeat(`,"a"`, maxRecordURLs) + `]}`
	for _, body := range []string{"", "[]", many} {
		assert.Equal(t, http.StatusBadRequest, ask(p, "reader", http.MethodPost, "/api/v1/records", body).Code)
	}
	assert.Equal(t, http.StatusBadGateway, ask(p, "reader", http.MethodPost, "/api/v1/records", `{"urls":["a"]}`).Code)
	assert.Equal(t, http.StatusBadGateway, ask(p, "reader", http.MethodGet, "/api/v1/notes/5", "").Code)
}
