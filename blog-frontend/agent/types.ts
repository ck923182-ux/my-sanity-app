
export type OperationTiming = {
  name: string
  duration: number
}

export type ApiRequestLog = {
  id: string
  method: string
  path: string
  status: number
  duration: number
  timestamp: number
  userAgent?: string
  requestFingerprint?: string
  isDuplicate?: boolean
  duplicateOf?: string
  duplicateCount?: number
  operations?: OperationTiming[]

  // Caller identity
  ip?: string
  country?: string
  platform?: string   // e.g. "Windows", "macOS", "Linux", "iOS", "Android"
  device?: string     // e.g. "Desktop", "Mobile", "Tablet"
  browser?: string    // e.g. "Chrome", "Safari", "Firefox"
}

export type ApiStats = {
  path: string

  method: string

  totalCalls: number

  successCalls: number

  errorCalls: number

  averageDuration: number

  maxDuration: number

  duplicateCalls: number

  errorRate: number

  health: "healthy" | "warning" | "critical"

  issues: string[]
}

