import { render, screen, fireEvent } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { GcodeViewer } from './GcodeViewer'

vi.mock('@react-three/fiber', () => ({ Canvas: () => null, useFrame: () => {}, useThree: () => ({}) }))
vi.mock('@react-three/drei', () => ({ Bounds: () => null, Grid: () => null, OrbitControls: () => null }))
const cancel = vi.hoisted(() => vi.fn())
vi.mock('./loadToolpath', () => ({
  loadToolpath: () => ({ cancel, promise: Promise.resolve({
    positions: new Float32Array(18),
    layers: [
      { z: 0.2, start: 0, count: 1 },
      { z: 0.4, start: 1, count: 1 },
      { z: 0.6, start: 2, count: 1 },
    ],
    segmentCount: 3,
    sampled: false,
    sampleEvery: 1,
    bounds: { min: [0, 0, 0], max: [1, 1, 1] },
  }) }),
}))

describe('GcodeViewer', () => {
  it('cancela a leitura ao desmontar', () => {
    cancel.mockClear()
    render(<GcodeViewer data={new ArrayBuffer(1)} />).unmount()
    expect(cancel).toHaveBeenCalled()
  })

  it('começa na última camada e o slider muda a camada', async () => {
    render(<GcodeViewer data={new ArrayBuffer(1)} />)
    expect(await screen.findByText(/Camada 3 de 3/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Camada'), { target: { value: '1' } })
    expect(screen.getByText(/Camada 1 de 3/)).toBeInTheDocument()
  })
})
