import { useLiveQuery } from 'dexie-react-hooks'
import { hasUnreadableTime } from './form'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAgents } from '../agents/useAgents'
import { useUserId } from '../app/session'
import { useSync } from '../app/syncContext'
import { useOnline } from '../app/useOnline'
import { supabase } from '../cloud/supabase'
import { db } from '../db/db'
import { repo } from '../db/repo'
import { newId } from '../domain/ids'
import type { Quote } from '../domain/types'
import { mergeResult, newMarketSearch, searchMarket } from '../market/marketClient'
import { projectFromQuote } from '../project/record'
import { quoteTitle } from './items'
import { MarketPanel } from './MarketPanel'
import { QuickQuoteEditor } from './QuickQuoteEditor'
import { flashSavedOnNextMount } from './motion'
import { clearPendingFiles, peekPendingFiles } from './pendingFiles'
import { QuoteActions } from './QuoteActions'
import { downloadPdf, linkNewClient, markQuoteSent, openPdf, saveQuote, setQuoteStatus, shareOnWhatsApp } from './quoteService'
import { duplicateQuote } from './record'
import { useQuoteContext } from './useQuoteContext'

const EMPTY_QUOTE_MESSAGE = 'Preencha o tempo de impressão e os gramas (ou suba o arquivo fatiado) para salvar e enviar.'

export function QuickQuoteScreen() {
  const { id } = useParams()
  const navigate = useNavigate()
  const online = useOnline()
  const userId = useUserId()
  const { requestSync } = useSync()
  const ctx = useQuoteContext()
  const { agents } = useAgents()
  // Pesquisa de mercado salva mais recente: os jobs do agente que chegam depois atualizam este registro.
  const lastSearch = useRef<{ id: string; saved: Promise<unknown> } | null>(null)
  const quote = useLiveQuery(async () => (id ? ((await repo.quotes.get(id)) ?? null) : null), [id])
  const project = useLiveQuery(async () => (id ? ((await db.projects.where('quoteId').equals(id).filter((p) => !p.deleted).first()) ?? null) : null), [id])
  // Id reservado para o orçamento novo: pesquisas de mercado feitas antes de salvar já ficam ligadas a ele.
  const [draft, setDraft] = useState(() => ({ route: id, id: newId() }))
  if (draft.route !== id) setDraft({ route: id, id: newId() })
  const draftId = draft.id

  // Arquivos vindos de "Fatiados recentes" (só no orçamento novo); o efeito os consome para o reload não reabrir a importação.
  const [startFiles, setStartFiles] = useState(() => (id ? [] : peekPendingFiles()))
  useEffect(() => {
    clearPendingFiles()
  }, [])

  if (!ctx || quote === undefined) return <p>Carregando…</p>
  if (id && quote === null) return <p>Orçamento não encontrado.</p>
  const existing = quote ?? undefined

  const after = (q: Quote) => {
    void requestSync()
    if (q.id !== id) {
      flashSavedOnNextMount()
      navigate(`/orcamento/${q.id}`, { replace: true })
    }
  }

  const projectAction = (q: Quote | undefined, persist: () => Promise<Quote>) => {
    if (!q || q.status !== 'approved' || project === undefined) return undefined
    if (project) return { label: 'Abrir projeto', onClick: async () => navigate(`/projeto/${project.id}`) }
    return {
      label: 'Criar projeto',
      onClick: async () => {
        // grava antes as edições pendentes do formulário
        const created = await repo.projects.save(projectFromQuote(await persist()))
        void requestSync()
        navigate(`/projeto/${created.id}`)
      },
    }
  }

  return (
    <QuickQuoteEditor
      key={existing ? `${existing.id}:${existing.status}` : 'new'}
      ctx={ctx}
      initial={existing}
      startFiles={startFiles}
      onStartFilesConsumed={() => setStartFiles([])}
      agents={agents}
      onDuplicate={async () => {
        if (existing) after(await repo.quotes.save(duplicateQuote(existing)))
      }}
      footer={({ form, breakdown }) => {
        if (!breakdown) return null
        return (
          <MarketPanel
            defaultKeywords={quoteTitle(form)}
            priceCents={breakdown.finalPriceCents}
            online={online}
            search={(k) => searchMarket(k, (name, options) => supabase.functions.invoke(name, { body: options.body as Record<string, unknown> }), online)}
            agents={agents}
            onResults={(k, r) => {
              const search = newMarketSearch(k, r, existing?.id ?? draftId)
              lastSearch.current = { id: search.id, saved: repo.marketSearches.save(search) }
            }}
            onSourceResult={(_k, result) => {
              const last = lastSearch.current
              if (!last) return
              void last.saved.then(() => repo.marketSearches.update(last.id, (cur) => ({ ...cur, results: mergeResult(cur.results, result) })))
            }}
          />
        )
      }}
      actions={({ form, breakdown, calc, frozen, empty, clearDraft }) => {
        if (!breakdown) return null
        const persist = () => {
          if (frozen && existing) return Promise.resolve(existing)
          if (!calc) return Promise.reject(new Error('Orçamento sem cálculo.'))
          if (empty) return Promise.reject(new Error(EMPTY_QUOTE_MESSAGE))
          // tempo que não deu pra ler viraria 0 h e baixaria o preço sem aviso
          if (hasUnreadableTime(form)) {
            return Promise.reject(new Error('Não entendi o tempo de impressão de um item. Corrija (ex.: 4h30) antes de salvar.'))
          }
          return saveQuote({ ...form, id: form.id ?? draftId }, ctx, calc, existing).then((saved) => {
            clearDraft() // salvou: o rascunho some
            return saved
          })
        }
        return (
          <QuoteActions
            online={online}
            frozen={frozen}
            blocked={empty ? EMPTY_QUOTE_MESSAGE : null}
            onSave={async () => after(await persist())}
            onWhatsApp={async () => after(await shareOnWhatsApp(await persist(), ctx.settings, userId, online))}
            onPdf={async () => after(await openPdf(await persist(), ctx.settings, userId))}
            quote={existing}
            onDownloadPdf={async () => after(await downloadPdf(await persist(), ctx.settings))}
            onMarkSent={async () => { if (existing) after(await markQuoteSent(existing.id)) }}
            onStatus={async (status) => { if (existing) after(await setQuoteStatus(existing.id, status)) }}
            onCreateClient={async (phone) => { if (existing) after(await linkNewClient(existing.id, phone)) }}
            project={projectAction(existing, persist)}
            onDuplicate={async () => {
              if (existing) after(await repo.quotes.save(duplicateQuote(existing)))
            }}
          />
        )
      }}
    />
  )
}
