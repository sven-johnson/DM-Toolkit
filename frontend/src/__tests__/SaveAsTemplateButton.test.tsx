import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { SaveAsTemplateButton } from '../components/PlannedCombat/SaveAsTemplateButton'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function renderButton() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <SaveAsTemplateButton encounterId="enc-1" />
    </QueryClientProvider>,
  )
}

test('saving posts the name and shows a confirmation', async () => {
  let saved: Record<string, unknown> | null = null
  server.use(
    http.post(`${BASE}/monster-factory/encounters/:id/save-as-template`, async ({ request }) => {
      saved = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ id: 'tmpl-1', name: 'My Template' }, { status: 201 })
    }),
  )
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Save as template' }))
  fireEvent.change(screen.getByLabelText('Template name'), { target: { value: 'My Template' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(saved).toEqual({ name: 'My Template' }))
  await waitFor(() => expect(screen.getByText('Saved as "My Template".')).toBeInTheDocument())
})

test('Save is disabled until a name is entered', () => {
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Save as template' }))
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
})

test('Cancel closes the form', () => {
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Save as template' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Save as template' })).toBeInTheDocument()
})
