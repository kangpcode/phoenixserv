export type PlatformOS = 'linux' | 'mac' | 'win'
export type PlatformArch = 'x86' | 'arm'

export interface ApiKeyRecord {
  id: string
  name: string
  key: string
  prefix: string
  scopes: string[]
  active: boolean
  createdAt: string
  lastUsedAt?: string
  expiresAt?: string
  requestCount: number
}

export interface VersionCatalogItem {
  id: string
  app: string
  os: PlatformOS
  arch: PlatformArch
  version: string
  mVersion: string
  url: string
  notes?: string
  enabled: boolean
  updatedAt: string
}

export interface AiLangItem {
  id: string
  code: string
  name: string
  enabled: boolean
}

export interface AiPromptItem {
  id: string
  title: string
  category: string
  prompt: string
  enabled: boolean
}

export interface LicenseRecord {
  id: string
  license: string
  uuid: string
  label?: string
  userUuid?: string
  githubLogin?: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface ActivationRequestRecord {
  id: string
  uuid: string
  userUuid?: string
  message: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  reviewedAt?: string
}

export interface AppTelemetryRecord {
  id: string
  uuid: string
  os: string
  version: string
  createdAt: string
}

export interface FeedbackRecord {
  id: string
  uuid: string
  payload: Record<string, unknown>
  status: 'new' | 'reviewed'
  createdAt: string
}

export interface PortalSettings {
  requireApiKey: boolean
  siteName: string
  publicBaseUrl: string
}

export interface PortalState {
  version: number
  settings: PortalSettings
  apiKeys: ApiKeyRecord[]
  versions: VersionCatalogItem[]
  aiLangs: AiLangItem[]
  aiPrompts: AiPromptItem[]
  licenses: LicenseRecord[]
  activationRequests: ActivationRequestRecord[]
  telemetry: AppTelemetryRecord[]
  feedback: FeedbackRecord[]
}

export interface PortalStorage {
  get(): Promise<PortalState | null>
  set(state: PortalState): Promise<void>
}

export interface PortalEnv {
  ADMIN_USERNAME?: string
  ADMIN_PASSWORD?: string
  ADMIN_PASSWORD_HASH?: string
  SESSION_SECRET?: string
  BOOTSTRAP_API_KEY?: string
  REQUIRE_API_KEY?: string
  PUBLIC_BASE_URL?: string
  KV_REST_API_URL?: string
  KV_REST_API_TOKEN?: string
}
