import { useState } from 'react'
import { Field, TextInput, buttonCls, inputCls, secondaryButtonCls } from '../ui/fields'
import { LayersMark } from '../ui/icons'
import { loginErrorMessage } from './loginError'
import { PrivacyLink } from '../legal/PrivacyLink'

export type SignUpResult = 'signed-in' | 'confirm-email'

export function LoginScreen({
  signIn,
  signUp,
  signInWithGoogle,
  initialError,
  resetPassword,
  resendConfirmation,
}: {
  signIn: (email: string, password: string) => Promise<void>
  /** Sem esta função, a tela fica só com "Entrar". */
  signUp?: (email: string, password: string) => Promise<SignUpResult>
  signInWithGoogle?: () => Promise<void>
  /** Erro que voltou do navegador (login com Google ou link de confirmação). */
  initialError?: string | null
  /** Manda o link para criar uma senha nova. */
  resetPassword?: (email: string) => Promise<void>
  /** Manda de novo o e-mail de confirmação da conta. */
  resendConfirmation?: (email: string) => Promise<void>
}) {
  const [mode, setMode] = useState<'entrar' | 'criar'>('entrar')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // e-mail que acabou de criar conta e ainda precisa confirmar (mostra "Reenviar")
  const [awaitingConfirm, setAwaitingConfirm] = useState<string | null>(null)
  // o erro que veio de fora (Google, link) some quando a pessoa faz outra coisa
  const [hideInitial, setHideInitial] = useState(false)
  const creating = mode === 'criar'
  const shownError = error ?? (hideInitial ? null : initialError) ?? null

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    setHideInitial(true)
    try {
      await action()
    } catch (err) {
      setError(loginErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-zinc-50 p-4 text-zinc-900 dark:bg-graphite-deep dark:text-zinc-100">
      <main className="w-full max-w-sm space-y-6 rounded-2xl border border-zinc-300 bg-white p-6 shadow-sm sm:p-8 dark:border-zinc-700 dark:bg-zinc-900">
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight [font-stretch:118%]">
          <span className="grid size-9 place-items-center rounded-lg bg-graphite">
            <LayersMark size={22} />
          </span>
          PrintHub
        </h1>
        {signInWithGoogle && (
          <>
            <button
              type="button"
              className={`${secondaryButtonCls} w-full`}
              disabled={busy}
              onClick={() => void run(signInWithGoogle)}
            >
              Continuar com Google
            </button>
            <p className="flex items-center gap-3 text-[13px] text-zinc-500 before:h-px before:flex-1 before:bg-zinc-300 after:h-px after:flex-1 after:bg-zinc-300 dark:before:bg-zinc-700 dark:after:bg-zinc-700">
              ou com e-mail
            </p>
          </>
        )}
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              if (creating && signUp) {
                if (password.length < 8) throw Object.assign(new Error('Password should be at least 8 characters'), { code: 'weak_password' })
                const r = await signUp(email.trim(), password)
                if (r === 'confirm-email') {
                  setAwaitingConfirm(email.trim())
                  setNotice('Confira seu e-mail: mandamos um link para confirmar a conta. Se você já tem conta com esse e-mail, é só entrar.')
                  setMode('entrar')
                }
              } else {
                await signIn(email.trim(), password)
              }
            })
          }}
        >
          <TextInput label="E-mail" type="email" autoComplete="email" autoCapitalize="none" value={email} onChange={setEmail} />
          <Field label={creating ? 'Senha (mínimo 8 caracteres)' : 'Senha'}>
            <input
              type="password"
              autoComplete={creating ? 'new-password' : 'current-password'}
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {shownError && <p role="alert" className="text-sm text-danger">{shownError}</p>}
          {notice && <p role="status" className="text-sm text-zinc-600 dark:text-zinc-300">{notice}</p>}
          <button className={`${buttonCls} w-full`} disabled={busy}>{creating ? 'Criar conta' : 'Entrar'}</button>
          {!creating && resetPassword && (
            <button
              type="button"
              className="min-h-11 w-full text-sm font-medium text-zinc-600 underline underline-offset-2 dark:text-zinc-300"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (!email.trim()) throw Object.assign(new Error('Digite seu e-mail acima para receber o link.'), { code: 'local' })
                  await resetPassword(email.trim())
                  setNotice('Se existe conta com esse e-mail, mandamos um link para criar uma senha nova. Confira também o spam.')
                })
              }
            >
              Esqueci a senha
            </button>
          )}
          {awaitingConfirm && resendConfirmation && (
            <button
              type="button"
              className="min-h-11 w-full text-sm font-medium text-zinc-600 underline underline-offset-2 dark:text-zinc-300"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await resendConfirmation(awaitingConfirm)
                  setNotice('Mandamos o e-mail de confirmação de novo. Confira também o spam.')
                })
              }
            >
              Reenviar e-mail de confirmação
            </button>
          )}
        </form>
        {signUp && (
          <p className="text-center text-sm text-zinc-600 dark:text-zinc-300">
            {creating ? 'Já tem conta? ' : 'Ainda não tem conta? '}
            <button
              type="button"
              className="font-semibold underline underline-offset-2"
              onClick={() => {
                setMode(creating ? 'entrar' : 'criar')
                setError(null)
                setNotice(null)
                setHideInitial(true)
              }}
            >
              {creating ? 'Entrar' : 'Criar conta'}
            </button>
          </p>
        )}
        <p className="text-center text-[12.5px] text-zinc-500">
          <PrivacyLink />
        </p>
      </main>
    </div>
  )
}
