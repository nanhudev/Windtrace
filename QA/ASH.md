# 留影残墟

隐藏正式角色入口为 `map-game.html?__map_lab=ash`，巡检入口为 `map-preview.html?__map_lab=ash`。两条地址都可追加 `&waypoint=节点ID`。巡检页支持步行、自由飞镜与热切换。

## 地面路线

| 节点 | 地标 | 景别 |
| --- | --- | --- |
| levee | 旧堤南口 | 沉陷的抛石堤上只留一位回望者，远处七座空桥墩框住旧町。 |
| riverbed | 干河桥列 | 沿干河斜看空跨与残存支座，自行车留在退水线旁。 |
| cutwater | 巨墩背面 | 绕过中央分水尖，仰看悬在石面上的坠落者。 |
| procession | 留影大阶 | 自第一段右侧斜望。32 米宽石阶分四段、共 44 级，人影随石面折转。 |
| windows | 空窗背街 | 转到西墙背面，门后还能望见河谷，坐者、望天者和倚栏者仍在墙根。 |
| stillpoint | 白寂震心 | 直径 45 米的石台位于标高 24 米处。七根残柱向外倾倒，台心仅有逐渐消退的漂白纹。 |

## 两个光源的时间

现时日光从西南以约 20° 的仰角照射。人物与墙体在同一张随玩家移动、按纹素对齐的深度图上投影。河床薄雾按视线穿过浅雾层的长度着色。石材使用米级矿层、接触色和漂白变化，地面裂隙沿旧街铺石接缝布置。

灾变源固定于世界坐标 **(12, 56, −108)**。40 处消失的人与器物以脚部或基底为锚点。14 种原始路径包含贝塞尔人物轮廓、伞、旧自行车和断栏杆，初始化时转成 1280 × 1280 的有符号距离图集。着色器用石面片元的世界位置与震心构成一条射线，和消失物的竖直平面求交。8 米空间格仅提供候选，求交始终使用同一震心。足端保持锐利，离开遮挡物以后半影随光程展开，漂白边只出现在炭墨之外。

每个遮挡物只在挂载时向 Rapier 采样 32 × 32 条首个接收面射线，防止留影穿透厚桥墩。接收距离容差允许相邻踏面、磨损鼻口与立面连续着色。整套留影复用石材绘制。走入人群会短暂压低原有风声，细灰旋起，停留后风声逐渐回来。

## 资源与可选替换位

地形、建筑、图集、大气、角色均在代码中生成。建筑按分区与材质静态合批。正式角色和巡检角色调用相同地图实现。前者使用主游戏的输入、角色与镜头，后者保留瞬移与巡检面板。

`createMap().replaceHero(slot, load)` 支持在挂载后异步替换以下视觉对象。坐标单位为米，Y 向上，本地原点放在支承面中心。模型按 `userData.finish` 指定 stone、limestone、shadow 或 iron，替换后仍采用同一投影材质。异步加载方返回 `{object, release}` 管理自己的资源。

| 替换位 | 美术规格建议 |
| --- | --- |
| central-cutwater | 保留 7.8 × 12.9 米基础、21.65 米设计顶高和 5.7 米主裂口。可手工细化断面骨料层、断梁支座空槽。建议单个 LOD0 约 12k–20k 三角。 |
| west-window-wall | 保留 22 × 16 米墙体轮廓、已有门窗洞口及底部留影接收面。可细雕剥离灰泥后的窄砖层、窗楣受力裂缝。建议单个 LOD0 约 8k–14k 三角。 |

替换件需保持现有碰撞和接收面的外形、主要孔洞与承台落点，使既有碰撞和首次接收深度继续与模型吻合。

## 复验

```sh
npm test
npm run build
WINDTRACE_MAP_FRAMES=./QA/ash-frames node tools/ash.browser.mjs
```

浏览器脚本启动生产构建的本地服务，遍历两种入口的全部机位并进行真实键盘移动，检查实际相机、帧间隔、WebGL 错误、首页请求与热切换资源。可用 `WINDTRACE_CHROME` 指定 Chromium，`WINDTRACE_VIEWPORT=960x540` 设置视口，或用 `WINDTRACE_DIST` 选择构建副本。随发布提供的截图和逐点 JSON 记录保留实际 GPU 后端与内部渲染尺寸。

## 本次改动文件

| 范围 | 文件 |
| --- | --- |
| 地图与地表 | `src/maps/ash/index.ts`、`terrain.ts`、`waterfront.ts`、`ground-marks.ts` |
| 建筑与替换接口 | `src/maps/ash/ruins.ts`、`masonry.ts` |
| 留影 | `src/maps/ash/memories.ts`、`silhouettes.ts`、`shadows.ts` |
| 空气与材质 | `src/maps/ash/atmosphere.ts`、`materials.ts` |
| 隐藏入口和巡检 | `map-preview.html`、`vite.config.ts`、`src/map-lab/game-entry.ts`、`src/map-lab/main.ts`、`src/map-lab/audio.ts`、`src/map-lab/style.css` |
| 地图契约与挂载 | `src/maps/types.ts`、`src/maps/loader.ts`、`src/maps/mount.ts`；`src/maps/shared/light.ts`、`outdoor.ts`、`surface-shader.ts` 将旧三图共用的材质域限定在原来的三个 ID |
| 物理回收 | `src/core/physics.ts` 在角色碰撞查询中使用 Rapier 原生动态体过滤，消除 JS 谓词重入引发的 WASM 借用异常 |
| 验收 | `tools/ash.test.ts`、`tools/ash.browser.mjs`、`QA/ASH.md` |
