import type { Material, Mesh, Object3D, Texture } from 'three'

function disposeMaterial(material: Material) {
  for (const value of Object.values(material)) {
    if (value && (value as Texture).isTexture) (value as Texture).dispose()
  }
  material.dispose()
}

// Libera geometrias, materiais (inclusive arrays) e suas texturas de toda a árvore.
export function disposeObject(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Mesh
    mesh.geometry?.dispose()
    const mat = mesh.material
    if (Array.isArray(mat)) mat.forEach(disposeMaterial)
    else if (mat) disposeMaterial(mat)
  })
}
