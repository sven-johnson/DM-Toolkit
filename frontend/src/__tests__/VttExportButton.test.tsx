import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { VttExportButton } from '../components/PlannedCombat/VttExportButton'
import { server } from '../test/server'
import { BASE } from '../test/handlers'

function renderButton() {
  return render(<VttExportButton encounterId="enc-1" combatName="Goblin Ambush" />)
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:mock-url')
  URL.revokeObjectURL = vi.fn()
})

test('clicking "Export for VTT" reveals the download options', () => {
  renderButton()
  expect(screen.queryByText('Download JSON')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Export for VTT' }))
  expect(screen.getByText('Download JSON')).toBeInTheDocument()
  expect(screen.getByText('Download .zip (with images)')).toBeInTheDocument()
})

test('Download JSON requests format=json, include_notes=false by default, and triggers a blob download', async () => {
  const captured: { params: URLSearchParams | null } = { params: null }
  server.use(
    http.get(`${BASE}/monster-factory/encounters/enc-1/export/vtt`, ({ request }) => {
      captured.params = new URL(request.url).searchParams
      return HttpResponse.json({ schema_version: 'dmtoolkit.planned_combat.v1', combat: {}, monsters: [] })
    }),
  )
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Export for VTT' }))
  fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }))

  await waitFor(() => expect(captured.params).not.toBeNull())
  expect(captured.params?.get('format')).toBe('json')
  expect(captured.params?.get('include_notes')).toBe('false')
  await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
})

test('checking "Include my DM notes" is reflected in the next download request', async () => {
  const captured: { params: URLSearchParams | null } = { params: null }
  server.use(
    http.get(`${BASE}/monster-factory/encounters/enc-1/export/vtt`, ({ request }) => {
      captured.params = new URL(request.url).searchParams
      return HttpResponse.json({ schema_version: 'dmtoolkit.planned_combat.v1', combat: {}, monsters: [] })
    }),
  )
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Export for VTT' }))
  fireEvent.click(screen.getByLabelText('Include my DM notes'))
  fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }))

  await waitFor(() => expect(captured.params).not.toBeNull())
  expect(captured.params?.get('include_notes')).toBe('true')
})

test('Download .zip requests format=zip', async () => {
  const captured: { params: URLSearchParams | null } = { params: null }
  server.use(
    http.get(`${BASE}/monster-factory/encounters/enc-1/export/vtt`, ({ request }) => {
      captured.params = new URL(request.url).searchParams
      return new HttpResponse(new Blob(['zip-bytes']), { headers: { 'Content-Type': 'application/zip' } })
    }),
  )
  renderButton()
  fireEvent.click(screen.getByRole('button', { name: 'Export for VTT' }))
  fireEvent.click(screen.getByRole('button', { name: 'Download .zip (with images)' }))

  await waitFor(() => expect(captured.params).not.toBeNull())
  expect(captured.params?.get('format')).toBe('zip')
  await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled())
})
