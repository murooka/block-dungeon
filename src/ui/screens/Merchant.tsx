import { buy, canRestock, restock } from '../../game/actions.ts'
import { restockCost } from '../../game/rules.ts'
import { Button, itemDesc, itemLabel } from '../components.tsx'
import { ItemIcon } from '../icons.tsx'
import { freshSeed, store, useSave } from '../store.ts'
import { Cost } from './Storage.tsx'

export function Merchant() {
  const save = useSave()
  const { merchant, stock } = save
  return (
    <div className="merchant">
      <header className="screen-head">
        <div>
          <h1>行商人</h1>
          <p>
            {merchant.length === 0
              ? '「まだ荷ほどきの途中でね。あんたがダンジョンから戻るころには、店を開けておくよ」'
              : '「品ぞろえは、あんたがダンジョンから戻るたびに入れ替えるよ。深くまで潜った客には、いい品を出そう」'}
          </p>
        </div>
      </header>
      <ul className="goods">
        {merchant.map((g, i) => {
          const { name, plus } = itemLabel(g.item)
          const short = stock.shards < g.price
          return (
            <li key={i} className={g.sold ? 'is-sold' : ''}>
              <ItemIcon item={g.item} />
              <div>
                <h2>
                  {name}
                  {plus !== null && <b className="plus">+{plus}</b>}
                </h2>
                <p>{itemDesc(g.item)}</p>
              </div>
              <div className="goods-buy">
                <Cost n={g.price} short={short && !g.sold} />
                <Button
                  kind="main"
                  disabled={g.sold || short}
                  onClick={() => store.update((s) => buy(s, i))}
                >
                  {g.sold ? '売り切れ' : short ? '光の欠片が足りない' : '買う'}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {merchant.length > 0 && (
        <div className="restock">
          <Cost n={restockCost(save)} short={!canRestock(save)} />
          <Button
            disabled={!canRestock(save)}
            onClick={() => store.update((s) => restock(s, freshSeed()))}
          >
            品ぞろえを入れ替える
          </Button>
        </div>
      )}
    </div>
  )
}
