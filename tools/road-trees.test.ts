import test from 'node:test'
import assert from 'node:assert/strict'
import { treePattern } from '../src/world/road-trees'
import { entranceShot, returnShot } from '../src/render/camera'

test('road trees have repeatable variants, anchored stems and live foliage',()=>{
  for(const species of ['elm','maple','fir'] as const) {
    const heights=new Set<number>()
    for(let i=0;i<3;i++){
      const tree=treePattern(species,i), {position,normal,flex}=tree.attributes
      assert.deepEqual(position.array,treePattern(species,i).attributes.position.array)
      assert.equal(position.count,flex.count)
      assert.equal(Math.min(...flex.array),0)
      assert.ok(Math.max(...flex.array)>.04)
      for(let j=0;j<position.count;j++){
        assert.ok(Math.abs(Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j))-1)<1e-5)
        if(position.getY(j)<=0)assert.equal(flex.getX(j),0)
      }
      assert.ok(tree.index!.array.every(v=>v<position.count))
      tree.computeBoundingBox()
      heights.add(tree.boundingBox!.max.y)
    }
    assert.equal(heights.size,3)
  }
})

test('boss entrance and perfect return shots hold through contact and release fully',()=>{
  assert.equal(entranceShot(0),0)
  assert.equal(entranceShot(.45),1)
  assert.equal(entranceShot(1),0)
  assert.equal(returnShot(0),0)
  assert.equal(returnShot(.26),1)
  assert.equal(returnShot(.78),0)
  assert.equal(returnShot(4),0)
  for(let i=1;i<120;i++)assert.ok(Math.abs(returnShot(i/120)-returnShot((i-1)/120))<.07)
})
