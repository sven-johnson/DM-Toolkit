import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMonsterLibraryList } from '../hooks/useMonsterLibrary'
import './MonsterLibraryListPage.css'

const PER_PAGE = 20

export function MonsterLibraryListPage() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [tag, setTag] = useState('')
  const [includeLocal, setIncludeLocal] = useState(false)
  const [page, setPage] = useState(1)

  const { data, isLoading, isError } = useMonsterLibraryList({
    q: q || undefined,
    tag: tag || undefined,
    include_local: includeLocal || undefined,
    page,
    per_page: PER_PAGE,
  })

  const items = data?.items ?? []
  const total = data?.total ?? 0
  const maxPage = Math.max(1, Math.ceil(total / PER_PAGE))

  return (
    <div className="page">
      <div className="page-header">
        <h1>Monsters</h1>
        <button className="btn-primary" type="button" onClick={() => navigate('/monsters/new')}>
          + New Monster
        </button>
      </div>

      <div className="ml-filter-bar">
        <input
          className="input"
          style={{ flex: '1', minWidth: '140px', maxWidth: '260px' }}
          placeholder="Search monsters…"
          value={q}
          onChange={(e) => { setQ(e.target.value); setPage(1) }}
        />
        <input
          className="input"
          style={{ width: '160px' }}
          placeholder="Filter by tag…"
          value={tag}
          onChange={(e) => { setTag(e.target.value); setPage(1) }}
        />
        <label className="ml-checkbox-label">
          <input
            type="checkbox"
            checked={includeLocal}
            onChange={(e) => { setIncludeLocal(e.target.checked); setPage(1) }}
          />
          Include combat-local monsters
        </label>
      </div>

      {isError && <div className="status-text error">Failed to load monsters.</div>}
      {isLoading && <div className="status-text">Loading…</div>}

      {!isLoading && !isError && items.length === 0 && (
        <p className="empty-state">No monsters yet. Create one to get started.</p>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <>
          <div className="ml-grid">
            {items.map((m) => (
              <Link key={m.id} to={`/monsters/${m.id}`} className="ml-card">
                {m.image_url ? (
                  <img
                    src={m.image_url}
                    alt=""
                    className="ml-card-image"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none' }}
                  />
                ) : (
                  <div className="ml-card-image ml-card-image--placeholder" aria-hidden="true">🐉</div>
                )}
                <div className="ml-card-body">
                  <div className="ml-card-header">
                    <span className="ml-card-title">{m.name}</span>
                    {!m.is_saved_template && <span className="ml-local-badge">Local</span>}
                  </div>
                  {m.tags.length > 0 && (
                    <div className="ml-card-tags">
                      {m.tags.slice(0, 4).map((t) => (
                        <span key={t} className="ml-card-tag">{t}</span>
                      ))}
                      {m.tags.length > 4 && <span className="ml-card-tag">+{m.tags.length - 4}</span>}
                    </div>
                  )}
                  <div className="ml-card-stats">
                    <span>HP {m.hp}</span>
                    <span>AC {m.ac}</span>
                    <span>{m.damage_per_round !== null ? `${m.damage_per_round.toFixed(1)} dmg/round` : 'No damage defined'}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <div className="ml-pagination">
            <span>
              Showing {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, total)} of {total}
            </span>
            <div className="ml-page-btns">
              <button
                type="button"
                className="btn-ghost"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Prev
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={page >= maxPage}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
