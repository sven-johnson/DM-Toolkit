import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCampaignId } from '../context/CampaignContext'
import { useDefaultGMProfile } from '../hooks/useMonsterFactory'
import { usePlannedCombats } from '../hooks/usePlannedCombat'
import { QuickstartWizard } from '../components/PlannedCombat/QuickstartWizard'
import './PlannedCombatListPage.css'

const PER_PAGE = 20

export function PlannedCombatListPage() {
  const navigate = useNavigate()
  const campaignId = useCampaignId()
  const { data: defaultProfile } = useDefaultGMProfile()
  const [page, setPage] = useState(1)
  const [wizardOpen, setWizardOpen] = useState(false)

  const { data, isLoading, isError } = usePlannedCombats({ campaign_id: campaignId, page, per_page: PER_PAGE })
  const items = data?.items ?? []
  const total = data?.total ?? 0
  const maxPage = Math.max(1, Math.ceil(total / PER_PAGE))

  return (
    <div className="page">
      <div className="page-header">
        <h1>Planned Combats</h1>
        <div className="pcl-header-actions">
          <Link to="/planned-combats/templates" className="btn-ghost">Manage Templates</Link>
          <button type="button" className="btn-ghost" onClick={() => setWizardOpen(true)}>
            Quickstart
          </button>
          <button type="button" className="btn-primary" onClick={() => navigate('/planned-combats/new')}>
            + New Combat
          </button>
        </div>
      </div>

      {isError && <div className="status-text error">Failed to load planned combats.</div>}
      {isLoading && <div className="status-text">Loading…</div>}

      {!isLoading && !isError && items.length === 0 && (
        <p className="empty-state">No planned combats yet. Start one from scratch or use Quickstart.</p>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <>
          <ul className="pcl-list">
            {items.map((c) => (
              <li key={c.id}>
                <Link to={`/planned-combats/${c.id}`} className="pcl-card">
                  <span className="pcl-card-title">{c.name}</span>
                  <span className="pcl-card-stats">
                    {c.total_monster_count} monster{c.total_monster_count === 1 ? '' : 's'} · ~
                    {c.expected_rounds.toFixed(0)} rounds · party {c.party_size} (avg lvl {c.party_avg_level})
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="pcl-pagination">
            <span>Showing {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, total)} of {total}</span>
            <div className="pcl-page-btns">
              <button type="button" className="btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                ← Prev
              </button>
              <button type="button" className="btn-ghost" disabled={page >= maxPage} onClick={() => setPage((p) => p + 1)}>
                Next →
              </button>
            </div>
          </div>
        </>
      )}

      {wizardOpen && (
        <QuickstartWizard gmProfileId={defaultProfile?.id ?? null} onClose={() => setWizardOpen(false)} />
      )}
    </div>
  )
}
