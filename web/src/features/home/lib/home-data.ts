/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
export interface MarqueeModelItem {
  id: string
  label: string
  iconName: string
}

export interface EcosystemClientItem {
  id: string
  label: string
  subtitleKey: string
  iconName: string
}

export interface CodeModelChip {
  id: string
  tone: 'clay' | 'sage' | 'iris' | 'oat'
}

export interface StudioModelColumn {
  id: string
  name: string
  modelId: string
  iconName: string
  protocol: string
  accent: 'clay' | 'sage' | 'iris'
}

export interface StudioModelAnswer {
  textKey: string
  ttft: string
  speed: string
  cost: string
  delayMs: number
  cps: number
}

export interface StudioScenario {
  id: string
  indexLabel: string
  titleKey: string
  promptKey: string
  answers: readonly [StudioModelAnswer, StudioModelAnswer, StudioModelAnswer]
}

export const MARQUEE_MODELS: readonly MarqueeModelItem[] = [
  { id: 'claude', label: 'Claude', iconName: 'Claude.Color' },
  { id: 'openai', label: 'OpenAI', iconName: 'OpenAI' },
  { id: 'gemini', label: 'Gemini', iconName: 'Gemini.Color' },
  { id: 'deepseek', label: 'DeepSeek', iconName: 'DeepSeek.Color' },
  { id: 'qwen', label: 'Qwen', iconName: 'Qwen.Color' },
  { id: 'meta', label: 'Llama', iconName: 'Meta.Color' },
  { id: 'mistral', label: 'Mistral', iconName: 'Mistral.Color' },
  { id: 'grok', label: 'Grok', iconName: 'Grok' },
  { id: 'kimi', label: 'Kimi', iconName: 'Kimi' },
  { id: 'zhipu', label: 'Zhipu', iconName: 'Zhipu.Color' },
  { id: 'doubao', label: 'Doubao', iconName: 'Doubao.Color' },
  { id: 'minimax', label: 'MiniMax', iconName: 'Minimax.Color' },
  { id: 'perplexity', label: 'Perplexity', iconName: 'Perplexity.Color' },
  { id: 'cohere', label: 'Cohere', iconName: 'Cohere.Color' },
]

export const ECOSYSTEM_CLIENTS: readonly EcosystemClientItem[] = [
  {
    id: 'claudecode',
    label: 'Claude Code',
    subtitleKey: 'Anthropic CLI',
    iconName: 'ClaudeCode.Color',
  },
  {
    id: 'codex',
    label: 'Codex',
    subtitleKey: 'OpenAI CLI',
    iconName: 'Codex.Color',
  },
  {
    id: 'geminicli',
    label: 'Gemini CLI',
    subtitleKey: 'Google CLI',
    iconName: 'GeminiCLI.Color',
  },
  {
    id: 'deepseek-harness',
    label: 'DeepSeek Harness',
    subtitleKey: 'Plugin Agent',
    iconName: 'DeepSeek.Color',
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    subtitleKey: 'Open-Source TUI',
    iconName: 'OpenCode',
  },
  {
    id: 'openclaw',
    label: 'OpenClaw',
    subtitleKey: 'Agent Framework',
    iconName: 'OpenClaw.Color',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    subtitleKey: 'AI IDE',
    iconName: 'Cursor',
  },
  {
    id: 'cline',
    label: 'Cline',
    subtitleKey: 'IDE Agent',
    iconName: 'Cline',
  },
  {
    id: 'roocode',
    label: 'Roo Code',
    subtitleKey: 'IDE Agent',
    iconName: 'RooCode',
  },
  {
    id: 'cherrystudio',
    label: 'Cherry Studio',
    subtitleKey: 'Desktop Client',
    iconName: 'CherryStudio.Color',
  },
  {
    id: 'lobechat',
    label: 'LobeChat',
    subtitleKey: 'Chat Workspace',
    iconName: 'LobeHub.Color',
  },
  {
    id: 'openwebui',
    label: 'Open WebUI',
    subtitleKey: 'Self-Hosted Web',
    iconName: 'OpenWebUI',
  },
]

export const CODE_MODEL_CHIPS: readonly CodeModelChip[] = [
  { id: 'claude-sonnet-5-5', tone: 'clay' },
  { id: 'gpt-6.3-astra', tone: 'sage' },
  { id: 'gemini-4-carbon', tone: 'iris' },
  { id: 'deepseek-v4-pro', tone: 'oat' },
]

export const STUDIO_COLUMNS: readonly [
  StudioModelColumn,
  StudioModelColumn,
  StudioModelColumn,
] = [
  {
    id: 'claude',
    name: 'Claude Sonnet 5.5',
    modelId: 'claude-sonnet-5-5',
    iconName: 'Claude.Color',
    protocol: 'Messages',
    accent: 'clay',
  },
  {
    id: 'gpt',
    name: 'GPT-6.3 Astra',
    modelId: 'gpt-6.3-astra',
    iconName: 'OpenAI',
    protocol: 'Responses',
    accent: 'sage',
  },
  {
    id: 'gemini',
    name: 'Gemini 4 Carbon',
    modelId: 'gemini-4-carbon',
    iconName: 'Gemini.Color',
    protocol: 'Gemini',
    accent: 'iris',
  },
]

export const STUDIO_SCENARIOS: readonly StudioScenario[] = [
  {
    id: 'refactor',
    indexLabel: '01',
    titleKey: 'Code Refactoring',
    promptKey:
      'Write a Python function that deduplicates a list while preserving order, balancing performance and readability.',
    answers: [
      {
        textKey:
          'For hashable items, Python 3.7+ dicts preserve insertion order in O(n) time:\n\n```\ndef dedupe(items):\n    return list(dict.fromkeys(items))\n```\n\nFor large streams, yield items lazily in a generator to avoid doubling memory.',
        ttft: '0.44s',
        speed: '88 tok/s',
        cost: '$0.0004',
        delayMs: 280,
        cps: 95,
      },
      {
        textKey:
          'Add an optional key callback to cover both primitives and object lists cleanly:\n\n```\ndef dedupe(items, key=None):\n    seen = set()\n    for x in items:\n        k = key(x) if key else x\n        if k not in seen:\n            seen.add(k)\n            yield x\n```',
        ttft: '0.49s',
        speed: '114 tok/s',
        cost: '$0.0005',
        delayMs: 340,
        cps: 120,
      },
      {
        textKey:
          'Production inputs often mix unhashable dicts, so keep a safe fallback outside the hot path:\n\n```\ndef dedupe(items):\n    seen, out = set(), []\n    for x in items:\n        try:\n            if x in seen: continue\n            seen.add(x)\n        except TypeError:\n            if x in out: continue\n        out.append(x)\n    return out\n```',
        ttft: '0.31s',
        speed: '146 tok/s',
        cost: '$0.0002',
        delayMs: 180,
        cps: 155,
      },
    ],
  },
  {
    id: 'architecture',
    indexLabel: '02',
    titleKey: 'System Design',
    promptKey:
      'How should a high-concurrency AI gateway handle seamless failover when an upstream route hits 429 rate limits?',
    answers: [
      {
        textKey:
          'Model each upstream route as healthy, half-open, or tripped: on 429 or 5xx before the first token, evict the node by weight and retry a healthy backup within the same request.\n\nThe critical boundary is never retrying after TTFT, preventing duplicate partial streams while recording status codes and latency for auditing.',
        ttft: '0.46s',
        speed: '84 tok/s',
        cost: '$0.0005',
        delayMs: 290,
        cps: 92,
      },
      {
        textKey:
          'Combine layered circuit breaking with backoff probing:\n\n- Priority routing: score routes by latency and availability toward low-load pools\n- Cooldown windows: apply exponential backoff after 429 to avoid retry storms\n- Protocol-preserving fallback: switch regional backups transparently to callers',
        ttft: '0.52s',
        speed: '108 tok/s',
        cost: '$0.0006',
        delayMs: 350,
        cps: 118,
      },
      {
        textKey:
          'Move rate-limit detection into the routing layer instead of surfacing errors to application code.\n\nPair token-bucket headroom estimation with async health probes to shift 80% of traffic before hitting quotas; even on sudden 429 spikes, failover returns the first token within 50ms.',
        ttft: '0.33s',
        speed: '152 tok/s',
        cost: '$0.0003',
        delayMs: 190,
        cps: 160,
      },
    ],
  },
  {
    id: 'writing',
    indexLabel: '03',
    titleKey: 'Brand Writing',
    promptKey:
      'Write a restrained, warm doorway welcome for an independent bookstore still lit at 2 a.m.',
    answers: [
      {
        textKey:
          'Long after the last train leaves, one lamp on this street stays lit for you.\n\nNo need to buy a book or make small talk. Push the door open, sit for a while, and find a single page that meets tonight halfway.',
        ttft: '0.41s',
        speed: '92 tok/s',
        cost: '$0.0003',
        delayMs: 260,
        cps: 98,
      },
      {
        textKey:
          'Only when the daytime noise fades do the pages begin to speak.\n\nIf you are not ready to head home yet, the window table and warm tea are waiting—here, sleeplessness is simply a quiet hour reclaimed.',
        ttft: '0.48s',
        speed: '118 tok/s',
        cost: '$0.0004',
        delayMs: 330,
        cps: 124,
      },
      {
        textKey:
          'Past midnight, the city draws its curtains while we turn the light half a shade warmer.\n\nLeave with a well-worn book that says what you meant to say, or simply borrow a quiet corner until your thoughts settle.',
        ttft: '0.29s',
        speed: '149 tok/s',
        cost: '$0.0002',
        delayMs: 175,
        cps: 158,
      },
    ],
  },
  {
    id: 'structured',
    indexLabel: '04',
    titleKey: 'Structured Output',
    promptKey:
      'Extract a support ticket JSON from user feedback with category, priority, and summary fields.',
    answers: [
      {
        textKey:
          'Follow the JSON schema strictly and return clean parseable output:\n\n```\n{\n  "category": "billing_quota",\n  "priority": "high",\n  "summary": "Sub-key concurrency exceeded 429 threshold; increase minute quota"\n}\n```',
        ttft: '0.39s',
        speed: '95 tok/s',
        cost: '$0.0003',
        delayMs: 250,
        cps: 102,
      },
      {
        textKey:
          'Use Structured Outputs to guarantee strict types and zero enum drift:\n\n```\n{\n  "category": "rate_limit",\n  "priority": "P1",\n  "summary": "Peak-hour route throttling; enable multi-pool automatic failover"\n}\n```',
        ttft: '0.43s',
        speed: '122 tok/s',
        cost: '$0.0004',
        delayMs: 300,
        cps: 130,
      },
      {
        textKey:
          'Output structured triage metadata directly via JSON Mode:\n\n```\n{\n  "category": "gateway_routing",\n  "priority": "high",\n  "summary": "Upstream timeout detected; verify primary probes and backup weights"\n}\n```',
        ttft: '0.27s',
        speed: '158 tok/s',
        cost: '$0.0002',
        delayMs: 165,
        cps: 168,
      },
    ],
  },
]
