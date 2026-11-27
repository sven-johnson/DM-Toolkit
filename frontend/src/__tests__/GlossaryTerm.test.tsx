import { fireEvent, render, screen } from '@testing-library/react'
import { GlossaryTerm } from '../components/GlossaryTerm'
import { GLOSSARY } from '../lib/glossary'

test('shows the tooltip on focus and hides it on blur', () => {
  render(<GlossaryTerm term="preset">Preset</GlossaryTerm>)
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

  fireEvent.focus(screen.getByText('Preset'))
  expect(screen.getByRole('tooltip')).toHaveTextContent(GLOSSARY.preset)

  fireEvent.blur(screen.getByText('Preset'))
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
})

test('shows the tooltip on hover and hides it on mouse leave', () => {
  render(<GlossaryTerm term="hp_budget">HP budget</GlossaryTerm>)
  fireEvent.mouseEnter(screen.getByText('HP budget'))
  expect(screen.getByRole('tooltip')).toHaveTextContent(GLOSSARY.hp_budget)

  fireEvent.mouseLeave(screen.getByText('HP budget'))
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
})

test('keeps the wrapped text as the element\'s only text content, for labels that wrap it', () => {
  render(<GlossaryTerm term="preset">Preset</GlossaryTerm>)
  expect(screen.getByText('Preset').textContent).toBe('Preset')
})
