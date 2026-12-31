/** The diagram document. Positions are absolute, so moving a group moves what is inside it explicitly. */

import type { SeqMark } from './frames'

/** The 4+1 views (Kruchten, 1995), and an overview for a C4 context diagram, which is outside them. */
export type Part = 'logical' | 'process' | 'development' | 'physical' | 'scenarios' | 'overview'

export type Direction = 'right' | 'down'
export type LineStyle = 'solid' | 'dashed'
export type Arrows = 'forward' | 'both' | 'none'

export interface Box {
  id: string
  kind: string
  label: string
  /** How many copies run, when more than one. */
  count?: number
  /** Technology or short note, shown under the name. */
  tech?: string
  x: number
  y: number
  w: number
  h: number
  /** Id of the group this box sits in. */
  parent?: string
  /** A colour that replaces the colour of the kind. */
  color?: string
  /** The columns of a table in a data model. */
  columns?: Column[]
}

export interface Column { name: string; type?: string; pk?: boolean; fk?: boolean }

/** How many rows on one end of a relationship. */
export type Card = 'one' | 'many' | 'zeroone' | 'zeromany'
export const CARDS: Card[] = ['one', 'many', 'zeroone', 'zeromany']

export interface Link {
  id: string
  from: string
  to: string
  label: string
  style: LineStyle
  arrows: Arrows
  /** In a data model: how many on each end. */
  ends?: { from: Card; to: Card }
  /** In a sequence diagram: the frames that start or end at this message. */
  seq?: SeqMark
  /** In a sequence diagram: a note shown under the message. */
  note?: string
  /** In a sequence diagram: not a message but a "ref" box over the lifelines from `from` to `to`, naming another scenario. */
  ref?: boolean
}

export interface Doc {
  app: 'chizmo' | 'boxweave'
  version: 1
  category: string
  title: string
  direction: Direction
  boxes: Box[]
  links: Link[]
  /** In a sequence diagram: number the messages 1, 2, 3. */
  numbered?: boolean
  /** The tabs, when the project has views; the one on screen is named by `sheet`. */
  sheets?: SheetTab[]
  sheet?: string
}

export type Drawn = Pick<Doc, 'category' | 'direction' | 'boxes' | 'links' | 'numbered'>

export interface SheetTab {
  id: string
  name: string
  type: string
  /** Which of the 4+1 views a diagram belongs to, when its type does not already say. */
  part?: Part
  /** The drawing of a view that is not on screen. */
  parked?: Drawn
}

export const emptyDoc = (category = 'software-architecture'): Doc => ({
  app: 'chizmo', version: 1, category, title: 'Untitled diagram', direction: 'right', boxes: [], links: [],
})

let counter = 0
export const newId = (prefix: 'b' | 'l' | 's') =>
  `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`
