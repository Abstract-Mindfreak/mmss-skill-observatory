import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

type SectionVector = {
  projectId: string
  fragmentId: string
  path: string
  title: string | null
  order: number
  vector: number[]
}

type FamilyNode = {
  id: string
  name: string
  skillName: string
  versions: { id: string; label: string }[]
  sectionCount: number
  indexedSectionCount: number
}

type PairMatch = {
  source: string
  target: string
  similarity: number
  sourceSection: { path: string; title: string | null }
  targetSection: { path: string; title: string | null }
}

const PROJECT_PREFIX = 'Исследование навыка — '

function parseVector(value: string, dimensions: number): number[] | null {
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed) || parsed.length !== dimensions) return null
    if (!parsed.every((item) => typeof item === 'number' && Number.isFinite(item))) return null
    return parsed
  } catch {
    return null
  }
}

function cosine(a: number[], b: number[]): number | null {
  if (a.length !== b.length || a.length === 0) return null
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return null
  return Math.max(-1, Math.min(1, dot / Math.sqrt(normA * normB)))
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const requestedTopK = Number.parseInt(url.searchParams.get('topK') ?? '3', 10)
  const topK = Number.isFinite(requestedTopK) ? Math.min(5, Math.max(1, requestedTopK)) : 3

  const projects = await db.project.findMany({
    where: { name: { startsWith: PROJECT_PREFIX } },
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      documents: {
        select: {
          versions: {
            where: { isActive: true },
            select: {
              id: true,
              label: true,
              fragments: {
                where: { kind: 'section' },
                select: { id: true, path: true, title: true, order: true },
              },
            },
          },
        },
      },
    },
  })

  const versionsByProject = new Map<string, { id: string; label: string }[]>()
  const sectionCountByProject = new Map<string, number>()
  for (const project of projects) {
    const versions = project.documents.flatMap((document) => document.versions)
    versionsByProject.set(project.id, versions.map(({ id, label }) => ({ id, label })))
    sectionCountByProject.set(
      project.id,
      versions.reduce((count, version) => count + version.fragments.length, 0)
    )
  }
  const versionIds = [...versionsByProject.values()].flat().map((version) => version.id)
  const vectorRows = versionIds.length
    ? await db.embeddingVector.findMany({
        where: {
          projectId: { in: projects.map((project) => project.id) },
          versionId: { in: versionIds },
          representation: 'source',
          status: 'ready',
          fragment: { is: { kind: 'section' } },
        },
        select: {
          projectId: true,
          versionId: true,
          model: true,
          dimensions: true,
          formatVersion: true,
          vector: true,
          fragment: { select: { id: true, path: true, title: true, order: true } },
        },
      })
    : []

  // Cosine comparison is meaningful only inside one stored vector space.
  const tupleCounts = new Map<string, number>()
  for (const row of vectorRows) {
    const key = `${row.model}\u0000${row.dimensions}\u0000${row.formatVersion}`
    tupleCounts.set(key, (tupleCounts.get(key) ?? 0) + 1)
  }
  const vectorSpace = [...tupleCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
  const [model, dimensionsText, formatVersionText] = vectorSpace?.split('\u0000') ?? []
  const dimensions = Number(dimensionsText)
  const formatVersion = Number(formatVersionText)
  const compatibleRows = vectorSpace
    ? vectorRows.filter(
        (row) =>
          row.model === model &&
          row.dimensions === dimensions &&
          row.formatVersion === formatVersion
      )
    : []

  const sectionsByProject = new Map<string, SectionVector[]>()
  for (const row of compatibleRows) {
    if (!row.fragment) continue
    const vector = parseVector(row.vector, dimensions)
    if (!vector) continue
    const projectSections = sectionsByProject.get(row.projectId) ?? []
    projectSections.push({
      projectId: row.projectId,
      fragmentId: row.fragment.id,
      path: row.fragment.path,
      title: row.fragment.title,
      order: row.fragment.order,
      vector,
    })
    sectionsByProject.set(row.projectId, projectSections)
  }

  const nodes: FamilyNode[] = projects.map((project) => ({
    id: project.id,
    name: project.name,
    skillName: project.name.slice(PROJECT_PREFIX.length),
    versions: versionsByProject.get(project.id) ?? [],
    sectionCount: sectionCountByProject.get(project.id) ?? 0,
    indexedSectionCount: sectionsByProject.get(project.id)?.length ?? 0,
  }))

  const pairMatches: PairMatch[] = []
  for (let i = 0; i < projects.length; i++) {
    const left = projects[i]
    const leftVectors = sectionsByProject.get(left.id) ?? []
    if (!leftVectors.length) continue
    for (let j = i + 1; j < projects.length; j++) {
      const right = projects[j]
      const rightVectors = sectionsByProject.get(right.id) ?? []
      if (!rightVectors.length) continue
      let best: PairMatch | null = null
      for (const leftSection of leftVectors) {
        for (const rightSection of rightVectors) {
          const similarity = cosine(leftSection.vector, rightSection.vector)
          if (similarity === null) continue
          if (!best || similarity > best.similarity) {
            best = {
              source: left.id,
              target: right.id,
              similarity,
              sourceSection: { path: leftSection.path, title: leftSection.title },
              targetSection: { path: rightSection.path, title: rightSection.title },
            }
          }
        }
      }
      if (best) pairMatches.push(best)
    }
  }

  const rankedByProject = new Map<string, PairMatch[]>()
  for (const pair of pairMatches) {
    rankedByProject.set(pair.source, [...(rankedByProject.get(pair.source) ?? []), pair])
    rankedByProject.set(pair.target, [...(rankedByProject.get(pair.target) ?? []), pair])
  }
  for (const [projectId, pairs] of rankedByProject) {
    rankedByProject.set(
      projectId,
      pairs
        .sort((a, b) => b.similarity - a.similarity || a.source.localeCompare(b.source) || a.target.localeCompare(b.target))
        .slice(0, topK)
    )
  }
  const selectedPairKeys = new Set(
    [...rankedByProject.values()].flat().map((pair) => [pair.source, pair.target].sort().join('|'))
  )
  const edges = pairMatches
    .filter((pair) => selectedPairKeys.has([pair.source, pair.target].sort().join('|')))
    .map((pair) => {
      const key = [pair.source, pair.target].sort().join('|')
      const mutual =
        (rankedByProject.get(pair.source) ?? []).some((candidate) => [candidate.source, candidate.target].sort().join('|') === key) &&
        (rankedByProject.get(pair.target) ?? []).some((candidate) => [candidate.source, candidate.target].sort().join('|') === key)
      return { id: key, ...pair, mutual }
    })
    .sort((a, b) => b.similarity - a.similarity)

  return NextResponse.json({
    nodes,
    edges,
    topK,
    vectorSpace: vectorSpace ? { model, dimensions, formatVersion } : null,
    method: 'Для каждой пары проектов найдена наиболее близкая пара векторизованных разделов source; показано объединение top-N соседей каждого проекта.',
    limitations: [
      'Линии вычисляются при открытии карты; они не являются сохранёнными SemanticRelation и не меняют исследовательские данные.',
      'Сходство векторов разделов не доказывает эквивалентность, влияние или логическую зависимость.',
      'Сопоставляются только ready-векторы разделов в одном сохранённом пространстве model/dimensions/formatVersion; остальные фрагменты не участвуют.',
    ],
  })
}
