import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { HitChanceCell } from '../components/PlannedCombat/HitChanceCell'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function renderCell(overrides: Partial<Parameters<typeof HitChanceCell>[0]> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onSuggest = vi.fn()
  const defaults = {
    ruleSystemId: 1, attackBonus: 6, defense: 15, targetHitChancePct: 55,
    label: 'Party hits about', suggestLabel: 'Suggest AC', direction: 'suggest-defense' as const,
    onSuggest,
  }
  render(
    <QueryClientProvider client={qc}>
      <HitChanceCell {...defaults} {...overrides} />
    </QueryClientProvider>,
  )
  return { onSuggest }
}

test('shows the hit chance from the API versus the target', async () => {
  server.use(
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.6 })),
  )
  renderCell()
  await waitFor(() => {
    expect(screen.getByText(/Party hits about 60% \(target 55%\)/)).toBeInTheDocument()
  })
})

test('shows a placeholder before the hit chance has loaded', () => {
  server.use(http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => new Promise(() => {})))
  renderCell()
  expect(screen.getByText(/Party hits about — \(target 55%\)/)).toBeInTheDocument()
})

test('clicking Suggest AC calls suggest-defense and reports the result', async () => {
  server.use(
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.6 })),
    http.get(`${BASE}/api/v1/rule-systems/:id/suggest-defense`, () => HttpResponse.json({ defense: 14 })),
  )
  const { onSuggest } = renderCell()
  fireEvent.click(screen.getByRole('button', { name: 'Suggest AC' }))
  await waitFor(() => expect(onSuggest).toHaveBeenCalledWith(14))
})

test('clicking Suggest bonus calls suggest-attack-bonus and reports the result', async () => {
  server.use(
    http.get(`${BASE}/api/v1/rule-systems/:id/hit-chance`, () => HttpResponse.json({ hit_chance: 0.5 })),
    http.get(`${BASE}/api/v1/rule-systems/:id/suggest-attack-bonus`, () => HttpResponse.json({ attack_bonus: 7 })),
  )
  const { onSuggest } = renderCell({
    label: 'Hits average party AC about', suggestLabel: 'Suggest bonus', direction: 'suggest-attack-bonus',
  })
  fireEvent.click(screen.getByRole('button', { name: 'Suggest bonus' }))
  await waitFor(() => expect(onSuggest).toHaveBeenCalledWith(7))
})
