import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useCampaignIdMaybe, useCampaignRole } from '../context/CampaignContext'
import { useCurrentUser } from '../hooks/useCurrentUser'

interface NavGroupProps {
  label: string
  children: ReactNode
}

function NavGroup({ label, children }: NavGroupProps) {
  const [open, setOpen] = useState(true)
  return (
    <div className="sidenav-group">
      <button
        type="button"
        className="sidenav-group-label"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
      >
        <span className={`sidenav-chevron${open ? '' : ' sidenav-chevron--collapsed'}`}>▾</span>
        {label}
      </button>
      {open && <div className="sidenav-group-links">{children}</div>}
    </div>
  )
}

export function Nav() {
  const location = useLocation()
  const navigate = useNavigate()
  const campaignId = useCampaignIdMaybe()
  const campaignRole = useCampaignRole()
  const { data: currentUser } = useCurrentUser()

  const isAdmin = currentUser?.is_admin ?? false
  const canSeeFullMenu = isAdmin || campaignRole === 'owner' || campaignRole === 'game_master'

  function isActive(path: string): boolean {
    return location.pathname.startsWith(path)
  }

  function handleLogout() {
    localStorage.removeItem('auth_token')
    navigate('/login')
  }

  function navLink(to: string, label: string, title?: string) {
    return (
      <Link to={to} className={`nav-link${isActive(to) ? ' active' : ''}`} title={title}>
        {label}
      </Link>
    )
  }

  return (
    <nav className="sidenav">
      <Link to="/" className="nav-brand">DM Toolkit</Link>

      {campaignId && (
        <div className="sidenav-groups">
          <NavGroup label="Magic Notebook">
            {canSeeFullMenu && navLink('/sessions', 'Sessions')}
            {canSeeFullMenu && navLink('/storylines', 'Storylines')}
            {canSeeFullMenu && navLink('/characters', 'Characters')}
            {navLink('/locations', 'Locations')}
            {navLink('/wiki', 'Wiki')}
          </NavGroup>

          <NavGroup label="Combat Planner">
            {canSeeFullMenu && navLink('/planned-combats', 'Planned Combats')}
            {canSeeFullMenu && navLink('/monsters', 'Monsters')}
            {navLink('/download', 'Download VTT', 'Download the VTT desktop app')}
          </NavGroup>
        </div>
      )}

      <div className="sidenav-bottom">
        {navLink('/settings', 'Settings')}
        <button className="nav-link nav-logout" type="button" onClick={handleLogout}>
          Log out
        </button>
      </div>
    </nav>
  )
}
