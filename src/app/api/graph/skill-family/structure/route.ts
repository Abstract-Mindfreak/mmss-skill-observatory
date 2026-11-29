import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { buildGraph } from '@/lib/graph'

const PROJECT_PREFIX = 'Исследование навыка — '

export async function GET() {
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
                orderBy: { order: 'asc' },
                select: { id: true, path: true, title: true, order: true },
              },
            },
          },
        },
      },
    },
  })

  const graphs = await Promise.all(
    projects.flatMap((project) =>
      project.documents.flatMap((document) =>
        document.versions.map(async (version) => ({
          projectId: project.id,
          skillName: project.name.slice(PROJECT_PREFIX.length),
          versionId: version.id,
          versionLabel: version.label,
          sections: version.fragments,
          graph: await buildGraph(version.id),
        }))
      )
    )
  )

  const nodes = graphs.flatMap(({ projectId, skillName, versionId, graph }) =>
    (graph?.nodes ?? []).map((node) => ({
      ...node,
      id: `${projectId}:${node.id}`,
      fragmentId: node.id,
      projectId,
      skillName,
      versionId,
    }))
  )
  const edges = graphs.flatMap(({ projectId, graph }) =>
    (graph?.edges ?? []).map((edge) => ({
      ...edge,
      id: `${projectId}:${edge.id}`,
      source: `${projectId}:${edge.source}`,
      target: `${projectId}:${edge.target}`,
      projectId,
    }))
  )

  return NextResponse.json({
    skills: graphs.map(({ projectId, skillName, versionId, versionLabel, sections }) => ({
      projectId,
      skillName,
      versionId,
      versionLabel,
      sections,
    })),
    nodes,
    edges,
    versionsWithGraph: graphs.filter(({ graph }) => graph !== null).length,
    versionCount: graphs.length,
    provenance: 'Сохранённый локальный structural analysis и существующие сценарии/расхождения; только чтение.',
    limitations: [
      'Цвета узлов и связей показывают типы существующей локальной карты навыка.',
      'Эти связи построены эвристически из структуры и текста; они не являются доказанными логическими зависимостями.',
      'Связи между разными навыками остаются отдельным слоем: это вычисляемое векторное сходство разделов, а не GraphEdge.',
    ],
  })
}
