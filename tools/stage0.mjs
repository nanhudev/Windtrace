import assert from 'node:assert/strict'
import {launch,url} from './browser.mjs'
const {browser,page}=await launch({width:800,height:450})
try{await page.goto(url);await page.waitForFunction(()=>window.probe?.().frames>9);await page.mouse.click(420,260);const a=await page.evaluate(()=>probe());await page.keyboard.down('w');await page.waitForTimeout(650);await page.keyboard.up('w');await page.keyboard.press('Space');await page.waitForTimeout(100);const b=await page.evaluate(()=>probe());assert.ok(b.pos[2]<a.pos[2]-2);assert.ok(!b.ground);await page.screenshot({path:'QA/P0-control.png'});console.log(JSON.stringify({a,b}))}finally{await browser.close()}
