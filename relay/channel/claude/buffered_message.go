package claude

import (
	"errors"
	"io"
	"maps"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
)

type bufferedClaudeBlock struct {
	fields                               map[string]common.RawMessage
	text, thinking, signature, arguments strings.Builder
	citations                            []common.RawMessage
}

func (b *bufferedClaudeBlock) appendDelta(raw common.RawMessage) error {
	var delta struct {
		Type        string            `json:"type"`
		Text        string            `json:"text"`
		Thinking    string            `json:"thinking"`
		Signature   string            `json:"signature"`
		PartialJSON string            `json:"partial_json"`
		Citation    common.RawMessage `json:"citation"`
	}
	if err := common.Unmarshal(raw, &delta); err != nil {
		return err
	}
	switch delta.Type {
	case "text_delta":
		b.text.WriteString(delta.Text)
	case "thinking_delta":
		b.thinking.WriteString(delta.Thinking)
	case "signature_delta":
		b.signature.WriteString(delta.Signature)
	case "input_json_delta":
		b.arguments.WriteString(delta.PartialJSON)
	case "citations_delta":
		if len(delta.Citation) == 0 {
			return errors.New("missing Claude citation")
		}
		b.citations = append(b.citations, delta.Citation)
	default:
		return errors.New("unsupported Claude block delta")
	}
	return nil
}

func (b *bufferedClaudeBlock) finish() (common.RawMessage, error) {
	for key, fragment := range map[string]*strings.Builder{"text": &b.text, "thinking": &b.thinking, "signature": &b.signature} {
		if fragment.Len() == 0 {
			continue
		}
		var prefix string
		if initial := b.fields[key]; len(initial) > 0 {
			if err := common.Unmarshal(initial, &prefix); err != nil {
				return nil, err
			}
		}
		value, err := common.Marshal(prefix + fragment.String())
		if err != nil {
			return nil, err
		}
		b.fields[key] = value
	}
	if b.arguments.Len() > 0 {
		raw := common.RawMessage(b.arguments.String())
		var input map[string]common.RawMessage
		if common.Unmarshal(raw, &input) != nil || input == nil {
			return nil, errors.New("invalid Claude tool input")
		}
		b.fields["input"] = raw
	}
	if len(b.citations) > 0 {
		var initial []common.RawMessage
		if raw := b.fields["citations"]; len(raw) > 0 {
			if err := common.Unmarshal(raw, &initial); err != nil {
				return nil, err
			}
		}
		citations, err := common.Marshal(append(initial, b.citations...))
		if err != nil {
			return nil, err
		}
		b.fields["citations"] = citations
	}
	return common.Marshal(b.fields)
}

// A non-streaming Messages request can still receive SSE from a compatible
// provider. Rebuild the native envelope before handing it to the JSON path,
// so tool calls and cumulative usage are observed exactly once.
func readClaudeMessageStream(body io.Reader) ([]byte, error) {
	var message map[string]common.RawMessage
	var usage map[string]common.RawMessage
	var blocks []common.RawMessage
	var block *bufferedClaudeBlock
	var size int64
	limit := int64(common.MaxResponsesBodyMB) << 20
	scanner := helper.NewStreamScanner(body)
	for scanner.Scan() {
		size += int64(len(scanner.Bytes())) + 1
		if limit > 0 && size > limit {
			return nil, errors.New("buffered Claude response exceeds configured size")
		}
		line, ok := strings.CutPrefix(scanner.Text(), "data:")
		if !ok || strings.TrimSpace(line) == "" {
			continue
		}
		var event struct {
			Type    string                       `json:"type"`
			Index   *int                         `json:"index"`
			Message map[string]common.RawMessage `json:"message"`
			Block   map[string]common.RawMessage `json:"content_block"`
			Delta   common.RawMessage            `json:"delta"`
			Usage   map[string]common.RawMessage `json:"usage"`
		}
		if err := common.UnmarshalJsonStr(line, &event); err != nil {
			return nil, err
		}
		switch event.Type {
		case "ping":
			continue
		case "error":
			var response dto.ClaudeResponse
			if common.UnmarshalJsonStr(line, &response) == nil && response.GetClaudeError() != nil && response.GetClaudeError().Type != "" {
				return []byte(line), nil
			}
			return nil, errors.New("Claude stream returned an error")
		case "message_start":
			if message != nil || event.Message == nil {
				return nil, errors.New("invalid Claude message start")
			}
			message = event.Message
			blocks = []common.RawMessage{}
			if raw := message["content"]; len(raw) > 0 {
				if err := common.Unmarshal(raw, &blocks); err != nil {
					return nil, err
				}
			}
			if raw := message["usage"]; len(raw) > 0 {
				if err := common.Unmarshal(raw, &usage); err != nil {
					return nil, err
				}
			}
		case "content_block_start":
			if message == nil || block != nil || event.Index == nil || *event.Index != len(blocks) || event.Block == nil {
				return nil, errors.New("invalid Claude block start")
			}
			block = &bufferedClaudeBlock{fields: event.Block}
		case "content_block_delta", "content_block_stop":
			if block == nil || event.Index == nil || *event.Index != len(blocks) {
				return nil, errors.New("invalid Claude block sequence")
			}
			if event.Type == "content_block_delta" {
				if err := block.appendDelta(event.Delta); err != nil {
					return nil, err
				}
				continue
			}
			raw, err := block.finish()
			if err != nil {
				return nil, err
			}
			blocks = append(blocks, raw)
			block = nil
		case "message_delta":
			if message == nil || block != nil {
				return nil, errors.New("out of order Claude message delta")
			}
			if len(event.Delta) > 0 {
				var delta map[string]common.RawMessage
				if err := common.Unmarshal(event.Delta, &delta); err != nil {
					return nil, err
				}
				for _, key := range []string{"stop_reason", "stop_sequence", "stop_details", "container", "context_management"} {
					if value, ok := delta[key]; ok {
						message[key] = value
					}
				}
			}
			if len(event.Usage) > 0 {
				if usage == nil {
					usage = make(map[string]common.RawMessage)
				}
				maps.Copy(usage, event.Usage)
			}
		case "message_stop":
			if message == nil || block != nil {
				return nil, errors.New("incomplete Claude message")
			}
			content, err := common.Marshal(blocks)
			if err != nil {
				return nil, err
			}
			message["content"] = content
			if usage != nil {
				raw, err := common.Marshal(usage)
				if err != nil {
					return nil, err
				}
				message["usage"] = raw
			}
			return common.Marshal(message)
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	return nil, io.ErrUnexpectedEOF
}
