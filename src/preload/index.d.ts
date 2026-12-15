import type { VyronApi } from '@shared/api'

declare global {
  interface Window {
    vyron: VyronApi
  }
}

export {}
