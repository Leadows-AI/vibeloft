// WebView2 passes a touchpad pinch on to the page (as ctrl + wheel, which the diagram zooms on)
// only while its zoom is on (zoomHotkeysEnabled in tauri.conf.json). That also lets ctrl + wheel,
// Ctrl +/-/0 and a touchscreen pinch zoom the whole app; this stops those in every frame.
addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault() }, { capture: true, passive: false })
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && ['=', '+', '-', '0'].includes(e.key)) e.preventDefault()
}, true)
try {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync('* { touch-action: pan-x pan-y }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
} catch { /* An old WebView2 without constructable style sheets keeps the touchscreen pinch. */ }
