# 风息之刃 · Windtrace

[在浏览器中游玩《风息之刃》](https://nanhudev.github.io/Windtrace/) · [在 GitHub 中打开重构分支](https://github.com/nanhudev/Windtrace/tree/rebuild/traveler-v0.3)

GitHub Actions 在每次合入 main 时运行测试、构建发行版并更新试玩页。桌面键鼠可操作。

V0.3.0 是一款桌面键鼠第三人称动作 Roguelite。旅人从风息古道出发，沿六处固定驻点积累经验、选择刀法，在残塔挑战草原剑士。标题页的「防反试炼」可单独练习敌人的亮刃预警和反击。

开局以收刀姿态探索。敌人靠近时，旅行者仍可空手跑跳。玩家以左键、Q、右键或 R 主动取刀。周围脱战且连续 7 秒没有攻击、防守或受击时，旅人会在 0.85 秒内归鞘。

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
| 鼠标左键 | 收刀时发动居合。持刀时依次衔接袈裟斜斩、逆风斜撩、踏步贯斩。精准防反后按下发动反击 |
| Q 或鼠标右键 | 单次精准防反，初始有效时间 210 毫秒，两键共用冷却 |
| 空格 | 跳跃，可提前输入或在刚离地时补跳 |
| 滚轮 | 调整镜头距离 |
| Esc | 暂停，释放鼠标 |
| R | 手动拔刀或归鞘。收刀过程中可以移动、跳跃、挥刀或防反 |
| E 或 Tab | 升级后主动打开领悟菜单 |
| 1、2、3 | 选择对应强化，也可用鼠标点选 |
| F3 | 切换开发面板和世界空间判定线 |

敌人的攻击处先泛起短促的暖光，亮刃声响起时提亮为白金色。等攻击即将命中时轻点 Q 或鼠标右键。成功时火花、金属声和短暂停顿会同时出现。趁画面褪色按左键追击。过早按下会耗掉这次防反，长按只触发一次。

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
| src/game | 判定、对局、强化、声音与开发专用回放 |
| src/world | 风息草原地形、遗迹、植被、天空与局部光束 |
| src/render | 自由镜头、后处理、刀轨和碰撞反馈 |
| src/ui | 标题、战斗 HUD、设置、升级领悟与结算 |
| public/assets | 原创 glTF 二进制模型、关节动画、PBR 纹理 |
| tools/actors.mjs、tools/sculpt.mjs | 可编辑资产源。npm run assets 使用桌面 Chromium 烘制织锦，重建五个 GLB。可用 WINDTRACE_CHROME 指定浏览器 |
| QA | 已运行的阶段记录、截图、机制和性能结果 |

启动开发服务后，打开 http://127.0.0.1:4187/?qa=acceptance 复现全图清剿及精英通关。用同一开发入口的 qa=mechanics 与 qa=systems 复验战斗、重开和探索，用 qa=motion 复验实机三连斩。打开 http://127.0.0.1:4187/?qa=benchmark 复现一分钟战斗性能采样。浏览器需保持该页面处于前台。可用本地 Chrome 的环境也可运行 npm run test:browser 自动启动浏览器。发行构建仅包含正常游戏入口。

完整设计与版本记录见 PROJECT_BIBLE.md、ART_BIBLE.md、COMBAT_BIBLE.md、ROADMAP.md、CHANGELOG.md 和 TEST_REPORT.md。
