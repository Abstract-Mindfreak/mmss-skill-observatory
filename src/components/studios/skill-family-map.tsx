'use client'

import * as React from 'react'
import { ArrowLeft, Network, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { SectionHeader } from '@/components/shared/misc'
import { EmptyState, ErrorState, LoadingState } from '@/components/shared/states'
import type { GraphEdgeKind, GraphNodeKind } from '@/lib/types'
import { EDGE_KIND_ORDER, EDGE_KIND_VISUALS, NODE_KIND_ORDER, NODE_KIND_COLORS } from '@/components/studios/graph/graph-theme'
import { GRAPH_EDGE_KIND_TITLES, GRAPH_NODE_KIND_TITLES } from '@/lib/types'

type FamilyNode = {
  id: string
  name: string
  skillName: string
  versions: { id: string; label: string }[]
  sectionCount: number
  indexedSectionCount: number
}

type FamilyEdge = {
  id: string
  source: string
  target: string
  similarity: number
  mutual: boolean
  sourceSection: { path: string; title: string | null }
  targetSection: { path: string; title: string | null }
}

type FamilyGraph = {
  nodes: FamilyNode[]
  edges: FamilyEdge[]
  topK: number
  vectorSpace: { model: string; dimensions: number; formatVersion: number } | null
  method: string
  limitations: string[]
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
  nodes: StructureNode[]
  edges: StructureEdge[]
  versionsWithGraph: number
  versionCount: number
  provenance: string
  limitations: string[]
}

type Props = { onBack: () => void; backLabel?: string }

async function fetchFamilyGraph(topK: number): Promise<FamilyGraph> {
  const response = await fetch(`/api/graph/skill-family?topK=${topK}`, { cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`)
  return body as FamilyGraph
}

async function fetchStructureGraph(): Promise<StructureGraph> {
  const response = await fetch('/api/graph/skill-family/structure', { cache: 'no-store' })
  const body = await response.json().catch(() => null)
  if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`)
  return body as StructureGraph
}

const CLUSTER_W = 292
const CLUSTER_H = 278
const CLUSTER_COLS = 5
const CLUSTER_GAP_X = 28
const CLUSTER_GAP_Y = 24
const DOT_COLS = 14
const DOT_GAP_X = 18
const DOT_GAP_Y = 13

export function SkillFamilyMap({ onBack, backLabel = 'Карта текущего навыка' }: Props) {
  const [data, setData] = React.useState<FamilyGraph | null>(null)
  const [structure, setStructure] = React.useState<StructureGraph | null>(null)
  const [topK, setTopK] = React.useState(3)
  const [phase, setPhase] = React.useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = React.useState('')
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [selectedEdgeId, setSelectedEdgeId] = React.useState<string | null>(null)
  const [reloadCount, setReloadCount] = React.useState(0)
  const [enabledNodeKinds, setEnabledNodeKinds] = React.useState<Set<GraphNodeKind>>(() => new Set(NODE_KIND_ORDER))
  const [enabledEdgeKinds, setEnabledEdgeKinds] = React.useState<Set<GraphEdgeKind>>(() => new Set(EDGE_KIND_ORDER.filter((kind) => kind !== 'repeats')))
  const [selectedStructureNodeId, setSelectedStructureNodeId] = React.useState<string | null>(null)
  const [selectedStructureEdgeId, setSelectedStructureEdgeId] = React.useState<string | null>(null)
  const requestId = React.useRef(0)

  React.useEffect(() => {
    const currentRequest = ++requestId.current
    void Promise.all([fetchFamilyGraph(topK), fetchStructureGraph()]).then(([body, structuralBody]) => {
      if (requestId.current !== currentRequest) return
      setData(body as FamilyGraph)
      setStructure(structuralBody)
      setPhase('ready')
      setSelectedNodeId(null)
      setSelectedEdgeId(null)
      setSelectedStructureNodeId(null)
      setSelectedStructureEdgeId(null)
    }).catch((cause: unknown) => {
      if (requestId.current !== currentRequest) return
      setError(cause instanceof Error ? cause.message : 'Не удалось загрузить карту семейства')
      setPhase('error')
    })
    return () => { requestId.current++ }
  }, [topK, reloadCount])

  const positions = React.useMemo(() => {
    const map = new Map<string, { x: number; y: number }>()
    for (const [index, node] of (data?.nodes ?? []).entries()) {
      map.set(node.id, {
        x: 24 + (index % CLUSTER_COLS) * (CLUSTER_W + CLUSTER_GAP_X) + CLUSTER_W / 2,
        y: 24 + Math.floor(index / CLUSTER_COLS) * (CLUSTER_H + CLUSTER_GAP_Y) + 20,
      })
    }
    return map
  }, [data?.nodes])

  const nodeById = React.useMemo(() => new Map((data?.nodes ?? []).map((node) => [node.id, node])), [data?.nodes])
  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null
  const selectedEdge = (data?.edges ?? []).find((edge) => edge.id === selectedEdgeId) ?? null
  const totalSections = (data?.nodes ?? []).reduce((total, node) => total + node.sectionCount, 0)
  const indexedSections = (data?.nodes ?? []).reduce((total, node) => total + node.indexedSectionCount, 0)
  const structureNodesByProject = React.useMemo(() => {
    const grouped = new Map<string, StructureNode[]>()
    for (const node of structure?.nodes ?? []) {
      if (!enabledNodeKinds.has(node.kind)) continue
      grouped.set(node.projectId, [...(grouped.get(node.projectId) ?? []), node])
    }
    return grouped
  }, [structure?.nodes, enabledNodeKinds])
  const structurePositions = React.useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>()
    for (const [projectIndex, project] of (data?.nodes ?? []).entries()) {
      const projectNodes = structureNodesByProject.get(project.id) ?? []
      const clusterX = 24 + (projectIndex % CLUSTER_COLS) * (CLUSTER_W + CLUSTER_GAP_X)
      const clusterY = 24 + Math.floor(projectIndex / CLUSTER_COLS) * (CLUSTER_H + CLUSTER_GAP_Y)
      projectNodes.forEach((node, nodeIndex) => {
        positions.set(node.id, {
          x: clusterX + 20 + (nodeIndex % DOT_COLS) * DOT_GAP_X,
          y: clusterY + 66 + Math.floor(nodeIndex / DOT_COLS) * DOT_GAP_Y,
        })
      })
    }
    return positions
  }, [data?.nodes, structureNodesByProject])
  const structureNodeById = React.useMemo(() => new Map((structure?.nodes ?? []).map((node) => [node.id, node])), [structure?.nodes])
  const renderableStructureEdges = React.useMemo(() => (structure?.edges ?? []).filter((edge) =>
    structurePositions.has(edge.source) && structurePositions.has(edge.target)
  ), [structure?.edges, structurePositions])
  const visibleStructureEdges = React.useMemo(() => renderableStructureEdges.filter((edge) => enabledEdgeKinds.has(edge.kind)), [renderableStructureEdges, enabledEdgeKinds])
  const renderableAllEdges = React.useMemo(() => (structure?.edges ?? []).filter((edge) => structureNodeById.has(edge.source) && structureNodeById.has(edge.target)).length, [structure?.edges, structureNodeById])
  const selectedStructureNode = selectedStructureNodeId ? structureNodeById.get(selectedStructureNodeId) ?? null : null
  const selectedStructureEdge = visibleStructureEdges.find((edge) => edge.id === selectedStructureEdgeId) ?? null
  const clusterColumns = Math.min(CLUSTER_COLS, Math.max(1, data?.nodes.length ?? 1))
  const clusterRows = Math.max(1, Math.ceil((data?.nodes.length ?? 0) / CLUSTER_COLS))
  const mapWidth = 48 + clusterColumns * CLUSTER_W + Math.max(0, clusterColumns - 1) * CLUSTER_GAP_X
  const mapHeight = 48 + clusterRows * CLUSTER_H + Math.max(0, clusterRows - 1) * CLUSTER_GAP_Y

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

  return (
    <div className="space-y-4 py-2">
      <SectionHeader
        title={
          <span className="flex items-center gap-2">
            <Network className="size-5 text-primary" aria-hidden />
            Семейство MMSS
          </span>
        }
        description="Общая карта исследований навыков: внутри карточек — существующие узлы правил и типы связей каждого проекта, между карточками — вычисляемое сходство сохранённых векторов разделов."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Ближайших связей на навык
              <select
                className="h-9 rounded-md border bg-background px-2 text-sm text-foreground"
                value={topK}
                onChange={(event) => {
                  setPhase('loading')
                  setError('')
                  setTopK(Number(event.target.value))
                }}
                aria-label="Число ближайших связей на навык"
              >
                {[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <Button size="sm" variant="outline" onClick={() => { setPhase('loading'); setError(''); setReloadCount((count) => count + 1) }} disabled={phase === 'loading'}>
              <RefreshCw className="mr-1.5 size-3.5" aria-hidden /> Обновить карту
            </Button>
            <Button size="sm" variant="outline" onClick={onBack}>
              <ArrowLeft className="mr-1.5 size-3.5" aria-hidden /> {backLabel}
            </Button>
          </div>
        }
      />

      {phase === 'loading' && <Card><CardContent className="p-5"><LoadingState label="Загружаем сохранённые векторные сходства и локальные графы навыков…" /></CardContent></Card>}
      {phase === 'error' && <ErrorState error={error} title="Общая карта не загрузилась" onRetry={() => { setPhase('loading'); setError(''); setReloadCount((count) => count + 1) }} />}

      {phase === 'ready' && data && (
        <>
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium">
                  {data.nodes.length} навыков · {structure?.nodes.length ?? 0} локальных узлов · {structure?.edges.length ?? 0} записей локальных GraphEdge · {data.edges.length} межскилловых сходств в top‑{data.topK}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0.5 w-6 bg-orange-500" /> взаимный top‑{data.topK}</span>
                  <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0.5 w-6 border-t-2 border-dashed border-sky-400" /> top‑{data.topK} хотя бы для одного проекта</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Покрытие сравниваемых разделов: {indexedSections} из {totalSections}. Структурные графы загружены для {structure?.versionsWithGraph ?? 0} из {structure?.versionCount ?? 0} активных версий. В выборке — существующие проекты исследований навыков, включая отдельно добавленный risk-surfacing.</p>
              {data.vectorSpace && (
                <p className="text-xs text-muted-foreground">
                  Сопоставимое пространство векторов: <span className="font-mono text-foreground">{data.vectorSpace.model}</span> · {data.vectorSpace.dimensions} измерений · формат {data.vectorSpace.formatVersion}.
                </p>
              )}
              {!data.vectorSpace && <p className="text-sm text-amber-600">Нет совместимых сохранённых векторов разделов для сопоставления.</p>}
              <div className="rounded-lg border bg-background/40 p-3">
                <p className="text-xs font-medium">Семейства узлов — цвет маркера</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {NODE_KIND_ORDER.map((kind) => {
                    const active = enabledNodeKinds.has(kind)
                    return <button key={kind} type="button" aria-pressed={active} onClick={() => toggleNodeKind(kind)} className={`rounded-full border px-2 py-1 text-[11px] ${active ? 'border-foreground/30 bg-secondary text-secondary-foreground' : 'text-muted-foreground opacity-60'}`}><i className="mr-1 inline-block size-2 rounded-full" style={{ backgroundColor: NODE_KIND_COLORS[kind] }} />{GRAPH_NODE_KIND_TITLES[kind]}</button>
                  })}
                </div>
                <p className="mt-3 text-xs font-medium">Типы локальных связей — цвет и линия</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {EDGE_KIND_ORDER.map((kind) => {
                    const active = enabledEdgeKinds.has(kind)
                    const count = renderableStructureEdges.filter((edge) => edge.kind === kind).length
                    const totalCount = structure?.edges.filter((edge) => edge.kind === kind).length ?? 0
                    return <button key={kind} type="button" aria-pressed={active} onClick={() => toggleEdgeKind(kind)} disabled={totalCount === 0} className={`rounded-full border px-2 py-1 text-[11px] disabled:opacity-35 ${active ? 'border-foreground/30 bg-secondary text-secondary-foreground' : 'text-muted-foreground opacity-60'}`}><i className="mr-1 inline-block w-4 align-middle border-t-2" style={{ borderColor: EDGE_KIND_VISUALS[kind].color, borderStyle: EDGE_KIND_VISUALS[kind].dash ? 'dashed' : 'solid' }} />{GRAPH_EDGE_KIND_TITLES[kind]} · {count}/{totalCount}</button>
                  })}
                </div>
                <p className="mt-2 text-[11px] text-muted-foreground">Сейчас показано {visibleStructureEdges.length} локальных связей. Из {structure?.edges.length ?? 0} записей графа {Math.max(0, (structure?.edges.length ?? 0) - renderableAllEdges)} не отрисованы, потому что один из их концов не входит в набор узлов GraphData. Счётчик в фильтре: отрисовываемые/всего. Повторы по умолчанию скрыты, чтобы не заглушать остальные типы.</p>
              </div>
              <div className="max-h-[min(78vh,980px)] overflow-auto rounded-lg border bg-background/40">
                <svg
                  viewBox={`0 0 ${mapWidth} ${mapHeight}`}
                  role="application"
                  aria-label={`Общая карта ${data.nodes.length} навыков MMSS с локальными типизированными связями`}
                  className="h-auto w-full min-w-[1600px]"
                >
                  <defs>
                    {EDGE_KIND_ORDER.map((kind) => <marker key={kind} id={`family-arrow-${kind.replace(/[^a-z0-9]/gi, '-')}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill={EDGE_KIND_VISUALS[kind].color} /></marker>)}
                  </defs>
                  <g aria-label="Векторные сходства">
                    {data.edges.map((edge) => {
                      const a = positions.get(edge.source)
                      const b = positions.get(edge.target)
                      if (!a || !b) return null
                      const dx = b.x - a.x
                      const dy = b.y - a.y
                      const bend = ((parseInt(edge.id.slice(-2), 36) || 0) % 2 ? 1 : -1) * 22
                      const cx = (a.x + b.x) / 2 - (dy / (Math.hypot(dx, dy) || 1)) * bend
                      const cy = (a.y + b.y) / 2 + (dx / (Math.hypot(dx, dy) || 1)) * bend
                      const color = edge.mutual ? '#f97316' : '#38bdf8'
                      const selected = selectedEdgeId === edge.id
                      return (
                        <g key={edge.id}>
                          <path
                            d={`M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}`}
                            fill="none"
                            stroke={color}
                            strokeWidth={selected ? 5 : edge.mutual ? 3.5 : 2.6}
                            strokeDasharray={edge.mutual ? undefined : '8 6'}
                            opacity={selected ? 1 : edge.mutual ? 0.88 : 0.67}
                            pointerEvents="none"
                          >
                            <title>{`${edge.mutual ? 'Взаимный' : 'Односторонний'} top‑${data.topK}; cosine ${edge.similarity.toFixed(3)}`}</title>
                          </path>
                          <circle
                            cx={(a.x + 2 * cx + b.x) / 4}
                            cy={(a.y + 2 * cy + b.y) / 4}
                            r="11"
                            fill="transparent"
                            stroke="transparent"
                            pointerEvents="all"
                            tabIndex={0}
                            role="button"
                            aria-label={`${nodeById.get(edge.source)?.skillName} — ${nodeById.get(edge.target)?.skillName}, сходство ${edge.similarity.toFixed(3)}`}
                            onClick={() => { setSelectedEdgeId(edge.id); setSelectedNodeId(null) }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault()
                                setSelectedEdgeId(edge.id)
                                setSelectedNodeId(null)
                              }
                            }}
                          >
                            <title>{`${edge.mutual ? 'Взаимный' : 'Односторонний'} top‑${data.topK}; cosine ${edge.similarity.toFixed(3)}`}</title>
                          </circle>
                        </g>
                      )
                    })}
                  </g>
                  {data.nodes.map((node, index) => {
                    const x = 24 + (index % CLUSTER_COLS) * (CLUSTER_W + CLUSTER_GAP_X)
                    const y = 24 + Math.floor(index / CLUSTER_COLS) * (CLUSTER_H + CLUSTER_GAP_Y)
                    const selected = selectedNodeId === node.id
                    const skillNodes = structureNodesByProject.get(node.id) ?? []
                    const skillEdges = renderableStructureEdges.filter((edge) => edge.projectId === node.id).length
                    return (
                      <g key={node.id} role="button" tabIndex={0} className="cursor-pointer" aria-label={`${node.name}, ${skillNodes.length} узлов, ${skillEdges} локальных связей`} onClick={() => { setSelectedNodeId(node.id); setSelectedEdgeId(null); setSelectedStructureNodeId(null); setSelectedStructureEdgeId(null) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedNodeId(node.id); setSelectedEdgeId(null); setSelectedStructureNodeId(null); setSelectedStructureEdgeId(null) } }}>
                        <rect x={x} y={y} width={CLUSTER_W} height={CLUSTER_H} rx="10" fill={selected ? 'var(--secondary)' : 'var(--card)'} stroke={selected ? 'var(--primary)' : 'var(--border)'} strokeWidth={selected ? 2.5 : 1.2} />
                        <text x={x + 12} y={y + 19} fill="var(--card-foreground)" fontSize="11" fontWeight="600">{node.skillName.length > 34 ? `${node.skillName.slice(0, 33)}…` : node.skillName}</text>
                        <text x={x + 12} y={y + 37} fill="var(--muted-foreground)" fontSize="9">{skillNodes.length} узлов · {skillEdges} связей между ними · векторы разделов {node.indexedSectionCount}/{node.sectionCount}</text>
                        <title>{node.name}</title>
                      </g>
                    )
                  })}
                  <g aria-label="Сохранённые типизированные связи внутри навыков">
                    {visibleStructureEdges.map((edge) => {
                      const source = structurePositions.get(edge.source)
                      const target = structurePositions.get(edge.target)
                      if (!source || !target) return null
                      const visual = EDGE_KIND_VISUALS[edge.kind]
                      const selected = selectedStructureEdgeId === edge.id
                      const bend = ((edge.id.length % 2) ? 1 : -1) * 4
                      const cx = (source.x + target.x) / 2 + bend
                      const cy = (source.y + target.y) / 2 - bend
                      const marker = `family-arrow-${edge.kind.replace(/[^a-z0-9]/gi, '-')}`
                      return <g key={edge.id}>
                        <path d={`M ${source.x} ${source.y} Q ${cx} ${cy} ${target.x} ${target.y}`} fill="none" stroke={visual.color} strokeWidth={selected ? 2.1 : Math.max(0.65, visual.width * 0.68)} strokeDasharray={visual.dash} opacity={selected ? 1 : edge.kind === 'repeats' ? 0.14 : visual.opacity} markerEnd={`url(#${marker})`} pointerEvents="none" />
                        <circle cx={cx} cy={cy} r="6" fill="transparent" stroke="transparent" pointerEvents="all" tabIndex={0} role="button" aria-label={`${GRAPH_EDGE_KIND_TITLES[edge.kind]}: ${structureNodeById.get(edge.source)?.path} → ${structureNodeById.get(edge.target)?.path}`} onClick={() => { setSelectedStructureEdgeId(edge.id); setSelectedStructureNodeId(null); setSelectedEdgeId(null); setSelectedNodeId(null) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedStructureEdgeId(edge.id); setSelectedStructureNodeId(null); setSelectedEdgeId(null); setSelectedNodeId(null) } }}><title>{`${GRAPH_EDGE_KIND_TITLES[edge.kind]} · ${edge.basis.detail}`}</title></circle>
                      </g>
                    })}
                  </g>
                  <g aria-label="Узлы существующих локальных карт">
                    {(structure?.nodes ?? []).filter((node) => enabledNodeKinds.has(node.kind)).map((node) => {
                      const point = structurePositions.get(node.id)
                      if (!point) return null
                      const selected = selectedStructureNodeId === node.id
                      return <g key={node.id} role="button" tabIndex={0} className="cursor-pointer" aria-label={`${GRAPH_NODE_KIND_TITLES[node.kind]} · ${node.skillName} · ${node.path}`} onClick={() => { setSelectedStructureNodeId(node.id); setSelectedStructureEdgeId(null); setSelectedEdgeId(null); setSelectedNodeId(null) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedStructureNodeId(node.id); setSelectedStructureEdgeId(null); setSelectedEdgeId(null); setSelectedNodeId(null) } }}><circle cx={point.x} cy={point.y} r={selected ? 7 : 5} fill={NODE_KIND_COLORS[node.kind]} stroke={selected ? '#fff' : 'var(--card)'} strokeWidth={selected ? 2.5 : 1} /><title>{`${GRAPH_NODE_KIND_TITLES[node.kind]} · ${node.path} · ${node.label}`}</title></g>
                    })}
                  </g>
                </svg>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">Точки и стрелки внутри карточки навыка — существующие узлы и типизированные связи его карты правил. Линии между карточками — отдельное вычисляемое сходство векторов разделов. {data.method} Это сходство не доказывает эквивалентность или логическую зависимость.</p>
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
            <Card>
              <CardContent className="p-4">
                <h3 className="text-sm font-semibold">Ограничения карты</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
                  {data.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
                  {structure?.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
                  <li>Цвет связи обозначает взаимность top‑N: сплошная оранжевая — связь входит в top‑N обоих проектов; пунктирная голубая — только одного.</li>
                  <li>Стрелки внутри карточек сохраняют направление исходных GraphEdge. Типы узлов и связей применяют исходную палитру карты правил.</li>
                </ul>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-2 p-4">
                <h3 className="text-sm font-semibold">Выбранный объект</h3>
                {selectedStructureEdge ? (
                  <>
                    <p className="text-sm font-medium">{GRAPH_EDGE_KIND_TITLES[selectedStructureEdge.kind]} · {selectedStructureNode?.skillName ?? structureNodeById.get(selectedStructureEdge.source)?.skillName}</p>
                    <p className="text-xs text-muted-foreground">Направление: источник → цель</p>
                    <div className="rounded-md border p-2 text-xs">
                      <p className="font-medium">{structureNodeById.get(selectedStructureEdge.source)?.path} · {structureNodeById.get(selectedStructureEdge.source)?.label}</p>
                      <p className="my-1 text-muted-foreground">↓ {GRAPH_EDGE_KIND_TITLES[selectedStructureEdge.kind]}</p>
                      <p className="font-medium">{structureNodeById.get(selectedStructureEdge.target)?.path} · {structureNodeById.get(selectedStructureEdge.target)?.label}</p>
                    </div>
                    <p className="text-xs text-muted-foreground">Основание в существующем графе: {selectedStructureEdge.basis.type} — {selectedStructureEdge.basis.detail}</p>
                  </>
                ) : selectedStructureNode ? (
                  <>
                    <p className="text-sm font-medium">{GRAPH_NODE_KIND_TITLES[selectedStructureNode.kind]} · {selectedStructureNode.skillName}</p>
                    <p className="text-xs">{selectedStructureNode.label}</p>
                    <p className="text-xs text-muted-foreground">Источник: {selectedStructureNode.path}{selectedStructureNode.sectionTitle ? ` · ${selectedStructureNode.sectionTitle}` : ''}</p>
                    <p className="text-[11px] text-muted-foreground">Фрагмент {selectedStructureNode.fragmentId} · версия {selectedStructureNode.versionId}</p>
                  </>
                ) : selectedEdge ? (
                  <>
                    <p className="text-sm">{nodeById.get(selectedEdge.source)?.skillName} ↔ {nodeById.get(selectedEdge.target)?.skillName}</p>
                    <p className="text-xs text-muted-foreground">Косинусное сходство сохранённых векторов разделов: <strong className="font-mono text-foreground">{selectedEdge.similarity.toFixed(4)}</strong></p>
                    <p className="text-xs">{selectedEdge.mutual ? `Взаимный top‑${data.topK}` : `Входит в top‑${data.topK} хотя бы одного проекта`}</p>
                    <div className="rounded-md border p-2 text-xs">
                      <p className="font-medium">{selectedEdge.sourceSection.path} · {selectedEdge.sourceSection.title ?? 'Раздел без названия'}</p>
                      <p className="my-1 text-muted-foreground">↔</p>
                      <p className="font-medium">{selectedEdge.targetSection.path} · {selectedEdge.targetSection.title ?? 'Раздел без названия'}</p>
                    </div>
                    {data.vectorSpace && <p className="text-[11px] text-muted-foreground">Модель в сохранённых метаданных вектора: <span className="font-mono">{data.vectorSpace.model}</span></p>}
                  </>
                ) : selectedNode ? (
                  <>
                    <p className="text-sm font-medium">{selectedNode.name}</p>
                    <p className="text-xs text-muted-foreground">Активные версии: {selectedNode.versions.length ? selectedNode.versions.map((version) => version.label).join(', ') : 'нет'}</p>
                    <p className="text-xs text-muted-foreground">Векторы разделов: {selectedNode.indexedSectionCount} из {selectedNode.sectionCount}. Полные тексты фрагментов здесь не раскрываются.</p>
                  </>
                ) : (
                  <EmptyState title="Ничего не выбрано" hint="Выберите проект, цветной узел или типизированную стрелку, чтобы увидеть её принадлежность и источник." />
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
