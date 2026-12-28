import { readFile, writeFile } from 'node:fs/promises'
const target = 'miniprogram/'
const read = async name => JSON.parse(await readFile('examples/data/' + name + '.json', 'utf8'))
const [rules, skills, theme] = await Promise.all(['rules', 'skills', 'theme'].map(read))
if (skills.schemaVersion !== 2 || skills.cards.length !== 12) throw Error('技能资料版本不匹配')

function out(name, data) {
  return 'export const ' + name + ' = ' + JSON.stringify(data, null, 2) + '\n'
}
const header = '// 由 scripts/assets.mjs 生成。请修改 examples/data 下的 JSON。\n'
const tabs = [...rules.ruleTabs, { tab: rules.thirdTab.tab, ...skills.rules }]
await writeFile(target + 'shared/static.ts', header + out('tabs', tabs) + out('timing', theme.revealMs))
await writeFile(
  target + 'book/catalog.ts',
  header +
    out('categories', skills.categories) +
    out('cards', skills.cards) +
    out('detailTitle', skills.rules.detailTitle) +
    out('detailFooter', skills.rules.detailFooter),
)
