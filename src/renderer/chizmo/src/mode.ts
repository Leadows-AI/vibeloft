/** Chizmo framed by Vibeloft, which adds "?embed" (and "&theme=") to the address. */
const query = new URLSearchParams(location.search)
export const embedded = window.parent !== window && query.has('embed')

/** The theme Vibeloft asked for, so the first paint already matches. */
export const embedTheme = (): 'light' | 'dark' | undefined => {
  const t = query.get('theme')
  return t === 'light' || t === 'dark' ? t : undefined
}
