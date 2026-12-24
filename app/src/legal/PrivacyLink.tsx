import { openExternal } from '../platform/openExternal'
import { PRIVACY_URL } from './privacy'

export function PrivacyLink({ className = '' }: { className?: string }) {
  return (
    <button
      type="button"
      className={`underline underline-offset-2 ${className}`}
      onClick={() => void openExternal(PRIVACY_URL)}
    >
      Política de privacidade
    </button>
  )
}
