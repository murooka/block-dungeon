import { buy } from '../../game/actions.ts'
import { Button, itemDesc, itemLabel } from '../components.tsx'
import { ItemIcon } from '../icons.tsx'
import { store, useSave } from '../store.ts'
import { Cost } from './Storage.tsx'

export function Merchant() {
  const { merchant, stock } = useSave()
  return (
    <div className="merchant">
      <header className="screen-head">
        <div>
          <h1>行商人</h1>
          <p>
            {merchant.length === 0
              ? '「まだ荷ほどきの途中でね。一度洞へ行って、戻ってきたころには店を開いているよ」'
              : '「品物は、あんたが洞から戻るたびに入れ替わるよ。気になるものは早めにどうぞ」'}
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
                  {g.sold ? '売り切れ' : short ? '欠片が足りない' : '買う'}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
