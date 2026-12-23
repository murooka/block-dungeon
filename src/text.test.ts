import { globSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

/** 用語集の表から読み取った、使用しない表現と、代わりに使用する用語 */
const rules = readFileSync('docs/glossary.md', 'utf8')
  .split('\n')
  .filter((line) => line.startsWith('|'))
  .flatMap((line) => {
    const [, use = '', , avoid = ''] = line.split('|')
    return [...avoid.matchAll(/`(.+?)`/g)].map((m) => ({
      use: use.trim(),
      avoid: new RegExp(m[1]!, 'u'),
    }))
  })

/** 使用しない表現を含む行を、代わりに使用する用語とともに返す */
const misused = (text: string) =>
  text.split('\n').flatMap((line, i) =>
    rules.flatMap(({ use, avoid }) => {
      const word = line.match(avoid)?.[0]
      return word ? [{ line: i + 1, word, use }] : []
    }),
  )

/** 行番号を変えずに、コメントを取り除く */
const withoutComments = (code: string) =>
  code.replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/g, (comment) => comment.replaceAll(/.+/g, ''))

it.for([
  { text: '6回当たるごとに爆ぜる', use: ['爆発'] },
  { text: 'ダメージが6割少なくなる', use: ['%'] },
  { text: '欠片が足りない', use: ['光の欠片'] },
  { text: '光の欠片が足りない', use: [] },
  { text: '深い層ほど闇が濃い', use: ['階層'] },
  { text: '階層を突破し、3層に入った', use: [] },
  { text: '灯りが少し戻る', use: ['回復する'] },
  { text: '灯りが尽きる前に、拠点へ戻る', use: [] },
  { text: '目安の強化値', use: ['推奨強化値'] },
  { text: '耐久が高く、軽い攻撃を弾く', use: ['威力', '耐久値'] },
  { text: '耐久値が高く、威力の低い攻撃を弾く', use: [] },
])('「$text」の代わりに使用する用語は $use', ({ text, use }) => {
  // Act
  const found = misused(text)
  // Assert
  expect(found.map((m) => m.use)).toEqual(use)
})

it('ゲーム画面とドキュメントの文章に、用語集の「使用しない表現」がない', () => {
  // Arrange
  const code = globSync('src/{core,game,ui}/**/*.{ts,tsx}').filter((f) => !f.endsWith('.test.ts'))
  const pages = ['index.html', 'public/manifest.webmanifest', 'README.md', 'docs/game-design.md']
  const texts = [
    ...code.map((file) => ({ file, text: withoutComments(readFileSync(file, 'utf8')) })),
    ...pages.map((file) => ({ file, text: readFileSync(file, 'utf8') })),
  ]
  // Act
  const found = texts.flatMap(({ file, text }) =>
    misused(text).map((m) => `${file}:${m.line} 「${m.word}」ではなく「${m.use}」を使用する`),
  )
  // Assert
  expect(found).toEqual([])
})
