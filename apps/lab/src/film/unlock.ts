// Browsers only let sound start inside a click. The landing's Spacetime node calls `unlockAudio` in
// its click handler; the score picks the running context up a moment later with `takeAudio`.
let held: AudioContext | null = null

export function unlockAudio() {
  try {
    held ??= new AudioContext({ latencyHint: 'playback' })
    void held.resume().catch(() => {})
  } catch {
    held = null
  }
}

export function takeAudio(): AudioContext | undefined {
  const c = held
  held = null
  return c && c.state !== 'closed' ? c : undefined
}
