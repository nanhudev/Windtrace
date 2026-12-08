# 草原植被资产

普通草原树、草丛与野花的 GLB 模型，附切口、碎屑和再生阶段。每个 GLB 内嵌材质，Three.js 可按场景名称从 `gltf.scenes` 取用。

| 文件 | 场景 |
| --- | --- |
| [meadow-tree.glb](meadow-tree.glb) | `StandingTree` 完整树、`TreeStump` 树桩、`DetachedCrown` 断冠、`WoodChips` 5 块独立木屑 |
| [meadow-regrowth.glb](meadow-regrowth.glb) | `Sprout` 萌芽、`Sapling` 树苗、`YoungTree` 幼树，高度约 0.44、1.65、3.73 米 |
| [meadow-groundcover.glb](meadow-groundcover.glb) | `GrassStanding`、`GrassStubble`、`GrassClippings` 和 `FlowersStanding`、`FlowersStubble`、`FlowerClippings`，各对应完整、留茬、散落三态 |

坐标系为米制 Y-up。完整树、树桩和各生长阶段以地面为原点。断冠以切口中心为转轴，在完整树坐标系里放到 `cutOrigin` `[-0.18, 1.04, 0.025]` 可与树桩对齐。`cutNormal` 指向树桩的切面外侧。两个斜面共用切口轮廓与年轮 UV，草茬与花茬约高 9 厘米。

再生时间以砍断时刻计，供后续接入时使用。

| 时间 | 状态 |
| --- | --- |
| 0 秒 | 留下树桩、断冠和木屑 |
| 20 秒 | 清理断冠与木屑 |
| 45 秒 | 树桩过渡到萌芽 |
| 90 秒 | 树苗 |
| 135 秒 | 幼树 |
| 180 秒 | 完整树 |

草花可在 8 秒后清理碎枝和碎叶，35 秒后恢复。上述替换与时间由后续玩法调用，本轮交付可独立查看的模型。

运行 `node tools/vegetation.mjs` 可在 `.runtime/asset-references/` 复建三组 GLB 与 `meadow-*.png` 参考贴图。 [模型预览](../../../QA/Vegetation-Asset-Review.jpg) · [地图光影对比](../../../QA/Meadow-Lighting-Comparison.jpg)

## 验证记录

- 20 项仓库测试及生产构建通过。浏览器从标题页进入草原，实测移动、跳跃和鼠标攻击输入。
- 从独立 WebGL 预览加载全部三组 GLB。树桩和断冠边缘平移后最大误差小于 0.000001 米，切面法线方向相反。
- 对比图以 `222b2c1` 的地图为基准，固定取景和时间。环境粒子跟随风场，同一镜头下逐帧位置变化，局部最多渲染 64 个落瓣与草籽实例。
