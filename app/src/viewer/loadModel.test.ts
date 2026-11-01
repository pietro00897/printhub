import { zipSync, strToU8 } from 'fflate'
import { Box3, type Mesh } from 'three'
import { describe, expect, it } from 'vitest'
import { loadModel } from './loadModel'

const enc = (s: string) => strToU8(s).slice().buffer as ArrayBuffer

function box(o: Parameters<Box3['setFromObject']>[0]) {
  return new Box3().setFromObject(o)
}

describe('loadModel', () => {
  it('lê STL ASCII', () => {
    const stl = `solid t
facet normal 0 0 1
outer loop
vertex 10 10 5
vertex 20 10 5
vertex 10 30 5
endloop
endfacet
endsolid t`
    const m = loadModel('stl', enc(stl))
    expect(m.triangles).toBe(1)
    expect(m.size[0]).toBeCloseTo(10)
    expect(m.size[1]).toBeCloseTo(20)
    expect(box(m.object).min.z).toBeCloseTo(0)
  })

  it('lê STL binário de 2 triângulos', () => {
    const buf = new ArrayBuffer(84 + 50 * 2)
    const dv = new DataView(buf)
    dv.setUint32(80, 2, true)
    const tris = [
      [0, 0, 0, 10, 0, 0, 0, 10, 0],
      [0, 0, 0, 0, 10, 0, 0, 0, 4],
    ]
    tris.forEach((t, i) => {
      const o = 84 + i * 50 + 12
      t.forEach((v, j) => dv.setFloat32(o + j * 4, v, true))
    })
    const m = loadModel('stl', buf)
    expect(m.triangles).toBe(2)
    expect(m.size[0]).toBeCloseTo(10)
    expect(m.size[2]).toBeCloseTo(4)
    const b = box(m.object)
    expect(b.min.z).toBeCloseTo(0)
    expect(b.min.x + b.max.x).toBeCloseTo(0)
  })

  function stlBinario(normal: [number, number, number]) {
    const buf = new ArrayBuffer(84 + 50 * 2)
    const dv = new DataView(buf)
    dv.setUint32(80, 2, true)
    const tris = [
      [0, 0, 0, 10, 0, 0, 0, 10, 0],
      [0, 0, 0, 0, 10, 0, 0, 0, 4],
    ]
    tris.forEach((t, i) => {
      const base = 84 + i * 50
      normal.forEach((v, j) => dv.setFloat32(base + j * 4, v, true))
      t.forEach((v, j) => dv.setFloat32(base + 12 + j * 4, v, true))
    })
    return buf
  }

  function normais(o: ReturnType<typeof loadModel>['object']) {
    const mesh = o.children[0] as Mesh
    return mesh.geometry.getAttribute('normal')
  }

  it('recalcula normais de STL gravado com normais zero', () => {
    const n = normais(loadModel('stl', stlBinario([0, 0, 0])).object)
    for (let i = 0; i < n.count; i++) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1)
    }
  })

  it('recalcula normais de STL gravado com NaN', () => {
    const n = normais(loadModel('stl', stlBinario([NaN, NaN, NaN])).object)
    for (let i = 0; i < n.count; i++) {
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1)
    }
  })

  it('mantém as normais gravadas quando são válidas', () => {
    const n = normais(loadModel('stl', stlBinario([0, 0, 1])).object)
    for (let i = 0; i < n.count; i++) {
      expect([n.getX(i), n.getY(i), n.getZ(i)]).toEqual([0, 0, 1])
    }
  })

  it('lê OBJ cubo com 12 triângulos', () => {
    const obj = `v 0 0 0
v 2 0 0
v 2 3 0
v 0 3 0
v 0 0 4
v 2 0 4
v 2 3 4
v 0 3 4
f 1 3 2
f 1 4 3
f 5 6 7
f 5 7 8
f 1 2 6
f 1 6 5
f 2 3 7
f 2 7 6
f 3 4 8
f 3 8 7
f 4 1 5
f 4 5 8`
    const m = loadModel('obj', enc(obj))
    expect(m.triangles).toBe(12)
    expect(m.size[0]).toBeCloseTo(2)
    expect(m.size[1]).toBeCloseTo(3)
    expect(m.size[2]).toBeCloseTo(4)
    expect(box(m.object).min.z).toBeCloseTo(0)
  })

  it('lê 3MF mínimo', () => {
    const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<resources><object id="1" type="model"><mesh>
<vertices><vertex x="0" y="0" z="3"/><vertex x="10" y="0" z="3"/><vertex x="0" y="6" z="9"/></vertices>
<triangles><triangle v1="0" v2="1" v3="2"/></triangles>
</mesh></object></resources>
<build><item objectid="1"/></build></model>`
    const zip = zipSync({
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
      ),
      '3D/3dmodel.model': strToU8(model),
    })
    const m = loadModel('3mf', zip.slice().buffer as ArrayBuffer)
    expect(m.triangles).toBe(1)
    expect(m.size[0]).toBeCloseTo(10)
    expect(m.size[1]).toBeCloseTo(6)
    expect(m.size[2]).toBeCloseTo(6)
    expect(box(m.object).min.z).toBeCloseTo(0)
  })

  it('lança mensagem pt-BR para dados inválidos', () => {
    const junk = enc('isto não é um modelo')
    const msg = 'Arquivo 3D inválido ou corrompido.'
    expect(() => loadModel('stl', junk)).toThrow(msg)
    expect(() => loadModel('obj', junk)).toThrow(msg)
    expect(() => loadModel('3mf', junk)).toThrow(msg)
  })
})
