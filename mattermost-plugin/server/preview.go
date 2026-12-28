package main

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/gorilla/mux"

	"github.com/unstaticlabs/mattermost-odoo/mattermost-plugin/server/odoo"
)

// maxRecordURLs is the limit of records/read in docs/api.md.
const maxRecordURLs = 100

// viewer is the Pocket ID user who looks, with a client for Odoo. Mattermost
// sets Mattermost-User-ID, after it has checked the session. A person without
// Pocket ID, or a plugin without settings, gets an empty subject.
func (p *Plugin) viewer(w http.ResponseWriter, r *http.Request) (client *odoo.Client, subject string, ok bool) {
	userID := r.Header.Get("Mattermost-User-ID")
	if userID == "" {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return nil, "", false
	}
	if client = p.odooClient(); client != nil {
		subject = p.pocketIDSubject(userID)
	}
	return client, subject, true
}

// handleRecords answers one card for each Odoo address of a post, as the
// person who looks may see it, and null for the others.
func (p *Plugin) handleRecords(w http.ResponseWriter, r *http.Request) {
	client, subject, ok := p.viewer(w, r)
	if !ok {
		return
	}
	var request struct {
		URLs []string `json:"urls"`
	}
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil || len(request.URLs) > maxRecordURLs {
		http.Error(w, "Bad request", http.StatusBadRequest)
		return
	}
	records := make([]json.RawMessage, len(request.URLs))
	if subject != "" && len(request.URLs) > 0 {
		var err error
		if records, err = client.Records(r.Context(), subject, request.URLs); err != nil {
			p.odooFailed(w, r, err)
			return
		}
	}
	writePreview(w, map[string]any{"records": records})
}

// handleNote answers the whole text of a note, or null when the person who
// looks cannot open it.
func (p *Plugin) handleNote(w http.ResponseWriter, r *http.Request) {
	client, subject, ok := p.viewer(w, r)
	if !ok {
		return
	}
	var note json.RawMessage
	if subject != "" {
		id, err := strconv.Atoi(mux.Vars(r)["id"])
		if err == nil {
			note, err = client.Note(r.Context(), subject, id)
		}
		if err != nil {
			p.odooFailed(w, r, err)
			return
		}
	}
	writePreview(w, map[string]any{"note": note})
}

func (p *Plugin) odooFailed(w http.ResponseWriter, r *http.Request, err error) {
	p.API.LogWarn("Could not read a preview in Odoo", "path", r.URL.Path, "error", err.Error())
	http.Error(w, "Odoo did not answer", http.StatusBadGateway)
}

func writePreview(w http.ResponseWriter, answer any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(answer)
}
