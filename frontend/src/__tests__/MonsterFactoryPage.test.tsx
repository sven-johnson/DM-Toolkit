import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { MemoryRouter } from 'react-router-dom'
import { MonsterFactoryPage } from '../pages/MonsterFactory'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function renderPage() {
  server.use(
    http.get(`${BASE}/monster-factory/profiles`, () => HttpResponse.json([
      { id: 'gm-1', name: 'Default', is_default: true },
    ])),
    http.get(`${BASE}/monster-factory/profiles/presets`, () => HttpResponse.json([])),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <MonsterFactoryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

test('shows GM Settings with links to Planned Combats and Monsters', async () => {
  renderPage()
  await waitFor(() => screen.getByText('GM Settings'))
  expect(screen.getByRole('link', { name: 'Planned Combats' })).toHaveAttribute('href', '/planned-combats')
  expect(screen.getByRole('link', { name: 'Monsters' })).toHaveAttribute('href', '/monsters')
})

test('Manage Profiles opens the GM profile modal', async () => {
  renderPage()
  await waitFor(() => screen.getByText('Manage Profiles'))
  fireEvent.click(screen.getByText('Manage Profiles'))
  await waitFor(() => expect(screen.getByText('GM Profiles')).toBeInTheDocument())
})
