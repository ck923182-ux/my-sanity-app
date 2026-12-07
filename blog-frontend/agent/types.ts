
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
  platform?: string
  device?: string
  browser?: string

  // Server error details — only set when the handler threw
  errorType?: string    // e.g. "RangeError", "TypeError", "Error"
  errorMessage?: string // safe truncated message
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

