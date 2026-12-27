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
import {
  AppWindow,
  Blocks,
  Code2,
  FlaskConical,
  Globe,
  Sparkles,
  Terminal,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import { formatClientSurface } from '../lib/format'
import type { LogClientInfo } from '../types'

const CLIENT_LOBE_ICONS: Record<string, string> = {
  claude_code: 'ClaudeCode.Color',
  codex: 'Codex.Color',
  opencode: 'OpenCode',
  cursor: 'Cursor',
  roo_code: 'RooCode',
  kilo_code: 'KiloCode',
  cline: 'Cline',
  windsurf: 'Windsurf',
  gemini_cli: 'GeminiCLI.Color',
  antigravity: 'Antigravity.Color',
  github_copilot: 'GithubCopilot',
  trae: 'Trae.Color',
  kiro: 'Kiro',
  qoder: 'Qoder.Color',
  openclaw: 'OpenClaw.Color',
  amp: 'Amp.Color',
  goose: 'Goose',
  codebuddy: 'CodeBuddy.Color',
  cherry_studio: 'CherryStudio.Color',
  lobechat: 'LobeHub.Color',
  open_webui: 'OpenWebUI',
  dify: 'Dify.Color',
  n8n: 'N8n.Color',
  fastgpt: 'FastGPT.Color',
  sillytavern: 'SillyTavern.Color',
  vercel_ai_sdk: 'Vercel',
  langchain: 'LangChain.Color',
  llamaindex: 'LlamaIndex.Color',
  anthropic_sdk: 'Anthropic',
  openai_sdk: 'OpenAI',
  google_genai_sdk: 'Gemini.Color',
}

function getSurfacePillClass(surface?: string): string {
  switch (surface) {
    case 'desktop':
      return 'border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300'
    case 'ide':
      return 'border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300'
    case 'sdk':
      return 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300'
    case 'mcp':
      return 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    default:
      return 'border-border/70 bg-muted text-muted-foreground'
  }
}

function ClientFallbackIcon(props: { clientInfo: LogClientInfo }) {
  const iconClass = 'text-muted-foreground size-3.5'
  switch (props.clientInfo.key) {
    case 'playground':
    case 'raycast':
      return <Sparkles className={iconClass} />
    case 'channel_test':
      return <FlaskConical className={iconClass} />
    case 'continue':
    case 'zed':
    case 'augment':
      return <Code2 className={iconClass} />
    case 'aider':
    case 'droid':
    case 'crush':
    case 'curl':
    case 'httpie':
      return <Terminal className={iconClass} />
  }
  switch (props.clientInfo.category) {
    case 'harness':
    case 'tool':
      return <Terminal className={iconClass} />
    case 'sdk':
      return <Blocks className={iconClass} />
    case 'browser':
      return <Globe className={iconClass} />
    default:
      return <AppWindow className={iconClass} />
  }
}

interface ClientBadgeProps {
  clientInfo?: LogClientInfo | null
  showVersion?: boolean
  disableTooltip?: boolean
  className?: string
}

export function ClientBadge(props: ClientBadgeProps) {
  const { t } = useTranslation()
  const clientInfo = props.clientInfo
  const displayName =
    clientInfo?.name?.trim() || clientInfo?.user_agent?.trim() || ''

  if (!clientInfo || !displayName) {
    return <span className='text-muted-foreground/50 text-xs'>—</span>
  }

  const lobeIconName = clientInfo.key
    ? CLIENT_LOBE_ICONS[clientInfo.key]
    : undefined
  const surfaceLabel = formatClientSurface(clientInfo, t)
  const version = clientInfo.version?.trim() || ''

  const badge = (
    <StatusBadge
      copyable={false}
      size='sm'
      showDot={false}
      className={cn(
        'border-border/60 bg-muted/30 text-foreground h-6 max-w-[216px] gap-1.5 overflow-hidden rounded-md border px-2 [font-family:var(--font-body)]',
        props.className
      )}
    >
      <span className='flex min-w-0 items-center gap-1.5'>
        <span
          className='flex size-4 shrink-0 items-center justify-center'
          aria-hidden='true'
        >
          {lobeIconName ? (
            getLobeIcon(lobeIconName, 16)
          ) : (
            <ClientFallbackIcon clientInfo={clientInfo} />
          )}
        </span>
        <span className='truncate font-medium'>{displayName}</span>
        {surfaceLabel && (
          <span
            className={cn(
              'inline-flex h-4 shrink-0 items-center rounded border px-1 text-[10px] leading-none font-medium',
              getSurfacePillClass(clientInfo.surface)
            )}
          >
            {surfaceLabel}
          </span>
        )}
        {props.showVersion && version && (
          <span className='text-muted-foreground shrink-0 font-mono text-[11px] font-normal'>
            v{version}
          </span>
        )}
      </span>
    </StatusBadge>
  )

  const hasTooltipMeta =
    !!surfaceLabel ||
    !!version ||
    !!clientInfo.user_agent ||
    !!clientInfo.originator ||
    !!clientInfo.referer

  if (props.disableTooltip || !hasTooltipMeta) {
    return badge
  }

  return (
    <TooltipProvider delay={250}>
      <Tooltip>
        <TooltipTrigger render={<div className='inline-flex max-w-full' />}>
          {badge}
        </TooltipTrigger>
        <TooltipContent side='top' className='max-w-xs space-y-1 text-xs'>
          <p className='font-medium'>
            {displayName}
            {surfaceLabel ? ` · ${surfaceLabel}` : ''}
            {version ? ` v${version}` : ''}
          </p>
          {clientInfo.originator && (
            <p className='text-muted-foreground font-mono break-all'>
              Originator: {clientInfo.originator}
            </p>
          )}
          {clientInfo.referer && (
            <p className='text-muted-foreground font-mono break-all'>
              Referer: {clientInfo.referer}
            </p>
          )}
          {clientInfo.user_agent && (
            <p className='text-muted-foreground font-mono break-all'>
              {t('User Agent')}: {clientInfo.user_agent}
            </p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
