package core

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// workspaceCardActions flattens every button action carried by a card, both from
// list rows and from plain action rows.
func workspaceCardActions(card *Card) []string {
	var actions []string
	for _, elem := range card.Elements {
		switch v := elem.(type) {
		case CardListItem:
			actions = append(actions, v.BtnValue)
		case CardActions:
			for _, btn := range v.Buttons {
				actions = append(actions, btn.Value)
			}
		}
	}
	return actions
}

func TestWorkspaceCardListsBaseDirCandidates(t *testing.T) {
	baseDir := t.TempDir()
	for _, name := range []string{"zeta", "alpha", "beta"} {
		if err := os.MkdirAll(filepath.Join(baseDir, name), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// Hidden directories (.git, .cache) must not become bind candidates.
	if err := os.MkdirAll(filepath.Join(baseDir, ".hidden"), 0o755); err != nil {
		t.Fatal(err)
	}

	e := newTestEngineWithMultiWorkspace(t, baseDir)
	card, err := e.renderWorkspaceCard("telegram:123:456", 1)
	if err != nil {
		t.Fatalf("renderWorkspaceCard: %v", err)
	}
	if card == nil {
		t.Fatal("renderWorkspaceCard returned nil card")
	}

	joined := strings.Join(workspaceCardActions(card), ",")
	for _, want := range []string{
		"act:/workspace bind alpha",
		"act:/workspace bind beta",
		"act:/workspace bind zeta",
	} {
		if !strings.Contains(joined, want) {
			t.Errorf("card actions missing %q (got %v)", want, joined)
		}
	}
	if strings.Contains(joined, "hidden") {
		t.Errorf("hidden directory leaked into card actions: %v", joined)
	}
}

func TestExecuteWorkspaceCardActionBindsAndUnbinds(t *testing.T) {
	baseDir := t.TempDir()
	target := filepath.Join(baseDir, "alpha")
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}

	e := newTestEngineWithMultiWorkspaceAgent(t, baseDir)
	sessionKey := "telegram:123:456"
	channelKey := e.extractWorkspaceChannelKey(sessionKey)
	if channelKey == "" {
		t.Fatal("extractWorkspaceChannelKey returned empty")
	}

	e.executeWorkspaceCardAction("bind alpha", sessionKey)
	binding, _, usable := e.lookupEffectiveWorkspaceBinding(channelKey)
	if binding == nil || !usable {
		t.Fatalf("binding missing after card bind: %+v usable=%v", binding, usable)
	}
	if got, want := normalizeWorkspacePath(binding.Workspace), normalizeWorkspacePath(target); got != want {
		t.Fatalf("bound workspace = %q, want %q", got, want)
	}

	e.executeWorkspaceCardAction("unbind", sessionKey)
	if binding, _, _ := e.lookupEffectiveWorkspaceBinding(channelKey); binding != nil {
		t.Fatalf("binding still present after unbind: %+v", binding)
	}
}

func TestExecuteWorkspaceCardActionRejectsUnknownCandidate(t *testing.T) {
	baseDir := t.TempDir()
	e := newTestEngineWithMultiWorkspaceAgent(t, baseDir)
	sessionKey := "telegram:123:456"

	e.executeWorkspaceCardAction("bind does-not-exist", sessionKey)
	if binding, _, _ := e.lookupEffectiveWorkspaceBinding(e.extractWorkspaceChannelKey(sessionKey)); binding != nil {
		t.Fatalf("unknown candidate was bound: %+v", binding)
	}
}
