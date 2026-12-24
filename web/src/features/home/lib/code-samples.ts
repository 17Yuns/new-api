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
export type CodeLanguage = 'python' | 'node' | 'curl'
export type CodeTokenKind = 'plain' | 'kw' | 'str' | 'fn' | 'cm' | 'num' | 'hi'

export interface CodeToken {
  id: string
  kind: CodeTokenKind
  text: string
}

export interface CodeLine {
  id: string
  tokens: CodeToken[]
}

export interface BuiltCodeSample {
  endpoint: string
  status: string
  raw: string
  lines: CodeLine[]
}

interface RawCodeToken {
  kind: CodeTokenKind
  text: string
}

type ModelProtocol = 'anthropic' | 'responses' | 'gemini' | 'chat'

function getModelProtocol(model: string): ModelProtocol {
  if (model.startsWith('claude-')) return 'anthropic'
  if (model.startsWith('gpt-')) return 'responses'
  if (model.startsWith('gemini-')) return 'gemini'
  return 'chat'
}

const tok = (kind: CodeTokenKind, text: string): RawCodeToken => ({
  kind,
  text,
})
const plain = (text: string): RawCodeToken => ({ kind: 'plain', text })

function finalizeSample(
  endpoint: string,
  status: string,
  rawLines: RawCodeToken[][]
): BuiltCodeSample {
  const lines: CodeLine[] = rawLines.map((line, lineIdx) => ({
    id: `l-${lineIdx}`,
    tokens: line.map((item, tokIdx) => ({
      id: `l-${lineIdx}-t-${tokIdx}`,
      kind: item.kind,
      text: item.text,
    })),
  }))
  const raw = rawLines
    .map((line) => line.map((item) => item.text).join(''))
    .join('\n')
  return { endpoint, status, lines, raw }
}

export interface BuildCodeSampleOptions {
  lang: CodeLanguage
  model: string
  apiOrigin: string
  promptText: string
  comments: {
    anthropic: string
    responses: string
    gemini: string
    chat: string
  }
}

export function buildCodeSample(
  options: BuildCodeSampleOptions
): BuiltCodeSample {
  const { lang, model, apiOrigin, promptText, comments } = options
  const origin = apiOrigin.replace(/\/+$/, '')
  const proto = getModelProtocol(model)

  if (proto === 'anthropic') {
    const endpoint = 'POST /v1/messages'
    const status = 'Anthropic Messages Native'
    if (lang === 'python') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'from'),
          plain(' anthropic '),
          tok('kw', 'import'),
          plain(' '),
          tok('fn', 'Anthropic'),
        ],
        [],
        [plain('client = '), tok('fn', 'Anthropic'), plain('(')],
        [plain('    base_url='), tok('str', `"${origin}"`), plain(',')],
        [plain('    api_key='), tok('str', '"sk-your-api-key"'), plain(',')],
        [plain(')')],
        [],
        [tok('cm', `# ${comments.anthropic}`)],
        [plain('message = client.messages.'), tok('fn', 'create'), plain('(')],
        [plain('    model='), tok('hi', `"${model}"`), plain(',')],
        [plain('    max_tokens='), tok('num', '1024'), plain(',')],
        [
          plain('    messages=[{'),
          tok('str', '"role"'),
          plain(': '),
          tok('str', '"user"'),
          plain(', '),
          tok('str', '"content"'),
          plain(': '),
          tok('str', `"${promptText}"`),
          plain('}],'),
        ],
        [plain(')')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    if (lang === 'node') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'import'),
          plain(' Anthropic '),
          tok('kw', 'from'),
          plain(' '),
          tok('str', '"@anthropic-ai/sdk"'),
          plain(';'),
        ],
        [],
        [
          tok('kw', 'const'),
          plain(' client = '),
          tok('kw', 'new'),
          plain(' '),
          tok('fn', 'Anthropic'),
          plain('({'),
        ],
        [plain('  baseURL: '), tok('str', `"${origin}"`), plain(',')],
        [plain('  apiKey: process.env.API_KEY,')],
        [plain('});')],
        [],
        [tok('cm', `// ${comments.anthropic}`)],
        [
          tok('kw', 'const'),
          plain(' message = '),
          tok('kw', 'await'),
          plain(' client.messages.'),
          tok('fn', 'create'),
          plain('({'),
        ],
        [plain('  model: '), tok('hi', `"${model}"`), plain(',')],
        [plain('  max_tokens: '), tok('num', '1024'), plain(',')],
        [
          plain('  messages: [{ role: '),
          tok('str', '"user"'),
          plain(', content: '),
          tok('str', `"${promptText}"`),
          plain(' }],'),
        ],
        [plain('});')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    const lines: RawCodeToken[][] = [
      [tok('fn', 'curl'), plain(` ${origin}/v1/messages \\`)],
      [
        plain('  -H '),
        tok('str', '"x-api-key: sk-your-api-key"'),
        plain(' \\'),
      ],
      [
        plain('  -H '),
        tok('str', '"anthropic-version: 2023-06-01"'),
        plain(' \\'),
      ],
      [
        plain('  -H '),
        tok('str', '"content-type: application/json"'),
        plain(' \\'),
      ],
      [plain('  -d '), tok('str', "'{")],
      [tok('str', '    "model": '), tok('hi', `"${model}"`), tok('str', ',')],
      [tok('str', '    "max_tokens": 1024,')],
      [tok('str', '    "messages": [')],
      [tok('str', `      {"role": "user", "content": "${promptText}"}`)],
      [tok('str', '    ]')],
      [tok('str', "  }'")],
    ]
    return finalizeSample(endpoint, status, lines)
  }

  if (proto === 'responses') {
    const endpoint = 'POST /v1/responses'
    const status = 'OpenAI Responses Native'
    if (lang === 'python') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'from'),
          plain(' openai '),
          tok('kw', 'import'),
          plain(' '),
          tok('fn', 'OpenAI'),
        ],
        [],
        [plain('client = '), tok('fn', 'OpenAI'), plain('(')],
        [plain('    base_url='), tok('str', `"${origin}/v1"`), plain(',')],
        [plain('    api_key='), tok('str', '"sk-your-api-key"'), plain(',')],
        [plain(')')],
        [],
        [tok('cm', `# ${comments.responses}`)],
        [
          plain('response = client.responses.'),
          tok('fn', 'create'),
          plain('('),
        ],
        [plain('    model='), tok('hi', `"${model}"`), plain(',')],
        [plain('    input='), tok('str', `"${promptText}"`), plain(',')],
        [plain(')')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    if (lang === 'node') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'import'),
          plain(' OpenAI '),
          tok('kw', 'from'),
          plain(' '),
          tok('str', '"openai"'),
          plain(';'),
        ],
        [],
        [
          tok('kw', 'const'),
          plain(' client = '),
          tok('kw', 'new'),
          plain(' '),
          tok('fn', 'OpenAI'),
          plain('({'),
        ],
        [plain('  baseURL: '), tok('str', `"${origin}/v1"`), plain(',')],
        [plain('  apiKey: process.env.API_KEY,')],
        [plain('});')],
        [],
        [tok('cm', `// ${comments.responses}`)],
        [
          tok('kw', 'const'),
          plain(' response = '),
          tok('kw', 'await'),
          plain(' client.responses.'),
          tok('fn', 'create'),
          plain('({'),
        ],
        [plain('  model: '), tok('hi', `"${model}"`), plain(',')],
        [plain('  input: '), tok('str', `"${promptText}"`), plain(',')],
        [plain('});')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    const lines: RawCodeToken[][] = [
      [tok('fn', 'curl'), plain(` ${origin}/v1/responses \\`)],
      [
        plain('  -H '),
        tok('str', '"Authorization: Bearer sk-your-api-key"'),
        plain(' \\'),
      ],
      [
        plain('  -H '),
        tok('str', '"Content-Type: application/json"'),
        plain(' \\'),
      ],
      [plain('  -d '), tok('str', "'{")],
      [tok('str', '    "model": '), tok('hi', `"${model}"`), tok('str', ',')],
      [tok('str', `    "input": "${promptText}"`)],
      [tok('str', "  }'")],
    ]
    return finalizeSample(endpoint, status, lines)
  }

  if (proto === 'gemini') {
    const endpoint = `POST /v1beta/models/${model}:generateContent`
    const status = 'Google Gemini Native'
    if (lang === 'python') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'from'),
          plain(' google '),
          tok('kw', 'import'),
          plain(' genai'),
        ],
        [],
        [plain('client = genai.'), tok('fn', 'Client'), plain('(')],
        [plain('    api_key='), tok('str', '"sk-your-api-key"'), plain(',')],
        [
          plain('    http_options={'),
          tok('str', '"base_url"'),
          plain(': '),
          tok('str', `"${origin}"`),
          plain('},'),
        ],
        [plain(')')],
        [],
        [tok('cm', `# ${comments.gemini}`)],
        [
          plain('response = client.models.'),
          tok('fn', 'generate_content'),
          plain('('),
        ],
        [plain('    model='), tok('hi', `"${model}"`), plain(',')],
        [plain('    contents='), tok('str', `"${promptText}"`), plain(',')],
        [plain(')')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    if (lang === 'node') {
      const lines: RawCodeToken[][] = [
        [
          tok('kw', 'import'),
          plain(' { GoogleGenAI } '),
          tok('kw', 'from'),
          plain(' '),
          tok('str', '"@google/genai"'),
          plain(';'),
        ],
        [],
        [
          tok('kw', 'const'),
          plain(' ai = '),
          tok('kw', 'new'),
          plain(' '),
          tok('fn', 'GoogleGenAI'),
          plain('({'),
        ],
        [plain('  apiKey: process.env.API_KEY,')],
        [
          plain('  httpOptions: { baseUrl: '),
          tok('str', `"${origin}"`),
          plain(' },'),
        ],
        [plain('});')],
        [],
        [tok('cm', `// ${comments.gemini}`)],
        [
          tok('kw', 'const'),
          plain(' response = '),
          tok('kw', 'await'),
          plain(' ai.models.'),
          tok('fn', 'generateContent'),
          plain('({'),
        ],
        [plain('  model: '), tok('hi', `"${model}"`), plain(',')],
        [plain('  contents: '), tok('str', `"${promptText}"`), plain(',')],
        [plain('});')],
      ]
      return finalizeSample(endpoint, status, lines)
    }
    const lines: RawCodeToken[][] = [
      [
        tok('fn', 'curl'),
        plain(' '),
        tok('str', `"${origin}/v1beta/models/`),
        tok('hi', model),
        tok('str', ':generateContent"'),
        plain(' \\'),
      ],
      [
        plain('  -H '),
        tok('str', '"x-goog-api-key: sk-your-api-key"'),
        plain(' \\'),
      ],
      [
        plain('  -H '),
        tok('str', '"Content-Type: application/json"'),
        plain(' \\'),
      ],
      [plain('  -d '), tok('str', "'{")],
      [tok('str', '    "contents": [')],
      [tok('str', `      {"parts": [{"text": "${promptText}"}]}`)],
      [tok('str', '    ]')],
      [tok('str', "  }'")],
    ]
    return finalizeSample(endpoint, status, lines)
  }

  const endpoint = 'POST /v1/chat/completions'
  const status = 'OpenAI Compatible'
  if (lang === 'python') {
    const lines: RawCodeToken[][] = [
      [
        tok('kw', 'from'),
        plain(' openai '),
        tok('kw', 'import'),
        plain(' '),
        tok('fn', 'OpenAI'),
      ],
      [],
      [plain('client = '), tok('fn', 'OpenAI'), plain('(')],
      [plain('    base_url='), tok('str', `"${origin}/v1"`), plain(',')],
      [plain('    api_key='), tok('str', '"sk-your-api-key"'), plain(',')],
      [plain(')')],
      [],
      [tok('cm', `# ${comments.chat}`)],
      [
        plain('response = client.chat.completions.'),
        tok('fn', 'create'),
        plain('('),
      ],
      [plain('    model='), tok('hi', `"${model}"`), plain(',')],
      [
        plain('    messages=[{'),
        tok('str', '"role"'),
        plain(': '),
        tok('str', '"user"'),
        plain(', '),
        tok('str', '"content"'),
        plain(': '),
        tok('str', `"${promptText}"`),
        plain('}],'),
      ],
      [plain('    stream='), tok('num', 'True'), plain(',')],
      [plain(')')],
    ]
    return finalizeSample(endpoint, status, lines)
  }
  if (lang === 'node') {
    const lines: RawCodeToken[][] = [
      [
        tok('kw', 'import'),
        plain(' OpenAI '),
        tok('kw', 'from'),
        plain(' '),
        tok('str', '"openai"'),
        plain(';'),
      ],
      [],
      [
        tok('kw', 'const'),
        plain(' client = '),
        tok('kw', 'new'),
        plain(' '),
        tok('fn', 'OpenAI'),
        plain('({'),
      ],
      [plain('  baseURL: '), tok('str', `"${origin}/v1"`), plain(',')],
      [plain('  apiKey: process.env.API_KEY,')],
      [plain('});')],
      [],
      [tok('cm', `// ${comments.chat}`)],
      [
        tok('kw', 'const'),
        plain(' completion = '),
        tok('kw', 'await'),
        plain(' client.chat.completions.'),
        tok('fn', 'create'),
        plain('({'),
      ],
      [plain('  model: '), tok('hi', `"${model}"`), plain(',')],
      [
        plain('  messages: [{ role: '),
        tok('str', '"user"'),
        plain(', content: '),
        tok('str', `"${promptText}"`),
        plain(' }],'),
      ],
      [plain('});')],
    ]
    return finalizeSample(endpoint, status, lines)
  }
  const lines: RawCodeToken[][] = [
    [tok('fn', 'curl'), plain(` ${origin}/v1/chat/completions \\`)],
    [
      plain('  -H '),
      tok('str', '"Authorization: Bearer sk-your-api-key"'),
      plain(' \\'),
    ],
    [
      plain('  -H '),
      tok('str', '"Content-Type: application/json"'),
      plain(' \\'),
    ],
    [plain('  -d '), tok('str', "'{")],
    [tok('str', '    "model": '), tok('hi', `"${model}"`), tok('str', ',')],
    [tok('str', '    "messages": [')],
    [tok('str', `      {"role": "user", "content": "${promptText}"}`)],
    [tok('str', '    ]')],
    [tok('str', "  }'")],
  ]
  return finalizeSample(endpoint, status, lines)
}
