import type { ReactNode } from 'react'
import { glossaryTerm } from './glossary'

/** Opens the help panel's glossary at a word. */
export const openGlossary = (id?: string): void => void window.dispatchEvent(new CustomEvent('vibeloft:glossary', { detail: { id } }))

/**
 * A word with its plain-language meaning on hover (dotted underline); click
 * opens it in the glossary. Children default to the glossary's own word.
 */
export function Term(props: { id: string; children?: ReactNode }): ReactNode {
  const g = glossaryTerm(props.id)
  if (!g) return <>{props.children}</>
  return (
    <span
      className="term"
      role="button"
      tabIndex={0}
      title={`${g.term}: ${g.text}\n(click for the glossary)`}
      onClick={(e) => {
        e.stopPropagation()
        openGlossary(g.id)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') openGlossary(g.id)
      }}
    >
      {props.children ?? g.term}
    </span>
  )
}
