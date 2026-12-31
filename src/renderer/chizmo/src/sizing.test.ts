import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { emptyDoc } from './model'
import { applyText } from './sheets'
import { plan, sizingFile } from './sizing'

const draw = async (text: string) => (await applyText(emptyDoc(), text)).doc

describe('server sizing', () => {
  it('takes the deployment view, and leaves out people, apps and outside services', async () => {
    const doc = await draw('view: logical\nservice: Not this\n\nview: deployment\nuser: U\nnetwork: Net {\n vm: =Orders *3\n database: DB\n}\nexternal: Bank\nnote: hi\n')
    const made = plan(doc)
    expect(made.view).toBe('Deployment')
    expect(made.rows.map(r => [r.name, r.inside, r.drawn, r.byHand])).toEqual([['=Orders', 'Net', 3, false], ['DB', 'Net', undefined, true]])
    expect(made.skipped).toEqual(['U', 'Bank'])
  })

  it('counts a virtual machine as a server of its own', async () => {
    const made = plan(await draw('vm: V\nservice: S\ndatabase: D'))
    expect(made.rows.map(r => [r.name, r.own])).toEqual([['V', true], ['S', false], ['D', true]])
  })

  it('never fills in traffic or capacity, and does not total what is missing', async () => {
    const files = unzipSync(await sizingFile(await draw('vm: =1+1 & <x>\ndatabase: DB *2')))
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
    expect(sheet).toContain('<t xml:space="preserve">=1+1 &amp; &lt;x&gt;</t>')
    expect(sheet).toContain('<c r="F12" s="2"/><c r="G12" s="2"/>')
    expect(sheet).toContain('Incomplete: ')
  })
})
