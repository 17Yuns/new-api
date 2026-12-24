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
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { BrandMark } from '@/components/brand-mark'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { useSystemConfig } from '@/hooks/use-system-config'
import { useUserDisplay } from '@/hooks/use-user-display'
import { useAuthStore } from '@/stores/auth-store'

import { PlaygroundChat } from './components/chat/playground-chat'
import { PlaygroundEmptyState } from './components/chat/playground-empty-state'
import { PlaygroundInput } from './components/input/playground-input'
import {
  useChatHandler,
  usePlaygroundConversation,
  usePlaygroundOptions,
  usePlaygroundState,
} from './hooks'

function getGreetingKey(): string {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning, {{name}}'
  if (hour < 18) return 'Good afternoon, {{name}}'
  return 'Good evening, {{name}}'
}

export function Playground() {
  const { t } = useTranslation()
  const { logo } = useSystemConfig()
  const user = useAuthStore((state) => state.auth.user)
  const { displayName } = useUserDisplay(user)
  const [newChatConfirmOpen, setNewChatConfirmOpen] = useState(false)

  const {
    config,
    parameterEnabled,
    messages,
    isLoadingMessages,
    models,
    groups,
    updateMessages,
    setModels,
    setGroups,
    updateConfig,
    updateParameterEnabled,
    clearMessages,
  } = usePlaygroundState()

  const { sendChat, stopGeneration, isGenerating } = useChatHandler({
    config,
    parameterEnabled,
    onMessageUpdate: updateMessages,
  })

  const {
    editingMessageKey,
    handleSendMessage,
    handleRegenerateMessage,
    handleEditMessage,
    handleEditOpenChange,
    applyEdit,
    handleDeleteMessage,
  } = usePlaygroundConversation({
    messages,
    updateMessages,
    sendChat,
  })

  const handleClearMessages = () => {
    handleEditOpenChange(false)
    clearMessages()
  }

  const handleConfirmNewChat = () => {
    handleClearMessages()
    setNewChatConfirmOpen(false)
    toast.success(t('Conversation cleared'))
  }

  const { isLoadingModels } = usePlaygroundOptions({
    currentGroup: config.group,
    currentModel: config.model,
    setGroups,
    setModels,
    updateConfig,
  })

  const isEmptyState = !isLoadingMessages && messages.length === 0

  const inputElement = (
    <PlaygroundInput
      config={config}
      disabled={isGenerating}
      groups={groups}
      groupValue={config.group}
      isGenerating={isGenerating}
      isModelLoading={isLoadingModels}
      modelValue={config.model}
      models={models}
      onGroupChange={(value) => updateConfig('group', value)}
      onConfigChange={updateConfig}
      onClearMessages={handleClearMessages}
      onModelChange={(value) => updateConfig('model', value)}
      onParameterEnabledChange={updateParameterEnabled}
      onStop={stopGeneration}
      onSubmit={handleSendMessage}
      parameterEnabled={parameterEnabled}
      hasMessages={messages.length > 0}
      variant={isEmptyState ? 'centered' : 'docked'}
    />
  )

  if (isEmptyState) {
    return (
      <div className='bg-background flex size-full min-h-0 flex-col items-center justify-center overflow-auto px-4 pt-6 pb-16 sm:px-6'>
        <div className='flex w-full max-w-[720px] flex-col items-center'>
          <div className='mb-7 flex max-w-2xl items-center justify-center gap-3 text-center'>
            <BrandMark
              logo={logo}
              size={38}
              className='text-chart-1 size-9 shrink-0 object-contain sm:size-10'
              decorative
            />
            <h1 className='text-foreground font-serif text-[28px] leading-tight font-normal tracking-[-0.02em] sm:text-[38px]'>
              {t(getGreetingKey(), { name: displayName })}
            </h1>
          </div>

          <div className='w-full'>{inputElement}</div>

          <PlaygroundEmptyState onSelectPrompt={handleSendMessage} />
        </div>
      </div>
    )
  }

  return (
    <div className='bg-background relative flex size-full min-h-0 flex-col overflow-hidden'>
      {messages.length > 0 && (
        <div className='border-border/60 flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 sm:px-6'>
          <span className='text-muted-foreground truncate text-xs font-medium'>
            {config.model}
          </span>
          <Button
            variant='ghost'
            size='sm'
            disabled={isGenerating}
            onClick={() => setNewChatConfirmOpen(true)}
            className='text-muted-foreground hover:text-foreground h-7.5 gap-1.5 rounded-lg px-2.5 text-xs font-medium'
          >
            <PlusIcon className='size-3.5' aria-hidden='true' />
            <span>{t('New chat')}</span>
          </Button>
        </div>
      )}

      {/* Full-width scroll container: scrolling works even over side whitespace */}
      <div className='flex min-h-0 flex-1 flex-col overflow-hidden'>
        <PlaygroundChat
          messages={messages}
          isLoadingMessages={isLoadingMessages}
          onRegenerateMessage={handleRegenerateMessage}
          onEditMessage={handleEditMessage}
          onDeleteMessage={handleDeleteMessage}
          onSelectPrompt={handleSendMessage}
          isGenerating={isGenerating}
          editingKey={editingMessageKey}
          onCancelEdit={handleEditOpenChange}
          onSaveEdit={(newContent) => applyEdit(newContent, false)}
          onSaveEditAndSubmit={(newContent) => applyEdit(newContent, true)}
        />
      </div>

      {/* Bottom-docked Claude composer aligned to the conversation column */}
      <div className='mx-auto w-full max-w-[760px] px-4 pt-1 pb-4 sm:px-6'>
        {inputElement}
      </div>

      <ConfirmDialog
        destructive
        desc={t(
          'All playground messages saved in this browser will be removed. This cannot be undone.'
        )}
        confirmText={t('Clear')}
        handleConfirm={handleConfirmNewChat}
        open={newChatConfirmOpen}
        onOpenChange={setNewChatConfirmOpen}
        title={t('Clear chat history?')}
      />
    </div>
  )
}
