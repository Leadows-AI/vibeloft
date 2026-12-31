/**
 * The server sizing workbook. Chizmo knows what is in the diagram, never how busy it is,
 * so traffic and capacity are left blank for the person to fill in, and the formulas do the rest.
 */
import { ARCHITECTURE, categoryOf, kindOf } from './categories'
import type { Doc } from './model'
import { activeId, allSheets, only } from './sheets'

/** Boxes whose number of copies follows the load. */
const BY_LOAD = new Set(['service', 'api', 'secureapi', 'unsecuredapi', 'gateway', 'scheduler', 'container', 'vm', 'workflow', 'realtime', 'auth',
  'producer', 'consumer', 'pipeline', 'agent', 'supervisor', 'tool', 'mcp', 'box'])
/** Boxes that do not scale by that rule, so their number is entered by hand. */
const BY_HAND = new Set(['database', 'cache', 'queue', 'topic', 'exchange', 'search', 'vector', 'warehouse', 'balancer', 'firewall', 'monitor', 'model', 'llm'])

export interface Row { name: string; type: string; inside: string; drawn?: number; byHand: boolean; own: boolean }

export interface Plan { view: string; rows: Row[]; skipped: string[] }

/** What needs servers: from the deployment view if there is one, otherwise from the view on screen. */
export function plan(doc: Doc): Plan {
  const sheets = allSheets(doc).filter(s => s.category === ARCHITECTURE)
  if (!sheets.length) return { view: '', rows: [], skipped: [] }
  const sheet = sheets.find(s => s.type === 'deployment' && s.boxes.length) ?? sheets.find(s => s.id === activeId(doc)) ?? sheets.find(s => s.boxes.length) ?? sheets[0]
  const drawing = only(doc, sheet)
  const category = categoryOf(drawing.category)
  const byId = new Map(drawing.boxes.map(b => [b.id, b]))
  const rows: Row[] = []
  const skipped: string[] = []
  for (const b of drawing.boxes) {
    const kind = kindOf(category, b.kind)
    if (kind.group || b.kind === 'note') continue
    if (!BY_LOAD.has(b.kind) && !BY_HAND.has(b.kind)) { skipped.push(b.label); continue }
    const path: string[] = []
    const copies = b.count ?? 1
    for (let p = b.parent ? byId.get(b.parent) : undefined; p; p = p.parent ? byId.get(p.parent) : undefined) path.unshift(p.label)
    rows.push({ name: b.label, type: kind.name, inside: path.join(' / '), drawn: copies > 1 ? copies : undefined, byHand: BY_HAND.has(b.kind), own: BY_HAND.has(b.kind) || b.kind === 'vm' })
  }
  return { view: doc.sheets ? sheet.name : 'the diagram', rows, skipped }
}

// Cell styles, in the order of cellXfs below.
const PLAIN = 0, BOLD = 1, INPUT = 2, PERCENT = 3, HEAD = 4, TITLE = 5, WRAP = 6

type Cell = { v?: string | number; f?: string; s?: number }

// With the u flag the surrogate range matches only broken halves, so emoji stay.
const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const column = (i: number) => String.fromCharCode(65 + i)

function cellXml(ref: string, c: Cell): string {
  const style = c.s ? ` s="${c.s}"` : ''
  const text = typeof c.v === 'string'
  // Names are written as text cells, so one that starts with "=" stays a name.
  if (c.f !== undefined) return `<c r="${ref}"${style}${text ? ' t="str"' : ''}><f>${xml(c.f)}</f>${c.v === undefined ? '' : `<v>${xml(String(c.v))}</v>`}</c>`
  if (c.v === undefined) return `<c r="${ref}"${style}/>`
  return text ? `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(c.v as string)}</t></is></c>` : `<c r="${ref}"${style}><v>${c.v}</v></c>`
}

function sheetXml(rows: Cell[][], widths: number[], extra = ''): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${
    rows.map((row, r) => `<row r="${r + 1}">${row.map((c, i) => cellXml(`${column(i)}${r + 1}`, c)).join('')}</row>`).join('')}</sheetData>${extra}</worksheet>`
}

const HEADINGS = ['Component', 'Type', 'Inside', 'Copies drawn', 'How counted', 'Peak requests per second', 'Requests per second one instance handles',
  'Fewest instances', 'Instances (if by hand)', 'Instances needed', 'vCPU per instance', 'Memory GB per instance', 'Server', 'vCPU in all', 'Memory GB in all']

/** The number of the first component row. */
export const FIRST = 12

export function sizingSheet(p: Plan, title: string): string {
  const last = FIRST + Math.max(1, p.rows.length) - 1
  const range = (c: string) => `$${c}$${FIRST}:$${c}$${last}`
  const t = (v: string, s = PLAIN): Cell => ({ v, s })
  const rows: Cell[][] = [
    [t(`Server sizing: ${title}`, TITLE)],
    [t(`Taken from ${p.view}. Yellow cells need your numbers: Chizmo does not know your traffic or what one instance can handle.`)],
    [t('Change these assumptions to suit you.', BOLD)],
    [t('Load each instance should run at, at most'), { v: 0.6, s: PERCENT }],
    [t('Usable share of a shared server'), { v: 0.8, s: PERCENT }],
    [t('Spare shared servers, in case one fails'), { v: 1, s: INPUT }],
    [t('vCPU in one shared server'), { s: INPUT }],
    [t('Memory GB in one shared server'), { s: INPUT }],
    [t(p.skipped.length ? `Not counted (people, apps, outside services and parts inside a program): ${p.skipped.join(', ')}` : 'Everything in the view is listed.')],
    [],
    HEADINGS.map(h => t(h, HEAD)),
  ]
  let missing = 0
  p.rows.forEach((row, i) => {
    const r = FIRST + i
    const hand = row.byHand ? row.drawn : undefined
    const needed: string | number = hand ?? 'Needs input'
    if (hand === undefined) missing++
    const server = row.own ? 'Own' : 'Shared'
    if (server === 'Shared') missing += 2
    rows.push([
      t(row.name), t(row.type), t(row.inside), { v: row.drawn },
      { v: row.byHand ? 'By hand' : 'From load', s: INPUT },
      { s: INPUT }, { s: INPUT }, { v: row.byHand ? undefined : row.drawn ?? 1, s: INPUT }, { v: hand, s: INPUT },
      { f: `IF(E${r}="By hand",IF(I${r}="","Needs input",I${r}),IF(OR(F${r}="",N(G${r})<=0),"Needs input",MAX(H${r},ROUNDUP(F${r}/(G${r}*$B$4),0))))`, v: needed, s: BOLD },
      { s: INPUT }, { s: INPUT }, { v: server, s: INPUT },
      { f: `IF(AND(ISNUMBER(J${r}),K${r}<>""),J${r}*K${r},IF(M${r}="Own","","Needs input"))`, v: server === 'Own' ? '' : 'Needs input' },
      { f: `IF(AND(ISNUMBER(J${r}),L${r}<>""),J${r}*L${r},IF(M${r}="Own","","Needs input"))`, v: server === 'Own' ? '' : 'Needs input' },
    ])
  })
  if (!p.rows.length) rows.push([t('Nothing in this view needs a server.')])

  const at = rows.length + 2
  const shared = p.rows.some(r => !r.own)
  if (shared) missing += 2
  // A total that silently leaves rows out would be too low, so it says what is still missing instead.
  const gaps = `COUNTIF(${range('J')},"Needs input")+COUNTIFS(${range('M')},"Shared",${range('N')},"Needs input")+COUNTIFS(${range('M')},"Shared",${range('O')},"Needs input")+IF(COUNTIF(${range('M')},"Shared")>0,COUNTBLANK($B$7:$B$8),0)`
  const ownCount = p.rows.reduce((n, r) => n + (r.byHand ? r.drawn ?? 0 : 0), 0)
  const need = (value: string | number) => (missing ? `Incomplete: ${missing} values missing` : value)
  rows.push([], [t('Result', BOLD)],
    [t('Servers of their own'), { f: `SUMIF(${range('M')},"Own",${range('J')})`, v: ownCount }],
    [t('vCPU needed on shared servers'), { f: `SUMIF(${range('M')},"Shared",${range('N')})`, v: 0 }],
    [t('Memory GB needed on shared servers'), { f: `SUMIF(${range('M')},"Shared",${range('O')})`, v: 0 }],
    [t('Shared servers, with spares'), { f: `IF(COUNTIF(${range('M')},"Shared")=0,0,IF(OR(N($B$7)<=0,N($B$8)<=0),"Needs input",ROUNDUP(MAX(B${at + 2}/($B$7*$B$5),B${at + 3}/($B$8*$B$5)),0)+$B$6))`, v: shared ? 'Needs input' : 0 }],
    [t('Servers in all', BOLD), { f: `IF((${gaps})>0,"Incomplete: "&(${gaps})&" values missing",B${at + 1}+B${at + 4})`, v: need(ownCount), s: BOLD }],
  )
  const list = (c: string, choices: string) => `<dataValidation type="list" allowBlank="0" showErrorMessage="1" sqref="${c}${FIRST}:${c}${last}"><formula1>"${choices}"</formula1></dataValidation>`
  return sheetXml(rows, [34, 18, 26, 9, 12, 14, 18, 10, 12, 16, 10, 12, 9, 12, 12],
    p.rows.length ? `<dataValidations count="2">${list('E', 'From load,By hand')}${list('M', 'Shared,Own')}</dataValidations>` : '')
}

const HOW: string[][] = [
  ['How to use this sheet'],
  ['1. For each row counted "From load", enter the busiest requests per second it must serve, and what one instance handles. A load test gives the second number; a guess gives a guess.'],
  ['2. For rows counted "By hand" (databases, caches, queues and the like), enter the number of instances, from the vendor\'s advice and how you want it to survive a failure.'],
  ['3. Choose "Shared" or "Own" server: virtual machines, databases and the like start as "Own". For shared rows, enter vCPU and memory per instance.'],
  ['4. Enter the size of one shared server. The total at the bottom appears when nothing is missing.'],
  ['Worked example (made-up numbers): 500 requests a second at peak, one instance handles 120, target load 60%. Instances = 500 / (120 x 0.6) = 6.94, rounded up to 7.'],
  ['This is a first estimate for planning. It does not allow for network, disk, licences, several regions or growth: add those yourself.'],
]

export async function sizingFile(doc: Doc): Promise<Uint8Array> {
  const { zipSync, strToU8 } = await import('fflate')
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pack = 'http://schemas.openxmlformats.org/package/2006'
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const font = (extra = '', size = 11) => `<font>${extra}<sz val="${size}"/><name val="Calibri"/></font>`
  const fill = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
  const xf = (num: number, f: number, fl: number, more = '') => `<xf numFmtId="${num}" fontId="${f}" fillId="${fl}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"${more ? `>${more}</xf>` : '/>'}`
  const wrap = '<alignment wrapText="1" vertical="top"/>'
  const styles = `${head}<styleSheet xmlns="${main}"><fonts count="3">${font()}${font('<b/>')}${font('<b/>', 14)}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('FFFFF2B3')}${fill('FFE0E7FF')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7">${
    [xf(0, 0, 0), xf(0, 1, 0), xf(0, 0, 2), xf(9, 0, 2), xf(0, 1, 3, wrap), xf(0, 2, 0), xf(0, 0, 0, wrap)].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
  const files: Record<string, string> = {
    '[Content_Types].xml': `${head}<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Sizing" sheetId="1" r:id="rId1"/><sheet name="How to use" sheetId="2" r:id="rId2"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': styles,
    'xl/worksheets/sheet1.xml': sizingSheet(plan(doc), doc.title),
    'xl/worksheets/sheet2.xml': sheetXml(HOW.map((line, i) => [{ v: line[0], s: i ? WRAP : TITLE }]), [100]),
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
}
