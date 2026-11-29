'use client'

import * as React from 'react'
import { ArrowLeft, ArrowRight, Network, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState, ErrorState, LoadingState } from '@/components/shared/states'
import { SectionHeader } from '@/components/shared/misc'
import { EDGE_KIND_ORDER, EDGE_KIND_VISUALS, NODE_KIND_ORDER, NODE_KIND_COLORS } from '@/components/studios/graph/graph-theme'
import { GRAPH_EDGE_KIND_TITLES, GRAPH_NODE_KIND_TITLES } from '@/lib/types'
import type { GraphEdgeKind, GraphNodeKind } from '@/lib/types'

type FamilyNode = {
  id: string
  name: string
  skillName: string
  sectionCount: number
  indexedSectionCount: number
}

type Section = { id: string; path: string; title: string | null; order: number }
type Skill = {
  projectId: string
  skillName: string
  versionId: string
  versionLabel: string
  sections: Section[]
}
type StructureNode = {
  id: string
  fragmentId: string
  projectId: string
  skillName: string
  versionId: string
  label: string
  kind: GraphNodeKind
  path: string
  sectionPath: string
  sectionTitle: string | null
}
type StructureEdge = {
  id: string
  projectId: string
  source: string
  target: string
  kind: GraphEdgeKind
  basis: { type: string; detail: string; similarity?: number }
}
type StructureGraph = {
  skills: Skill[]
  nodes: StructureNode[]
  edges: StructureEdge[]
  versionsWithGraph: number
  versionCount: number
  provenance: string
  limitations: string[]
}
type Similarity = {
  id: string
  source: string
  target: string
  similarity: number
  mutual: boolean
  sourceSection: { path: string; title: string | null }
  targetSection: { path: string; title: string | null }
}
type FamilyResponse = { nodes: FamilyNode[]; edges: Similarity[]; topK: number }

type Props = { activeProjectId: string | null; onBack: () => void }

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`)
  return body as T
}

export function SkillFamilyRoads({ activeProjectId, onBack }: Props) {
  const [topK, setTopK] = React.useState(3)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [structure, setStructure] = React.useState<StructureGraph | null>(null)
  const [family, setFamily] = React.useState<FamilyResponse | null>(null)
  const [phase, setPhase] = React.useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = React.useState('')
  const [enabledNodeKinds, setEnabledNodeKinds] = React.useState<Set<GraphNodeKind>>(() => new Set(NODE_KIND_ORDER))
  const [enabledEdgeKinds, setEnabledEdgeKinds] = React.useState<Set<GraphEdgeKind>>(() => new Set(EDGE_KIND_ORDER))

  React.useEffect(() => {
    let cancelled = false
    void Promise.all([
      fetchJson<StructureGraph>('/api/graph/skill-family/structure'),
      fetchJson<FamilyResponse>(`/api/graph/skill-family?topK=${topK}`),
    ]).then(([structureData, familyData]) => {
      if (cancelled) return
      setStructure(structureData)
      setFamily(familyData)
      setPhase('ready')
    }).catch((cause: unknown) => {
      if (cancelled) return
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить дорожную карту семейства')
      setPhase('error')
    })
    return () => { cancelled = true }
  }, [topK, reloadKey])

  const reload = () => {
    setError('')
    setPhase('loading')
    setReloadKey((value) => value + 1)
  }

  const nodeById = React.useMemo(() => new Map((structure?.nodes ?? []).map((node) => [node.id, node])), [structure?.nodes])
  const familyNodeById = React.useMemo(() => new Map((family?.nodes ?? []).map((node) => [node.id, node])), [family?.nodes])
  const visibleNodes = React.useMemo(() => (structure?.nodes ?? []).filter((node) => enabledNodeKinds.has(node.kind)), [structure?.nodes, enabledNodeKinds])
  const visibleEdges = React.useMemo(() => (structure?.edges ?? []).filter((edge) => enabledEdgeKinds.has(edge.kind) && nodeById.has(edge.source) && nodeById.has(edge.target)), [structure?.edges, enabledEdgeKinds, nodeById])
  const nodeCountBySkill = new Map<string, number>()
  const edgeCountBySkill = new Map<string, number>()
  for (const node of visibleNodes) nodeCountBySkill.set(node.projectId, (nodeCountBySkill.get(node.projectId) ?? 0) + 1)
  for (const edge of visibleEdges) edgeCountBySkill.set(edge.projectId, (edgeCountBySkill.get(edge.projectId) ?? 0) + 1)

  const toggleNodeKind = (kind: GraphNodeKind) => setEnabledNodeKinds((current) => {
    const next = new Set(current)
    if (next.has(kind)) next.delete(kind)
    else next.add(kind)
    return next
  })
  const toggleEdgeKind = (kind: GraphEdgeKind) => setEnabledEdgeKinds((current) => {
    const next = new Set(current)
    if (next.has(kind)) next.delete(kind)
    else next.add(kind)
    return next
  })

  const skillOrder = React.useMemo(() => {
    const current = (structure?.skills ?? []).find((skill) => skill.projectId === activeProjectId)
    const others = (structure?.skills ?? []).filter((skill) => skill.projectId !== activeProjectId)
    return current ? [current, ...others] : structure?.skills ?? []
  }, [structure?.skills, activeProjectId])

  return (
    <div className="space-y-4 py-2">
      <SectionHeader
        title={<span className="flex items-center gap-2"><Network className="size-5 text-primary" aria-hidden />Failure Roads · Семейство MMSS</span>}
        description="Для каждого навыка показаны его собственные разделы в порядке исходного текста, существующие узлы и типизированные связи. Межскилловые маркеры — сохранённые векторные сходства разделов."
        badges={<Badge variant="outline" className="text-[10px]">только чтение · структура источников</Badge>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Ближайших связей на навык
              <select className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" value={topK} onChange={(event) => { setError(''); setPhase('loading'); setTopK(Number(event.target.value)) }} aria-label="Число межскилловых связей на навык">
                {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <Button size="sm" variant="outline" onClick={reload} disabled={phase === 'loading'}><RefreshCw className="mr-1.5 size-3.5" aria-hidden />Обновить карту</Button>
            <Button size="sm" variant="outline" onClick={onBack}><ArrowLeft className="mr-1.5 size-3.5" aria-hidden />Failure Roads</Button>
          </div>
        }
      />

      <div role="note" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-muted-foreground">
        Карточки разделов не объявляются стадиями исполнения. Их порядок — только порядок чтения документа. Персональные развилки и «ямы» для остальных навыков в существующих данных не заведены, поэтому здесь не дублируются редакторские гипотезы из одного скилла.
      </div>

      {phase === 'loading' && <Card><CardContent className="p-5"><LoadingState label="Загружаем разделы, локальные связи и сохранённые векторные соседства…" /></CardContent></Card>}
      {phase === 'error' && <ErrorState error={error} title="Семейная дорожная карта недоступна" onRetry={reload} />}

      {phase === 'ready' && structure && family && (
        <>
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                <span>{structure.skills.length} навыков</span><span className="text-muted-foreground">·</span>
                <span>{visibleNodes.length} видимых узлов</span><span className="text-muted-foreground">·</span>
                <span>{visibleEdges.length} отрисовываемых GraphEdge</span><span className="text-muted-foreground">·</span>
                <span>{family.edges.length} межскилловых сходств в top‑{family.topK}</span>
              </div>
              <p className="text-xs text-muted-foreground">Цвет узла — его семейство; цвет и тип линии — существующая локальная связь. Оранжевый маркер означает взаимный top‑{family.topK}, голубой — односторонний. Сходство не является логической зависимостью.</p>
              <div className="flex flex-wrap gap-1.5">
                {NODE_KIND_ORDER.map((kind) => {
                  const active = enabledNodeKinds.has(kind)
                  const count = structure.nodes.filter((node) => node.kind === kind).length
                  return <button key={kind} type="button" aria-pressed={active} onClick={() => toggleNodeKind(kind)} className={`rounded-full border px-2 py-1 text-[11px] ${active ? 'border-foreground/30 bg-secondary text-secondary-foreground' : 'text-muted-foreground opacity-60'}`}><i className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: NODE_KIND_COLORS[kind] }} />{GRAPH_NODE_KIND_TITLES[kind]} · {count}</button>
                })}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EDGE_KIND_ORDER.map((kind) => {
                  const active = enabledEdgeKinds.has(kind)
                  const count = structure.edges.filter((edge) => edge.kind === kind).length
                  return <button key={kind} type="button" aria-pressed={active} onClick={() => toggleEdgeKind(kind)} disabled={count === 0} className={`rounded-full border px-2 py-1 text-[11px] disabled:opacity-35 ${active ? 'border-foreground/30 bg-secondary text-secondary-foreground' : 'text-muted-foreground opacity-60'}`}><i className="mr-1 inline-block w-4 align-middle border-t" style={{ borderColor: EDGE_KIND_VISUALS[kind].color, borderStyle: EDGE_KIND_VISUALS[kind].dash ? 'dashed' : 'solid' }} />{GRAPH_EDGE_KIND_TITLES[kind]} · {count}</button>
                })}
              </div>
            </CardContent>
          </Card>

          <div className="space-y-3">
            {skillOrder.map((skill) => {
              const skillNodes = visibleNodes.filter((node) => node.projectId === skill.projectId)
              const skillEdges = visibleEdges.filter((edge) => edge.projectId === skill.projectId)
              const nodeIds = new Set(skillNodes.map((node) => node.id))
              const nodesBySection = new Map<string, StructureNode[]>()
              for (const node of skillNodes) {
                const sectionNodes = nodesBySection.get(node.sectionPath) ?? []
                sectionNodes.push(node)
                nodesBySection.set(node.sectionPath, sectionNodes)
              }
              const edgesBySource = new Map<string, StructureEdge[]>()
              for (const edge of skillEdges) {
                if (!nodeIds.has(edge.source)) continue
                const sourceEdges = edgesBySource.get(edge.source) ?? []
                sourceEdges.push(edge)
                edgesBySource.set(edge.source, sourceEdges)
              }
              const skillSimilarities = family.edges.filter((edge) => edge.source === skill.projectId || edge.target === skill.projectId)
              const nearestByPath = new Map<string, Similarity[]>()
              for (const edge of skillSimilarities) {
                const path = edge.source === skill.projectId ? edge.sourceSection.path : edge.targetSection.path
                nearestByPath.set(path, [...(nearestByPath.get(path) ?? []), edge])
              }
              return (
                <details key={skill.projectId} open={skill.projectId === activeProjectId} className="group rounded-xl border bg-card/70">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <span className="text-sm font-semibold">{skill.skillName}</span>
                    <Badge variant="outline" className="text-[10px]">{skill.versionLabel}</Badge>
                    <span className="text-xs text-muted-foreground">{skill.sections.length} разделов · {nodeCountBySkill.get(skill.projectId) ?? 0} узлов · {edgeCountBySkill.get(skill.projectId) ?? 0} связей · {skillSimilarities.length} межскилловых соседств</span>
                    {skill.projectId === activeProjectId && <Badge variant="secondary" className="ml-auto text-[10px]">выбранный проект</Badge>}
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    <div className="scroll-observatory flex items-stretch gap-2 overflow-x-auto pb-2">
                      {skill.sections.map((section, index) => {
                        const sectionNodes = nodesBySection.get(section.path) ?? []
                        const sectionNodeIds = new Set(sectionNodes.map((node) => node.id))
                        const outgoing = skillEdges.filter((edge) => sectionNodeIds.has(edge.source))
                        const nearest = nearestByPath.get(section.path) ?? []
                        return (
                          <React.Fragment key={section.id}>
                            <article className="w-[290px] shrink-0 rounded-lg border bg-background/70 p-3 shadow-sm">
                              <div className="flex items-start gap-2">
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-primary/10 font-mono text-sm font-semibold text-primary">{index + 1}</span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[10px] uppercase tracking-wide text-muted-foreground">раздел исходного текста · {section.path}</p>
                                  <h3 className="mt-0.5 line-clamp-2 text-sm font-semibold">{section.title ?? 'Без названия'}</h3>
                                </div>
                              </div>
                              <div className="mt-3 flex flex-wrap gap-1">
                                {sectionNodes.length ? sectionNodes.slice(0, 12).map((node) => <Badge key={node.id} variant="outline" className="max-w-full gap-1 text-[10px]" title={`${node.path}: ${node.label}`}><i className="inline-block size-1.5 shrink-0 rounded-full" style={{ backgroundColor: NODE_KIND_COLORS[node.kind] }} />{node.path} · {GRAPH_NODE_KIND_TITLES[node.kind]}</Badge>) : <span className="text-xs text-muted-foreground">В сохранённом структурном графе узлов нет.</span>}
                                {sectionNodes.length > 12 && <Badge variant="secondary" className="text-[10px]">ещё {sectionNodes.length - 12}</Badge>}
                              </div>
                              {outgoing.length > 0 && (
                                <details className="mt-3 rounded border bg-muted/20 p-2">
                                  <summary className="cursor-pointer text-[11px] font-medium">Локальные связи · {outgoing.length}</summary>
                                  <ul className="mt-2 space-y-1.5">
                                    {outgoing.slice(0, 8).map((edge) => {
                                      const source = nodeById.get(edge.source)
                                      const target = nodeById.get(edge.target)
                                      return <li key={edge.id} className="text-[10px] leading-relaxed"><span style={{ color: EDGE_KIND_VISUALS[edge.kind].color }}>{GRAPH_EDGE_KIND_TITLES[edge.kind]}</span> · {source?.path ?? '—'} → {target?.path ?? '—'}<span className="block text-muted-foreground">{edge.basis.detail}</span></li>
                                    })}
                                    {outgoing.length > 8 && <li className="text-[10px] text-muted-foreground">Ещё {outgoing.length - 8} связей скрыты в этой карточке.</li>}
                                  </ul>
                                </details>
                              )}
                              {nearest.length > 0 && (
                                <div className="mt-3 space-y-1 border-t pt-2">
                                  <p className="text-[10px] font-medium text-muted-foreground">Межскилловые сходства раздела</p>
                                  {nearest.map((edge) => {
                                    const isSource = edge.source === skill.projectId
                                    const otherProjectId = isSource ? edge.target : edge.source
                                    const otherSkill = familyNodeById.get(otherProjectId)?.skillName ?? 'другой навык'
                                    const otherSection = isSource ? edge.targetSection : edge.sourceSection
                                    return <p key={edge.id} className={`text-[10px] leading-relaxed ${edge.mutual ? 'text-orange-600 dark:text-orange-300' : 'text-sky-700 dark:text-sky-300'}`}>{edge.mutual ? '↔' : '⇢'} {otherSkill} · {otherSection.path} · cosine {edge.similarity.toFixed(3)}</p>
                                  })}
                                </div>
                              )}
                            </article>
                            {index < skill.sections.length - 1 && <div aria-label="Следующий раздел исходного текста" className="flex w-7 shrink-0 items-center justify-center"><ArrowRight className="size-4 text-muted-foreground/60" aria-hidden /></div>}
                          </React.Fragment>
                        )
                      })}
                    </div>
                    {skillSimilarities.length === 0 && <p className="text-xs text-muted-foreground">Для этой инструкции нет совместимого сохранённого векторного соседства в выбранном пространстве.</p>}
                  </div>
                </details>
              )
            })}
          </div>
        </>
      )}

      {phase === 'ready' && structure?.skills.length === 0 && <Card><CardContent className="p-5"><EmptyState title="Навыки не найдены" hint="Нет проектов с активными версиями для семейной карты." /></CardContent></Card>}
    </div>
  )
}
