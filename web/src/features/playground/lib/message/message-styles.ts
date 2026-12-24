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
/**
 * Get message content styles based on role
 * Encapsulates styling logic for user and assistant messages
 */
export function getMessageContentStyles() {
  return [
    // Assistant content reads like a Claude editorial column; user bubble stays soft warm alabaster.
    'group-[.is-assistant]:w-full',
    'group-[.is-assistant]:max-w-[74ch]',
    'group-[.is-user]:w-fit',

    // User bubble: quiet warm alabaster pill with no harsh shadow or border.
    'group-[.is-user]:rounded-2xl',
    'group-[.is-user]:bg-secondary',
    'group-[.is-user]:px-4',
    'group-[.is-user]:py-2.5',
    'group-[.is-user]:text-foreground',

    // Assistant response: flat editorial reading surface on the white canvas.
    'group-[.is-assistant]:bg-transparent',
    'group-[.is-assistant]:p-0',
    'group-[.is-assistant]:rounded-none',
    'group-[.is-assistant]:overflow-visible',
    'group-[.is-assistant]:[font-family:var(--font-body)]',
    'group-[.is-assistant]:text-foreground/95',

    // Preferred readable widths and wrapping
    'text-[0.95rem]',
    'leading-7',
    'break-words',
    'whitespace-pre-wrap',
    'sm:text-[0.98rem]',
    'sm:leading-7',

    // Cap user bubble width so it does not look like a banner
    'group-[.is-user]:max-w-[85%]',
    'sm:group-[.is-user]:max-w-[60ch]',
    'md:group-[.is-user]:max-w-[66ch]',
  ].join(' ')
}
