import { Capacitor } from '@capacitor/core'

function toBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

export async function exportFile(name: string, mime: string, data: ArrayBuffer): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const { Share } = await import('@capacitor/share')
    const { uri } = await Filesystem.writeFile({ path: name, data: toBase64(data), directory: Directory.Cache })
    try {
      await Share.share({ files: [uri] })
    } finally {
      // o arquivo no cache só serve para o compartilhamento
      await Filesystem.deleteFile({ path: name, directory: Directory.Cache }).catch(() => {})
    }
    return
  }
  const url = URL.createObjectURL(new Blob([data], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revogar na hora pode cancelar o download em alguns navegadores.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
