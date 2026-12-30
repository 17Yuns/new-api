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
import { ChevronRight, KeyRound, ScrollText, Sigma, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BundledLanguage } from 'shiki/bundle/web'

import {
  CodeBlock,
  CodeBlockCopyButton,
} from '@/components/ai-elements/code-block'
import {
  StaticDataTable,
  staticDataTableClassNames as tableStyles,
} from '@/components/data-table'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useStatus } from '@/hooks/use-status'

import {
  buildSupportedParameters,
  type SupportedParameter,
} from '../lib/mock-stats'
import { replaceModelInPath } from '../lib/model-helpers'
import type { PricingModel } from '../types'

// ---------------------------------------------------------------------------
// Code-sample registry
// ---------------------------------------------------------------------------
//
// Each sample is keyed by language and endpoint type. The endpoint type comes
// from the model's `supported_endpoint_types`; we render samples only for the
// types the model actually supports. This keeps copy-pasted code accurate and
// provider-shaped (OpenAI vs Anthropic vs Gemini, etc.).

type Lang = 'curl' | 'python' | 'typescript' | 'javascript'

const LANG_LABELS: Record<Lang, string> = {
  curl: 'cURL',
  python: 'Python',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
}

const LANG_HIGHLIGHT: Record<Lang, BundledLanguage> = {
  curl: 'bash',
  python: 'python',
  typescript: 'typescript',
  javascript: 'javascript',
}

type SampleContext = {
  baseUrl: string
  apiKeyEnv: string
  modelName: string
  endpointType: string
  endpointPath: string
  method: string
  custom: boolean
}

function shellQuote(value: string) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function shellJsonBody(body: string) {
  return `  -d ${shellQuote(body.replaceAll('\n', '\n      '))}`
}

function buildChatSample(lang: Lang, ctx: SampleContext): string {
  const url = `${ctx.baseUrl}${ctx.endpointPath}`
  const isResponses = ctx.endpointType === 'openai-response'
  const isReasoning = /^o[1-4]|reasoning|thinking|deepseek-r/i.test(
    ctx.modelName
  )
  const userMessage = 'Explain quantum entanglement in one paragraph.'

  const bodyJson = isResponses
    ? JSON.stringify({ model: ctx.modelName, input: userMessage }, null, 2)
    : JSON.stringify(
        {
          model: ctx.modelName,
          messages: [{ role: 'user', content: userMessage }],
          ...(isReasoning ? {} : { temperature: 0.7 }),
        },
        null,
        2
      )

  const fnCall = isResponses ? 'responses.create' : 'chat.completions.create'

  if (lang === 'curl') {
    return [
      `curl ${shellQuote(url)} \\`,
      `  -H "Authorization: Bearer $${ctx.apiKeyEnv}" \\`,
      `  -H "Content-Type: application/json" \\`,
      shellJsonBody(bodyJson),
    ].join('\n')
  }

  if (lang === 'python') {
    return [
      'import os',
      'from openai import OpenAI',
      '',
      'client = OpenAI(',
      `    base_url=${JSON.stringify(`${ctx.baseUrl}/v1`)},`,
      `    api_key=os.environ["${ctx.apiKeyEnv}"],`,
      ')',
      '',
      isResponses
        ? `response = client.${fnCall}(\n    model=${JSON.stringify(ctx.modelName)},\n    input="${userMessage}",\n)\n\nprint(response.output_text)`
        : `completion = client.${fnCall}(\n    model=${JSON.stringify(ctx.modelName)},\n    messages=[\n        {"role": "user", "content": "${userMessage}"}\n    ],\n)\n\nprint(completion.choices[0].message.content)`,
    ].join('\n')
  }

  if (lang === 'typescript') {
    return [
      `import OpenAI from 'openai'`,
      '',
      `const client = new OpenAI({`,
      `  baseURL: ${JSON.stringify(`${ctx.baseUrl}/v1`)},`,
      `  apiKey: process.env.${ctx.apiKeyEnv},`,
      `})`,
      '',
      isResponses
        ? `const response = await client.${fnCall}({\n  model: ${JSON.stringify(ctx.modelName)},\n  input: '${userMessage}',\n})\n\nconsole.log(response.output_text)`
        : `const completion = await client.${fnCall}({\n  model: ${JSON.stringify(ctx.modelName)},\n  messages: [{ role: 'user', content: '${userMessage}' }],\n})\n\nconsole.log(completion.choices[0].message.content)`,
    ].join('\n')
  }

  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: 'POST',`,
    `  headers: {`,
    `    Authorization: \`Bearer \${process.env.${ctx.apiKeyEnv}}\`,`,
    `    'Content-Type': 'application/json',`,
    `  },`,
    `  body: JSON.stringify(${bodyJson.replaceAll('\n', '\n  ')}),`,
    `})`,
    '',
    `const data = await response.json()`,
    `console.log(data)`,
  ].join('\n')
}

function buildAnthropicSample(lang: Lang, ctx: SampleContext): string {
  const url = `${ctx.baseUrl}${ctx.endpointPath}`
  const userMessage = 'Explain quantum entanglement in one paragraph.'

  if (lang === 'curl') {
    const body = JSON.stringify(
      {
        model: ctx.modelName,
        max_tokens: 1024,
        messages: [{ role: 'user', content: userMessage }],
      },
      null,
      2
    )
    return [
      `curl ${shellQuote(url)} \\`,
      `  -H "x-api-key: $${ctx.apiKeyEnv}" \\`,
      `  -H "anthropic-version: 2023-06-01" \\`,
      `  -H "Content-Type: application/json" \\`,
      shellJsonBody(body),
    ].join('\n')
  }
  if (lang === 'python') {
    return [
      'import os',
      'import anthropic',
      '',
      'client = anthropic.Anthropic(',
      `    base_url=${JSON.stringify(ctx.baseUrl)},`,
      `    api_key=os.environ["${ctx.apiKeyEnv}"],`,
      ')',
      '',
      `message = client.messages.create(`,
      `    model=${JSON.stringify(ctx.modelName)},`,
      `    max_tokens=1024,`,
      `    messages=[{"role": "user", "content": "${userMessage}"}],`,
      ')',
      '',
      'print(message.content[0].text)',
    ].join('\n')
  }
  if (lang === 'typescript') {
    return [
      `import Anthropic from '@anthropic-ai/sdk'`,
      '',
      `const client = new Anthropic({`,
      `  baseURL: ${JSON.stringify(ctx.baseUrl)},`,
      `  apiKey: process.env.${ctx.apiKeyEnv},`,
      `})`,
      '',
      `const message = await client.messages.create({`,
      `  model: ${JSON.stringify(ctx.modelName)},`,
      `  max_tokens: 1024,`,
      `  messages: [{ role: 'user', content: '${userMessage}' }],`,
      `})`,
      '',
      `console.log(message.content[0].text)`,
    ].join('\n')
  }
  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: 'POST',`,
    `  headers: {`,
    `    'x-api-key': process.env.${ctx.apiKeyEnv},`,
    `    'anthropic-version': '2023-06-01',`,
    `    'Content-Type': 'application/json',`,
    `  },`,
    `  body: JSON.stringify({`,
    `    model: ${JSON.stringify(ctx.modelName)},`,
    `    max_tokens: 1024,`,
    `    messages: [{ role: 'user', content: '${userMessage}' }],`,
    `  }),`,
    `})`,
    '',
    `const data = await response.json()`,
    `console.log(data.content[0].text)`,
  ].join('\n')
}

// Direct HTTP keeps the configured path and method when an SDK would
// use its own endpoint. All clients share the same request body.
function buildHttpSample(lang: Lang, ctx: SampleContext): string {
  const url = ctx.baseUrl + ctx.endpointPath
  const text = 'Explain quantum entanglement in one paragraph.'
  const model = ctx.modelName
  const method = ctx.method
  let payload: Record<string, unknown>
  switch (ctx.endpointType) {
    case 'gemini':
      payload = { contents: [{ role: 'user', parts: [{ text }] }] }
      break
    case 'jina-rerank':
      payload = {
        model,
        query: 'Where is the Eiffel Tower?',
        documents: [
          'Paris is home to the Eiffel Tower.',
          'The Colosseum is in Rome.',
        ],
        top_n: 1,
      }
      break
    case 'openai-video':
      payload = { model, prompt: 'A koi swims across a sunlit pond.' }
      break
    case 'image-generation':
      payload = { model, prompt: 'A serene koi pond at sunset.' }
      break
    case 'embeddings':
    case 'openai-response':
      payload = { model, input: text }
      break
    case 'openai-response-compact':
      payload = { model, input: [{ role: 'user', content: text }] }
      break
    case 'deepseek-tools-search':
    case 'openai-alpha-search':
      payload = { model, query: text }
      break
    case 'deepseek-tools-fetch':
      payload = { model, url: 'https://example.com/' }
      break
    case 'anthropic':
      payload = {
        model,
        max_tokens: 1024,
        messages: [{ role: 'user', content: text }],
      }
      break
    case 'openai':
      payload = { model, messages: [{ role: 'user', content: text }] }
      break
    default:
      payload = { model }
  }
  const withBody = method !== 'GET' && method !== 'HEAD'
  const body = JSON.stringify(payload, null, 2)
  const key = ctx.apiKeyEnv
  const gemini = ctx.endpointType === 'gemini'
  const anthropic = ctx.endpointType === 'anthropic'
  let authHeader = 'Authorization'
  if (gemini) authHeader = 'x-goog-api-key'
  if (anthropic) authHeader = 'x-api-key'
  const prefix = gemini || anthropic ? '' : 'Bearer '
  if (lang === 'curl') {
    const lines = [
      `curl -X ${method} ${shellQuote(url)}`,
      `  -H "${authHeader}: ${prefix}$${key}"`,
      ...(anthropic ? ['  -H "anthropic-version: 2023-06-01"'] : []),
    ]
    if (withBody) {
      lines.push('  -H "Content-Type: application/json"', shellJsonBody(body))
    }
    return lines.join(' \\\n')
  }
  if (lang === 'python') {
    return [
      'import os',
      'import requests',
      '',
      'response = requests.request(',
      `    "${method}",`,
      `    ${JSON.stringify(url)},`,
      '    headers={',
      `        "${authHeader}": "${prefix}" + os.environ["${key}"],`,
      ...(anthropic ? ['        "anthropic-version": "2023-06-01",'] : []),
      '    },',
      ...(withBody
        ? [
            `    json=${JSON.stringify(payload, null, 4).replaceAll('\n', '\n    ')},`,
          ]
        : []),
      ')',
      'response.raise_for_status()',
      'print(response.text)',
    ].join('\n')
  }
  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: '${method}',`,
    '  headers: {',
    `    '${authHeader}': '${prefix}' + process.env.${key},`,
    ...(anthropic ? ["    'anthropic-version': '2023-06-01',"] : []),
    ...(withBody ? ["    'Content-Type': 'application/json',"] : []),
    '  },',
    ...(withBody
      ? [`  body: JSON.stringify(${body.replaceAll('\n', '\n  ')}),`]
      : []),
    '})',
    '',
    'console.log(await response.text())',
  ].join('\n')
}

function buildEmbeddingSample(lang: Lang, ctx: SampleContext): string {
  const url = `${ctx.baseUrl}${ctx.endpointPath}`
  const text = 'The food was delicious and the waiter…'

  if (lang === 'curl') {
    const body = JSON.stringify({ model: ctx.modelName, input: text }, null, 2)
    return [
      `curl ${shellQuote(url)} \\`,
      `  -H "Authorization: Bearer $${ctx.apiKeyEnv}" \\`,
      `  -H "Content-Type: application/json" \\`,
      shellJsonBody(body),
    ].join('\n')
  }
  if (lang === 'python') {
    return [
      'import os',
      'from openai import OpenAI',
      '',
      `client = OpenAI(base_url=${JSON.stringify(`${ctx.baseUrl}/v1`)}, api_key=os.environ["${ctx.apiKeyEnv}"])`,
      '',
      'response = client.embeddings.create(',
      `    model=${JSON.stringify(ctx.modelName)},`,
      `    input="${text}",`,
      ')',
      '',
      'print(response.data[0].embedding[:8])',
    ].join('\n')
  }
  if (lang === 'typescript') {
    return [
      `import OpenAI from 'openai'`,
      '',
      `const client = new OpenAI({`,
      `  baseURL: ${JSON.stringify(`${ctx.baseUrl}/v1`)},`,
      `  apiKey: process.env.${ctx.apiKeyEnv},`,
      `})`,
      '',
      `const response = await client.embeddings.create({`,
      `  model: ${JSON.stringify(ctx.modelName)},`,
      `  input: '${text}',`,
      `})`,
      '',
      `console.log(response.data[0].embedding.slice(0, 8))`,
    ].join('\n')
  }
  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: 'POST',`,
    `  headers: {`,
    `    Authorization: \`Bearer \${process.env.${ctx.apiKeyEnv}}\`,`,
    `    'Content-Type': 'application/json',`,
    `  },`,
    `  body: JSON.stringify({`,
    `    model: ${JSON.stringify(ctx.modelName)},`,
    `    input: '${text}',`,
    `  }),`,
    `})`,
    '',
    `const data = await response.json()`,
    `console.log(data.data[0].embedding.slice(0, 8))`,
  ].join('\n')
}

function buildImageSample(lang: Lang, ctx: SampleContext): string {
  const url = `${ctx.baseUrl}${ctx.endpointPath}`
  const prompt = 'A serene koi pond at sunset, ukiyo-e style.'

  if (lang === 'curl') {
    const body = JSON.stringify(
      { model: ctx.modelName, prompt, size: '1024x1024', n: 1 },
      null,
      2
    )
    return [
      `curl ${shellQuote(url)} \\`,
      `  -H "Authorization: Bearer $${ctx.apiKeyEnv}" \\`,
      `  -H "Content-Type: application/json" \\`,
      shellJsonBody(body),
    ].join('\n')
  }
  if (lang === 'python') {
    return [
      'import os',
      'from openai import OpenAI',
      '',
      `client = OpenAI(base_url=${JSON.stringify(`${ctx.baseUrl}/v1`)}, api_key=os.environ["${ctx.apiKeyEnv}"])`,
      '',
      'response = client.images.generate(',
      `    model=${JSON.stringify(ctx.modelName)},`,
      `    prompt="${prompt}",`,
      `    size="1024x1024",`,
      `    n=1,`,
      ')',
      '',
      'print(response.data[0].url)',
    ].join('\n')
  }
  if (lang === 'typescript') {
    return [
      `import OpenAI from 'openai'`,
      '',
      `const client = new OpenAI({`,
      `  baseURL: ${JSON.stringify(`${ctx.baseUrl}/v1`)},`,
      `  apiKey: process.env.${ctx.apiKeyEnv},`,
      `})`,
      '',
      `const response = await client.images.generate({`,
      `  model: ${JSON.stringify(ctx.modelName)},`,
      `  prompt: '${prompt}',`,
      `  size: '1024x1024',`,
      `  n: 1,`,
      `})`,
      '',
      `console.log(response.data[0].url)`,
    ].join('\n')
  }
  return [
    `const response = await fetch(${JSON.stringify(url)}, {`,
    `  method: 'POST',`,
    `  headers: {`,
    `    Authorization: \`Bearer \${process.env.${ctx.apiKeyEnv}}\`,`,
    `    'Content-Type': 'application/json',`,
    `  },`,
    `  body: JSON.stringify({`,
    `    model: ${JSON.stringify(ctx.modelName)},`,
    `    prompt: '${prompt}',`,
    `    size: '1024x1024',`,
    `    n: 1,`,
    `  }),`,
    `})`,
    '',
    `const data = await response.json()`,
    `console.log(data.data[0].url)`,
  ].join('\n')
}

function buildSample(
  lang: Lang,
  endpointType: string,
  ctx: SampleContext
): string {
  if (ctx.custom || ctx.method !== 'POST') return buildHttpSample(lang, ctx)
  if (endpointType === 'anthropic') return buildAnthropicSample(lang, ctx)
  if (endpointType === 'embeddings') return buildEmbeddingSample(lang, ctx)
  if (endpointType === 'image-generation') return buildImageSample(lang, ctx)
  if (endpointType === 'openai' || endpointType === 'openai-response') {
    return buildChatSample(lang, ctx)
  }
  return buildHttpSample(lang, ctx)
}

// ---------------------------------------------------------------------------
// Code samples section
// ---------------------------------------------------------------------------

function CodeSamplesSection(props: {
  model: PricingModel
  endpointMap: Record<string, { path?: string; method?: string }>
  selectedEndpointType?: string
  onSelectEndpointType?: (endpointType: string) => void
}) {
  const { t } = useTranslation()
  const { status } = useStatus()

  const baseUrl = useMemo(() => {
    const candidate =
      (status as Record<string, unknown> | null)?.server_address ??
      (status as Record<string, unknown> | null)?.serverAddress ??
      (status?.data as Record<string, unknown> | undefined)?.server_address ??
      (status?.data as Record<string, unknown> | undefined)?.serverAddress
    if (candidate && typeof candidate === 'string') {
      return candidate.replace(/\/$/, '')
    }
    if (typeof window !== 'undefined') return window.location.origin
    return 'https://api.example.com'
  }, [status])

  const endpoints = useMemo(() => {
    const types = props.model.supported_endpoint_types || []
    return types
      .map((type) => {
        const info =
          props.model.endpoint_overrides?.[type] ??
          props.endpointMap[type] ??
          {}
        let path = info.path || ''
        if (path && path.includes('{model}')) {
          path = replaceModelInPath(path, props.model.model_name || '')
        }
        const method = info.method?.toUpperCase() || 'POST'
        return {
          type,
          path,
          method: /^(GET|HEAD|POST|PUT|PATCH|DELETE)$/.test(method)
            ? method
            : 'POST',
          custom: Boolean(props.model.endpoint_overrides?.[type]),
        }
      })
      .filter((e) => Boolean(e.path))
  }, [props.model, props.endpointMap])

  const [localEndpointType, setLocalEndpointType] = useState<string>(
    endpoints[0]?.type ?? ''
  )
  const [lang, setLang] = useState<Lang>('curl')

  const requestedEndpointType = props.selectedEndpointType ?? localEndpointType
  const activeEndpoint = useMemo(() => {
    return (
      endpoints.find((e) => e.type === requestedEndpointType) ?? endpoints[0]
    )
  }, [requestedEndpointType, endpoints])
  const endpointType = activeEndpoint?.type ?? ''
  const handleEndpointTypeChange = (nextType: string) => {
    setLocalEndpointType(nextType)
    props.onSelectEndpointType?.(nextType)
  }

  if (endpoints.length === 0 || !activeEndpoint) {
    return null
  }

  const code = buildSample(lang, activeEndpoint.type, {
    baseUrl,
    apiKeyEnv: 'NEW_API_KEY',
    modelName: props.model.model_name || '',
    endpointType: activeEndpoint.type,
    endpointPath: activeEndpoint.path,
    method: activeEndpoint.method,
    custom: activeEndpoint.custom,
  })

  return (
    <section>
      <SectionTitle icon={ScrollText}>{t('Code samples')}</SectionTitle>

      <div className='flex flex-wrap items-center gap-2'>
        {endpoints.length > 1 && (
          <Tabs value={endpointType} onValueChange={handleEndpointTypeChange}>
            <TabsList className='border-border/55 bg-muted/45 h-8 gap-0.5 rounded-lg border p-0.5'>
              {endpoints.map((ep) => (
                <TabsTrigger
                  key={ep.type}
                  value={ep.type}
                  className='data-active:ring-border/70 h-7 rounded-md px-2.5 text-xs data-active:shadow-2xs data-active:ring-1'
                >
                  {ep.type}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        <Tabs
          value={lang}
          onValueChange={(v) => setLang(v as Lang)}
          className='ml-auto'
        >
          <TabsList className='border-border/55 bg-muted/45 h-8 gap-0.5 rounded-lg border p-0.5'>
            {(Object.keys(LANG_LABELS) as Lang[]).map((l) => (
              <TabsTrigger
                key={l}
                value={l}
                className='data-active:ring-border/70 h-7 rounded-md px-2.5 text-xs data-active:shadow-2xs data-active:ring-1'
              >
                {LANG_LABELS[l]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <div className='mt-3'>
        <CodeBlock
          code={code}
          language={LANG_HIGHLIGHT[lang]}
          className='border-border/75 bg-muted/30 dark:bg-muted/20 my-0 rounded-2xl shadow-none'
        >
          <CodeBlockCopyButton />
        </CodeBlock>
      </div>

      <p className='text-muted-foreground mt-2 text-xs'>
        {t('Set {{variable}} to the API key from your token settings.', {
          variable: 'NEW_API_KEY',
        })}
      </p>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Supported parameters table
// ---------------------------------------------------------------------------

function SupportedParametersSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const params = useMemo(
    () => buildSupportedParameters(props.model),
    [props.model]
  )

  if (params.length === 0) return null

  return (
    <section>
      <SectionTitle icon={Sigma}>{t('Supported parameters')}</SectionTitle>
      <StaticDataTable
        className='border-border/75 bg-card overflow-hidden rounded-2xl border'
        headerRowClassName='bg-muted/35 hover:bg-muted/35 border-border/60'
        data={params}
        getRowKey={(param) => param.name}
        getRowClassName={() => 'hover:bg-muted/20'}
        columns={[
          {
            id: 'parameter',
            header: t('Parameter'),
            className: 'h-9 w-40',
            cellClassName: tableStyles.topCell,
            cell: (p) => (
              <div className='flex items-center gap-1.5'>
                <code className='font-mono! text-xs! font-medium!'>
                  {p.name}
                </code>
                {p.required && (
                  <Badge
                    variant='outline'
                    className='h-5 border-rose-500/40 px-1.5 text-[11px]! text-rose-600 dark:text-rose-400'
                  >
                    {t('required')}
                  </Badge>
                )}
              </div>
            ),
          },
          {
            id: 'type',
            header: t('Type'),
            className: 'h-9 w-24',
            cellClassName: tableStyles.topCell,
            cell: (p) => (
              <Badge
                variant='secondary'
                className='h-5.5 rounded-md px-2 font-mono! text-[11px]! font-normal!'
              >
                {p.type}
              </Badge>
            ),
          },
          {
            id: 'range',
            header: t('Default / range'),
            className: 'h-9 w-32',
            cellClassName: tableStyles.topCell,
            cell: (p) => <ParamRangeCell param={p} />,
          },
          {
            id: 'description',
            header: t('Description'),
            className: 'h-9',
            cellClassName: tableStyles.topMutedCell,
            cell: (p) => t(p.descriptionKey),
          },
        ]}
      />
    </section>
  )
}

function ParamRangeCell(props: { param: SupportedParameter }) {
  const { defaultValue, range, enumValues } = props.param
  if (defaultValue !== undefined) {
    return (
      <div className='flex flex-wrap items-center gap-1'>
        <span className='text-muted-foreground text-sm'>=</span>
        <code className='bg-muted rounded px-1.5 py-0.5 font-mono text-sm'>
          {String(defaultValue)}
        </code>
        {range && (
          <span className='text-muted-foreground text-sm'>{range}</span>
        )}
      </div>
    )
  }
  if (range) {
    return (
      <span className='text-muted-foreground font-mono text-sm'>{range}</span>
    )
  }
  if (enumValues && enumValues.length > 0) {
    return (
      <div className='flex flex-wrap gap-0.5'>
        {enumValues.map((v) => (
          <code
            key={v}
            className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-sm'
          >
            {v}
          </code>
        ))}
      </div>
    )
  }
  return <span className='text-muted-foreground/60 text-sm'>—</span>
}

// ---------------------------------------------------------------------------
// Authentication preview
// ---------------------------------------------------------------------------

function AuthSection() {
  const { t } = useTranslation()
  return (
    <section>
      <SectionTitle icon={KeyRound}>{t('Authentication')}</SectionTitle>
      <div className='bg-muted/30 ring-border/50 dark:bg-muted/20 flex items-start gap-2.5 rounded-2xl p-4 ring-1 ring-inset'>
        <ChevronRight className='text-muted-foreground mt-0.5 size-3.5 shrink-0' />
        <div className='space-y-1.5 text-xs leading-relaxed'>
          <p>
            {t('All requests must include')}{' '}
            <code className='bg-background/90 ring-border/50 rounded px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-inset'>
              Authorization: Bearer &lt;TOKEN&gt;
            </code>{' '}
            {t('header. Anthropic-formatted endpoints accept the')}{' '}
            <code className='bg-background/90 ring-border/50 rounded px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-inset'>
              x-api-key
            </code>{' '}
            {t('header instead.')}
          </p>
          <p className='text-muted-foreground'>
            {t(
              'Generate tokens from the Tokens page; you can scope them to specific models, groups, IPs, and rate-limits.'
            )}
          </p>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Composite API tab
// ---------------------------------------------------------------------------

export function ModelDetailsApi(props: {
  model: PricingModel
  endpointMap: Record<string, { path?: string; method?: string }>
  selectedEndpointType?: string
  onSelectEndpointType?: (endpointType: string) => void
}) {
  return (
    <div className='space-y-6'>
      <CodeSamplesSection
        model={props.model}
        endpointMap={props.endpointMap}
        selectedEndpointType={props.selectedEndpointType}
        onSelectEndpointType={props.onSelectEndpointType}
      />
      <AuthSection />
      <SupportedParametersSection model={props.model} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Local UI helpers
// ---------------------------------------------------------------------------

function SectionTitle(props: {
  children: React.ReactNode
  icon: React.ComponentType<{ className?: string }>
}) {
  const Icon = props.icon
  return (
    <h3 className='text-foreground mb-3 flex items-center gap-1.5 text-sm font-semibold'>
      <Icon className='text-muted-foreground/70 size-3.5' />
      {props.children}
    </h3>
  )
}

// Re-export so the parent can keep its own SectionTitle if it wants:
export { Zap as ApiTabIcon }
