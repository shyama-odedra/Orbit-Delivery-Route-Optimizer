export const fmtKm = (v: number, digits = 1) => `${v.toFixed(digits)} km`
export const fmtNum = (v: number, digits = 1) => v.toFixed(digits)
export const fmtKg = (v: number) => `${Math.round(v)} kg`
export const fmtPct = (ratio: number) => `${Math.round(ratio * 100)}%`

export function fmtDuration(totalMin: number): string {
  const m = Math.round(totalMin)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const rest = m % 60
  return rest === 0 ? `${h} h` : `${h} h ${rest} min`
}

export const pad2 = (n: number) => String(n).padStart(2, '0')

export const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
