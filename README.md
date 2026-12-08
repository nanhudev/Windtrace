# 风息之刃 · Windtrace

[在浏览器中游玩《风息之刃》](https://nanhudev.github.io/Windtrace/) · [在 GitHub 中打开重构分支](https://github.com/nanhudev/Windtrace/tree/rebuild/traveler-v0.3)

GitHub Actions 在每次合入 main 时运行测试、构建发行版并更新试玩页。桌面键鼠可操作。

V0.2.1 是一款桌面键鼠动作游戏。旅人从风息古道出发，沿六处固定驻点积累经验并回复生命，在残塔挑战草原剑士。标题页的「防反试炼」可练习亮刃预警和弹反追击。

## 直接游玩发行包

解压整个文件夹，在含有 package.json 的目录打开终端。预构建页面、程序、模型、纹理和声音算法都随包提供。

```sh
npm start
```

在这台电脑的桌面浏览器打开 http://127.0.0.1:4188/ 。这个命令只需要安装 Node.js。预构建版本可以离线运行。关闭终端服务后，已打开的页面可以继续玩，重新载入页面需要重新启动服务。

只有 Python 的电脑可以在同一目录运行以下命令。

```sh
python3 -m http.server 4188 --bind 127.0.0.1 --directory dist
```

## 操作

| 输入 | 动作 |
|---|---|
| WASD | 相对于镜头移动，自动加速至跑速 |
| 鼠标移动 | 360° 自由视角 |
| 鼠标左键 | 挥刀，连续按动衔接三段斩。精准防反后按下发动反击 |
| Q 或鼠标右键 | 单次精准防反，初始有效时间 210 毫秒，两键共用冷却 |
| 空格 | 跳跃，可提前输入或在刚离地时补跳 |
| 滚轮 | 调整第三人称镜头距离 |
| V | 切换第一人称／第三人称 |
| Esc | 暂停，释放鼠标 |
| R | 手动收刀。刀尖贴鞘后短停，扣合时有入鞘声。挥刀或防反可打断收刀 |
| E | 精准防反后趁画面褪色发动大斜斩 |
| F3 | 切换开发面板和世界空间判定线 |

敌人的攻击处先泛起短促的暖光，亮刃声响起时提亮为白金色。等攻击即将命中时轻点 Q 或鼠标右键。成功时火花、金属声和短暂停顿会同时出现。趁画面褪色，按左键快速追击，或按 E 向前释放最远 6 米的扇形剑气。斜斩可处决生命低于 20% 的游荡者与疾风兽，以及生命低于 10% 的石甲守卫。关底草原剑士按常规伤害结算。斜斩命中时，屏幕下方显示本次合计扣血。

## 从源码开发

本工程使用 Three.js、TypeScript、Vite 和 Rapier 3D。开发环境建议 Node.js 22 或以上版本，已在 Node.js 24 上构建。首次安装开发依赖需要网络。

```sh
npm ci
npm run dev
```

开发入口为 http://127.0.0.1:4187/ 。生产构建命令如下。

```sh
npm test
npm run build
npm start
```

## 维护与复验

| 位置 | 内容 |
|---|---|
| src/core | 输入、120 Hz 时间参数、Rapier 运动与相机扫掠 |
| src/actors | glTF 关节动作、挥刀解算、四类敌人状态机 |
| src/game | 判定、对局、经验、声音与开发专用回放 |
| src/world | 风息草原地形、遗迹、植被、天空与局部光束 |
| src/render | 自由镜头、后处理、刀轨和碰撞反馈 |
| src/ui | 标题、战斗 HUD、设置与结算 |
| public/assets | 原创 glTF 二进制模型、关节动画、PBR 纹理 |
| tools/actors.mjs、tools/sculpt.mjs | 可编辑资产源。运行 npm run assets 可重建全部角色与纹理 |
| QA | 已运行的阶段记录、截图、机制和性能结果 |

启动开发服务后，打开 http://127.0.0.1:4187/?qa=acceptance 复现全图清剿及精英通关。用同一开发入口的 qa=mechanics 与 qa=systems 复验战斗、重开和探索，用 qa=motion 复验实机三连斩。打开 http://127.0.0.1:4187/?qa=benchmark 复现一分钟战斗性能采样。浏览器需保持该页面处于前台。可用本地 Chrome 的环境也可运行 npm run test:browser 自动启动浏览器。发行构建仅包含正常游戏入口。

完整设计与版本记录见 PROJECT_BIBLE.md、ART_BIBLE.md、COMBAT_BIBLE.md、ROADMAP.md、CHANGELOG.md 和 TEST_REPORT.md。
