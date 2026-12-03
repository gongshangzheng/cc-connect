package telegram

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/chenhg5/cc-connect/core"
)

func TestTelegramCardMarkupKeepsRowsAndDropsOversizedData(t *testing.T) {
	card := core.NewCard().
		Buttons(core.DefaultBtn("ok", "act:/switch 1"), core.DefaultBtn("cancel", "nav:/help")).
		ListItem("alpha", "switch", "act:/dir select 3").
		Buttons(core.DefaultBtn("too long", "act:/workspace bind "+strings.Repeat("x", 80))).
		Build()

	markup := telegramCardMarkup(card)
	if markup == nil {
		t.Fatal("telegramCardMarkup returned nil for a card with buttons")
	}
	if len(markup.InlineKeyboard) != 2 {
		t.Fatalf("rows = %d, want 2 (the oversized row must be dropped)", len(markup.InlineKeyboard))
	}
	if got := len(markup.InlineKeyboard[0]); got != 2 {
		t.Fatalf("first row width = %d, want 2", got)
	}
	// A list row's generic button text ("switch") must be replaced by the row's
	// own description, otherwise every row in /list and /dir reads the same.
	if got := markup.InlineKeyboard[1][0].Text; got != "alpha" {
		t.Fatalf("list item label = %q, want the row description %q", got, "alpha")
	}
	if got := markup.InlineKeyboard[1][0].CallbackData; got != "act:/dir select 3" {
		t.Fatalf("list item callback data = %q", got)
	}
}

// TestTelegramButtonLabelShowsName is the regression for the bug where every
// /list and /dir button in Telegram only said "切换" / "#N": the row text lived
// in the Feishu-style left column, which Telegram does not render.
func TestTelegramButtonLabelShowsName(t *testing.T) {
	cases := []struct {
		name, desc, fallback, want string
	}{
		{
			name: "workspace row keeps repo name, drops marker and backticks",
			desc: "▶ `ProjFlow`", fallback: "切换",
			want: "ProjFlow",
		},
		{
			name: "session row keeps name, drops message count and date",
			desc: "◻ 2. fix telegram cards · **12** 条消息 · 12-03 09:41", fallback: "#2",
			want: "2. fix telegram cards",
		},
		{
			name: "dir row shortens a long absolute path to its last two segments",
			desc: "4. `/Volumes/LEGION_PSSD/code/live2d-avatar`", fallback: "#4",
			want: "4. …/code/live2d-avatar",
		},
		{
			name: "empty description falls back to button text",
			desc: "", fallback: "#7",
			want: "#7",
		},
		{
			name: "cjk names are cut on rune boundaries, never mid-character",
			desc: "1. " + strings.Repeat("项", 40), fallback: "#1",
			want: "…" + strings.Repeat("项", 18),
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := telegramButtonLabel(tc.desc, tc.fallback)
			if got != tc.want {
				t.Fatalf("telegramButtonLabel(%q) = %q, want %q", tc.desc, got, tc.want)
			}
			if !utf8.ValidString(got) {
				t.Fatalf("label is not valid UTF-8: %q", got)
			}
		})
	}
}

func TestTelegramCardMarkupNilWithoutButtons(t *testing.T) {
	card := core.NewCard().Title("only text", "blue").Markdown("body").Build()
	if markup := telegramCardMarkup(card); markup != nil {
		t.Fatalf("markup = %+v, want nil", markup)
	}
}

func TestTelegramCardTextOmitsButtonsAndKeepsNotes(t *testing.T) {
	card := core.NewCard().
		Title("工作区", "turquoise").
		Markdown("当前: `/tmp`").
		Divider().
		ListItem("alpha", "切换", "act:/workspace bind alpha").
		Buttons(core.DefaultBtn("解除本频道绑定", "act:/workspace unbind")).
		TaggedNote("page", "第 1/2 页").
		Build()

	text := telegramCardText(card)
	if !strings.Contains(text, "**工作区**") {
		t.Errorf("header missing from card text: %q", text)
	}
	if !strings.Contains(text, "当前: `/tmp`") {
		t.Errorf("markdown body missing from card text: %q", text)
	}
	if strings.Contains(text, "act:/workspace") {
		t.Errorf("callback data leaked into card text: %q", text)
	}
	if strings.Contains(text, "切换") || strings.Contains(text, "解除本频道绑定") {
		t.Errorf("button labels leaked into card text: %q", text)
	}
	if !strings.Contains(text, "第 1/2 页") {
		t.Errorf("note missing from card text: %q", text)
	}
}

func TestTelegramCardTextSkipsListRowsWhenKeyboardAttached(t *testing.T) {
	withRows := core.NewCard().
		Title("工作区", "turquoise").
		Markdown("当前: `/tmp`").
		ListItem("alpha", "切换", "act:/workspace bind alpha").
		Build()
	text := telegramCardText(withRows)
	if strings.Contains(text, "alpha") {
		t.Errorf("list row duplicated in body when a keyboard carries its label: %q", text)
	}

	// If the row's callback is too long the row produces no button, so the body
	// must still show the name or the entry becomes invisible.
	oversized := core.NewCard().
		Title("工作区", "turquoise").
		ListItem("alpha", "切换", "act:/workspace bind "+strings.Repeat("x", 80)).
		Build()
	if text := telegramCardText(oversized); !strings.Contains(text, "alpha") {
		t.Errorf("oversized row vanished from body text: %q", text)
	}
}

func TestTelegramCardNavigationHandlerRegistration(t *testing.T) {
	p := &Platform{}

	p.SetUserAwareCardNavigationHandler(func(action, sessionKey, userID string) *core.Card {
		if userID != "u1" {
			t.Errorf("userID = %q, want u1", userID)
		}
		return core.NewCard().Markdown(action).Build()
	})
	if p.cardNav == nil {
		t.Fatal("user-aware handler was not registered")
	}
	if card := p.cardNav("act:/switch 1", "telegram:1:2", "u1"); card == nil {
		t.Fatal("registered handler returned nil card")
	}

	// The legacy entry point must keep working and drop the actor it cannot know.
	p.SetCardNavigationHandler(func(action, sessionKey string) *core.Card {
		if sessionKey != "telegram:1:2" {
			t.Errorf("sessionKey = %q", sessionKey)
		}
		return core.NewCard().Markdown(action).Build()
	})
	if card := p.cardNav("act:/switch 1", "telegram:1:2", ""); card == nil {
		t.Fatal("legacy handler returned nil card")
	}

	p.SetCardNavigationHandler(nil)
	if p.cardNav != nil {
		t.Fatal("nil handler did not clear cardNav")
	}
}
