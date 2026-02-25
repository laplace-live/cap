'use client'

import { IconSearch, IconTrash, IconX } from '@tabler/icons-react'
import { useMemo, useState } from 'react'

import { BilibiliUserWithRoom, BilibiliUserWithRoomSkeleton } from '@/components/bilibili-user-with-room'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'

import { useDebouncedValue } from '@/app/hooks/useDebouncedValue'
import useRoomInfo from '@/app/hooks/useRoomInfo'
import { type RoomHistoryItem, useSettings } from '@/app/hooks/useSettings'

interface RoomSelectProps {
  value: string
  onValueChange: (roomId: string) => void
  disabled?: boolean
}

export function RoomSelect({ value, onValueChange, disabled }: RoomSelectProps) {
  const { aiChatterRoomSearchHistory, setAiChatterRoomSearchHistory } = useSettings()

  const [typingRoomId, setTypingRoomId] = useState('')
  const [open, setOpen] = useState(false)

  const [debouncedTypingRoomId] = useDebouncedValue(typingRoomId, 400)
  const { roomInfo, isRoomInfoLoading, isRoomInfoError } = useRoomInfo(debouncedTypingRoomId)

  const selectedRoom = useMemo(() => {
    if (!value) return null
    return aiChatterRoomSearchHistory.find(room => room.value === value) ?? null
  }, [value, aiChatterRoomSearchHistory])

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setTypingRoomId(e.target.value.replace(/[^0-9]/g, ''))
  }

  function mergeHistory(existing: RoomHistoryItem[], newItem: RoomHistoryItem): RoomHistoryItem[] {
    const normalized: RoomHistoryItem = {
      ...newItem,
      value: newItem.value.toString(),
      uid: newItem.uid.toString(),
    }
    if (existing.some(item => item.value === normalized.value)) return existing
    return [...existing, normalized]
  }

  const filteredHistory = aiChatterRoomSearchHistory.filter(
    room =>
      room.value !== value && (!roomInfo?.data?.room_info || room.value !== roomInfo.data.room_info.room_id.toString())
  )

  function selectRoom(room: RoomHistoryItem) {
    let realRoomId = room.value

    if (roomInfo?.code === 0 && roomInfo?.data?.room_info) {
      const info = roomInfo.data.room_info
      const parsedId = parseInt(realRoomId, 10)
      if (parsedId === info.short_id && info.short_id !== 0) {
        realRoomId = info.room_id.toString()
      }
    }

    onValueChange(realRoomId)
    setAiChatterRoomSearchHistory(prev => mergeHistory(prev, { ...room, value: realRoomId }))
    setOpen(false)
    setTypingRoomId('')
  }

  function clearRoom() {
    onValueChange('')
  }

  return (
    <Popover open={open} onOpenChange={disabled ? undefined : setOpen}>
      <PopoverTrigger asChild>
        <div
          role='button'
          tabIndex={disabled ? -1 : 0}
          aria-disabled={disabled}
          className='focus-ring flex min-h-10 cursor-default flex-wrap gap-1 rounded-md border border-fg/30 p-1 text-base aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[state=open]:border-ac'
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.currentTarget.click()
            }
          }}
        >
          {selectedRoom ? (
            <div className='flex items-center gap-2 rounded-sm border border-fg/30 bg-bg/40 p-2 py-1 shadow-xs'>
              <BilibiliUserWithRoom
                uid={selectedRoom.uid}
                username={selectedRoom.username || selectedRoom.label}
                roomId={selectedRoom.value}
              />
              <Button
                className='-mr-2 p-2 opacity-50'
                variant='link'
                onClick={e => {
                  e.preventDefault()
                  clearRoom()
                }}
                aria-label='Remove'
              >
                <IconX size='1.25rem' />
              </Button>
            </div>
          ) : (
            <div className='px-1.5 py-0.5 text-fg/40'>Select a room</div>
          )}
        </div>
      </PopoverTrigger>
      <PopoverContent className='max-h-[min(var(--radix-popover-content-available-height),350px)] w-(--radix-popover-trigger-width) p-0'>
        <div className='relative z-50 shadow-border-b'>
          <InputGroup className='border-none shadow-none has-[[data-slot=input-group-control]:focus-visible]:ring-0'>
            <InputGroupInput placeholder='Enter room ID' value={typingRoomId} onChange={handleSearchChange} autoFocus />
            <InputGroupAddon>
              <IconSearch />
            </InputGroupAddon>
          </InputGroup>
        </div>
        {/* https://github.com/radix-ui/primitives/issues/2307 */}
        <ScrollArea
          className='z-40'
          viewportProps={{
            className: 'max-h-[calc(min(var(--radix-popover-content-available-height),350px)-40px-5px)]',
          }}
        >
          <div>
            {typingRoomId && isRoomInfoError && <div className='p-2 text-rose-500 text-sm'>Failed to load</div>}
            {typingRoomId && !roomInfo && isRoomInfoLoading && (
              <div className='px-3 py-1 text-fg/60 text-sm'>
                <BilibiliUserWithRoomSkeleton />
              </div>
            )}
            {typingRoomId && roomInfo?.code !== undefined && roomInfo.code > 0 && (
              <div className='p-2 text-rose-500 text-sm'>Invalid room ID</div>
            )}
            {(() => {
              if (!typingRoomId) return null
              const roomData = roomInfo?.data
              if (!roomData?.room_info || !roomData?.anchor_info?.base_info) return null

              const roomId = roomData.room_info.room_id.toString()
              const shortId = roomData.room_info.short_id.toString()
              const isAlreadySelected = value === roomId || (shortId !== '0' && value === shortId)

              if (isAlreadySelected) {
                return <div className='p-2 text-amber-500/60 text-sm'>Room already selected</div>
              }

              const newRoom: RoomHistoryItem = {
                value: roomId,
                uid: roomData.room_info.uid.toString(),
                label: roomId,
                username: roomData.anchor_info.base_info.uname,
              }

              return (
                <button
                  type='button'
                  className='flex w-full cursor-default items-center gap-2 px-3 py-1 text-left hover:bg-ac/10'
                  onClick={() => selectRoom(newRoom)}
                >
                  <BilibiliUserWithRoom
                    uid={roomData.room_info.uid}
                    username={roomData.anchor_info.base_info.uname}
                    roomId={
                      <>
                        {roomData.room_info.room_id}
                        {roomData.room_info.short_id !== 0 && ` (short: ${roomData.room_info.short_id})`}
                      </>
                    }
                  />
                </button>
              )
            })()}
            {typingRoomId && roomInfo?.data && (!roomInfo.data.room_info || !roomInfo.data.anchor_info?.base_info) && (
              <div className='p-2 text-rose-500 text-sm'>Incomplete room info</div>
            )}

            {filteredHistory.length > 0 &&
              filteredHistory.map(room => (
                <div
                  role='button'
                  tabIndex={0}
                  key={room.value}
                  className='focus-ring flex cursor-default items-center gap-2 px-3 py-1 hover:bg-ac/10'
                  aria-label={`${room.username} (${room.value})`}
                  onClick={() => selectRoom(room)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.click()
                    }
                  }}
                >
                  <BilibiliUserWithRoom
                    uid={room.uid}
                    username={room.username || room.label}
                    roomId={room.value}
                    className='flex-auto'
                  />
                  <Button
                    onClick={e => {
                      e.stopPropagation()
                      setAiChatterRoomSearchHistory(prev => prev.filter(item => item.value !== room.value))
                    }}
                    className='p-1.5'
                    size='sm'
                    aria-label='Remove from history'
                  >
                    <IconTrash className='size-4' />
                  </Button>
                </div>
              ))}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}
