import { usePersist } from '../lib/hooks.ts'
import { LabHead } from '../lib/ui.tsx'
import { Warp } from './frontiers/Warp.tsx'
import { Wormhole } from './frontiers/Wormhole.tsx'
import { Hawking } from './frontiers/Hawking.tsx'
import { Chirp } from './frontiers/Chirp.tsx'
import { Ppn } from './frontiers/Ppn.tsx'

const SCENES = [
  ['warp', 'Warp bubble', Warp],
  ['wormhole', 'Wormhole time machine', Wormhole],
  ['hawking', 'Hawking light', Hawking],
  ['chirp', 'Gravitational chirp', Chirp],
  ['ppn', 'Testing GR', Ppn],
] as const

type Scene = (typeof SCENES)[number][0]

export default function Frontiers() {
  const [scene, setScene] = usePersist<Scene>('fr.scene', 'warp')
  const active = SCENES.find((s) => s[0] === scene) ?? SCENES[0]
  const View = active[2]
  return (
    <div className="lab">
      <LabHead
        kicker="Frontiers"
        title="Where relativity runs out of road"
        lede="Hypotheses researchers actually argue about: faster-than-light bubbles, time machines built from twin paradoxes, black holes that glow and die, the chirp of merging holes, and the measurements that box in every rival to Einstein. Each scene is computed by the engine and says which approximation it uses."
      />
      <div className="scene-tabs" role="tablist" aria-label="Frontier scenes">
        {SCENES.map(([id, name]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`fr-tab-${id}`}
            aria-selected={id === scene}
            aria-controls="fr-panel"
            className="scene-tab"
            onClick={() => setScene(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="fr-panel" aria-labelledby={`fr-tab-${active[0]}`}>
        <View key={active[0]} />
      </div>
    </div>
  )
}
