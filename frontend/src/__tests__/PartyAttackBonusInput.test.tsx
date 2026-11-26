import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { PartyAttackBonusInput } from '../components/PlannedCombat/PartyAttackBonusInput'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

test('editing the value autosaves party_avg_attack_bonus', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.put(`${BASE}/monster-factory/encounters/:id`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({})
    }),
  )
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <PartyAttackBonusInput encounterId="enc-1" />
    </QueryClientProvider>,
  )

  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '5' } })
  await waitFor(() => expect(saved).toEqual({ party_avg_attack_bonus: 5 }), { timeout: 2000 })
})
