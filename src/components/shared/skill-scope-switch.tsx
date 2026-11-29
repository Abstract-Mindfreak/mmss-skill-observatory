'use client'

import { Button } from '@/components/ui/button'
import { useStore } from '@/lib/store'

/** Shared, persisted scope for the existing single-skill and family map views. */
export function SkillScopeSwitch() {
  const scope = useStore((state) => state.networkScope)
  const setScope = useStore((state) => state.setNetworkScope)

  return (
    <div role="group" aria-label="Область карты" className="inline-flex items-center rounded-md border p-0.5">
      <Button
        type="button"
        size="sm"
        variant={scope === 'skill' ? 'secondary' : 'ghost'}
        aria-pressed={scope === 'skill'}
        onClick={() => setScope('skill')}
        className="h-7 px-2 text-xs"
      >
        Один навык
      </Button>
      <Button
        type="button"
        size="sm"
        variant={scope === 'family' ? 'secondary' : 'ghost'}
        aria-pressed={scope === 'family'}
        onClick={() => setScope('family')}
        className="h-7 px-2 text-xs"
      >
        Семейство MMSS
      </Button>
    </div>
  )
}
