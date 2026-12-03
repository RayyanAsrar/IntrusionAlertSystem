import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

// One Socket.IO connection for the dashboard's lifetime. Same origin, so the httpOnly session cookie authenticates the
// handshake (the server refuses connections without it). Returns whether we're currently connected.
// `onConnect` fires on EVERY (re)connect: that's where the caller refetches, to fill anything missed while offline.
export function useLive({ onEvent, onPhoto, onRecognized, onDevice, onConnect, onUnauthorized }) {
  const [connected, setConnected] = useState(false)

  // Handlers live in a ref so a re-render never tears down the socket; the effect keeps the ref current.
  const handlers = useRef({})
  useEffect(() => {
    handlers.current = { onEvent, onPhoto, onRecognized, onDevice, onConnect, onUnauthorized }
  })

  useEffect(() => {
    const socket = io()
    socket.on('connect', () => {
      setConnected(true)
      handlers.current.onConnect?.()
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', (err) => {
      setConnected(false)
      // The server rejected our cookie: the session ended. Socket.IO won't retry this one by itself.
      if (err.message === 'unauthorized') handlers.current.onUnauthorized?.()
    })
    socket.on('event:new', (p) => handlers.current.onEvent?.(p))
    socket.on('photo:new', (p) => handlers.current.onPhoto?.(p))
    socket.on('photo:recognized', (p) => handlers.current.onRecognized?.(p))
    socket.on('device:status', (p) => handlers.current.onDevice?.(p))
    return () => socket.close()
  }, [])

  return connected
}
