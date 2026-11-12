export function toCsv(cols: Record<string, ArrayLike<number>>): string {
  const keys = Object.keys(cols)
  const n = Math.max(0, ...keys.map((k) => cols[k]!.length))
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const rows = [keys.map(esc).join(',')]
  for (let i = 0; i < n; i++) rows.push(keys.map((k) => (i < cols[k]!.length ? String(cols[k]![i]) : '')).join(','))
  return rows.join('\n') + '\n'
}

export function downloadText(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const downloadJson = (name: string, data: unknown) => downloadText(name, JSON.stringify(data, null, 2), 'application/json')

/** CSV from an array of flat records (nested values are JSON-encoded). */
export function rowsToCsv(rows: Record<string, unknown>[]): string {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n') + '\n'
}
