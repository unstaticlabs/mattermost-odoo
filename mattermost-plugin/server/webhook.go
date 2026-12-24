package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/mattermost/mattermost/server/public/model"

	"github.com/unstaticlabs/mattermost-odoo/mattermost-plugin/server/odoo"
)

type taskChanged struct {
	V      int `json:"v"`
	TaskID int `json:"task_id"`
	Posts  []struct {
		PostID    string `json:"post_id"`
		ChannelID string `json:"channel_id"`
	} `json:"posts"`
}

func writeJSON(w http.ResponseWriter, status int, payload map[string]any) {
	payload["v"] = odoo.APIVersion
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, code string) {
	writeJSON(w, status, map[string]any{"ok": false, "error": code})
}

// handleTaskChanged is Odoo's "task changed" call (docs/api.md). It reads the
// task again for each post, as the post's author, and updates the cards.
func (p *Plugin) handleTaskChanged(w http.ResponseWriter, r *http.Request) {
	keys := p.getConfiguration().webhookKeys()
	if len(keys) == 0 {
		writeError(w, http.StatusServiceUnavailable, "not_configured")
		return
	}
	if r.URL.RawQuery != "" {
		// The signature does not cover a query string.
		writeError(w, http.StatusBadRequest, "bad_request")
		return
	}
	body, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "too_large")
		return
	}
	// Odoo signs the full path; the plugin sees it without the prefix.
	path := "/plugins/" + manifest.Id + r.URL.Path
	if code := odoo.Verify(keys, r.Header.Get(odoo.HeaderTimestamp), r.Header.Get(odoo.HeaderSignature), r.Method, path, body, time.Now()); code != "" {
		writeError(w, http.StatusUnauthorized, code)
		return
	}
	if !p.seen.first(r.Header.Get(odoo.HeaderSignature), time.Now()) {
		writeError(w, http.StatusUnauthorized, "replayed")
		return
	}
	var change taskChanged
	if err := json.Unmarshal(body, &change); err != nil || change.TaskID <= 0 {
		writeError(w, http.StatusBadRequest, "bad_request")
		return
	}
	if change.V != odoo.APIVersion {
		writeError(w, http.StatusBadRequest, "unsupported_version")
		return
	}
	failed := []string{}
	for _, changed := range change.Posts {
		if err := p.refreshPost(changed.PostID); err != nil {
			p.API.LogWarn("Odoo card refresh failed", "post", changed.PostID, "err", err.Error())
			failed = append(failed, changed.PostID)
		}
	}
	if len(failed) > 0 {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"ok": false, "error": "refresh_failed", "failed_posts": failed})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// signatureCache remembers the signatures that the plugin accepted during
// the timestamp window, so a copied request is refused.
type signatureCache struct {
	mu   sync.Mutex
	seen map[string]time.Time
}

// first records signature and reports whether it is new.
func (c *signatureCache) first(signature string, now time.Time) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.seen == nil {
		c.seen = map[string]time.Time{}
	}
	for old, at := range c.seen {
		if now.Sub(at) > 2*odoo.MaxSkew {
			delete(c.seen, old)
		}
	}
	if _, ok := c.seen[signature]; ok {
		return false
	}
	c.seen[signature] = now
	return true
}

// refreshAttempts bounds the new reads after an edit during a refresh.
const refreshAttempts = 3

var (
	errOdooUnavailable = errors.New("the plugin could not read Odoo")
	errPostKeepsMoving = errors.New("the post changed during each attempt")
)

// refreshPost reads the tasks on the cards of a post again, and updates the
// cards. An error means that the cards can be old, so Odoo must send the
// change again. A post that is gone needs no refresh.
func (p *Plugin) refreshPost(postID string) error {
	post, err := p.livePost(postID)
	if err != nil {
		return err
	}
	if post == nil {
		return nil
	}
	for range refreshAttempts {
		cards, taskIDs, ok := p.refreshedCards(post)
		if !ok {
			return errOdooUnavailable
		}
		// The read from Odoo takes time. Write to the newest version of the
		// post, so an edit, a pin, or a reaction from that time stays.
		latest, err := p.livePost(postID)
		if err != nil {
			return err
		}
		if latest == nil {
			return nil
		}
		if latest.Message != post.Message || !slices.Equal(taskIDsOf(latest), taskIDsOf(post)) {
			post = latest
			continue
		}
		updated := applyCards(latest, cards, taskIDs)
		if sameProps(updated.GetProps(), latest.GetProps()) {
			return nil
		}
		if _, appErr := p.API.UpdatePost(updated); appErr != nil {
			return appErr
		}
		return nil
	}
	return errPostKeepsMoving
}

func (p *Plugin) refreshedCards(post *model.Post) ([]*model.MessageAttachment, []int, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), readTimeout*3)
	defer cancel()
	return p.cardsFor(ctx, post, taskIDsOf(post), true)
}

// livePost returns nil without an error when the post does not exist now.
func (p *Plugin) livePost(postID string) (*model.Post, error) {
	post, appErr := p.API.GetPost(postID)
	if appErr != nil {
		if appErr.StatusCode == http.StatusNotFound {
			return nil, nil
		}
		return nil, appErr
	}
	if post.DeleteAt != 0 {
		return nil, nil
	}
	return post, nil
}

// sameProps compares the JSON values, because the props of a stored post hold
// other Go types than the props that this plugin sets.
func sameProps(a, b model.StringInterface) bool {
	var values [2]any
	for i, props := range []model.StringInterface{a, b} {
		raw, err := json.Marshal(props)
		if err != nil || json.Unmarshal(raw, &values[i]) != nil {
			return false
		}
	}
	return reflect.DeepEqual(values[0], values[1])
}
