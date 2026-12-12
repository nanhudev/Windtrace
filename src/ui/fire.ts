import { arms, arts, balance, chapters, loadPassage, maxHealth, type Passage } from '../flow/passage'

export function passageLabel() {
  const p=loadPassage()
  return !p ? '踏入五境' : p.phase==='clear' ? '再闯五境' : p.phase==='fire' ? '回到篝火' : '续行 · '+chapters[p.stage].name
}
export function fireMarkup(p:Passage, saved:boolean) {
  const budget=balance(p)
  const row=(id:string, name:string, detail:string, tag:string, locked=false)=>
    `<button class="fire-row" data-action="fire" data-id="${id}" ${locked?'disabled':''}>
      <span><b>${name}</b><small>${detail}</small></span><em>${tag}</em></button>`
  return `<section class="bonfire" aria-labelledby="fire-title"><article>
    <div class="fire-rule">第 ${p.stage+1} 境 · ${chapters[p.stage].name} 已过 <i></i> 余烬　${budget}</div>
    <h2 id="fire-title">篝火小憩</h2>
    <p role="status">${saved ? '已调息 · 生命 '+maxHealth(p)+' / '+maxHealth(p)+'　进度已保存' : '进度未能保存，请检查浏览器存储或其他标签页。'}</p>
    ${row('level','修行 · '+p.level+' 阶','生命上限 +6　攻击 +4.5%',p.level>=5?'已圆满':'2 余烬',p.level>=5||budget<2)}
    <h3>悟技　<small>习得后随动作触发</small></h3>
    <div class="fire-grid">${Object.entries(arts).map(([id,[name,detail]])=>{
      const learned=p.arts.some(a=>a===id)
      return row(id,name,detail,learned?'已悟':'1 余烬',learned||budget<1)
    }).join('')}</div>
    <h3>换兵</h3>
    <div class="fire-grid">${Object.entries(arms).map(([id,[name,detail]])=>
      row(id,name,detail,p.arms===id?'已佩':'换上',p.arms===id)).join('')}</div>
    <div class="fire-foot"><button class="ghost" data-action="title">回到标题</button>
      <button class="action" data-action="fire" data-id="advance">前往${chapters[p.stage+1].name}　⟶</button></div>
    </article></section>`
}
