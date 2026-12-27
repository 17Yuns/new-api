package common

import (
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/constant"

	"github.com/gin-gonic/gin"
)

const (
	ClientCategoryHarness = "harness"
	ClientCategoryApp     = "app"
	ClientCategorySDK     = "sdk"
	ClientCategoryTool    = "tool"
	ClientCategoryBrowser = "browser"
)

const (
	ClientSurfaceCLI     = "cli"
	ClientSurfaceIDE     = "ide"
	ClientSurfaceDesktop = "desktop"
	ClientSurfaceSDK     = "sdk"
	ClientSurfaceMCP     = "mcp"
	ClientSurfaceWeb     = "web"
)

// ClientInfo describes the calling client/harness inferred from safe HTTP
// request headers and route context. Credentials and URL paths/queries are
// never stored.
type ClientInfo struct {
	Key        string `json:"key,omitempty"`
	Name       string `json:"name,omitempty"`
	Surface    string `json:"surface,omitempty"`
	SurfaceTag string `json:"surface_tag,omitempty"`
	Version    string `json:"version,omitempty"`
	Category   string `json:"category,omitempty"`
	UserAgent  string `json:"user_agent,omitempty"`
	Originator string `json:"originator,omitempty"`
	Title      string `json:"title,omitempty"`
	Referer    string `json:"referer,omitempty"`
}

var (
	reClaudeCLI      = regexp.MustCompile(`(?i)(?:^|[\s(/;])claude-(?:cli|code)/([0-9][0-9a-zA-Z._-]*)`)
	reCodexUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])codex(?:[\s_-]+(?:chatgpt[_-]desktop|desktop|cli(?:_rs)?|vscode|vs[_-]code|jetbrains|tui|exec|app|mcp(?:_server)?|sdk(?:_[a-z]+)?|[a-z_]+))?/([0-9][0-9a-zA-Z._-]*)`)
	reOpenCodeUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])opencode(?:-[a-z]+)?/([0-9][0-9a-zA-Z._-]*)`)
	reCursorUA       = regexp.MustCompile(`(?i)(?:^|[\s(/;])cursor(?:-(?:agent|cli))?/([0-9][0-9a-zA-Z._-]*)`)
	reRooCodeUA      = regexp.MustCompile(`(?i)(?:^|[\s(/;])roo-?code/([0-9][0-9a-zA-Z._-]*)`)
	reKiloCodeUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])kilo-?code/([0-9][0-9a-zA-Z._-]*)`)
	reClineUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])cline/([0-9][0-9a-zA-Z._-]*)`)
	reWindsurfUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])(?:windsurf|codeium)/([0-9][0-9a-zA-Z._-]*)`)
	reGeminiCLIUA    = regexp.MustCompile(`(?i)(?:^|[\s(/;])gemini-?cli/([0-9][0-9a-zA-Z._-]*)`)
	reAntigravityUA  = regexp.MustCompile(`(?i)(?:^|[\s(/;])antigravity/([0-9][0-9a-zA-Z._-]*)`)
	reCopilotUA      = regexp.MustCompile(`(?i)(?:^|[\s(/;])githubcopilot(?:chat)?/([0-9][0-9a-zA-Z._-]*)`)
	reTraeUA         = regexp.MustCompile(`(?i)(?:^|[\s(/;])trae/([0-9][0-9a-zA-Z._-]*)`)
	reKiroUA         = regexp.MustCompile(`(?i)(?:^|[\s(/;])kiro(?:-cli)?/([0-9][0-9a-zA-Z._-]*)`)
	reQoderUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])qoder/([0-9][0-9a-zA-Z._-]*)`)
	reOpenClawUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])openclaw/([0-9][0-9a-zA-Z._-]*)`)
	reAiderUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])aider/([0-9][0-9a-zA-Z._-]*)`)
	reContinueUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])continue/([0-9][0-9a-zA-Z._-]*)`)
	reZedUA          = regexp.MustCompile(`(?i)(?:^|[\s(/;])zed/([0-9][0-9a-zA-Z._-]*)`)
	reAmpUA          = regexp.MustCompile(`(?i)(?:^|[\s(/;])amp(?:code)?/([0-9][0-9a-zA-Z._-]*)`)
	reGooseUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])goose/([0-9][0-9a-zA-Z._-]*)`)
	reCodeBuddyUA    = regexp.MustCompile(`(?i)(?:^|[\s(/;])codebuddy(?:-cli)?/([0-9][0-9a-zA-Z._-]*)`)
	reDroidUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])(?:factory-cli|droid)/([0-9][0-9a-zA-Z._-]*)`)
	reCrushUA        = regexp.MustCompile(`(?i)(?:^|[\s(/;])(?:charm-)?crush/([0-9][0-9a-zA-Z._-]*)`)
	reAugmentUA      = regexp.MustCompile(`(?i)(?:^|[\s(/;])augment(?:-code)?/([0-9][0-9a-zA-Z._-]*)`)
	reCherryStudioUA = regexp.MustCompile(`(?i)(?:^|[\s(/;])cherrystudio/([0-9][0-9a-zA-Z._-]*)`)
	reLobeChatUA     = regexp.MustCompile(`(?i)(?:^|[\s(/;])lobe(?:chat|hub)/([0-9][0-9a-zA-Z._-]*)`)
	reOpenWebUIUA    = regexp.MustCompile(`(?i)(?:^|[\s(/;])open-?webui/([0-9][0-9a-zA-Z._-]*)`)
	reChatboxUA      = regexp.MustCompile(`(?i)(?:^|[\s(/;])chatbox/([0-9][0-9a-zA-Z._-]*)`)
	reDifyUA         = regexp.MustCompile(`(?i)(?:^|[\s(/;])dify/([0-9][0-9a-zA-Z._-]*)`)
	reN8nUA          = regexp.MustCompile(`(?i)(?:^|[\s(/;])n8n/([0-9][0-9a-zA-Z._-]*)`)
	reSillyTavernUA  = regexp.MustCompile(`(?i)(?:^|[\s(/;])sillytavern/([0-9][0-9a-zA-Z._-]*)`)
	reRaycastUA      = regexp.MustCompile(`(?i)(?:^|[\s(/;])raycast/([0-9][0-9a-zA-Z._-]*)`)
	reVercelAISDK    = regexp.MustCompile(`(?i)(?:^|[\s(/;])ai-sdk/([0-9][0-9a-zA-Z._-]*)`)
	reLangChain      = regexp.MustCompile(`(?i)(?:^|[\s(/;])langchain[a-z-]*/([0-9][0-9a-zA-Z._-]*)`)
	reLlamaIndex     = regexp.MustCompile(`(?i)(?:^|[\s(/;])llama-?index[a-z-]*/([0-9][0-9a-zA-Z._-]*)`)
	reLiteLLM        = regexp.MustCompile(`(?i)(?:^|[\s(/;])litellm/([0-9][0-9a-zA-Z._-]*)`)
	reAnthropicSDK   = regexp.MustCompile(`(?i)^(?:async)?anthropic(?:/([a-z0-9#+-]+))?(?:[\s/]+([0-9][0-9a-zA-Z._-]*))?`)
	reOpenAISDK      = regexp.MustCompile(`(?i)^(?:async)?openai(?:/([a-z0-9#+-]+))?(?:[\s/]+([0-9][0-9a-zA-Z._-]*))?`)
	reGoogleGenAISDK = regexp.MustCompile(`(?i)(?:^|[\s(/;])(?:google-genai-sdk|genai-(?:js|py)|google-generativeai)/([0-9][0-9a-zA-Z._-]*)`)
	reHTTPProduct    = regexp.MustCompile(`^([A-Za-z0-9][A-Za-z0-9._-]{0,47})(?:/([0-9][0-9a-zA-Z._-]{0,31}))?`)
	reBrowserEdge    = regexp.MustCompile(`(?:^|\s)Edg(?:A|iOS)?/([0-9]+)`)
	reBrowserChrome  = regexp.MustCompile(`(?:^|\s)Chrome/([0-9]+)`)
	reBrowserFirefox = regexp.MustCompile(`(?:^|\s)Firefox/([0-9]+)`)
	reBrowserSafari  = regexp.MustCompile(`(?:^|\s)Version/([0-9]+(?:\.[0-9]+)?).*Safari/`)
)

// DetectClientInfo extracts the calling client/harness identity from a Gin
// request context.
func DetectClientInfo(c *gin.Context) *ClientInfo {
	if c == nil || c.Request == nil {
		return nil
	}
	if GetContextKeyBool(c, constant.ContextKeyIsChannelTest) {
		return channelTestClientInfo()
	}
	path := ""
	if c.Request.URL != nil {
		path = c.Request.URL.Path
	}
	return DetectClientInfoFromRequest(c.Request, path, c.GetString("token_name"))
}

func channelTestClientInfo() *ClientInfo {
	return &ClientInfo{Key: "channel_test", Name: "Channel Test", Category: ClientCategoryApp}
}

// DetectClientInfoFromRequest classifies the calling client/harness from safe
// request headers, route path, and token name.
func DetectClientInfoFromRequest(req *http.Request, requestPath string, tokenName string) *ClientInfo {
	if req == nil {
		return nil
	}
	if requestPath == "/api/channel/test" || strings.HasPrefix(requestPath, "/api/channel/test/") {
		return channelTestClientInfo()
	}
	headers := req.Header
	ua := sanitizeHeaderValue(headers.Get("User-Agent"), 256)
	originator := sanitizeHeaderValue(headers.Get("Originator"), 64)
	title := sanitizeHeaderValue(headers.Get("X-Title"), 64)
	refererRaw := firstNonEmptyHeader(headers, "HTTP-Referer", "Referer")
	refererOrigin, refererHost := parseSafeReferer(refererRaw)

	info := &ClientInfo{
		UserAgent:  ua,
		Originator: originator,
		Title:      title,
		Referer:    refererOrigin,
	}

	// 1. Built-in console playground
	if strings.HasPrefix(requestPath, "/pg/") || strings.HasPrefix(tokenName, "playground-") {
		info.Key = "playground"
		info.Name = "Playground"
		info.Category = ClientCategoryApp
		return info
	}

	uaLower := strings.ToLower(ua)
	originatorLower := strings.ToLower(originator)
	titleLower := strings.ToLower(title)

	// 2. Coding agents & harnesses (matched before generic SDKs because many
	// harnesses run on top of Anthropic/OpenAI/Vercel SDKs).
	if v, ok := matchVersion(reClaudeCLI, ua); ok ||
		hasTokenWord(uaLower, "claude-cli") ||
		hasTokenWord(uaLower, "claude-code") ||
		(strings.EqualFold(headers.Get("X-App"), "cli") &&
			(headers.Get("Anthropic-Version") != "" || strings.Contains(strings.ToLower(headers.Get("Anthropic-Beta")), "claude-code"))) {
		surface, surfaceTag := detectClaudeCodeSurface(
			uaLower,
			strings.ToLower(sanitizeHeaderValue(headers.Get("X-App"), 32)),
			strings.ToLower(sanitizeHeaderValue(headers.Get("X-Claude-Code-Entrypoint"), 32)),
		)
		info.Key = "claude_code"
		info.Name = "Claude Code"
		info.Surface = surface
		info.SurfaceTag = surfaceTag
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if strings.HasPrefix(originatorLower, "codex") ||
		strings.HasPrefix(titleLower, "codex") ||
		hasAnyHeader(headers, "X-Codex-Beta-Features", "X-Codex-Turn-State", "X-Codex-Window-Id", "X-Codex-Parent-Thread-Id", "X-Codex-Turn-Metadata") ||
		reCodexUA.MatchString(ua) ||
		hasTokenWord(uaLower, "codex-cli") ||
		hasTokenWord(uaLower, "codex_cli_rs") ||
		hasTokenWord(uaLower, "codex_vscode") ||
		hasTokenWord(uaLower, "codex_desktop") ||
		hasTokenWord(uaLower, "codex_chatgpt_desktop") ||
		strings.Contains(uaLower, "codex desktop") {
		v, _ := matchVersion(reCodexUA, ua)
		surface, surfaceTag := detectCodexSurface(originatorLower, uaLower, titleLower)
		info.Key = "codex"
		info.Name = "Codex"
		info.Surface = surface
		info.SurfaceTag = surfaceTag
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reOpenCodeUA, ua); ok ||
		titleLower == "opencode" ||
		strings.HasPrefix(titleLower, "opencode ") ||
		matchRefererDomain(refererHost, "opencode.ai") {
		surface, surfaceTag := detectOpenCodeSurface(uaLower, titleLower)
		info.Key = "opencode"
		info.Name = "OpenCode"
		info.Surface = surface
		info.SurfaceTag = surfaceTag
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reCursorUA, ua); ok ||
		hasAnyHeader(headers, "X-Cursor-Checksum", "X-Cursor-Client-Version", "X-Ghost-Mode") ||
		titleLower == "cursor" ||
		matchRefererDomain(refererHost, "cursor.sh", "cursor.com") {
		if v == "" {
			v = sanitizeHeaderValue(headers.Get("X-Cursor-Client-Version"), 32)
		}
		info.Key = "cursor"
		info.Name = "Cursor"
		if strings.Contains(uaLower, "cursor-agent") || strings.Contains(uaLower, "cursor-cli") {
			info.Surface = ClientSurfaceCLI
			info.SurfaceTag = "CLI"
		}
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reRooCodeUA, ua); ok ||
		titleLower == "roo code" || titleLower == "roo-code" ||
		matchRefererDomain(refererHost, "roocode.com") ||
		strings.Contains(strings.ToLower(refererRaw), "github.com/roovetgit/roo-code") ||
		strings.Contains(strings.ToLower(refererRaw), "github.com/roocodeinc/roo-code") {
		info.Key = "roo_code"
		info.Name = "Roo Code"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reKiloCodeUA, ua); ok ||
		titleLower == "kilo code" || titleLower == "kilo-code" ||
		matchRefererDomain(refererHost, "kilocode.ai") {
		info.Key = "kilo_code"
		info.Name = "Kilo Code"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reClineUA, ua); ok ||
		titleLower == "cline" ||
		matchRefererDomain(refererHost, "cline.bot") {
		info.Key = "cline"
		info.Name = "Cline"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reWindsurfUA, ua); ok ||
		titleLower == "windsurf" || titleLower == "codeium" ||
		matchRefererDomain(refererHost, "windsurf.com", "codeium.com") {
		info.Key = "windsurf"
		info.Name = "Windsurf"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reGeminiCLIUA, ua); ok ||
		hasTokenWord(uaLower, "geminicli") ||
		hasTokenWord(uaLower, "gemini-cli") {
		info.Key = "gemini_cli"
		info.Name = "Gemini CLI"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reAntigravityUA, ua); ok ||
		titleLower == "antigravity" {
		info.Key = "antigravity"
		info.Name = "Antigravity"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reCopilotUA, ua); ok ||
		headers.Get("Copilot-Integration-Id") != "" ||
		hasTokenWord(uaLower, "githubcopilotchat") {
		info.Key = "github_copilot"
		info.Name = "GitHub Copilot"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reTraeUA, ua); ok ||
		titleLower == "trae" ||
		matchRefererDomain(refererHost, "trae.ai") {
		info.Key = "trae"
		info.Name = "Trae"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reKiroUA, ua); ok ||
		titleLower == "kiro" ||
		matchRefererDomain(refererHost, "kiro.dev") {
		info.Key = "kiro"
		info.Name = "Kiro"
		if strings.Contains(uaLower, "kiro-cli") {
			info.Surface = ClientSurfaceCLI
			info.SurfaceTag = "CLI"
		}
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reQoderUA, ua); ok ||
		titleLower == "qoder" ||
		matchRefererDomain(refererHost, "qoder.com") {
		info.Key = "qoder"
		info.Name = "Qoder"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reOpenClawUA, ua); ok ||
		titleLower == "openclaw" ||
		matchRefererDomain(refererHost, "openclaw.ai") {
		info.Key = "openclaw"
		info.Name = "OpenClaw"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reAiderUA, ua); ok ||
		titleLower == "aider" ||
		matchRefererDomain(refererHost, "aider.chat") {
		info.Key = "aider"
		info.Name = "Aider"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reContinueUA, ua); ok ||
		titleLower == "continue" ||
		matchRefererDomain(refererHost, "continue.dev") {
		info.Key = "continue"
		info.Name = "Continue"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reZedUA, ua); ok ||
		titleLower == "zed" ||
		matchRefererDomain(refererHost, "zed.dev") {
		info.Key = "zed"
		info.Name = "Zed"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reAmpUA, ua); ok ||
		titleLower == "amp" ||
		matchRefererDomain(refererHost, "ampcode.com") {
		info.Key = "amp"
		info.Name = "Amp"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reGooseUA, ua); ok ||
		titleLower == "goose" {
		info.Key = "goose"
		info.Name = "Goose"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reCodeBuddyUA, ua); ok ||
		titleLower == "codebuddy" {
		info.Key = "codebuddy"
		info.Name = "CodeBuddy"
		if strings.Contains(uaLower, "codebuddy-cli") {
			info.Surface = ClientSurfaceCLI
			info.SurfaceTag = "CLI"
		} else if strings.Contains(uaLower, "vscode") || strings.Contains(uaLower, "jetbrains") || strings.Contains(uaLower, "ide") {
			info.Surface = ClientSurfaceIDE
		}
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reDroidUA, ua); ok ||
		titleLower == "droid" || titleLower == "factory" ||
		matchRefererDomain(refererHost, "factory.ai") {
		info.Key = "droid"
		info.Name = "Droid"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reCrushUA, ua); ok ||
		titleLower == "crush" {
		info.Key = "crush"
		info.Name = "Crush"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	if v, ok := matchVersion(reAugmentUA, ua); ok ||
		titleLower == "augment" {
		info.Key = "augment"
		info.Name = "Augment"
		info.Version = v
		info.Category = ClientCategoryHarness
		return info
	}

	// 3. Popular AI desktop, web, and workflow clients
	if v, ok := matchVersion(reCherryStudioUA, ua); ok ||
		strings.Contains(titleLower, "cherry studio") ||
		matchRefererDomain(refererHost, "cherry-ai.com") {
		info.Key = "cherry_studio"
		info.Name = "Cherry Studio"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reLobeChatUA, ua); ok ||
		strings.Contains(titleLower, "lobechat") || strings.Contains(titleLower, "lobehub") ||
		matchRefererDomain(refererHost, "lobechat.com", "lobehub.com") {
		info.Key = "lobechat"
		info.Name = "LobeChat"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reOpenWebUIUA, ua); ok ||
		strings.Contains(titleLower, "open webui") ||
		matchRefererDomain(refererHost, "openwebui.com") {
		info.Key = "open_webui"
		info.Name = "Open WebUI"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reChatboxUA, ua); ok ||
		titleLower == "chatbox" ||
		matchRefererDomain(refererHost, "chatboxai.app") {
		info.Key = "chatbox"
		info.Name = "Chatbox"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if titleLower == "nextchat" || titleLower == "chatgpt next web" ||
		matchRefererDomain(refererHost, "nextchat.dev", "chatgpt.nextweb.fun") {
		info.Key = "nextchat"
		info.Name = "NextChat"
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reDifyUA, ua); ok ||
		titleLower == "dify" ||
		matchRefererDomain(refererHost, "dify.ai") {
		info.Key = "dify"
		info.Name = "Dify"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reN8nUA, ua); ok ||
		titleLower == "n8n" ||
		matchRefererDomain(refererHost, "n8n.io") {
		info.Key = "n8n"
		info.Name = "n8n"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if titleLower == "fastgpt" || matchRefererDomain(refererHost, "fastgpt.in") {
		info.Key = "fastgpt"
		info.Name = "FastGPT"
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reSillyTavernUA, ua); ok ||
		titleLower == "sillytavern" ||
		matchRefererDomain(refererHost, "sillytavern.app") {
		info.Key = "sillytavern"
		info.Name = "SillyTavern"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	if v, ok := matchVersion(reRaycastUA, ua); ok || titleLower == "raycast" {
		info.Key = "raycast"
		info.Name = "Raycast"
		info.Version = v
		info.Category = ClientCategoryApp
		return info
	}

	// Custom X-Title header (OpenRouter / OpenAI ecosystem standard)
	if title != "" {
		info.Key = "custom_app"
		info.Name = title
		info.Category = ClientCategoryApp
		return info
	}

	// 4. Official SDKs and AI frameworks
	if v, ok := matchVersion(reVercelAISDK, ua); ok {
		info.Key = "vercel_ai_sdk"
		info.Name = "Vercel AI SDK"
		info.Version = v
		info.Category = ClientCategorySDK
		return info
	}

	if v, ok := matchVersion(reLangChain, ua); ok {
		info.Key = "langchain"
		info.Name = "LangChain"
		info.Version = v
		info.Category = ClientCategorySDK
		return info
	}

	if v, ok := matchVersion(reLlamaIndex, ua); ok {
		info.Key = "llamaindex"
		info.Name = "LlamaIndex"
		info.Version = v
		info.Category = ClientCategorySDK
		return info
	}

	if v, ok := matchVersion(reLiteLLM, ua); ok {
		info.Key = "litellm"
		info.Name = "LiteLLM"
		info.Version = v
		info.Category = ClientCategorySDK
		return info
	}

	stainlessLang := sanitizeHeaderValue(headers.Get("X-Stainless-Lang"), 24)
	stainlessVersion := sanitizeHeaderValue(headers.Get("X-Stainless-Package-Version"), 32)
	if m := reAnthropicSDK.FindStringSubmatch(ua); m != nil ||
		(headers.Get("Anthropic-Version") != "" && stainlessLang != "") {
		lang := stainlessLang
		version := stainlessVersion
		if m != nil {
			if lang == "" {
				lang = m[1]
			}
			if version == "" {
				version = m[2]
			}
		}
		info.Key = "anthropic_sdk"
		info.Name = formatSDKName("Anthropic", lang)
		info.Version = version
		info.Category = ClientCategorySDK
		return info
	}

	if m := reOpenAISDK.FindStringSubmatch(ua); m != nil || stainlessLang != "" {
		lang := stainlessLang
		version := stainlessVersion
		if m != nil {
			if lang == "" {
				lang = m[1]
			}
			if version == "" {
				version = m[2]
			}
		}
		info.Key = "openai_sdk"
		info.Name = formatSDKName("OpenAI", lang)
		info.Version = version
		info.Category = ClientCategorySDK
		return info
	}

	if v, ok := matchVersion(reGoogleGenAISDK, ua); ok {
		info.Key = "google_genai_sdk"
		info.Name = "Google GenAI SDK"
		info.Version = v
		info.Category = ClientCategorySDK
		return info
	}

	// 5. Common HTTP clients & browsers
	if key, name, version, category, ok := detectGenericToolOrBrowser(ua, uaLower); ok {
		info.Key = key
		info.Name = name
		info.Version = version
		info.Category = category
		return info
	}

	// 6. Fallback: extract first clean product token from User-Agent
	if m := reHTTPProduct.FindStringSubmatch(ua); m != nil {
		info.Key = "unknown"
		info.Name = m[1]
		info.Version = m[2]
		info.Category = ClientCategoryTool
		return info
	}

	if ua == "" && originator == "" && refererOrigin == "" {
		return nil
	}
	return info
}

func detectGenericToolOrBrowser(ua, uaLower string) (key, name, version, category string, ok bool) {
	tools := []struct {
		prefix string
		key    string
		name   string
	}{
		{prefix: "curl/", key: "curl", name: "curl"},
		{prefix: "httpie/", key: "httpie", name: "HTTPie"},
		{prefix: "postmanruntime/", key: "postman", name: "Postman"},
		{prefix: "insomnia/", key: "insomnia", name: "Insomnia"},
		{prefix: "apifox/", key: "apifox", name: "Apifox"},
		{prefix: "python-httpx/", key: "httpx", name: "httpx"},
		{prefix: "python-requests/", key: "requests", name: "requests"},
		{prefix: "aiohttp/", key: "aiohttp", name: "aiohttp"},
		{prefix: "go-http-client/", key: "go_http", name: "Go HTTP"},
		{prefix: "axios/", key: "axios", name: "Axios"},
		{prefix: "undici", key: "node", name: "Node.js"},
	}
	for _, tool := range tools {
		if strings.HasPrefix(uaLower, tool.prefix) {
			ver := ""
			if _, after, found := strings.Cut(ua, "/"); found {
				ver, _, _ = strings.Cut(after, " ")
				ver = sanitizeHeaderValue(ver, 32)
			}
			return tool.key, tool.name, ver, ClientCategoryTool, true
		}
	}
	if uaLower == "node" || strings.HasPrefix(uaLower, "node/") {
		ver := ""
		if _, after, found := strings.Cut(ua, "/"); found {
			ver, _, _ = strings.Cut(after, " ")
		}
		return "node", "Node.js", sanitizeHeaderValue(ver, 32), ClientCategoryTool, true
	}
	if strings.HasPrefix(ua, "Mozilla/5.0") {
		if m := reBrowserEdge.FindStringSubmatch(ua); m != nil {
			return "browser", "Edge", m[1], ClientCategoryBrowser, true
		}
		if m := reBrowserChrome.FindStringSubmatch(ua); m != nil {
			return "browser", "Chrome", m[1], ClientCategoryBrowser, true
		}
		if m := reBrowserFirefox.FindStringSubmatch(ua); m != nil {
			return "browser", "Firefox", m[1], ClientCategoryBrowser, true
		}
		if m := reBrowserSafari.FindStringSubmatch(ua); m != nil {
			return "browser", "Safari", m[1], ClientCategoryBrowser, true
		}
		return "browser", "Browser", "", ClientCategoryBrowser, true
	}
	return "", "", "", "", false
}

func detectCodexSurface(originatorLower, uaLower, titleLower string) (surface, surfaceTag string) {
	// Check Originator first because Codex Desktop / IDE extensions may wrap a
	// shared core binary while stamping Originator with the exact surface.
	for _, signal := range []string{originatorLower, titleLower, uaLower} {
		if signal == "" {
			continue
		}
		if strings.Contains(signal, "desktop") ||
			strings.Contains(signal, "codex_app") ||
			strings.Contains(signal, "codex-app") {
			return ClientSurfaceDesktop, "Desktop"
		}
		if strings.Contains(signal, "vscode") ||
			strings.Contains(signal, "vs_code") ||
			strings.Contains(signal, "vs-code") ||
			strings.Contains(signal, "vs code") {
			return ClientSurfaceIDE, "VS Code"
		}
		if strings.Contains(signal, "jetbrains") ||
			strings.Contains(signal, "intellij") ||
			strings.Contains(signal, "pycharm") ||
			strings.Contains(signal, "webstorm") ||
			strings.Contains(signal, "goland") {
			return ClientSurfaceIDE, "JetBrains"
		}
		if strings.Contains(signal, "codex_ide") ||
			strings.Contains(signal, "codex-ide") ||
			strings.Contains(signal, "extension") ||
			strings.Contains(signal, "plugin") {
			return ClientSurfaceIDE, ""
		}
		if strings.Contains(signal, "mcp") {
			return ClientSurfaceMCP, "MCP"
		}
		if strings.Contains(signal, "codex_sdk") || strings.Contains(signal, "codex-sdk") {
			return ClientSurfaceSDK, "SDK"
		}
		if strings.Contains(signal, "cli") ||
			strings.Contains(signal, "tui") ||
			strings.Contains(signal, "exec") {
			return ClientSurfaceCLI, "CLI"
		}
	}
	return "", ""
}

func detectClaudeCodeSurface(uaLower, xAppLower, entrypointLower string) (surface, surfaceTag string) {
	combined := strings.TrimSpace(entrypointLower + " " + xAppLower + " " + uaLower)
	if strings.Contains(combined, "claude-desktop") || hasTokenWord(combined, "desktop") {
		return ClientSurfaceDesktop, "Desktop"
	}
	if strings.Contains(combined, "claude-vscode") ||
		strings.Contains(combined, "vscode") ||
		strings.Contains(combined, "vs-code") {
		return ClientSurfaceIDE, "VS Code"
	}
	if strings.Contains(combined, "jetbrains") || strings.Contains(combined, "intellij") {
		return ClientSurfaceIDE, "JetBrains"
	}
	if strings.Contains(combined, "claude-ide") {
		return ClientSurfaceIDE, ""
	}
	if entrypointLower == "mcp" || strings.Contains(uaLower, ", mcp)") || strings.Contains(uaLower, ", mcp,") {
		return ClientSurfaceMCP, "MCP"
	}
	if strings.Contains(combined, "sdk-cli") ||
		strings.Contains(combined, "sdk-ts") ||
		strings.Contains(combined, "sdk-py") ||
		strings.Contains(combined, "agent-sdk") {
		return ClientSurfaceSDK, "SDK"
	}
	if xAppLower == "cli" || strings.Contains(uaLower, ", cli)") || hasTokenWord(uaLower, "claude-cli") {
		return ClientSurfaceCLI, "CLI"
	}
	return "", ""
}

func detectOpenCodeSurface(uaLower, titleLower string) (surface, surfaceTag string) {
	combined := titleLower + " " + uaLower
	if strings.Contains(combined, "desktop") {
		return ClientSurfaceDesktop, "Desktop"
	}
	if strings.Contains(combined, "vscode") || strings.Contains(combined, "vs-code") {
		return ClientSurfaceIDE, "VS Code"
	}
	if strings.Contains(combined, "extension") || strings.Contains(combined, "plugin") {
		return ClientSurfaceIDE, ""
	}
	if strings.Contains(uaLower, "opencode/") {
		return ClientSurfaceCLI, "CLI"
	}
	return "", ""
}

func formatSDKName(provider, lang string) string {
	switch strings.ToLower(strings.TrimSpace(lang)) {
	case "python", "py":
		return provider + " Python SDK"
	case "js", "ts", "javascript", "typescript", "node":
		return provider + " JS SDK"
	case "go", "golang":
		return provider + " Go SDK"
	case "java":
		return provider + " Java SDK"
	case "ruby":
		return provider + " Ruby SDK"
	case "csharp", "c#", "dotnet", ".net":
		return provider + " .NET SDK"
	case "php":
		return provider + " PHP SDK"
	case "rust":
		return provider + " Rust SDK"
	default:
		return provider + " SDK"
	}
}

func matchVersion(re *regexp.Regexp, value string) (string, bool) {
	m := re.FindStringSubmatch(value)
	if len(m) < 2 {
		return "", false
	}
	return sanitizeHeaderValue(m[1], 32), true
}

func hasTokenWord(lowerUA, token string) bool {
	idx := strings.Index(lowerUA, token)
	if idx == -1 {
		return false
	}
	if idx > 0 {
		prev := lowerUA[idx-1]
		if prev != ' ' && prev != '(' && prev != ';' && prev != '/' {
			return false
		}
	}
	end := idx + len(token)
	if end < len(lowerUA) {
		next := lowerUA[end]
		if next != ' ' && next != '/' && next != ')' && next != ';' && next != ',' {
			return false
		}
	}
	return true
}

func hasAnyHeader(headers http.Header, names ...string) bool {
	for _, name := range names {
		if strings.TrimSpace(headers.Get(name)) != "" {
			return true
		}
	}
	return false
}

func firstNonEmptyHeader(headers http.Header, names ...string) string {
	for _, name := range names {
		if v := strings.TrimSpace(headers.Get(name)); v != "" {
			return v
		}
	}
	return ""
}

func parseSafeReferer(raw string) (origin string, host string) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ""
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" {
		return "", ""
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", ""
	}
	host = strings.ToLower(parsed.Hostname())
	if host == "" {
		return "", ""
	}
	return sanitizeHeaderValue(scheme+"://"+strings.ToLower(parsed.Host), 128), host
}

func matchRefererDomain(host string, domains ...string) bool {
	if host == "" {
		return false
	}
	for _, domain := range domains {
		if host == domain || strings.HasSuffix(host, "."+domain) {
			return true
		}
	}
	return false
}

func sanitizeHeaderValue(raw string, maxRunes int) string {
	cleaned := strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return -1
		}
		return r
	}, strings.TrimSpace(raw))
	runes := []rune(cleaned)
	if len(runes) > maxRunes {
		return string(runes[:maxRunes])
	}
	return cleaned
}
