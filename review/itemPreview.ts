export function itemPreview(thumbnail?: string) {
  const preview = document.createElement('span')
  preview.className = 'item-preview'
  preview.ariaHidden = 'true'
  if (thumbnail) {
    const img = document.createElement('img')
    img.alt = ''
    img.loading = 'lazy'
    img.decoding = 'async'
    img.onerror = () => img.remove()
    img.src = thumbnail
    preview.append(img)
  }
  return preview
}
