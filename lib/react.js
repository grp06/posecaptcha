'use client'
import { createElement, useEffect, useRef } from 'react'
import { mountPoseCaptcha } from './browser.js'
export function PoseCaptcha({ onVerify, onReset, className }) {
  const root = useRef(null),
    callbacks = useRef({})
  useEffect(() => {
    callbacks.current = { onVerify, onReset }
  }, [onVerify, onReset])
  useEffect(
    () =>
      mountPoseCaptcha(root.current, {
        onVerify: (token) => callbacks.current.onVerify?.(token),
        onReset: () => callbacks.current.onReset?.(),
      }),
    [],
  )
  return createElement('div', { ref: root, className })
}
