import type { Panel } from '@vitrum/core'
import { render, screen } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import AppShell from './AppShell.svelte'

const panel: Panel = {
  id: 'p',
  name: 'Rose window',
  widthMm: 500,
  heightMm: 500,
  pieces: [
    {
      id: 'a',
      label: 'Petal',
      color: '#dc2626',
      vertices: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
      ],
    },
  ],
}

describe('AppShell', () => {
  it('renders every cockpit region plus the canvas', () => {
    render(AppShell, { panel })
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Workspace sections' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Panel dock' })).toBeInTheDocument()
    expect(screen.getByRole('main', { name: 'Design canvas' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'Inspector' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Status bar' })).toBeInTheDocument()
  })

  it('opens on the Draw section, so the tool palette is the first thing to hand', () => {
    render(AppShell, { panel })
    expect(screen.getByRole('toolbar', { name: 'Tools' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draw' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows panel size in millimetres by default and toggles to inches', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })

    expect(screen.getByLabelText('Panel dimensions')).toHaveTextContent('500.0 × 500.0 mm')

    await user.click(screen.getByRole('button', { name: /Measurement unit/ }))

    expect(screen.getByLabelText('Panel dimensions')).toHaveTextContent('19.69 × 19.69 in')
  })

  it('collapses readiness into one top-bar meter, not a 44px strip', () => {
    render(AppShell, { panel })
    expect(screen.getByTestId('readiness-meter')).toBeInTheDocument()
    expect(screen.queryByLabelText('Panel readiness')).not.toBeInTheDocument()
  })

  it('switches the dock from the activity rail', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })

    await user.click(screen.getByRole('button', { name: 'Checks' }))
    expect(screen.getByRole('button', { name: 'Checks' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('toolbar', { name: 'Tools' })).not.toBeInTheDocument()
  })

  it('opens the bench-outputs drawer from the status bar', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })

    expect(screen.queryByRole('region', { name: 'Bench outputs' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cutting list' }))
    expect(screen.getByRole('region', { name: 'Bench outputs' })).toBeInTheDocument()
  })

  it('suspends drawing tools outside Design and restores the last one on return', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })
    await user.click(screen.getByRole('button', { name: 'Line (L)' }))
    for (const name of ['Glass preview', 'Sunlight', 'Sheet layout', 'Pattern']) {
      await user.click(screen.getByRole('tab', { name }))
      expect(screen.queryByRole('button', { name: 'Draw' })).toBeNull()
      await user.keyboard('r')
    }
    await user.click(screen.getByRole('tab', { name: 'Design' }))
    expect(screen.getByRole('button', { name: 'Line (L)' })).toHaveAttribute('aria-pressed', 'true')
  })
  it('routes checks and readiness out of sheet layout and returns to the same section', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })
    const button = (name: string) => screen.getByRole('button', { name })
    await user.click(screen.getByRole('tab', { name: 'Sheet layout' }))
    await user.click(button('Checks'))
    expect(screen.queryByRole('region', { name: 'Nesting' })).toBeNull()
    await user.click(button('Edit seams in Design ↗'))
    expect(button('Draw')).toHaveAttribute('aria-pressed', 'true')
    await user.click(button('← Back to Sheet layout'))
    expect(button('Checks')).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByTestId('readiness-meter'))
    await user.click(screen.getByText('Every piece has glass'))
    expect(screen.getByRole('tab', { name: 'Glass preview' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    expect(button('Glass')).toHaveAttribute('aria-pressed', 'true')
  })
  it('returns focus to the canvas when a drawing shortcut takes over from a button', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })
    screen.getByRole('button', { name: 'Draw' }).focus()
    await user.keyboard('l')
    expect(screen.getByRole('main', { name: 'Design canvas' })).toContainElement(
      document.activeElement as HTMLElement,
    )
  })

  it('moves focus separately from activation and keeps Space available to tabs', async () => {
    const user = userEvent.setup()
    render(AppShell, { panel })
    const tab = (name: string) => screen.getByRole('tab', { name })
    tab('Design').focus()
    await user.keyboard('{ArrowRight}')
    expect(tab('Pattern')).toHaveFocus()
    expect(tab('Design')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard(' ')
    expect(tab('Pattern')).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{End}{Enter}')
    expect(tab('Sheet layout')).toHaveAttribute('aria-selected', 'true')
  })
})
