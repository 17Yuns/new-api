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
import { Card, CardContent, CardFooter, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { VIEW_MODES, type ViewMode } from '../constants'

export interface LoadingSkeletonProps {
  viewMode?: ViewMode
  compact?: boolean
}

export function LoadingSkeleton(props: LoadingSkeletonProps) {
  return (
    <div aria-busy='true' className='space-y-4'>
      {props.compact ? (
        <Skeleton className='h-4 w-80 max-w-full' />
      ) : (
        <div className='mx-auto flex max-w-3xl flex-col items-center pt-4 pb-2 sm:pt-8'>
          <Skeleton className='h-10 w-48 max-w-full sm:h-12 sm:w-64' />
          <Skeleton className='mt-3 h-5 w-56 max-w-full' />
          <Skeleton className='mt-2 h-4 w-full max-w-xl' />
          <Skeleton className='mt-5 h-9 w-full max-w-xl rounded-xl' />
        </div>
      )}

      <div className='overflow-hidden rounded-2xl border'>
        <div className='flex flex-wrap items-center justify-between gap-3 p-3'>
          <div className='flex flex-wrap gap-1.5'>
            {Array.from({ length: 5 }, (_, index) => (
              <Skeleton key={index} className='h-7 w-24 rounded-lg' />
            ))}
          </div>
          <div className='flex flex-wrap gap-2'>
            <Skeleton className='h-8 w-28 rounded-lg' />
            <Skeleton className='h-8 w-20 rounded-lg' />
            <Skeleton className='h-8 w-24 rounded-lg' />
            <Skeleton className='h-8 w-16 rounded-lg' />
          </div>
        </div>
        <div className='bg-muted/20 flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2'>
          <div className='flex flex-wrap items-center gap-2'>
            <Skeleton className='h-7 w-16 rounded-lg' />
            <Skeleton className='h-7 w-20 rounded-lg' />
            <Skeleton className='h-7 w-24 rounded-lg' />
            <Skeleton className='h-7 w-20 rounded-lg' />
          </div>
          <Skeleton className='h-4 w-16' />
        </div>
      </div>

      {props.viewMode === VIEW_MODES.TABLE ? (
        <div className='bg-card overflow-hidden rounded-2xl border'>
          <div className='bg-muted/35 flex items-center gap-4 border-b px-4 py-2.5'>
            <Skeleton className='h-3.5 w-24' />
            <div className='flex-1' />
            <Skeleton className='h-3.5 w-20' />
            <Skeleton className='h-3.5 w-20' />
            <Skeleton className='h-3.5 w-16' />
            <Skeleton className='h-3.5 w-28' />
          </div>
          {Array.from({ length: 10 }, (_, index) => (
            <div
              key={index}
              className='flex items-center gap-4 border-b px-4 py-3 last:border-0'
            >
              <Skeleton className='size-8 shrink-0 rounded-lg' />
              <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                <Skeleton className='h-4 w-44 max-w-full' />
                <Skeleton className='h-3 w-64 max-w-full' />
              </div>
              <Skeleton className='h-4 w-20' />
              <Skeleton className='h-4 w-20' />
              <Skeleton className='h-4 w-16' />
              <Skeleton className='h-5 w-28 rounded-md' />
            </div>
          ))}
        </div>
      ) : (
        <div className='grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'>
          {Array.from({ length: 6 }, (_, index) => (
            <Card key={index} className='gap-3 rounded-2xl'>
              <CardHeader className='flex flex-row gap-3 pb-0'>
                <Skeleton className='size-10 shrink-0 rounded-xl' />
                <div className='flex min-w-0 flex-1 flex-col gap-2'>
                  <Skeleton className='h-5 w-40 max-w-full' />
                  <Skeleton className='h-3 w-20' />
                </div>
                <Skeleton className='size-7 shrink-0 rounded-lg' />
              </CardHeader>
              <CardContent className='flex flex-1 flex-col gap-3'>
                <div className='flex flex-col gap-1.5'>
                  <Skeleton className='h-3.5 w-full' />
                  <Skeleton className='h-3.5 w-4/5' />
                </div>
                <div className='bg-muted/25 mt-auto flex flex-col gap-2 rounded-xl border p-3'>
                  <Skeleton className='h-3.5 w-16' />
                  <div className='grid grid-cols-3 gap-3'>
                    <Skeleton className='h-9' />
                    <Skeleton className='h-9' />
                    <Skeleton className='h-9' />
                  </div>
                </div>
                <div className='grid grid-cols-2 gap-3'>
                  <Skeleton className='h-5 w-28 max-w-full' />
                  <Skeleton className='h-5 w-28 max-w-full' />
                </div>
              </CardContent>
              <CardFooter className='border-0 bg-transparent pt-0'>
                <div className='border-border/60 flex w-full items-center justify-between gap-3 border-t pt-2.5'>
                  <div className='flex items-start gap-5'>
                    <div className='flex w-24 shrink-0 flex-col gap-1'>
                      <Skeleton className='h-4 w-10' />
                      <div className='flex h-3 items-center justify-between'>
                        {Array.from({ length: 24 }, (_, bar) => (
                          <Skeleton
                            key={bar}
                            className='h-full w-[3px] rounded-xs'
                          />
                        ))}
                      </div>
                    </div>
                    <Skeleton className='h-8 w-6' />
                    <Skeleton className='h-8 w-8' />
                  </div>
                  <Skeleton className='h-7 w-12 rounded-lg' />
                </div>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
