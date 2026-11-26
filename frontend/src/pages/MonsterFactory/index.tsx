import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useGMProfiles, useDefaultGMProfile } from '../../hooks/useMonsterFactory'
import { GMProfileModal } from '../../components/MonsterFactory/GMProfileModal'
import './MonsterFactory.css'

/** GM profile (settings/presets) management. The old "Create Encounter" wizard
 * and "Saved Encounters"/"Monster Templates" lists that used to live here were
 * removed (Combat Planner rework Task 4.9) -- /planned-combats and /monsters
 * are now the primary surfaces for building combats and managing monsters.
 * This page survives only because GM profile management has no other home
 * yet; the old wizard component itself is still retained, unreachable from
 * here, for SceneCard's "Create with Monster Factory" button until Task 5.1
 * replaces that with the Planned Combat builder. */
export function MonsterFactoryPage() {
  const { data: profiles = [], isLoading: profilesLoading } = useGMProfiles()
  const { data: defaultProfile } = useDefaultGMProfile()

  const [selectedProfileId, setSelectedProfileId] = useState<string>('')
  const [profileModalOpen, setProfileModalOpen] = useState(false)

  const resolvedProfileId = selectedProfileId || defaultProfile?.id || ''

  return (
    <div className="mf-page">
      <div className="mf-header">
        <h1 className="mf-title">GM Settings</h1>

        <div className="mf-profile-controls">
          <span className="mf-profile-label">GM Profile:</span>
          <select
            className="mf-profile-select"
            value={resolvedProfileId}
            onChange={(e) => setSelectedProfileId(e.target.value)}
            disabled={profilesLoading}
            aria-label="Select GM profile"
          >
            {profilesLoading && <option value="">Loading…</option>}
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.is_default ? ' (default)' : ''}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="mf-manage-link"
            onClick={() => setProfileModalOpen(true)}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
          >
            Manage Profiles
          </button>
        </div>
      </div>

      <p className="mf-redirect-note">
        Looking to build a combat or manage monsters? Those moved to{' '}
        <Link to="/planned-combats">Planned Combats</Link> and <Link to="/monsters">Monsters</Link>.
      </p>

      <GMProfileModal
        isOpen={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        onProfileChange={(id) => setSelectedProfileId(id)}
      />
    </div>
  )
}
